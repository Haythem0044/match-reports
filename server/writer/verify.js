// Vérifie l'article avec la data (comme WSC Sport) :
// 1. chaque coup cité existe dans la partie
// 2. le type de partie (bullet, blitz...) est le bon
// 3. pas de titre inventé (grand maître...)
// 4. le numéro donné avec un coup est le bon, et une perte est comptée en pions
// Limite : ça n'attrape pas toutes les erreurs de sens. Relire reste utile.
import { timeClass } from '../public/js/match.js';

const SAN = /\b(O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)(?![\w])/g;

const TIME_WORDS = {
  ultrabullet: /\bultra-?bullet\b/i,
  bullet: /(?<!ultra-?)\bbullet\b/i,
  blitz: /\bblitz\b/i,
};

const TITLES = {
  GM: /grand[\s-]ma[iî]tre|gran maestro|grandmaster/i,
  IM: /ma[iî]tre international|maestro internacional|international master/i,
};

const NUMBERED = /\b(\d{1,3})\s?(\.\.\.|…|\.)\s?(O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)(?!\w)/g;
const bare = (san) => san.replace(/[+#]/g, '');

export function verifyArticle(text, match, analysis) {
  const played = new Set(match.events.map((e) => e.san.replace(/[+#]/g, '')));
  const cited = [...new Set([...text.matchAll(SAN)].map((m) => m[1]))];
  // Un coup conseillé par Stockfish (« Ke7 était meilleur ») a le droit d'être cité
  const advised = new Set((analysis?.evaluations || []).filter((e) => e.bestSan).map((e) => bare(e.bestSan)));
  const unknown = cited.filter((c) => !played.has(bare(c)) && !advised.has(bare(c)));

  const warnings = [];
  if (unknown.length) warnings.push(`coup(s) introuvable(s) dans la partie : ${unknown.join(', ')}`);

  for (const [whole, num, dots, san] of text.matchAll(NUMBERED)) {
    if (!played.has(san)) continue; // déjà signalé, ou coup conseillé
    const ev = match.events[num * 2 - (dots === '.' ? 2 : 1)];
    if (!ev || bare(ev.san) !== san) warnings.push(`mauvais numéro : ${whole.trim()}`);
  }

  if (/(co[uû]te|perd|perte|cuesta|pierde|pérdida|costs?|los(?:es|ing|s))[^.!?]{0,40}\b(pièces?|piezas?|pieces?)\b/i.test(text)) {
    warnings.push('une perte est donnée en « pièces » : l\'évaluation est en pions');
  }

  if (/moiti[ée]s? de (partie|coup)|demi-coup|moiti[ée]-coup/i.test(text)) {
    warnings.push('« moitié » ou « demi-coup » : il faut compter en coups');
  }

  const real = timeClass(match.meta?.timeControl);
  if (real) {
    for (const [name, re] of Object.entries(TIME_WORDS)) {
      if (name !== real && re.test(text)) warnings.push(`l'article dit « ${name} » mais c'est une partie ${real}`);
    }
  }

  const titles = match.participants.map((p) => p.title);
  for (const [title, re] of Object.entries(TITLES)) {
    if (re.test(text) && !titles.includes(title)) warnings.push(`titre ${title} inventé : aucun joueur ne l'a`);
  }
  return { cited, unknown, warnings, ok: warnings.length === 0 };
}
