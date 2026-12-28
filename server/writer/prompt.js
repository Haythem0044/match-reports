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
    if (last && (p.items.length < 4 || last.camp === p.camp)) last.items.push(...p.items);
    else merged.push({ camp: p.camp, items: [...p.items] });
  }
  return merged.map((p) => {
    const cps = p.items.map((e) => e.cp);
    return {
      from: Math.ceil(p.items[0].index / 2),
      to: Math.ceil(p.items[p.items.length - 1].index / 2),
      leader: p.camp > 0 ? 'white' : p.camp < 0 ? 'black' : null,
      min: Math.min(...cps),
      max: Math.max(...cps),
    };
  });
}

export function buildPrompt(match, analysis, lang = 'fr') {
  const [w, b] = match.participants;
  const moves = analysis.evaluations.slice(1);
  const counts = (side) =>
    Object.entries(analysis.counts[side]).map(([k, v]) => `${k}: ${v}`).join(', ') || 'aucune donnée';

  const keyMoments = analysis.keyMoments.map((m) => {
    const who = m.side === 'white' ? w.name : b.name;
    return `- ${moveNo(m)} ${m.san} (${who}) — [${m.label}] ${m.comment} Éval. après : ${pawns(m.cp)}.`;
  }).join('\n') || '- aucun';

  const phases = gamePhases(analysis.evaluations).map((p) => {
    const who = p.leader === 'white' ? `avantage aux Blancs (${w.name})`
      : p.leader === 'black' ? `avantage aux Noirs (${b.name})` : 'position équilibrée';
    return `- Coups ${p.from} à ${p.to} : ${who}, évaluation entre ${pawns(p.min)} et ${pawns(p.max)}`;
  }).join('\n');
  const player = (p) => `${p.name}, classement ${p.rating ?? 'inconnu'}, titre : ${p.title || 'aucun titre connu'}`;

  const facts = `
PARTIE
- Blancs : ${player(w)}
- Noirs : ${player(b)}
- Résultat : ${match.result}
- Fin de partie : ${match.meta.termination || 'inconnue'}
- Ouverture : ${match.meta.opening || 'inconnue'}
- Type de partie : ${timeClass(match.meta.timeControl) || 'inconnu'}
- Cadence : ${match.meta.timeControl || 'inconnue'} (secondes + incrément)
- Nombre de coups : ${Math.ceil(moves.length / 2)}

QUALITÉ DES COUPS (Stockfish)
- ${w.name} : ${counts('white')}
- ${b.name} : ${counts('black')}

MOMENTS CLÉS
${keyMoments}

PHASES DE LA PARTIE (+ = Blancs mieux, en pions)
${phases}

LISTE DES COUPS
${moves.map((m) => `${m.side === 'white' ? moveNo(m) + ' ' : ''}${m.san}`).join(' ')}
`.trim();

  const system = `Tu es un journaliste sportif spécialisé en échecs.
Tu écris des articles courts, vivants et précis, comme dans un journal.
RÈGLES STRICTES :
1. Utilise UNIQUEMENT les faits donnés. N'invente aucun coup, aucune statistique, aucun événement.
2. Quand tu cites un coup, il doit être écrit exactement comme dans les données (ex : Rxg3, Nf3).
3. Si une information manque, n'en parle pas.
4. Si la partie s'est terminée au temps (Time forfeit), explique-le : c'est souvent l'histoire du match.
5. Qui mène : suis exactement les PHASES DE LA PARTIE. Ne dis jamais qu'un joueur reprend l'avantage si les phases ne le montrent pas.
6. Titres (grand maître, FM...) : seulement si le titre est donné. FM = maître FIDE, IM = maître international, GM = grand maître.
7. Type de partie : utilise le mot donné (bullet, blitz, rapide...), pas un autre.
8. N'explique pas les raisons tactiques d'un coup : elles ne sont pas dans les données.
9. Ne parle pas de toi, ni de Stockfish comme d'une personne : dis "l'ordinateur" ou "l'analyse".`;

  const user = `Écris un article en ${LANGS[lang] || 'français'} sur cette partie.

Format :
- Première ligne : un titre accrocheur (sans "Titre :")
- Puis 3 à 5 paragraphes courts : le contexte, le déroulement, le tournant, la conclusion.
- 200 à 300 mots maximum.

DONNÉES :
${facts}`;

  return { system, user };
}
