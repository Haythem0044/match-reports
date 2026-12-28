// Adaptateur Lichess : télécharge une partie et la met au format unifié.
import { Chess } from './chess.js';
import { createMatch, timeClass } from './match.js';

async function fetchPgn(id) {
  const path = `game/export/${id}?evals=false&clocks=false`;
  const opts = { headers: { Accept: 'application/x-chess-pgn' } };
  let res;
  try {
    res = await fetch(`https://lichess.org/${path}`, opts);
  } catch {
    res = await fetch(`/lichess/${path}`, opts); // accès direct bloqué : on passe par notre serveur
  }
  if (res.status === 404) throw new Error('Partie introuvable sur Lichess. Vérifie le lien.');
  if (res.status === 429) throw new Error('Lichess reçoit trop de demandes. Réessaie dans une minute.');
  if (!res.ok) throw new Error(`Lichess a répondu ${res.status}. Réessaie plus tard.`);
  return res.text();
}

// En-têtes PGN : [White "Magnus"] -> { White: "Magnus" }
function parseHeaders(pgn) {
  return Object.fromEntries([...pgn.matchAll(/^\[(\w+)\s+"(.*)"\]\s*$/gm)].map((m) => [m[1], m[2]]));
}

export function toMatch(pgn, id) {
  const h = parseHeaders(pgn);
  if (h.Variant && h.Variant !== 'Standard') {
    throw new Error(`C'est une partie ${h.Variant}. Seuls les échecs classiques sont analysés.`);
  }
  if (h.Result === '*') throw new Error('Cette partie n\'est pas terminée. Reviens quand elle sera finie.');

  const chess = new Chess();
  chess.loadPgn(pgn);
  const events = chess.history({ verbose: true }).map((m, i) => ({
    index: i + 1,
    side: m.color === 'w' ? 'white' : 'black',
    type: m.captured ? 'capture' : 'move',
    san: m.san,
    from: m.from,
    to: m.to,
  }));
  if (!events.length) throw new Error('Cette partie ne contient aucun coup.');

  const player = (side, name) => ({
    side, name: h[name] || 'Anonyme', title: h[`${name}Title`] || null, rating: Number(h[`${name}Elo`]) || null,
  });
  return createMatch({
    sport: 'chess', source: 'lichess', sourceId: id, date: h.UTCDate || h.Date || null,
    participants: [player('white', 'White'), player('black', 'Black')],
    result: h.Result || null,
    meta: { opening: h.Opening || null, timeControl: h.TimeControl || null, timeClass: timeClass(h.TimeControl), termination: h.Termination || null },
    events,
  });
}

export const loadLichess = async (id) => toMatch(await fetchPgn(id), id);
