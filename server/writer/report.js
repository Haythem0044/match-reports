// L'article en 2 étapes, utilisé par index.js (local) et par la fonction Netlify (en ligne).
// Deux demandes courtes au lieu d'une longue : on ne dépasse pas la limite de temps de l'hébergeur.
//   { step: 'write' }           -> premier jet
//   { step: 'review', draft }   -> article relu et corrigé
import { buildPrompt, buildReviewPrompt } from './prompt.js';
import { writeArticle } from './llm.js';
import { verifyArticle } from './verify.js';

const bad = (error) => ({ status: 400, body: { error } });

export async function report({ match, analysis, lang = 'en', step = 'write', draft } = {}) {
  // L'adresse est publique : on refuse ce qui ne ressemble pas à une partie
  const evals = analysis?.evaluations;
  if (match?.participants?.length !== 2 || !Array.isArray(match.events) || !Array.isArray(evals)) return bad('An analyzed game is required.');
  if (match.events.length > 700 || evals.length !== match.events.length + 1) return bad('Game too long or incomplete.');
  if (step === 'review' && (typeof draft !== 'string' || draft.length > 6000)) return bad('The first draft is required.');

  try {
    const prompt = buildPrompt(match, analysis, lang);
    let out;
    if (step === 'review') {
      const { warnings, hints } = verifyArticle(draft, match, analysis, lang);
      out = await writeArticle(buildReviewPrompt(draft, prompt.facts, [...warnings, ...hints], lang), { temperature: 0.3 });
    } else out = await writeArticle(prompt);
    if (!out.text) throw new Error('the model returned an empty text');
    return { status: 200, body: { text: out.text, model: out.model, check: verifyArticle(out.text, match, analysis, lang) } };
  } catch (err) {
    console.error(`report ${step} ${lang}:`, err.message); // visible dans les journaux Netlify
    // Quota par minute dépassé ou panne courte : la page peut réessayer après ce délai
    if (err.retryAfter) return { status: 503, body: { error: err.message, retryAfter: err.retryAfter } };
    return { status: 502, body: { error: err.message } };
  }
}
