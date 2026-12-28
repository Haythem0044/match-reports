// Vérifie l'article avec la data (comme WSC Sport) :
// 1. chaque coup cité existe dans la partie
// 2. le type de partie (bullet, blitz...) est le bon
// 3. pas de titre inventé (grand maître...)
// Limite : ça n'attrape pas toutes les erreurs de sens. Relire reste utile.
import { timeClass } from './prompt.js';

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

export function verifyArticle(text, match) {
  const played = new Set(match.events.map((e) => e.san.replace(/[+#]/g, '')));
  const cited = [...new Set([...text.matchAll(SAN)].map((m) => m[1]))];
  const unknown = cited.filter((c) => !played.has(c.replace(/[+#]/g, '')));

  const warnings = [];
  if (unknown.length) warnings.push(`coup(s) introuvable(s) dans la partie : ${unknown.join(', ')}`);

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
