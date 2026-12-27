// Appelle un LLM pour écrire l'article.
// Deux fournisseurs possibles (clé dans server/.env) :
//   GROQ_API_KEY=gsk_...        → GRATUIT (sans carte bancaire), modèle GPT-OSS 120B
//   ANTHROPIC_API_KEY=sk-ant-... → payant, modèle Claude
// Si les deux sont là, Groq est utilisé en premier.

async function callGroq({ system, user }, key) {
  const model = process.env.LLM_MODEL || 'openai/gpt-oss-120b'; // modèle conseillé par Groq
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 3000, // les modèles qui "réfléchissent" utilisent aussi des tokens
      temperature: 0.7,
      ...(model.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`API Groq (${res.status}) : ${data.error?.message || 'erreur inconnue'}`);
  return { text: data.choices[0].message.content.trim(), model: data.model, usage: data.usage };
}

async function callAnthropic({ system, user }, key) {
  const model = process.env.LLM_MODEL || 'claude-haiku-5-5';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 1000, system, messages: [{ role: 'user', content: user }] }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`API Anthropic (${res.status}) : ${data.error?.message || 'erreur inconnue'}`);
  const text = data.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
  return { text, model: data.model, usage: data.usage };
}

export async function writeArticle(prompt) {
  if (process.env.GROQ_API_KEY) return callGroq(prompt, process.env.GROQ_API_KEY);
  if (process.env.ANTHROPIC_API_KEY) return callAnthropic(prompt, process.env.ANTHROPIC_API_KEY);
  throw new Error('Clé API manquante : ajoute GROQ_API_KEY=... (gratuit, console.groq.com) dans server/.env puis relance le serveur.');
}
