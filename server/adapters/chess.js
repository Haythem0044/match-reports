import { Chess } from 'chess.js';

export async function fetchLichessGame(gameId) {
  const id = gameId.slice(0, 8);
  const url = `https://lichess.org/game/export/${id}?evals=true&clocks=false`;
  const res = await fetch(url, { headers: { Accept: 'application/x-chess-pgn' } });
  if (!res.ok) throw new Error(`Lichess answered ${res.status}`);
  return res.text();
}

export function parseHeaders(pgn) {
  const headers = {};
  for (const m of pgn.matchAll(/^\[(\w+)\s+"(.*)"\]\s*$/gm)) headers[m[1]] = m[2];
  return headers;
}

export function toEvents(pgn) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  return chess.history({ verbose: true }).map((m, i) => ({
    index: i + 1,
    moveNumber: Math.floor(i / 2) + 1,
    side: m.color === 'w' ? 'white' : 'black',
    type: m.captured ? 'capture' : 'move',
    san: m.san,
    from: m.from,
    to: m.to,
  }));
}
