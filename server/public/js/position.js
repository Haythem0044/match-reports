import { Chess } from './chess.js';

// Position de départ : échecs classiques, position choisie, ou Chess960
export const createPosition = ({ fen, variant } = {}) =>
  (variant === 'Chess960' ? new Chess960(fen) : new Chess(fen || undefined));

const FILES = 'abcdefgh';
const FIRST = { w: '1', b: '8' }; // la rangée de départ de chaque camp

// Chess960 : les pièces de la première rangée sont mélangées au départ.
// chess.js ne connaît pas ce roque, donc on le joue ici ; pour le reste, on utilise chess.js.
class Chess960 {
  constructor(fen) {
    if (!fen) throw new Error('This Chess960 game has no starting position (FEN).');
    const parts = fen.trim().split(/\s+/);
    this.rights = { w: [], b: [] }; // colonnes des tours qui peuvent encore roquer
    this.past = [];
    const castling = parts[2] || '-';
    this.chess = new Chess([parts[0], parts[1] || 'w', '-', parts[3] || '-', parts[4] || 0, parts[5] || 1].join(' '));
    for (const ch of castling.replace('-', '')) this.#addRight(ch);
  }

  // "K" = la tour la plus à droite du roi, "Q" = la plus à gauche, "H" = la tour de la colonne h
  #addRight(ch) {
    const color = ch === ch.toUpperCase() ? 'w' : 'b';
    const c = ch.toLowerCase();
    const king = this.#king(color);
    const rooks = [...FILES].filter((f) => {
      const p = this.chess.get(f + FIRST[color]);
      return p?.type === 'r' && p.color === color;
    });
    const file = c === 'k' ? rooks.filter((f) => f > king).at(-1) : c === 'q' ? rooks.find((f) => f < king) : c;
    if (file && rooks.includes(file) && !this.rights[color].includes(file)) this.rights[color].push(file);
  }

  #king(color) {
    return [...FILES].find((f) => {
      const p = this.chess.get(f + FIRST[color]);
      return p?.type === 'k' && p.color === color;
    });
  }

  fen() {
    const parts = this.chess.fen().split(' ');
    const sorted = (c) => [...this.rights[c]].sort().reverse().join('');
    parts[2] = (sorted('w').toUpperCase() + sorted('b')) || '-';
    return parts.join(' ');
  }

  move(m) {
    if (typeof m === 'string' && /^O-O(-O)?[+#]?$/.test(m)) return this.#castle(m.startsWith('O-O-O'));
    const saved = { chess: null, rights: structuredClone(this.rights) };
    const out = this.chess.move(m);
    this.past.push(saved);
    const enemy = out.color === 'w' ? 'b' : 'w';
    if (out.piece === 'k') this.rights[out.color] = [];
    if (out.from[1] === FIRST[out.color]) this.rights[out.color] = this.rights[out.color].filter((f) => f !== out.from[0]);
    if (out.to[1] === FIRST[enemy]) this.rights[enemy] = this.rights[enemy].filter((f) => f !== out.to[0]);
    return out;
  }

  // Le roi arrive en g (petit roque) ou en c (grand roque), la tour en f ou en d
  #castle(long) {
    const color = this.chess.turn();
    const rank = FIRST[color];
    const king = this.#king(color);
    const rook = this.rights[color].find((f) => (long ? f < king : f > king));
    if (!king || !rook) throw new Error('illegal castling');

    const parts = this.chess.fen().split(' ');
    const rows = parts[0].split('/').map((row) => [...row].flatMap((c) => (/\d/.test(c) ? Array(Number(c)).fill(null) : [c])));
    const row = rows[color === 'w' ? 7 : 0];
    const [k, r] = color === 'w' ? ['K', 'R'] : ['k', 'r'];
    row[FILES.indexOf(king)] = null;
    row[FILES.indexOf(rook)] = null;
    if (row[long ? 2 : 6] || row[long ? 3 : 5]) throw new Error('illegal castling');
    row[long ? 2 : 6] = k;
    row[long ? 3 : 5] = r;
    parts[0] = rows.map((x) => x.map((c) => c || '1').join('').replace(/1+/g, (n) => n.length)).join('/');
    parts[1] = color === 'w' ? 'b' : 'w';
    parts[3] = '-';
    parts[4] = Number(parts[4]) + 1;
    parts[5] = Number(parts[5]) + (color === 'b' ? 1 : 0);

    this.past.push({ chess: this.chess, rights: structuredClone(this.rights) });
    this.chess = new Chess(parts.join(' '));
    this.rights[color] = [];
    const check = this.chess.isCheckmate() ? '#' : this.chess.isCheck() ? '+' : '';
    return {
      color, piece: 'k', from: king + rank, to: (long ? 'c' : 'g') + rank,
      san: (long ? 'O-O-O' : 'O-O') + check, uci: king + rank + rook + rank, // Stockfish écrit : le roi prend sa tour
    };
  }

  undo() {
    const last = this.past.pop();
    if (last.chess) this.chess = last.chess; else this.chess.undo();
    this.rights = last.rights;
  }

  // Coup de Stockfish ("e1h1") -> notation lisible ("O-O")
  uciToSan(uci) {
    const from = this.get(uci.slice(0, 2));
    const to = this.get(uci.slice(2, 4));
    const castling = from?.type === 'k' && to?.type === 'r' && from.color === to.color;
    const m = this.move(castling ? (uci[2] < uci[0] ? 'O-O-O' : 'O-O') : { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    this.undo();
    return m.san;
  }

  get(sq) { return this.chess.get(sq); }
  moves(o) { return this.chess.moves(o); }
  turn() { return this.chess.turn(); }
  isCheck() { return this.chess.isCheck(); }
  isCheckmate() { return this.chess.isCheckmate(); }
  isStalemate() { return this.chess.isStalemate(); }
  isDraw() { return this.chess.isDraw(); }
}
