import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { Chess } from 'chess.js';

// Où trouver Stockfish (Ubuntu l'installe dans /usr/games)
const STOCKFISH_PATH =
  process.env.STOCKFISH_PATH ||
  (existsSync('/usr/games/stockfish') ? '/usr/games/stockfish' : 'stockfish');

// Petit "client" qui parle avec Stockfish (protocole UCI)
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

  // Attend une ligne qui commence par "prefix"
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
    this.send('isready');
    await this.waitFor('readyok');
  }

  // Score du point de vue du joueur qui doit jouer
  async evaluate(fen, depth) {
    let score = null;
    this.send(`position fen ${fen}`);
    this.send(`go depth ${depth}`);
    const best = await this.waitFor('bestmove', (line) => {
      const m = line.match(/ score (cp|mate) (-?\d+)/);
      if (m && line.startsWith('info')) score = { type: m[1], value: Number(m[2]) };
    });
    return { score, bestMove: best.split(' ')[1] };
  }

  quit() {
    this.send('quit');
  }
}

// Évalue une position. Résultat toujours du point de vue des BLANCS :
// cp > 0 = les blancs sont mieux, cp < 0 = les noirs sont mieux (100 cp = 1 pion)
async function evalPosition(engine, chess, depth) {
  const sign = chess.turn() === 'w' ? 1 : -1;

  if (chess.isCheckmate()) return { cp: -sign * 10000, mate: 0, bestMove: null };
  if (chess.isDraw() || chess.isStalemate()) return { cp: 0, mate: null, bestMove: null };

  const { score, bestMove } = await engine.evaluate(chess.fen(), depth);
  if (!score) return { cp: 0, mate: null, bestMove };

  if (score.type === 'mate') {
    const mate = sign * score.value;
    return { cp: mate > 0 ? 10000 : -10000, mate, bestMove };
  }
  return { cp: sign * score.value, mate: null, bestMove };
}

// Analyse toute la partie : une évaluation après chaque coup
export async function analyzeChess(match, { depth = 12 } = {}) {
  const engine = new Engine();
  await engine.init();
  const chess = new Chess();
  const evaluations = [];

  try {
    evaluations.push({ index: 0, san: null, side: null, ...(await evalPosition(engine, chess, depth)) });
    for (const ev of match.events) {
      chess.move(ev.san);
      const r = await evalPosition(engine, chess, depth);
      evaluations.push({ index: ev.index, san: ev.san, side: ev.side, ...r });
    }
  } finally {
    engine.quit();
  }

  return { depth, evaluations, keyMoments: [] }; // keyMoments = semaine 3
}
