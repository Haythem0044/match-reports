export function createMatch({
  sport, source, sourceId, date = null,
  participants = [], result = null, meta = {}, events = [],
}) {
  if (!sport) throw new Error('missing sport');
  return { sport, source, sourceId, date, participants, result, meta, events };
}
