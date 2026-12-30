// Construit le prompt pour le LLM à partir du match + de l'analyse.
// Règle d'or : le LLM n'écrit QUE ce qui est dans la data (pas d'invention).
import { endingKind, moveNumber, timeClass } from '../public/js/match.js';
import { wordsFor } from './words.js';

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
function score(cp, t) {
  const side = t.side[cp > 0 ? 'white' : 'black'];
  if (Math.abs(cp) >= 10000) return t.mateFor(side);
  return Math.abs(cp) < 30 ? t.equal : t.better(side, t.pawns(cp));
}

// "60+0" -> "1 minute per player, no increment"
function clock(timeControl, t) {
  const daily = /^1\/(\d+)$/.exec(timeControl || '');
  if (daily) return t.days(Math.round(daily[1] / 86400));
  const m = /^(\d+)\+(\d+)$/.exec(timeControl || '');
  if (!m) return null;
  const base = Number(m[1]);
  return t.clock(base < 60 ? t.seconds(base) : t.minutes(base / 60), Number(m[2]));
}

// Comment la partie s'est finie, en clair
function ending(match, analysis, t) {
  const [w, b] = match.participants;
  if (match.result === '1/2-1/2') return t.draw;
  if (!['1-0', '0-1'].includes(match.result)) return null;
  const [winner, loser] = match.result === '1-0' ? [w, b] : [b, w];
  return t.ends[endingKind(match, analysis.evaluations.at(-1)) || 'none'](winner.name, loser.name);
}

// "- 18.Bxg5 (Anna, White): mistake, costs 2.6 pawns, Bg3 was better. After this move: ..."
function keyMoment(m, match, t) {
  const name = match.participants[m.side === 'white' ? 0 : 1].name;
  const isError = ['inaccuracy', 'mistake', 'blunder'].includes(m.category);
  const parts = [t.labels[m.category]];
  if (isError) {
    parts.push(t.costs(t.pawns(m.loss)));
    if (m.bestSan && m.bestSan !== m.san) parts.push(t.instead(m.bestSan));
  }
  return `- ${cite(m)} (${name}, ${t.side[m.side]}): ${parts.join(', ')}. ${t.after}: ${m.mate === 0 ? t.checkmate : score(m.cp, t)}.`;
}

