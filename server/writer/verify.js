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

// Mots anglais qui ne doivent pas rester dans un article français ou espagnol
const ENGLISH = /\b(pawns?|white|black|mistakes?|blunders?|inaccurac(?:y|ies)|moves?|the|opening)\b/gi;
// « Écrase », « crushes »... : faux si le gagnant n'était pas mieux sur l'échiquier
const CRUSH = /\b(crush\w*|demolish\w*|destroy\w*|annihilat\w*|dominat\w*|écras\w*|domin[eé]\w*|humili\w*|aplast\w*|arras\w*)/i;
const LABEL = /\((?:all |both |tous |toutes )?(?:brilliant|great|best|excellent|good|inaccuracy|mistake|blunder|erreur|gaffe|imprécision|error|imprecisión|génial|brillant)s?\)/i;

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function verifyArticle(text, match, analysis, lang = 'en') {
  const played = new Set(match.events.map((e) => e.san.replace(/[+#]/g, '')));
  const cited = [...new Set([...text.matchAll(SAN)].map((m) => m[1]))];
  // Un coup conseillé par Stockfish (« Ke7 était meilleur ») a le droit d'être cité
  const advised = new Set((analysis?.evaluations || []).filter((e) => e.bestSan).map((e) => bare(e.bestSan)));
  const unknown = cited.filter((c) => !played.has(bare(c)) && !advised.has(bare(c)));

  const warnings = [];
  if (unknown.length) warnings.push(`move(s) not found in the game: ${unknown.join(', ')}`);

  for (const [whole, num, dots, san] of text.matchAll(NUMBERED)) {
    if (!played.has(san)) continue; // déjà signalé, ou coup conseillé
    const ev = match.events[num * 2 - (dots === '.' ? 1 : 0) - match.events[0].ply];
    if (!ev || bare(ev.san) !== san) warnings.push(`wrong move number: ${whole.trim()}`);
  }

  if (/(co[uû]te|perd|perte|cuesta|pierde|pérdida|costs?|los(?:es|ing|s))[^.!?]{0,40}\b(pièces?|piezas?|pieces?)\b/i.test(text)) {
    warnings.push('a loss is given in "pieces": evaluations are in pawns');
  }

  if (/moiti[ée]s? de (partie|coup)|demi-coup|moiti[ée]-coup|\d+\s*(?:ᵉ|e|è|ème|º|ª)?\s*(?:moiti[ée]|mitad)|half[\s-]moves?|\bply\b|\bplies\b|medi[ao]s? (jugada|movimiento)/i.test(text)) {
    warnings.push('"half" or "half-move": count in full moves');
  }

  if (/\d+\s*(?:ᵉ|e|è|ème|ª|th|st|nd|rd)?\s*(?:manche|asalto)\b/i.test(text)) warnings.push('a move is called "manche" or "asalto": say "coup" or "jugada"');

  const real = timeClass(match.meta?.timeControl);
  if (real) {
    for (const [name, re] of Object.entries(TIME_WORDS)) {
      if (name !== real && re.test(text)) warnings.push(`the article says "${name}" but this is a ${real} game`);
    }
  }

  const titles = match.participants.map((p) => p.title);
  for (const [title, re] of Object.entries(TITLES)) {
    if (re.test(text) && !titles.some((x) => x?.endsWith(title))) warnings.push(`invented ${title} title: neither player has it`);
  }

  // Pseudos : "BarryAllen_Khontkar" doit être copié en entier (un vrai nom peut être réduit au nom de famille)
  let rest = text;
  for (const { name } of match.participants) rest = rest.replace(new RegExp(escape(name), 'gi'), ' ');
  for (const { name } of match.participants) {
    if (/\s/.test(name)) {
      if (!name.split(/\s+/).some((x) => x.length > 2 && text.toLowerCase().includes(x.toLowerCase()))) warnings.push(`player not named: ${name}`);
      continue;
    }
    // "Budanov" pour "Budanov_Aleksandr" est clair ; "BarryAllen Khan" pour "BarryAllen_Khontkar" est faux
    const pieces = name.split(/[^A-Za-zÀ-ÿ]+/).filter((x) => x.length >= 5);
    const wrong = pieces.some((x) => [...rest.matchAll(new RegExp(`(?<![\\wÀ-ÿ])${escape(x)}([\\wÀ-ÿ]*)( [A-ZÀ-Þ][\\wÀ-ÿ]*)?`, 'gi'))]
      .some((m) => m[1] || (m[2] && /^ [A-ZÀ-Þ]/.test(m[2]))));
    if (wrong) warnings.push(`player name not copied exactly: ${name}`);
    else if (![name, ...pieces].some((x) => text.toLowerCase().includes(x.toLowerCase()))) warnings.push(`player not named: ${name}`);
  }

  if (lang !== 'en') {
    // Les noms du tournoi et de l'ouverture peuvent rester en anglais
    let own = rest;
    for (const x of [match.meta?.event, match.meta?.opening]) if (x) own = own.replace(new RegExp(escape(x), 'gi'), ' ');
    const left = [...new Set([...own.matchAll(ENGLISH)].map((m) => m[0].toLowerCase()))];
    if (left.length) warnings.push(`English words left in the article: ${left.join(', ')}`);
  }

  const headline = text.trim().split('\n')[0];
  const sign = { '1-0': 1, '0-1': -1 }[match.result];
  const last = analysis?.evaluations?.at(-1);
  if (sign && last && CRUSH.test(headline) && sign * last.cp < 100) warnings.push('the headline says the winner dominated, but the winner was not better at the end');

  // Conseils pour la relecture seulement : ce n'est pas toujours une faute, donc le lecteur ne les voit pas
  const hints = [];
  if (LABEL.test(text)) hints.push('a label in brackets after a move: write it as a sentence');
  if (/\bfull moves\b/i.test(text)) hints.push('"full moves": say "moves"');
  if (/not (?:being )?(?:recorded|known|specified)|unknown|inconnue?s?\b|desconocid/i.test(text)) hints.push('a sentence about missing information: remove it');
  for (const para of text.split('\n')) {
    const plies = [...para.matchAll(NUMBERED)].map((m) => ({ at: m[1] * 2 - (m[2] === '.' ? 1 : 0), text: m[0].trim() }));
    const i = plies.findIndex((p, k) => k && p.at < plies[k - 1].at);
    if (i > 0) hints.push(`wrong order: ${plies[i - 1].text} is told before ${plies[i].text}`);
  }
  return { cited, unknown, warnings, hints, ok: warnings.length === 0 };
}
