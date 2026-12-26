import { Chess } from 'chess.js';

// Télécharge une partie Lichess au format PGN.
// Accepte l'id de 8 caractères ou celui de 12 (lien vu côté joueur).
export async function fetchLichessGame(gameId) {
  const id = gameId.slice(0, 8);
  const url = `https://lichess.org/game/export/${id}?evals=true&clocks=false`;
  const res = await fetch(url, { headers: { Accept: 'application/x-chess-pgn' } });
  if (!res.ok) throw new Error(`Lichess a répondu ${res.status}`);
  return res.text();
}

// Lit les en-têtes PGN : [White "Magnus"] -> { White: "Magnus" }
export function parseHeaders(pgn) {
  const headers = {};
  for (const m of pgn.matchAll(/^\[(\w+)\s+"(.*)"\]\s*$/gm)) headers[m[1]] = m[2];
  return headers;
}

// Transforme les coups en "events" du format unifié.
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
