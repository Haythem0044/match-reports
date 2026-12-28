import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { Chess } from 'chess.js';

// Où trouver Stockfish (Ubuntu l'installe dans /usr/games)
const STOCKFISH_PATH =
  process.env.STOCKFISH_PATH ||
  (existsSync('/usr/games/stockfish') ? '/usr/games/stockfish' : 'stockfish');

// Valeur des pièces (en pions)
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

// Les catégories de coups (comme sur chess.com / Lichess)
export const CATEGORIES = {
  brilliant:  { label: 'Brillant',    symbol: '!!' },
  great:      { label: 'Génial',      symbol: '!'  },
  best:       { label: 'Meilleur',    symbol: '★'  },
  excellent:  { label: 'Excellent',   symbol: '👍' },
  good:       { label: 'Bon',         symbol: '✓'  },
  inaccuracy: { label: 'Imprécision', symbol: '?!' },
  mistake:    { label: 'Erreur',      symbol: '?'  },
  blunder:    { label: 'Gaffe',       symbol: '??' },
};

// ---------------------------------------------------------------
// Petit "client" qui parle avec Stockfish (protocole UCI)
// ---------------------------------------------------------------
class Engine {
  constructor() {
    this.proc = spawn(STOCKFISH_PATH);
    this.listeners = [];
    this.buffer = '';
    this.proc.stdout.on('data', (data) => {
      this.buffer += data.toString();
      const lines = this.buffer.split('\n');
      this.buffer = lines.pop();
      for (const line of lines) {
        for (const fn of [...this.listeners]) fn(line.trim());
      }
    });
  }

  send(cmd) {
    this.proc.stdin.write(cmd + '\n');
  }

  waitFor(prefix, onLine) {
    return new Promise((resolve) => {
      const fn = (line) => {
        if (onLine) onLine(line);
        if (line.startsWith(prefix)) {
          this.listeners = this.listeners.filter((l) => l !== fn);
          resolve(line);
        }
      };
      this.listeners.push(fn);
    });
  }

  async init() {
    const failed = new Promise((_, reject) =>
      this.proc.on('error', () =>
        reject(new Error('Stockfish introuvable. Installe-le : sudo apt install stockfish'))
      )
    );
    this.send('uci');
    await Promise.race([this.waitFor('uciok'), failed]);
    this.send('setoption name MultiPV value 2'); // les 2 meilleurs coups
    this.send('isready');
    await this.waitFor('readyok');
  }

  // Renvoie les 2 meilleures lignes (score du point de vue du joueur qui doit jouer)
  async evaluate(fen, depth) {
    const lines = {};
    this.send(`position fen ${fen}`);
    this.send(`go depth ${depth}`);
    const best = await this.waitFor('bestmove', (line) => {
      if (!line.startsWith('info') || !line.includes(' score ')) return;
      const pv = Number((line.match(/ multipv (\d+)/) || [0, 1])[1]);
      const m = line.match(/ score (cp|mate) (-?\d+)/);
      if (m) lines[pv] = { type: m[1], value: Number(m[2]) };
    });
    return { first: lines[1] || null, second: lines[2] || null, bestMove: best.split(' ')[1] };
  }

  quit() {
    this.send('quit');
  }
}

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

// Classe un coup dans une catégorie
function classifyMove({ before, after, side, played, sacrifice, recapture, inCheck }) {
  const s = side === 'white' ? 1 : -1;               // pour voir du côté du joueur
  const evalBefore = s * clamp(before.cp);
  const evalAfter = s * clamp(after.cp);
  const loss = Math.max(0, evalBefore - evalAfter);   // ce que le joueur a perdu
  const isBest = before.bestMove && played === before.bestMove.slice(0, 4);
  const gap = before.secondCp == null ? 0 : s * (clamp(before.cp) - clamp(before.secondCp));

  let category;
  if (loss >= 300) category = 'blunder';
  else if (loss >= 150) category = 'mistake';
  else if (loss >= 60) category = 'inaccuracy';
  else if (sacrifice && loss <= 20 && evalBefore < 600 && evalAfter > -200) category = 'brilliant';
  else if (!recapture && !inCheck && (isBest || loss <= 5) && gap >= 150) category = 'great';  // le seul bon coup (reprendre une pièce ou parer un échec est souvent forcé, donc pas « génial »)
  else if (isBest || loss <= 5) category = 'best';
  else if (loss <= 20) category = 'excellent';
  else category = 'good';

  return { category, loss };
}

