// Construit le prompt pour le LLM à partir du match + de l'analyse.
// Règle d'or : le LLM n'écrit QUE ce qui est dans la data (pas d'invention).

const LANGS = {
  fr: 'français',
  es: 'espagnol',
  en: 'anglais',
};

const pawns = (cp) => (cp > 0 ? '+' : '') + (Math.max(-1000, Math.min(1000, cp)) / 100).toFixed(1);
const moveNo = (m) => `${Math.ceil(m.index / 2)}${m.side === 'white' ? '.' : '...'}`;

// Type de partie d'après la cadence (mêmes seuils que Lichess)
// "60+0" -> bullet. Durée estimée = temps de base + 40 x incrément.
export function timeClass(timeControl) {
  const m = /^(\d+)\+(\d+)$/.exec(timeControl || '');
  if (!m) return null;
  const total = Number(m[1]) + 40 * Number(m[2]);
  if (total < 30) return 'ultrabullet';
  if (total < 180) return 'bullet';
  if (total < 480) return 'blitz';
  if (total < 1500) return 'rapide';
  return 'classique';
}

// Découpe la partie en phases : qui est mieux, et de quel coup à quel coup.
// Le LLM n'a donc plus à deviner qui mène.
export function gamePhases(evals) {
  const camp = (cp) => (cp >= 100 ? 1 : cp <= -100 ? -1 : 0);
  const phases = [];
  for (const e of evals.slice(1)) {
    const last = phases[phases.length - 1];
    if (last && last.camp === camp(e.cp)) last.items.push(e);
    else phases.push({ camp: camp(e.cp), items: [e] });
  }
  // Les phases très courtes (moins de 4 demi-coups) rejoignent la précédente
  const merged = [];
  for (const p of phases) {
    const last = merged[merged.length - 1];
    const isFinal = p === phases[phases.length - 1]; // la fin de partie compte toujours
    if (last && ((p.items.length < 4 && !isFinal) || last.camp === p.camp)) last.items.push(...p.items);
    else merged.push({ camp: p.camp, items: [...p.items] });
  }
  return merged.map((p) => {
    const cps = p.items.map((e) => e.cp);
    return {
      first: p.items[0],
      last: p.items[p.items.length - 1],
      leader: p.camp > 0 ? 'white' : p.camp < 0 ? 'black' : null,
      min: Math.min(...cps),
      max: Math.max(...cps),
    };
  });
}

// "39...Rxg3" : numéro + coup, comme dans un journal d'échecs
const cite = (m) => `${moveNo(m)}${m.san}`;

// Écrit le camp en toutes lettres : avec un simple « +1,8 », le LLM se trompe de camp
function score(cp) {
  if (Math.abs(cp) >= 10000) return `mat forcé pour les ${cp > 0 ? 'Blancs' : 'Noirs'}`;
  if (Math.abs(cp) < 30) return 'égalité';
  return `${cp > 0 ? 'Blancs' : 'Noirs'} mieux de ${(Math.min(1000, Math.abs(cp)) / 100).toFixed(1).replace('.', ',')} pion${Math.abs(cp) >= 200 ? 's' : ''}`;
}

// "60+0" -> "1 minute par joueur, sans incrément"
function clock(timeControl) {
  const m = /^(\d+)\+(\d+)$/.exec(timeControl || '');
  if (!m) return 'inconnue';
  const base = Number(m[1]);
  const time = base < 60 ? `${base} secondes` : `${String(base / 60).replace('.', ',')} minute${base >= 120 ? 's' : ''}`;
  return `${time} par joueur, ${m[2] === '0' ? 'sans incrément' : `plus ${m[2]} secondes par coup`}`;
}

// Comment la partie s'est finie, en clair
function ending(match, analysis) {
  const winner = match.result === '1-0' ? match.participants[0] : match.result === '0-1' ? match.participants[1] : null;
  const loser = match.participants.find((p) => winner && p !== winner);
  if (!winner) return match.result === '1/2-1/2' ? 'partie nulle' : 'inconnue';
  if (/time/i.test(match.meta.termination || '')) return `${winner.name} gagne au temps : la pendule de ${loser.name} est tombée à zéro`;
  if (analysis.evaluations.at(-1).mate === 0) return `${winner.name} gagne par échec et mat`;
  if (match.meta.termination === 'Normal') return `${winner.name} gagne, ${loser.name} abandonne`;
  return `${winner.name} gagne`;
}

