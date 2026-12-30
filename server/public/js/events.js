// Lien d'un tournoi Chess.com : .../events/2026-fide-world-blitz-championships-open/13/Carlsen_Magnus-Niemann_Hans_Moke
// Chess.com ne donne pas ces parties dans son API publique, mais Lichess retransmet les grands tournois.
// Le lien contient le tournoi, la ronde et les joueurs : on cherche donc la même partie sur Lichess.
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s) => plain(s).split(/[^a-z0-9]+/).filter(Boolean);

export function parseEventUrl(v) {
  const m = v.match(/chess\.com\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?events\/(?:info\/)?([^/?#\s]+)\/([^/?#\s]+)\/([^/?#\s]+)/);
  if (!m) return null;
  let players = m[3];
  try { players = decodeURIComponent(players); } catch { /* lien mal encodé : on garde le texte */ }
  const round = Number(/\d+/.exec(m[2])?.[0]);
  return words(players).length >= 2 && round ? { event: words(m[1]), round, players: words(players) } : null;
}

// La recherche de Lichess veut une suite de mots exacte (l'année est traitée à part).
// "world blitz championships" ne trouve pas "World Rapid & Blitz Championships" : on essaie donc
// le nom entier, puis des morceaux de plus en plus courts.
export function searchPhrases(event) {
  const year = event.find((w) => /^20\d\d$/.test(w));
  const names = event.filter((w) => w !== year);
  const out = [];
  for (let size = names.length; size >= Math.min(2, names.length); size--) {
    for (let i = 0; i + size <= names.length; i++) out.push([...names.slice(i, i + size), year].filter(Boolean).join(' '));
  }
  return out;
}

const SPEEDS = ['rapid', 'blitz', 'bullet', 'classical'];
// "World Rapid & Blitz 2026 | Blitz | Open" : la précision est après le premier "|"
function speeds(name) {
  const [first, ...rest] = name.split('|').map(words);
  const inRest = SPEEDS.filter((s) => rest.flat().includes(s));
  return inRest.length ? inRest : SPEEDS.filter((s) => first.includes(s));
}

// Note d'un tournoi Lichess par rapport au lien ; -1 = ce n'est sûrement pas lui
export function scoreTour(name, event) {
  const have = new Set(words(name));
  const year = event.find((w) => /^20\d\d$/.test(w));
  const otherYear = [...have].find((w) => /^20\d\d$/.test(w));
  if (year && otherYear && year !== otherYear) return -1;
  const women = (l) => [...l].some((w) => /^(women|womens|girls)$/.test(w));
  if (event.includes('open') && women(have)) return -1;
  if (women(event) && have.has('open') && !women(have)) return -1;
  const wanted = SPEEDS.filter((s) => event.includes(s));
  const got = speeds(name);
  if (wanted.length === 1 && got.length && !got.includes(wanted[0])) return -1;
  return event.filter((w) => have.has(w)).length;
}

// Retrouve la partie entre les deux joueurs du lien parmi toutes les parties d'une ronde
export function findGames(pgn, players) {
  const wanted = new Set(players);
  return pgn.split(/\n\s*\n(?=\[)/).filter((game) => {
    const names = ['White', 'Black'].map((k) => new RegExp(`\\[${k} "([^"]*)"\\]`).exec(game)?.[1]);
    if (!names[0] || !names[1]) return false;
    // "Niemann, Hans Moke" : le nom de famille est avant la virgule
    const [w, b] = names.map((n) => words(n.split(',')[0]).filter((x) => x.length > 1).filter((x) => wanted.has(x)));
    // Le lien commence par le premier joueur : ce mot doit être dans l'un des deux noms
    if (!names.some((n) => words(n).includes(players[0]))) return false;
    return w.length > 0 && b.length > 0 && (w.some((x) => !b.includes(x)) || b.some((x) => !w.includes(x)));
  });
}

const MAX_TOURS = 10;
// getJson et getText viennent de sources.js. Rend le PGN de la partie, ou null.
export async function findEventGame({ event, round, players }, { getJson, getText, onStatus }) {
  const seen = new Set();
  for (const q of searchPhrases(event).slice(0, 12)) {
    onStatus('Looking for this tournament on Lichess.');
    const page = await getJson(`api/broadcast/search?q=${encodeURIComponent(q)}`);
    const queue = (page.currentPageResults || []).map(({ tour }) => ({ id: tour.id, name: tour.name }));
    const next = () => queue
      .filter((t) => !seen.has(t.id))
      .map((t) => ({ ...t, score: scoreTour(t.name, event) }))
      .filter((t) => t.score >= Math.min(2, event.length))
      .sort((a, b) => b.score - a.score)[0];
    for (let t = next(); t && seen.size < MAX_TOURS; t = next()) {
      seen.add(t.id);
      const { rounds = [], group } = await getJson(`api/broadcast/${t.id}`);
      // Un grand tournoi est coupé en plusieurs : tableaux 1-30, tableaux 31+, femmes...
      for (const g of group?.tours || []) queue.push({ id: g.id, name: `${group.name} | ${g.name}` });
      const r = rounds.find((x) => Number(/\d+/.exec(x.name)?.[0]) === round);
      if (!r) continue;
      onStatus(`Looking for the game in ${t.name}, round ${round}.`);
      const games = findGames(await getText(`api/broadcast/round/${r.id}.pgn`), players);
      if (games.length === 1) return games[0];
      if (games.length > 1) throw new Error('These two players met several times in this round. Paste the PGN of the game you want (on Chess.com: Share, then PGN).');
    }
    if (seen.size >= MAX_TOURS) break;
  }
  return null;
}
