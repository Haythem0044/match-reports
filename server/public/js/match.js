// Format unifié : le même pour tous les sports.
// Les adaptateurs (pgn.js) remplissent cet objet ; l'analyse et l'article ne lisent que lui.
export function createMatch({
  sport, source, sourceId, date = null,
  participants = [], result = null, meta = {}, events = [],
}) {
  if (!sport) throw new Error('missing sport');
  return { sport, source, sourceId, date, participants, result, meta, events };
}

// Type de partie d'après la cadence (mêmes seuils que Lichess)
// "60+0" -> bullet. Durée estimée = temps de base + 40 x incrément. "1/86400" = un jour par coup.
export function timeClass(timeControl) {
  if (/^1\/\d+$/.test(timeControl || '')) return 'correspondence';
  const m = /^(\d+)\+(\d+)$/.exec(timeControl || '');
  if (!m) return null;
  const total = Number(m[1]) + 40 * Number(m[2]);
  if (total < 30) return 'ultrabullet';
  if (total < 180) return 'bullet';
  if (total < 480) return 'blitz';
  if (total < 1500) return 'rapid';
  return 'classical';
}

// Comment la partie s'est finie : 'mate', 'time', 'resign' ou null (inconnu).
// Lichess écrit "Time forfeit" ou "Normal", Chess.com écrit "Hikaru won on time".
export function endingKind(match, lastEvaluation) {
  if (lastEvaluation?.mate === 0) return 'mate';
  const t = match.meta.termination || '';
  if (/time forfeit|(won|wins|lost|loses) on time$/i.test(t)) return 'time';
  if (/(by resignation|resigns|resigned)$/i.test(t)) return 'resign';
  if (match.source === 'lichess' && t === 'Normal') return 'resign';
  return null;
}

// Numéro de coup : "18." pour les Blancs, "39..." pour les Noirs
export const moveNumber = (e, dots = '...') => `${Math.ceil(e.ply / 2)}${e.side === 'white' ? '.' : dots}`;
