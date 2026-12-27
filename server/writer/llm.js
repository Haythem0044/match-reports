// Appelle l'API Anthropic (Claude) pour écrire l'article.
// La clé est lue dans server/.env  →  ANTHROPIC_API_KEY=sk-ant-...

const MODEL = process.env.LLM_MODEL || 'claude-haiku-5-5'; // modèle rapide et pas cher

export async function writeArticle({ system, user }) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    throw new Error('Clé API manquante : ajoute ANTHROPIC_API_KEY=... dans server/.env puis relance le serveur.');
  }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1000,
      system,
      messages: [{ role: 'user', content: user }],
    }),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(`API Anthropic (${res.status}) : ${data.error?.message || 'erreur inconnue'}`);

  const text = data.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
  return { text, model: data.model, usage: data.usage };
}
