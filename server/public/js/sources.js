// D'où vient la partie ? Lien Lichess, lien Chess.com, ou PGN collé (tous les autres sites).
import { findEventGame, parseEventUrl } from './events.js';
import { looksLikePgn, pgnToMatch } from './pgn.js';

export function detect(value) {
  const v = value.trim();
  if (looksLikePgn(v)) return { kind: 'pgn', pgn: v };
  // Étude ou tournoi Lichess : .../study/<étude>/<chapitre>, .../broadcast/<nom>/<ronde>/<id>/<partie>
  const study = v.match(/lichess\.org\/(?:study|broadcast)\/(?:[^?#\s]*\/)?([A-Za-z0-9]{8})\/([A-Za-z0-9]{8})(?![A-Za-z0-9])/);
  if (study) return { kind: 'lichess', id: `${study[1]}/${study[2]}`, path: `api/study/${study[1]}/${study[2]}.pgn` };
  if (/lichess\.org\/(study|broadcast)/.test(v)) return { kind: 'pick' };
  const li = v.match(/lichess\.org\/(?:game\/(?:export\/)?|embed\/(?:game\/)?)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?=$|[/?#\s])/)
    || v.match(/^([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?$/);
  if (li) return { kind: 'lichess', id: li[1], path: `game/export/${li[1]}?evals=false&clocks=false` };
  const event = parseEventUrl(v);
  if (event) return { kind: 'event', id: v.replace(/^https?:\/\/(www\.)?/, ''), ...event };
  if (/chess\.com\/(?:\S*\/)?events(\/|$)/.test(v)) return { kind: 'pick' };
  const cc = v.match(/chess\.com\/\S*?(\d{6,})/);
  if (cc) return { kind: 'chesscom', id: cc[1] };
  return null;
}

// Accès direct, puis par notre serveur si le navigateur est bloqué (CORS)
async function get(direct, proxy, opts) {
  try { return await fetch(direct, opts); } catch { return fetch(proxy, opts); }
}

async function lichess(path, accept = 'application/x-chess-pgn') {
  const res = await get(`https://lichess.org/${path}`, `/lichess/${path}`, { headers: { Accept: accept } });
  if (res.status === 404) throw new Error('Game not found on Lichess. Check the link.');
  if (res.status === 401 || res.status === 403) throw new Error('This Lichess page is private. Open a public game.');
  if (res.status === 429) throw new Error('Lichess is getting too many requests. Try again in a minute.');
  if (!res.ok) throw new Error(`Lichess answered ${res.status}. Try again later.`);
  return res;
}

const fromLichess = async ({ id, path }) => pgnToMatch(await (await lichess(path)).text(), { source: 'lichess', sourceId: id });

// Partie d'un tournoi Chess.com : on la retrouve dans les retransmissions de Lichess
async function fromEvent(src, onStatus) {
  const pgn = await findEventGame(src, {
    getJson: async (path) => (await lichess(path, 'application/json')).json(),
    getText: async (path) => (await lichess(path)).text(),
    onStatus,
  });
  if (!pgn) throw new Error('Chess.com does not share tournament games, and this one is not on Lichess. On the Chess.com page, click Share, copy the PGN and paste it here.');
  return pgnToMatch(pgn, { source: 'lichess', sourceId: src.id });
}

// L'API publique de Chess.com range les parties par joueur et par mois, pas par numéro :
// il faut donc un nom de joueur, puis on cherche le numéro du lien, du mois le plus récent au plus ancien.
const MAX_MONTHS = 36;
async function chesscom(path) {
  const res = await get(`https://api.chess.com/pub/${path}`, `/chesscom/${path}`);
  if (res.status === 404) throw new Error('No Chess.com player with that name. Check the spelling.');
  if (res.status === 429) throw new Error('Chess.com is getting too many requests. Try again in a minute.');
  if (!res.ok) throw new Error(`Chess.com answered ${res.status}. Try again later, or paste the PGN.`);
  return res.json();
}

async function fromChesscom({ id, player }, onStatus) {
  const user = encodeURIComponent(player.trim().toLowerCase());
  const { archives = [] } = await chesscom(`player/${user}/games/archives`);
  const months = archives.map((u) => /(\d{4})\/(\d{2})$/.exec(u)).filter(Boolean).reverse().slice(0, MAX_MONTHS);
  for (const [, year, month] of months) {
    onStatus(`Looking for the game in ${player.trim()}'s games from ${month}/${year}.`);
    const { games = [] } = await chesscom(`player/${user}/games/${year}/${month}`);
    const game = games.find((g) => g.url?.split('/').pop() === id);
    if (!game) continue;
    if (!game.pgn) throw new Error('Chess.com does not share the moves of this game.');
    if (!['chess', 'chess960'].includes(game.rules)) throw new Error(`${game.rules} has different rules, and Stockfish only plays standard chess and Chess960. Try another game.`);
    return pgnToMatch(game.pgn, { source: 'chess.com', sourceId: id });
  }
  throw new Error(`Game not found among ${player.trim()}'s finished games. Check the name, or paste the PGN (on Chess.com: Share, then PGN).`);
}

export async function loadGame(src, onStatus = () => {}) {
  if (src.kind === 'pgn') return pgnToMatch(src.pgn);
  onStatus('Downloading the game.');
  if (src.kind === 'event') return fromEvent(src, onStatus);
  return src.kind === 'lichess' ? fromLichess(src) : fromChesscom(src, onStatus);
}
