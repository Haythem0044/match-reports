// Construit le prompt pour le LLM à partir du match + de l'analyse.
// Règle d'or : le LLM n'écrit QUE ce qui est dans la data (pas d'invention).

import { endingKind, moveNumber, timeClass } from '../public/js/match.js';

const LANGS = { en: 'English', es: 'Spanish', fr: 'French' };


// Découpe la partie en phases : qui est mieux, et de quel coup à quel coup.
// Le LLM n'a donc plus à deviner qui mène.
export function gamePhases(evals) {
  const camp = (cp) => (cp >= 100 ? 1 : cp <= -100 ? -1 : 0);
  const phases = [];
  for (const e of evals.slice(1)) {
    const last = phases[phases.length - 1];
    if (last && last.camp === camp(e.cp)) last.items.push(e);
    else phases.push({ camp: camp(e.cp), items: [e] });
  }
  // Les phases très courtes (moins de 4 demi-coups) rejoignent la précédente
  const merged = [];
  for (const p of phases) {
    const last = merged[merged.length - 1];
    const isFinal = p === phases[phases.length - 1]; // la fin de partie compte toujours
    if (last && ((p.items.length < 4 && !isFinal) || last.camp === p.camp)) last.items.push(...p.items);
    else merged.push({ camp: p.camp, items: [...p.items] });
  }
  return merged.map((p) => {
    const cps = p.items.map((e) => e.cp);
    return {
      first: p.items[0],
      last: p.items[p.items.length - 1],
      leader: p.camp > 0 ? 'white' : p.camp < 0 ? 'black' : null,
      min: Math.min(...cps),
      max: Math.max(...cps),
    };
  });
}

// "39...Rxg3" : numéro + coup, comme dans un journal d'échecs
const cite = (m) => `${moveNumber(m)}${m.san}`;

// Écrit le camp en toutes lettres : avec un simple « +1.8 », le LLM se trompe de camp
function score(cp) {
  if (Math.abs(cp) >= 10000) return `forced mate for ${cp > 0 ? 'White' : 'Black'}`;
  if (Math.abs(cp) < 30) return 'equal';
  return `${cp > 0 ? 'White' : 'Black'} better by ${(Math.min(1000, Math.abs(cp)) / 100).toFixed(1)} pawns`;
}

// "60+0" -> "1 minute per player, no increment"
function clock(timeControl) {
  const daily = /^1\/(\d+)$/.exec(timeControl || '');
  if (daily) return `${Math.round(daily[1] / 86400)} day(s) per move`;
  const m = /^(\d+)\+(\d+)$/.exec(timeControl || '');
  if (!m) return 'unknown';
  const base = Number(m[1]);
  const time = base < 60 ? `${base} seconds` : `${base / 60} minute${base === 60 ? '' : 's'}`;
  return `${time} per player, ${m[2] === '0' ? 'no increment' : `plus ${m[2]} seconds per move`}`;
}

// Comment la partie s'est finie, en clair
function ending(match, analysis) {
  const winner = match.result === '1-0' ? match.participants[0] : match.result === '0-1' ? match.participants[1] : null;
  const loser = match.participants.find((p) => winner && p !== winner);
  if (!winner) return match.result === '1/2-1/2' ? 'draw' : 'unknown';
  const kind = endingKind(match, analysis.evaluations.at(-1));
  if (kind === 'time') return `${winner.name} wins on time: ${loser.name}'s clock ran out`;
  if (kind === 'mate') return `${winner.name} wins by checkmate`;
  if (kind === 'resign') return `${winner.name} wins, ${loser.name} resigns`;
  return `${winner.name} wins (how is not known)`;
}