// Convertit un coup UCI (e2e4) en notation lisible (e4, Nf3...)
function uciToSan(chess, uci) {
  if (!uci || uci === '(none)') return null;
  try {
    const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    chess.undo();
    return m.san;
  } catch {
    return null;
  }
}

const pions = (cp) => {
  const n = (cp / 100).toFixed(1).replace('.', ',');
  return `${n} pion${cp >= 200 ? 's' : ''}`;
};

// Écrit un petit commentaire pour chaque coup (sans IA : juste des règles)
function commentMove({ category, loss, san, bestSan, before, after }) {
  const better = bestSan && bestSan !== san ? bestSan : null;
  const parts = [];

  switch (category) {
    case 'brilliant': parts.push(`Sacrifice brillant ! ${san} donne du matériel, mais c'est le meilleur coup.`); break;
    case 'great':     parts.push('Le seul bon coup ! Les autres coups étaient nettement moins bons.'); break;
    case 'best':      parts.push('Meilleur coup selon Stockfish.'); break;
    case 'excellent': parts.push(`Très bon coup${better ? `, presque aussi fort que ${better}` : ''}.`); break;
    case 'good':      parts.push(`Coup correct.${better ? ` Stockfish préférait ${better}.` : ''}`); break;
    case 'inaccuracy':parts.push(`Imprécision : perd ~${pions(loss)}.${better ? ` Mieux : ${better}.` : ''}`); break;
    case 'mistake':   parts.push(`Erreur : perd ~${pions(loss)}.${better ? ` Il fallait jouer ${better}.` : ''}`); break;
    case 'blunder':   parts.push(`Gaffe ! Perd ~${pions(loss)}.${better ? ` ${better} était bien meilleur.` : ''}`); break;
  }

  // Contexte en plus
  if (after.mate === 0) parts.push('Échec et mat !');
  else if (after.mate != null) {
    const winner = after.mate > 0 ? 'Blancs' : 'Noirs';
    parts.push(`Mat en ${Math.abs(after.mate)} possible pour les ${winner}.`);
  } else if (san.includes('+')) parts.push('Échec.');

  // Changement de camp de l'avantage (au moins 1 pion)
  const camp = (cp) => (cp >= 100 ? 1 : cp <= -100 ? -1 : 0);
  if (camp(after.cp) !== 0 && camp(after.cp) !== camp(before.cp)) {
    parts.push(`Les ${after.cp > 0 ? 'Blancs' : 'Noirs'} prennent l'avantage.`);
  }
  return parts.join(' ');
}

// ---------------------------------------------------------------
// Analyse toute la partie
// ---------------------------------------------------------------
export async function analyzeChess(match, { depth = 12 } = {}) {
  const engine = new Engine();
  await engine.init();
  const chess = new Chess();
  const evaluations = [];
  const counts = { white: {}, black: {} };

  try {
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
      const { category, loss } = classifyMove({
        before, after, side: ev.side, played: ev.from + ev.to, sacrifice, recapture, inCheck,
      });

      const comment = commentMove({ category, loss, san: ev.san, bestSan, before, after });

      counts[ev.side][category] = (counts[ev.side][category] || 0) + 1;
      evaluations.push({
        index: ev.index, san: ev.san, side: ev.side, from: ev.from, to: ev.to, fen: chess.fen(), ...after,
        loss, category, ...CATEGORIES[category], bestSan, comment,
      });
    }
  } finally {
    engine.quit();
  }

  // Moments clés : les coups brillants / géniaux + les plus grosses erreurs
  const moves = evaluations.slice(1);
  const keyMoments = [
    ...moves.filter((m) => ['brilliant', 'great'].includes(m.category)),
    ...moves.filter((m) => ['blunder', 'mistake'].includes(m.category))
      .sort((a, b) => b.loss - a.loss).slice(0, 3),
  ].sort((a, b) => a.index - b.index);

  return { depth, evaluations, counts, keyMoments };
}
