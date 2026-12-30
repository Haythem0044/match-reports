// Fait tourner le même Stockfish que la page, mais dans Node, avec l'interface d'un Web Worker.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function nodeWorker() {
  const file = fileURLToPath(new URL('../public/engine/stockfish-19-lite-single.js', import.meta.url));
  const child = spawn(process.execPath, [file], { stdio: ['pipe', 'pipe', 'ignore'] });
  const worker = {
    postMessage: (cmd) => child.stdin.write(`${cmd}\n`),
    terminate: () => child.kill(),
  };
  let rest = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    if (lines.length) worker.onmessage?.({ data: lines.join('\n') });
  });
  child.on('error', (e) => worker.onerror?.(e));
  child.on('exit', () => worker.onerror?.(new Error('Stockfish stopped')));
  child.stdin.on('error', () => {});
  return worker;
}
