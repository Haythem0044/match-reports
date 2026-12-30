// L'examen du site : mesure la qualité, pour savoir si un changement l'améliore ou l'abîme.
//   npm run exam                  compare nos étiquettes avec l'analyse de Lichess (sans clé, gratuit)
//   npm run exam -- --articles 3  écrit aussi 3 articles par langue et compte les fautes trouvées
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Engine } from '../public/js/engine.js';
import { analyzeChess } from '../public/js/analysis.js';
import { pgnToMatch } from '../public/js/pgn.js';
import { report } from '../writer/report.js';
import { nodeWorker } from './node-worker.js';

const here = (name) => new URL(name, import.meta.url);
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : Number(process.argv[i + 1]) || fallback; };
const load = (name, fallback) => (existsSync(here(name)) ? JSON.parse(readFileSync(here(name), 'utf8')) : fallback);
const ERRORS = ['inaccuracy', 'mistake', 'blunder'];
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

// ---------------- Les parties : toujours les mêmes, sinon on ne peut pas comparer deux examens ----------------
const PLAYERS = ['DrNykterstein', 'penguingim1', 'nihalsarin2004', 'Zhigalko_Sergei', 'Haythem0044'];
async function getGames(count) {
  const saved = load('games.json', []);
  if (saved.length) return saved.slice(0, count);
  const games = [];
  for (const user of PLAYERS) {
    if (games.length >= count) break;
    console.log(`Downloading games analyzed by Lichess: ${user}`);
    const q = 'max=5&analysed=true&evals=true&clocks=false&pgnInJson=true&perfType=bullet,blitz,rapid,classical';
    const res = await fetch(`https://lichess.org/api/games/user/${user}?${q}`, { headers: { Accept: 'application/x-ndjson' } });
    if (!res.ok) { console.log(`  Lichess answered ${res.status}, skipped.`); continue; }
    for (const line of (await res.text()).split('\n').filter(Boolean)) {
      const g = JSON.parse(line);
      if (g.variant === 'standard' && g.analysis?.length > 20) games.push({ id: g.id, pgn: g.pgn, analysis: g.analysis });
    }
  }
  if (!games.length) throw new Error('No analyzed game received from Lichess. Try again in a few minutes.');
  const kept = games.slice(0, count);
  writeFileSync(here('games.json'), JSON.stringify(kept));
  return kept;
}

// ---------------- 1. Nos étiquettes contre celles de Lichess ----------------
const cpOf = (e) => (e.mate != null ? Math.sign(e.mate) * 1000 : Math.max(-1000, Math.min(1000, e.eval)));

function compare(id, ours, lichess) {
  const out = { both: 0, onlyUs: 0, onlyLichess: 0, moves: 0, gap: 0, list: [] };
  lichess.forEach((l, i) => {
    const o = ours[i + 1];
    if (!o || (l.eval == null && l.mate == null)) return;
    const theirs = l.judgment?.name?.toLowerCase() || null;
    const mine = ERRORS.includes(o.category) ? o.category : null;
    const gap = Math.abs(cpOf(l) - Math.max(-1000, Math.min(1000, o.cp)));
    out.moves++; out.gap += gap;
    if (mine && theirs) out.both++;
    else if (mine) out.onlyUs++;
    else if (theirs) out.onlyLichess++;
    // Les désaccords qui comptent : une gaffe pour l'un, rien pour l'autre
    if ((mine === 'blunder' && !theirs) || (theirs === 'blunder' && !mine)) {
      out.list.push(`https://lichess.org/${id}#${o.ply}  ${Math.ceil(o.ply / 2)}${o.ply % 2 ? '.' : '...'}${o.san}: we say "${o.label}", Lichess says "${l.judgment?.name || 'fine'}"`);
    }
  });
  return out;
}

// ---------------- 2. Les articles ----------------
async function ask(input) {
  for (let i = 0; ; i++) {
    const { status, body } = await report(input);
    if (status === 200) return body;
    if (!body.retryAfter || i === 4 || body.retryAfter > 120) throw new Error(body.error);
    console.log(`  Groq is busy, waiting ${body.retryAfter} s`);
    await new Promise((r) => setTimeout(r, body.retryAfter * 1000));
  }
}

async function examArticles(done, count) {
  const results = [];
  for (const { id, match, analysis } of done.slice(0, count)) {
    for (const lang of ['en', 'es', 'fr']) {
      try {
        const draft = await ask({ match, analysis, lang, step: 'write' });
        const final = await ask({ match, analysis, lang, step: 'review', draft: draft.text });
        results.push({ id, lang, before: draft.check.warnings.length, warnings: final.check.warnings, text: final.text });
        console.log(`  ${id} ${lang}: ${draft.check.warnings.length} problem(s) in the draft, ${final.check.warnings.length} after review`);
      } catch (err) {
        console.log(`  ${id} ${lang}: no article (${err.message})`);
        if (/API key|\(401\)/.test(err.message)) return results;
      }
    }
  }
  return results;
}

// ---------------- L'examen ----------------
const games = await getGames(arg('games', 20));
const total = { both: 0, onlyUs: 0, onlyLichess: 0, moves: 0, gap: 0, list: [] };
const done = [];
const engine = await new Engine(nodeWorker()).init();
for (const [i, g] of games.entries()) {
  process.stdout.write(`Game ${i + 1} of ${games.length} (${g.id})\n`);
  const match = pgnToMatch(g.pgn, { source: 'lichess', sourceId: g.id });
  const analysis = await analyzeChess(match, engine);
  done.push({ id: g.id, match, analysis });
  const c = compare(g.id, analysis.evaluations, g.analysis);
  for (const k of Object.keys(total)) total[k] = k === 'list' ? [...total.list, ...c.list] : total[k] + c[k];
}
engine.quit();

const score = {
  date: new Date().toISOString().slice(0, 16).replace('T', ' '),
  games: games.length,
  found: pct(total.both, total.both + total.onlyLichess),   // erreurs de Lichess que nous voyons aussi
  confirmed: pct(total.both, total.both + total.onlyUs),    // nos erreurs que Lichess confirme
  gap: Number((total.gap / total.moves / 100).toFixed(2)),  // écart moyen d'évaluation, en pions
};
const count = arg('articles', 0);
if (count) {
  console.log('\nWriting articles');
  const articles = await examArticles(done, count);
  if (articles.length) {
    score.articles = articles.length;
    score.clean = pct(articles.filter((a) => !a.warnings.length).length, articles.length);
    mkdirSync(here('results/'), { recursive: true });
    writeFileSync(here('results/articles.md'), articles.map((a) =>
      `## ${a.id}, ${a.lang}\n\n${a.warnings.length ? `Problems: ${a.warnings.join('; ')}` : 'No problem found.'}\n\n${a.text}\n`).join('\n'));
  }
}

const history = load('history.json', []);
const previous = history.findLast((h) => h.games === score.games);
const before = (k) => (previous?.[k] != null ? ` (last time ${previous[k]})` : '');
console.log(`
RESULT
Lichess errors we also find:      ${score.found}%${before('found')}
Our errors confirmed by Lichess:  ${score.confirmed}%${before('confirmed')}
Average evaluation difference:    ${score.gap} pawns${before('gap')}${score.articles ? `
Articles without a problem:       ${score.clean}%${before('clean')} of ${score.articles}, see exam/results/articles.md` : ''}
`);
if (total.list.length) console.log(`Biggest disagreements to look at:\n${total.list.slice(0, 10).join('\n')}\n`);
writeFileSync(here('history.json'), JSON.stringify([...history, score], null, 2));
