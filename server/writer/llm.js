// Appelle un LLM pour écrire l'article.
// Deux fournisseurs possibles (clé dans server/.env) :
//   GROQ_API_KEY=gsk_...        → GRATUIT (sans carte bancaire), modèle GPT-OSS 120B
//   ANTHROPIC_API_KEY=sk-ant-... → payant, modèle Claude
// Si les deux sont là, Groq est utilisé en premier.

// Erreur avec un délai si ça vaut la peine de réessayer (trop de demandes, panne courte)
function apiError(name, res, data) {
  const err = new Error(`API ${name} (${res.status}): ${data.error?.message || 'unknown error'}`);
  if (res.status === 429 || res.status >= 500) err.retryAfter = Math.ceil(Number(res.headers.get('retry-after'))) || 5;
  return err;
}

async function callGroq({ system, user }, key, { temperature = 0.7 } = {}) {
  const model = process.env.LLM_MODEL || 'openai/gpt-oss-120b'; // modèle conseillé par Groq
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 2000, // compté dans le quota par minute, même si le modèle en utilise moins
      temperature,
      ...(model.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw apiError('Groq', res, data);
  return { text: data.choices[0].message.content.trim(), model: data.model, usage: data.usage };
}

async function callAnthropic({ system, user }, key) {
  const model = process.env.LLM_MODEL || 'claude-haiku-5-5';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 1000, system, messages: [{ role: 'user', content: user }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw apiError('Anthropic', res, data);
  const text = data.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
  return { text, model: data.model, usage: data.usage };
}

export async function writeArticle(prompt, options) {
  if (process.env.GROQ_API_KEY) return callGroq(prompt, process.env.GROQ_API_KEY, options);
  if (process.env.ANTHROPIC_API_KEY) return callAnthropic(prompt, process.env.ANTHROPIC_API_KEY);
  throw new Error('Missing API key: add GROQ_API_KEY=... (free, console.groq.com) to server/.env and restart the server.');
}