export function buildPrompt(match, analysis, lang = 'fr') {
  const [w, b] = match.participants;
  const moves = analysis.evaluations.slice(1);
  const counts = (side) =>
    Object.entries(analysis.counts[side]).map(([k, v]) => `${k}: ${v}`).join(', ') || 'aucune donnée';

  const keyMoments = analysis.keyMoments.map((m) => {
    const who = m.side === 'white' ? w.name : b.name;
    return `- ${cite(m)} (${who}) — [${m.label}] ${m.comment} Après ce coup : ${score(m.cp)}.`;
  }).join('\n') || '- aucun';

  const phases = gamePhases(analysis.evaluations).map((p, i, all) => {
    const who = p.leader === 'white' ? `avantage aux Blancs (${w.name})`
      : p.leader === 'black' ? `avantage aux Noirs (${b.name})` : 'position équilibrée';
    const start = i === 0 ? 'Du début' : `À partir de ${cite(p.first)}`;
    const end = i === all.length - 1 ? "jusqu'à la fin de la partie" : `jusqu'à ${cite(p.last)}`;
    return `- ${start} ${end} : ${who} (selon les coups : de « ${score(p.min)} » à « ${score(p.max)} »)`;
  }).join('\n');
  const player = (p) => `${p.name}, classement ${p.rating ?? 'inconnu'}${p.title ? `, titre : ${p.title}` : ''}`;

  // Le vrai tournant : le début de la dernière phase
  const all = gamePhases(analysis.evaluations);
  const turning = all.length > 1 ? `Le tournant est ${cite(all.at(-1).first)}, début de la dernière phase.` : 'Le même camp est resté mieux, ou la partie est restée équilibrée : pas de tournant.';

  const facts = `
PARTIE
- Blancs : ${player(w)}
- Noirs : ${player(b)}
- Résultat : ${match.result}
- Fin de partie : ${ending(match, analysis)}
- Ouverture : ${match.meta.opening || 'inconnue'}
- Type de partie : ${timeClass(match.meta.timeControl) || 'inconnu'}
- Cadence : ${clock(match.meta.timeControl)}
- Nombre de coups : ${Math.ceil(moves.length / 2)}

QUALITÉ DES COUPS (Stockfish)
- ${w.name} : ${counts('white')}
- ${b.name} : ${counts('black')}

MOMENTS CLÉS
${keyMoments}

PHASES DE LA PARTIE
${phases}
${turning}
`.trim();

  const system = `Tu es un journaliste sportif spécialisé en échecs.
Tu écris des articles courts, vivants et précis, comme dans un journal.
RÈGLES STRICTES :
1. Utilise UNIQUEMENT les faits donnés. N'invente aucun coup, aucune statistique, aucun événement.
2. Quand tu cites un coup joué, écris TOUJOURS son numéro collé au coup, exactement comme dans les données : 18.Bxg5 pour les Blancs, 39...Rxg3 pour les Noirs.
3. Si une information manque, n'en parle pas.
4. Si la partie s'est terminée au temps (pendule à zéro), explique-le : c'est souvent l'histoire du match.
5. Qui mène : suis exactement les PHASES DE LA PARTIE, avec leurs limites (de quel coup à quel coup). Un avantage qui dure jusqu'à la fin n'est pas « bref ».
6. Titres (grand maître, FM...) : seulement si le titre est donné. FM = maître FIDE, IM = maître international, GM = grand maître.
7. Type de partie : utilise le mot donné (bullet, blitz, rapide...), pas un autre.
8. Ne raconte aucune action qui n'est pas dans les données : pas d'échange, de retraite, d'infiltration, d'attaque ou de pièce sacrifiée que tu devines. Si le début n'a pas de moment clé, dis seulement qui était mieux.
9. Les évaluations et les pertes sont en PIONS (unité de mesure). N'écris jamais « pièces » à la place de « pions ».
10. Compte en « coups », jamais en « demi-coups » ou « moitiés de coup ».
11. Si un joueur n'a pas de titre, n'en parle pas.
12. Ne parle pas de toi, ni de Stockfish comme d'une personne : dis "l'ordinateur" ou "l'analyse".`;

  const user = `Écris un article en ${LANGS[lang] || 'français'} sur cette partie.

Format :
- Première ligne : un titre accrocheur (sans "Titre :")
- Puis 3 à 5 paragraphes courts : le contexte, le déroulement, le tournant, la conclusion.
- 200 à 300 mots maximum.

DONNÉES :
${facts}`;

  return { system, user, facts };
}

// Deuxième passage : un « rédacteur en chef » compare l'article avec les données
export function buildReviewPrompt(article, facts, warnings, lang = 'fr') {
  const system = `Tu es rédacteur en chef et vérificateur de faits pour un journal d'échecs.
Compare chaque phrase de l'article avec les DONNÉES, puis réécris l'article corrigé.
- Une phrase que les données ne prouvent pas : supprime-la ou corrige-la.
- Vérifie surtout : quel camp est mieux et de combien, quel coup est le tournant, qui a joué le coup, comment la partie finit, et le titre.
- Le titre ne doit rien affirmer de faux : un joueur mieux pendant presque toute la partie n'a pas été « écrasé ».
- N'ajoute aucun fait nouveau. Garde le style vivant, la langue et les coups avec leur numéro (18.Bxg5, 39...Rxg3).
- Compte en « coups », jamais en « demi-coups », « moitié de coup » ou « moitié de partie ».
Réponds UNIQUEMENT avec l'article final : première ligne le titre, puis les paragraphes. Aucun commentaire.`;
  const user = `ARTICLE (à garder en ${LANGS[lang] || 'français'}) :
${article}
${warnings.length ? `\nERREURS DÉJÀ TROUVÉES :\n${warnings.map((x) => `- ${x}`).join('\n')}\n` : ''}
DONNÉES :
${facts}`;
  return { system, user };
}