export function buildPrompt(match, analysis, lang = 'en') {
  const t = wordsFor(lang);
  const h = t.heads;
  const [w, b] = match.participants;
  const moves = analysis.evaluations.slice(1);

  const all = gamePhases(analysis.evaluations);
  const phases = all.map((p, i) => {
    const who = p.leader ? t.ahead(t.side[p.leader], (p.leader === 'white' ? w : b).name) : t.balanced;
    const range = `${t.from(i ? cite(p.first) : null)} ${t.to(i < all.length - 1 ? cite(p.last) : null)}`;
    return `- ${range}: ${who}, ${t.range(score(p.min, t), score(p.max, t))}`;
  });
  const player = (p) => [p.name, p.rating && `${t.rating} ${p.rating}`, p.title && `${t.title} ${p.title}${t.titles[p.title] ? ` (${t.titles[p.title]})` : ''}`].filter(Boolean).join(', ');
  const errors = (side) => Object.entries(t.counts).map(([k, v]) => `${v}: ${analysis.counts[side][k] || 0}`).join(', ');
  const speed = timeClass(match.meta.timeControl);
  // Une information inconnue n'est pas envoyée : sinon l'article écrit « on ne sait pas comment... »
  const line = (name, value) => value && `- ${name}: ${value}`;

  const facts = [
    h.game,
    line(h.event, match.meta.event),
    match.meta.variant === 'Chess960' ? `- ${t.chess960}` : match.meta.startFen && `- ${t.custom}`,
    line(t.side.white, player(w)),
    line(t.side.black, player(b)),
    line(h.result, match.result),
    line(h.end, ending(match, analysis, t)),
    line(h.opening, match.meta.opening),
    line(h.type, speed && (t.speed[speed] || speed)),
    line(h.time, clock(match.meta.timeControl, t)),
    line(h.moves, Math.ceil(moves.length / 2)),
    `\n${h.errors}`,
    `- ${w.name}: ${errors('white')}`,
    `- ${b.name}: ${errors('black')}`,
    `\n${h.key}`,
    ...(analysis.keyMoments.length ? analysis.keyMoments.map((m) => keyMoment(m, match, t)) : [`- ${t.none}`]),
    `\n${h.phases}`,
    ...phases,
    // Le vrai tournant : le début de la dernière phase
    all.length > 1 ? t.turning(cite(all.at(-1).first)) : t.noTurning,
  ].filter(Boolean).join('\n');

  const system = `You are a sports journalist who specializes in chess.
You write short, lively, precise articles in ${t.language}, like in a newspaper.
STRICT RULES:
1. Use ONLY the facts given. Never invent a move, a statistic or an event.
2. When you cite a move that was played, ALWAYS attach its number exactly as in the data: 18.Bxg5 for White, 39...Rxg3 for Black. Keep the English piece letters (K, Q, R, B, N) in every language. Everything else is in ${t.language}: no word from another language.
3. Tell the game in order, from the first move to the last. 28.Nd5 comes before 28...Re5.
4. If a piece of information is missing, say nothing about it. Never write that something is unknown or not recorded.
5. If the game ended on time (clock at zero), explain it: that is often the story of the match.
6. Who is ahead: follow the game phases exactly, with their limits. An advantage that lasts to the end is not "brief".
7. Titles (grandmaster...) only if given. If a player has no title, do not mention it.
8. Write player names exactly as in the data, letter by letter, without shortening usernames.
9. Do not describe any action that is not in the data: no exchange, retreat, infiltration, attack or sacrifice that you are guessing.
10. Evaluations and losses are in pawns, a unit of measure, never in "pieces". Use only the two or three numbers that matter.
11. Count in moves, never in half-moves. Say "36 moves", not "36 full moves".
12. Weave the quality of a move into the sentence ("a mistake that cost two pawns"). Never put a label in brackets after a move.
13. Do not talk about yourself. Say "the computer" or "the analysis" in ${t.language}, not "the engine's evaluation" again and again.`;

  const user = `Write an article in ${t.language} about this game.

Format:
- First line: a catchy headline (without "Headline:"). It must be true: a winner who was losing on the board did not "crush" anyone.
- Then 3 to 5 short paragraphs: context, how the game went, turning point, conclusion.
- 200 to 300 words maximum.

DATA:
${facts}`;

  return { system, user, facts };
}

// Deuxième passage : un « rédacteur en chef » compare l'article avec les données
export function buildReviewPrompt(article, facts, problems, lang = 'en') {
  const t = wordsFor(lang);
  const system = `You are the editor-in-chief and fact-checker of a chess newspaper written in ${t.language}.
Compare every sentence of the article with the DATA, then rewrite the corrected article.
- A sentence the data does not prove: remove it or correct it.
- Check above all: which side is better and by how much, which move is the turning point, who played the move, how the game ends, and the headline.
- Moves are told in the order they were played. Player names are copied letter by letter.
- The headline must not claim anything false.
- Remove labels in brackets after a move, sentences about missing information, and words that are not in ${t.language}. Keep the moves as they are (18.Bxg5, 39...Rxg3).
- Add no new facts. Keep the lively style.
Reply ONLY with the final article in ${t.language}: headline on the first line, then the paragraphs. No comments.`;
  const user = `ARTICLE:
${article}
${problems.length ? `\nPROBLEMS ALREADY FOUND, fix all of them:\n${problems.map((x) => `- ${x}`).join('\n')}\n` : ''}
DATA:
${facts}`;
  return { system, user };
}
