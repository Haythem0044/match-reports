// Format unifié : le même pour tous les sports.
// Les adaptateurs (lichess.js) remplissent cet objet ; l'analyse et l'article ne lisent que lui.
export function createMatch({
  sport, source, sourceId, date = null,
  participants = [], result = null, meta = {}, events = [],
}) {
  if (!sport) throw new Error('sport manquant');
  return { sport, source, sourceId, date, participants, result, meta, events };
}

// Type de partie d'après la cadence (mêmes seuils que Lichess)
// "60+0" -> bullet. Durée estimée = temps de base + 40 x incrément.
export function timeClass(timeControl) {
  const m = /^(\d+)\+(\d+)$/.exec(timeControl || '');
  if (!m) return null;
  const total = Number(m[1]) + 40 * Number(m[2]);
  if (total < 30) return 'ultrabullet';
  if (total < 180) return 'bullet';
  if (total < 480) return 'blitz';
  if (total < 1500) return 'rapide';
  return 'classique';
}
