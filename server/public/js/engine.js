// Stockfish (WebAssembly) dans un Web Worker : il tourne sur l'ordinateur du visiteur,
// donc le serveur n'a rien à calculer et la page reste fluide.
// Le dialogue se fait en UCI, le protocole standard des moteurs d'échecs.
export class Engine {
  // worker : un Web Worker dans la page, un programme Node dans l'examen (exam/node-worker.js)
  constructor(worker = new Worker('engine/stockfish-19-lite-single.js')) {
    this.worker = worker;
    this.listeners = new Set();
    this.failed = new Promise((_, reject) => {
      this.worker.onerror = () => reject(new Error('Stockfish could not start in this browser'));
    });
    this.failed.catch(() => {});
    this.worker.onmessage = (e) => {
      for (const line of String(e.data).split('\n')) for (const fn of [...this.listeners]) fn(line.trim());
    };
  }

  send(cmd) { this.worker.postMessage(cmd); }

  // Attend une ligne qui commence par "prefix" ; onLine reçoit toutes les lignes en attendant
  waitFor(prefix, onLine) {
    const found = new Promise((resolve) => {
      const fn = (line) => {
        onLine?.(line);
        if (line.startsWith(prefix)) { this.listeners.delete(fn); resolve(line); }
      };
      this.listeners.add(fn);
    });
    return Promise.race([found, this.failed]);
  }

  async init({ chess960 = false } = {}) {
    const ready = this.waitFor('uciok');
    this.send('uci');
    await ready;
    this.send('setoption name MultiPV value 2'); // les 2 meilleurs coups
    if (chess960) this.send('setoption name UCI_Chess960 value true');
    const ok = this.waitFor('readyok');
    this.send('isready');
    await ok;
    return this;
  }

  // Les 2 meilleures lignes, du point de vue du joueur qui doit jouer
  async evaluate(fen, depth) {
    const lines = {};
    const done = this.waitFor('bestmove', (line) => {
      if (!line.startsWith('info') || !line.includes(' score ')) return;
      const pv = Number((line.match(/ multipv (\d+)/) || [0, 1])[1]);
      const m = line.match(/ score (cp|mate) (-?\d+)/);
      if (m) lines[pv] = { type: m[1], value: Number(m[2]) };
    });
    this.send(`position fen ${fen}`);
    this.send(`go depth ${depth}`);
    const best = await done;
    return { first: lines[1] || null, second: lines[2] || null, bestMove: best.split(' ')[1] };
  }

  quit() { this.worker.terminate(); }
}
