import { createPosition } from './position.js';

// Valeur des pièces (en pions)
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

// Les catégories de coups (comme sur chess.com / Lichess)
export const CATEGORIES = {
  brilliant:  { label: 'Brilliant',    symbol: '!!' },
  great:      { label: 'Great',      symbol: '!'  },
  best:       { label: 'Best',    symbol: '★'  },
  excellent:  { label: 'Excellent',   symbol: '👍' },
  good:       { label: 'Good',         symbol: '✓'  },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!' },
  mistake:    { label: 'Mistake',      symbol: '?'  },
  blunder:    { label: 'Blunder',       symbol: '??' },
};

// score UCI -> centipions du point de vue des BLANCS
function toWhiteCp(score, sign) {
  if (!score) return null;
  if (score.type === 'mate') return sign * (score.value > 0 ? 10000 : -10000);
  return sign * score.value;
}

// Évalue une position (toujours du point de vue des BLANCS : + = Blancs mieux)
async function evalPosition(engine, chess, depth) {
  const sign = chess.turn() === 'w' ? 1 : -1;

  if (chess.isCheckmate()) return { cp: -sign * 10000, mate: 0, secondCp: null, bestMove: null };
  if (chess.isDraw() || chess.isStalemate()) return { cp: 0, mate: null, secondCp: null, bestMove: null };

  const { first, second, bestMove } = await engine.evaluate(chess.fen(), depth);
  return {
    cp: toWhiteCp(first, sign) ?? 0,
    mate: first && first.type === 'mate' ? sign * first.value : null,
    secondCp: toWhiteCp(second, sign),
    bestMove,
  };
}

const clamp = (cp) => Math.max(-1000, Math.min(1000, cp));

// Le coup laisse-t-il une pièce en prise ? (= sacrifice)
// chess = position APRÈS le coup ; gained = valeur de la pièce que le coup a capturée
function isSacrifice(chess, ev, gained) {
  const piece = chess.get(ev.to);
  if (!piece || piece.type === 'p' || piece.type === 'k') return false;

  const captures = chess.moves({ verbose: true }).filter((m) => m.to === ev.to && m.captured);
  for (const c of captures) {
    chess.move({ from: c.from, to: c.to, promotion: c.promotion });
    const canRecapture = chess.moves({ verbose: true }).some((m) => m.to === ev.to);
    chess.undo();
    const lost = canRecapture ? VALUE[piece.type] - VALUE[c.piece] : VALUE[piece.type];
    if (lost - gained >= 2) return true; // on donne au moins ~2 pions de matériel
  }
  return false;
}

// Chances de gagner, de -1 (perdu) à +1 (gagné). Formule publique de Lichess, calculée sur de vraies parties.
// Perdre 3 pions quand on mène de 9 ne change presque rien ; à égalité, ça change tout.
const winChance = (cp) => 2 / (1 + Math.exp(-0.00368208 * clamp(cp))) - 1;

// Erreur ou pas ? Mêmes seuils que Lichess. before et after sont vus du côté du joueur.
function errorKind(before, after, drop) {
  const mateFor = (cp) => cp >= 10000, mateAgainst = (cp) => cp <= -10000;
  if (mateFor(before) && mateAgainst(after)) return 'blunder';
  if (mateAgainst(after) && !mateAgainst(before)) return before < -999 ? 'inaccuracy' : before < -700 ? 'mistake' : 'blunder';
  if (mateFor(before) && !mateFor(after)) return after > 999 ? 'inaccuracy' : after > 700 ? 'mistake' : 'blunder';
  if (drop >= 0.3) return 'blunder';
  if (drop >= 0.2) return 'mistake';
  if (drop >= 0.1) return 'inaccuracy';
  return null;
}

// Classe un coup dans une catégorie
function classifyMove({ before, after, side, played, sacrifice, recapture, inCheck }) {
  const s = side === 'white' ? 1 : -1;               // pour voir du côté du joueur
  const evalBefore = s * clamp(before.cp);
  const evalAfter = s * clamp(after.cp);
  const loss = Math.max(0, evalBefore - evalAfter);   // ce que le joueur a perdu
  const isBest = before.bestMove && played === before.bestMove.slice(0, 4);
  const gap = before.secondCp == null ? 0 : s * (clamp(before.cp) - clamp(before.secondCp));

  const drop = winChance(evalBefore) - winChance(evalAfter);

  let category = errorKind(s * before.cp, s * after.cp, drop);
  if (category) return { category, loss, drop };
  if (sacrifice && loss <= 20 && evalBefore < 600 && evalAfter > -200) category = 'brilliant';
  else if (!recapture && !inCheck && (isBest || loss <= 5) && gap >= 150 && evalBefore < 600 && evalAfter > -600) category = 'great';  // le seul bon coup (reprendre une pièce ou parer un échec est souvent forcé, donc pas « génial » ; pareil quand la partie est déjà gagnée ou perdue)
  else if (isBest || loss <= 5) category = 'best';
  else if (loss <= 20) category = 'excellent';
  else category = 'good';

  return { category, loss, drop };
}