export function buildPrompt(match, analysis, lang = 'en') {
  const [w, b] = match.participants;
  const moves = analysis.evaluations.slice(1);
  const counts = (side) =>
    Object.entries(analysis.counts[side]).map(([k, v]) => `${k}: ${v}`).join(', ') || 'no data';

  const keyMoments = analysis.keyMoments.map((m) => {
    const who = m.side === 'white' ? w.name : b.name;
    return `- ${cite(m)} (${who}) [${m.label}] ${m.comment} After this move: ${score(m.cp)}.`;
  }).join('\n') || '- none';

  const all = gamePhases(analysis.evaluations);
  const phases = all.map((p, i) => {
    const who = p.leader === 'white' ? `White ahead (${w.name})`
      : p.leader === 'black' ? `Black ahead (${b.name})` : 'balanced position';
    const start = i === 0 ? 'From the start' : `From ${cite(p.first)}`;
    const end = i === all.length - 1 ? 'to the end of the game' : `to ${cite(p.last)}`;
    return `- ${start} ${end}: ${who} (ranging from "${score(p.min)}" to "${score(p.max)}")`;
  }).join('\n');
  const player = (p) => `${p.name}, rating ${p.rating ?? 'unknown'}${p.title ? `, title: ${p.title}` : ''}`;

  // Le vrai tournant : le début de la dernière phase
  const turning = all.length > 1 ? `The turning point is ${cite(all.at(-1).first)}, the start of the last phase.` : 'The same side stayed better, or the game stayed balanced: no turning point.';

  const start = match.meta.variant === 'Chess960' ? 'Variant: Chess960 (the pieces on the first rank start in shuffled places)'
    : match.meta.startFen ? 'The game started from a custom position, not the usual one' : '';

  const facts = `
GAME
${match.meta.event ? `- Event: ${match.meta.event}\n` : ''}${start ? `- ${start}\n` : ''}- White: ${player(w)}
- Black: ${player(b)}
- Result: ${match.result}
- How it ended: ${ending(match, analysis)}
- Opening: ${match.meta.opening || 'unknown'}
- Game type: ${timeClass(match.meta.timeControl) || 'unknown'}
- Time control: ${clock(match.meta.timeControl)}
- Number of moves: ${Math.ceil(moves.length / 2)}

MOVE QUALITY (Stockfish)
- ${w.name}: ${counts('white')}
- ${b.name}: ${counts('black')}

KEY MOMENTS
${keyMoments}

GAME PHASES
${phases}
${turning}
`.trim();

  const system = `You are a sports journalist who specializes in chess.
You write short, lively, precise articles, like in a newspaper.
STRICT RULES:
1. Use ONLY the facts given. Never invent a move, a statistic or an event.
2. When you cite a move that was played, ALWAYS attach its number exactly as in the data: 18.Bxg5 for White, 39...Rxg3 for Black. Keep the English piece letters in every language.
3. If a piece of information is missing, do not mention it.
4. If the game ended on time (clock at zero), explain it: that is often the story of the match.
5. Who is ahead: follow the GAME PHASES exactly, with their limits (from which move to which move). An advantage that lasts to the end is not "brief".
6. Titles (grandmaster, FM...): only if a title is given. FM = FIDE Master, IM = International Master, GM = Grandmaster.
7. Game type: use the word given (bullet, blitz, rapid...), not another one.
8. Do not describe any action that is not in the data: no exchange, retreat, infiltration, attack or sacrifice that you are guessing. If the opening has no key moment, only say who was better.
9. Evaluations and losses are in PAWNS (a unit of measure). Never write "pieces" instead of "pawns".
10. Count in full moves, never in "half-moves" or "plies".
11. If a player has no title, do not mention it.
12. Do not talk about yourself, or about Stockfish as a person: say "the computer" or "the analysis".`;

  const user = `Write an article in ${LANGS[lang] || 'English'} about this game.

Format:
- First line: a catchy headline (without "Headline:")
- Then 3 to 5 short paragraphs: context, how the game went, turning point, conclusion.
- 200 to 300 words maximum.

DATA:
${facts}`;

  return { system, user, facts };
}

// Deuxième passage : un « rédacteur en chef » compare l'article avec les données
export function buildReviewPrompt(article, facts, warnings, lang = 'en') {
  const system = `You are the editor-in-chief and fact-checker of a chess newspaper.
Compare every sentence of the article with the DATA, then rewrite the corrected article.
- A sentence the data does not prove: remove it or correct it.
- Check above all: which side is better and by how much, which move is the turning point, who played the move, how the game ends, and the headline.
- The headline must not claim anything false: a player who was better for most of the game was not "crushed".
- Add no new facts. Keep the lively style, the language and the numbered moves (18.Bxg5, 39...Rxg3).
- Count in full moves, never in "half-moves", "plies" or "half of the game".
Reply ONLY with the final article: headline on the first line, then the paragraphs. No comments.`;
  const user = `ARTICLE (keep it in ${LANGS[lang] || 'English'}):
${article}
${warnings.length ? `\nERRORS ALREADY FOUND:\n${warnings.map((x) => `- ${x}`).join('\n')}\n` : ''}
DATA:
${facts}`;
  return { system, user };
}
