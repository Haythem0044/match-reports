// Construit le prompt pour le LLM à partir du match + de l'analyse.
// Règle d'or : le LLM n'écrit QUE ce qui est dans la data (pas d'invention).

const LANGS = {
  fr: 'français',
  es: 'espagnol',
  en: 'anglais',
};

const pawns = (cp) => (cp > 0 ? '+' : '') + (Math.max(-1000, Math.min(1000, cp)) / 100).toFixed(1);
const moveNo = (m) => `${Math.ceil(m.index / 2)}${m.side === 'white' ? '.' : '...'}`;

// Résume la courbe d'évaluation en quelques points (tous les ~10 demi-coups)
function evalTimeline(evals) {
  const step = Math.max(1, Math.round(evals.length / 10));
  const points = [];
  for (let i = step; i < evals.length; i += step) points.push(`coup ${Math.ceil(i / 2)}: ${pawns(evals[i].cp)}`);
  points.push(`fin: ${pawns(evals[evals.length - 1].cp)}`);
  return points.join(' | ');
}

export function buildPrompt(match, analysis, lang = 'fr') {
  const [w, b] = match.participants;
  const moves = analysis.evaluations.slice(1);
  const counts = (side) =>
    Object.entries(analysis.counts[side]).map(([k, v]) => `${k}: ${v}`).join(', ') || 'aucune donnée';

  const keyMoments = analysis.keyMoments.map((m) => {
    const who = m.side === 'white' ? w.name : b.name;
    return `- ${moveNo(m)} ${m.san} (${who}) — ${m.label}. ${m.comment} Éval. après : ${pawns(m.cp)}.`;
  }).join('\n') || '- aucun';

  const facts = `
PARTIE
- Blancs : ${w.name} (${w.rating ?? '?'})
- Noirs : ${b.name} (${b.rating ?? '?'})
- Résultat : ${match.result}
- Fin de partie : ${match.meta.termination || 'inconnue'}
- Ouverture : ${match.meta.opening || 'inconnue'}
- Cadence : ${match.meta.timeControl || 'inconnue'} (secondes + incrément)
- Nombre de coups : ${Math.ceil(moves.length / 2)}

QUALITÉ DES COUPS (Stockfish)
- ${w.name} : ${counts('white')}
- ${b.name} : ${counts('black')}

MOMENTS CLÉS
${keyMoments}

ÉVOLUTION DE L'ÉVALUATION (+ = Blancs mieux, en pions)
${evalTimeline(analysis.evaluations)}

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
5. Ne parle pas de toi, ni de Stockfish comme d'une personne : dis "l'ordinateur" ou "l'analyse".`;

  const user = `Écris un article en ${LANGS[lang] || 'français'} sur cette partie.

Format :
- Première ligne : un titre accrocheur (sans "Titre :")
- Puis 3 à 5 paragraphes courts : le contexte, le déroulement, le tournant, la conclusion.
- 200 à 300 mots maximum.

DONNÉES :
${facts}`;

  return { system, user };
}