// Convertit un coup UCI (e2e4) en notation lisible (e4, Nf3...)
function uciToSan(chess, uci) {
  if (!uci || uci === '(none)') return null;
  try {
    if (chess.uciToSan) return chess.uciToSan(uci); // Chess960
    const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    chess.undo();
    return m.san;
  } catch {
    return null;
  }
}

const pawns = (cp) => `${(cp / 100).toFixed(1)} pawns`;

// Écrit un petit commentaire pour chaque coup (sans IA : juste des règles)
function commentMove({ category, loss, san, bestSan, before, after }) {
  const better = bestSan && bestSan !== san ? bestSan : null;
  const parts = [];

  switch (category) {
    case 'brilliant': parts.push(`Brilliant sacrifice! ${san} gives up material and is still the strongest move.`); break;
    case 'great':     parts.push('The only good move! Everything else was clearly worse.'); break;
    case 'best':      parts.push("Stockfish's top choice."); break;
    case 'excellent': parts.push(`Very good move${better ? `, almost as strong as ${better}` : ''}.`); break;
    case 'good':      parts.push(`Solid move.${better ? ` Stockfish preferred ${better}.` : ''}`); break;
    case 'inaccuracy':parts.push(`Inaccuracy: loses ~${pawns(loss)}.${better ? ` Better: ${better}.` : ''}`); break;
    case 'mistake':   parts.push(`Mistake: loses ~${pawns(loss)}.${better ? ` ${better} was the move.` : ''}`); break;
    case 'blunder':   parts.push(`Blunder! Loses ~${pawns(loss)}.${better ? ` ${better} was much better.` : ''}`); break;
  }

  // Contexte en plus
  if (after.mate === 0) parts.push('Checkmate!');
  else if (after.mate != null) {
    const winner = after.mate > 0 ? 'White' : 'Black';
    parts.push(`${winner} has a forced mate in ${Math.abs(after.mate)}.`);
  } else if (san.includes('+')) parts.push('Check.');

  // Changement de camp de l'avantage (au moins 1 pion)
  const camp = (cp) => (cp >= 100 ? 1 : cp <= -100 ? -1 : 0);
  if (camp(after.cp) !== 0 && camp(after.cp) !== camp(before.cp)) {
    parts.push(`${after.cp > 0 ? 'White' : 'Black'} takes the lead.`);
  }
  return parts.join(' ');
}

// ---------------------------------------------------------------
// Analyse toute la partie
// ---------------------------------------------------------------
// engine = un moteur UCI avec evaluate(fen, depth) (voir engine.js)
// onProgress(fait, total) = pour afficher l'avancement
export async function analyzeChess(match, engine, { depth = 12, onProgress = () => {} } = {}) {
  const chess = createPosition({ fen: match.meta.startFen, variant: match.meta.variant });
  const evaluations = [];
  const counts = { white: {}, black: {} };

  evaluations.push({ index: 0, san: null, side: null, fen: chess.fen(), ...(await evalPosition(engine, chess, depth)) });

  let previous = null; // le coup d'avant, pour reconnaître une reprise
  for (const ev of match.events) {
    const recapture = ev.type === 'capture' && previous?.type === 'capture' && previous.to === ev.to;
    previous = ev;
    const before = evaluations[evaluations.length - 1];
    const target = chess.get(ev.to);
    const gained = target ? VALUE[target.type] : 0;
    const bestSan = uciToSan(chess, before.bestMove);

    const inCheck = chess.isCheck();
    chess.move(ev.san);
    const sacrifice = isSacrifice(chess, ev, gained);
    const after = await evalPosition(engine, chess, depth);
    const { category, loss, drop } = classifyMove({
      before, after, side: ev.side, played: ev.uci, sacrifice, recapture, inCheck,
    });

    const comment = commentMove({ category, loss, san: ev.san, bestSan, before, after });

    counts[ev.side][category] = (counts[ev.side][category] || 0) + 1;
    evaluations.push({
      index: ev.index, ply: ev.ply, san: ev.san, side: ev.side, from: ev.from, to: ev.to, fen: chess.fen(), ...after,
      loss, drop, category, ...CATEGORIES[category], bestSan, comment,
    });
    onProgress(ev.index, match.events.length);
  }

  // Moments clés : les coups brillants / géniaux + les plus grosses erreurs
  const moves = evaluations.slice(1);
  const keyMoments = [
    ...moves.filter((m) => ['brilliant', 'great'].includes(m.category)),
    ...moves.filter((m) => ['blunder', 'mistake'].includes(m.category))
      .sort((a, b) => b.drop - a.drop).slice(0, 3),
  ].sort((a, b) => a.index - b.index);

  return { depth, evaluations, counts, keyMoments };
}
