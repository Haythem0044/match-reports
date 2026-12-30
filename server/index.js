// Serveur local (npm run dev). En ligne, Netlify fait le même travail :
// il sert public/ et exécute netlify/functions/report.mjs.
import express from 'express';
import { report } from './writer/report.js';

const app = express();
app.use(express.static(new URL('./public', import.meta.url).pathname));

app.post('/report', express.json({ limit: '1mb' }), async (req, res) => {
  const { status, body } = await report(req.body);
  res.status(status).json(body);
});

// Secours si le navigateur ne peut pas joindre Lichess ou Chess.com directement (mêmes règles dans netlify.toml)
const relay = (base, allowed) => async (req, res) => {
  const path = req.url.slice(1);
  if (!allowed.test(path)) return res.sendStatus(404);
  try {
    const r = await fetch(base + path, { headers: { Accept: req.get('accept') || '*/*', 'User-Agent': 'match-reports (github.com/Haythem0044/match-reports)' } });
    res.status(r.status).type(r.headers.get('content-type') || 'text/plain').send(await r.text());
  } catch {
    res.sendStatus(502);
  }
};
app.use('/lichess', relay('https://lichess.org/', /^(game\/export\/\w{8}(\?[\w=&]*)?|api\/study\/\w{8}\/\w{8}\.pgn|api\/broadcast\/(search\?q=[\w%.-]+|\w{8}|round\/\w{8}\.pgn))$/));
app.use('/chesscom', relay('https://api.chess.com/pub/', /^player\/[\w-]+\/games\/(archives|\d{4}\/\d{2})$/));

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));
