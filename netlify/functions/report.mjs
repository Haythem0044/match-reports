// Version en ligne de POST /report. La clé GROQ_API_KEY est dans les réglages Netlify, jamais dans le code.
import { report } from '../../server/writer/report.js';

export default async (req) => {
  const raw = await req.text();
  if (raw.length > 1_000_000) return Response.json({ error: 'Partie trop longue.' }, { status: 413 });
  let input;
  try { input = JSON.parse(raw); } catch { return Response.json({ error: 'JSON invalide.' }, { status: 400 }); }
  const { status, body } = await report(input);
  return Response.json(body, { status });
};

export const config = {
  path: '/report',
  method: 'POST',
  // 12 demandes par minute et par visiteur (= 6 articles) : protège le quota gratuit
  rateLimit: { windowLimit: 12, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
