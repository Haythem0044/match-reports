// PGN -> format unifié. Le PGN est le format texte commun à tous les sites d'échecs,
// donc ce fichier suffit pour lire une partie de n'importe où.
import { createPosition } from './position.js';
import { createMatch, timeClass } from './match.js';

const TAG = /\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]/g;
const RESULTS = ['1-0', '0-1', '1/2-1/2'];
const STANDARD = ['', 'standard', 'chess', 'normal', 'from position', 'from-position'];

export const looksLikePgn = (text) => /\[\s*\w+\s+"/.test(text) || /(^|\s)1\s*\.\s*(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8]|O-O)/.test(text);

// Une page collée dans un champ d'une ligne perd ses retours à la ligne : on les remplace avant.
// Un commentaire ";" s'arrête à la fin de la ligne, donc il faut l'enlever en même temps.
export const flattenPgn = (text) => text
  .replace(/^\uFEFF/, '')
  .split(/\r?\n/)
  .map((line) => (/^\s*\[/.test(line) || line.includes('{') || line.includes('}') ? line : line.replace(/;.*$/, '')))
  .filter((line) => !line.startsWith('%'))
  .join(' ')
  .trim();

// Sépare les en-têtes et les coups de la PREMIÈRE partie du texte
function split(text) {
  const headers = {};
  let end = 0;
  for (const m of text.matchAll(TAG)) {
    if (text.slice(end, m.index).trim()) break; // des coups : la suite est une autre partie
    headers[m[1]] ??= m[2].replace(/\\(.)/g, '$1').trim();
    end = m.index + m[0].length;
  }
  return { headers, moves: text.slice(end) };
}

// "1. e4 {commentaire} (1. d4) e5 $1 2. Nf3" -> ["e4", "e5", "Nf3"]
function readMoves(text) {
  const clean = text.replace(/\{[^}]*\}/g, ' ');
  let depth = 0, main = '';
  for (const ch of clean) {              // enlève les variantes entre parenthèses
    if (ch === '(') depth++;
    else if (ch === ')') { depth = Math.max(0, depth - 1); main += ' '; }
    else if (!depth) main += ch;
  }
  const moves = [];
  let result = null;
  for (const raw of main.replace(/½/g, '1/2').replace(/\$\d+/g, ' ').split(/\s+/)) {
    if (RESULTS.includes(raw) || raw === '*') { result = raw; break; }
    if (raw.startsWith('[')) break;      // début de la partie suivante
    const san = raw.replace(/^\d+\s*(?:\.+|…)/, '').replace(/^(?:\.+|…)/, '').replace(/[!?]+$/, '').replace(/0-0-0/, 'O-O-O').replace(/0-0/, 'O-O');
    if (san && !/^\d+$/.test(san) && !/^(?:e\.?p\.?|[+\-=∓±⩲⩱∞]+)$/.test(san)) moves.push(san);
  }
  return { moves, result };
}

const known = (v) => (v && !/^[?\-.\s]*$/.test(v) ? v : null);

// "Carlsen, Magnus" -> "Magnus Carlsen"
function playerName(v) {
  const name = (known(v) || 'Anonymous').slice(0, 60);
  const m = /^([^,]+),\s*([^,]+)$/.exec(name);
  return m ? `${m[2]} ${m[1]}` : name;
}

// Chess.com donne l'ouverture dans une adresse : ".../openings/Italian-Game-3...Bc5" -> "Italian Game"
function openingName(h) {
  if (known(h.Opening)) return [h.Opening, known(h.Variation)].filter(Boolean).join(', ').slice(0, 120);
  const slug = /\/openings\/([^/?#]+)/.exec(h.ECOUrl || '')?.[1];
  if (slug) return slug.replace(/-(?:with-)?\d+\..*$/, '').replace(/-/g, ' ').slice(0, 120) || null;
  return known(h.ECO);
}

// Cadence en secondes : "600" -> "600+0", "3 min + 2 sec / move" -> "180+2", "3+2" (en minutes) -> "180+2"
function readTimeControl(v) {
  if (!v) return null;
  if (/^\d+$/.test(v)) return `${v}+0`;
  const m = /^(\d+)\s*(?:min\w*|')\s*(?:\+\s*(\d+)\s*(?:sec\w*|s|'')?)?/i.exec(v);
  if (m) return `${m[1] * 60}+${m[2] || 0}`;
  const short = /^(\d+)\+(\d+)$/.exec(v);
  return short && short[1] > 0 && short[1] < 15 ? `${short[1] * 60}+${short[2]}` : v;
}

export function pgnToMatch(pgn, { source = 'pgn', sourceId = null } = {}) {
  const { headers: h, moves } = split(flattenPgn(pgn));
  const read = readMoves(moves);

  const name = (h.Variant || '').trim();
  const variant = /960|fischer/i.test(name) ? 'Chess960' : null;
  if (!variant && !STANDARD.includes(name.toLowerCase())) {
    throw new Error(`${name} has different rules, and Stockfish only plays standard chess and Chess960. Try another game.`);
  }
  const fen = known(h.FEN);
  if (source === 'lichess' && h.Result === '*') throw new Error('This game is still being played. Come back when it is finished.');
  if (!read.moves.length) throw new Error('This game has no moves.');

  let pos;
  try { pos = createPosition({ fen, variant }); }
  catch (err) { throw new Error(/Chess960/.test(err.message) ? err.message : 'The starting position (FEN) of this game is not valid.'); }

  // Numéro du premier demi-coup : 1 d'habitude, autre chose si la partie part d'une position
  const start = pos.fen().split(' ');
  const firstPly = (Number(start[5]) - 1) * 2 + (start[1] === 'w' ? 1 : 2);
  const startFen = pos.fen();

  const events = read.moves.map((san, i) => {
    const ply = firstPly + i;
    let m;
    try { m = pos.move(san); }
    catch {
      throw new Error(`Cannot read move ${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'}${san.slice(0, 12)}. Check that the PGN is complete and uses English piece letters (K, Q, R, B, N).`);
    }
    return {
      index: i + 1, ply, side: m.color === 'w' ? 'white' : 'black', type: m.captured ? 'capture' : 'move',
      san: m.san, from: m.from, to: m.to, uci: m.uci || m.from + m.to,
    };
  });

  // Résultat : l'en-tête, sinon la fin du texte, sinon la position finale
  let result = [h.Result, read.result].find((r) => RESULTS.includes(r)) || null;
  if (!result && pos.isCheckmate()) result = pos.turn() === 'w' ? '0-1' : '1-0';
  if (!result && pos.isStalemate()) result = '1/2-1/2';

  const tc = readTimeControl(known(h.TimeControl));
  const event = known(h.Event);
  const player = (side, key) => ({
    side, name: playerName(h[key]), title: known(h[`${key}Title`])?.slice(0, 5) || null, rating: Number(h[`${key}Elo`]) || null,
  });
  return createMatch({
    sport: 'chess', source, sourceId, date: known(h.UTCDate) || known(h.Date),
    participants: [player('white', 'White'), player('black', 'Black')],
    result,
    meta: {
      // "Rated Bullet game", "Live Chess" : pas un vrai tournoi
      event: event && !/\b(rated|casual|live chess|let's play)\b/i.test(event) ? event.slice(0, 100) : null,
      variant, startFen: fen || variant ? startFen : null,
      opening: variant || fen ? null : openingName(h),
      timeControl: tc, timeClass: timeClass(tc), termination: known(h.Termination)?.slice(0, 120) || null,
    },
    events,
  });
}
