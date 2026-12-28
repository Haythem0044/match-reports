// L'article en 2 étapes, utilisé par index.js (local) et par la fonction Netlify (en ligne).
// Deux demandes courtes au lieu d'une longue : on ne dépasse pas la limite de temps de l'hébergeur.
//   { step: 'write' }           -> premier jet
//   { step: 'review', draft }   -> article relu et corrigé
import { buildPrompt, buildReviewPrompt } from './prompt.js';
import { writeArticle } from './llm.js';
import { verifyArticle } from './verify.js';

const bad = (error) => ({ status: 400, body: { error } });

export async function report({ match, analysis, lang = 'fr', step = 'write', draft } = {}) {
  // L'adresse est publique : on refuse ce qui ne ressemble pas à une partie
  const evals = analysis?.evaluations;
  if (match?.participants?.length !== 2 || !Array.isArray(match.events) || !Array.isArray(evals)) return bad('Il faut une partie analysée.');
  if (match.events.length > 700 || evals.length !== match.events.length + 1) return bad('Partie trop longue ou incomplète.');
  if (step === 'review' && (typeof draft !== 'string' || draft.length > 6000)) return bad('Il faut le premier jet de l\'article.');

  try {
    const prompt = buildPrompt(match, analysis, lang);
    const out = step === 'review'
      ? await writeArticle(buildReviewPrompt(draft, prompt.facts, verifyArticle(draft, match, analysis).warnings, lang))
      : await writeArticle(prompt);
    if (!out.text) throw new Error('le modèle a renvoyé un texte vide');
    return { status: 200, body: { text: out.text, model: out.model, check: verifyArticle(out.text, match, analysis) } };
  } catch (err) {
    return { status: 502, body: { error: err.message } };
  }
}
