// Format unifié : le même pour tous les sports.
// Les adapters remplissent cet objet ; analysis/ et writer/ ne lisent que lui.
export function createMatch({
  sport, source, sourceId, date = null,
  participants = [], result = null, meta = {}, events = [],
}) {
  if (!sport) throw new Error('sport manquant');
  return { sport, source, sourceId, date, participants, result, meta, events };
}
