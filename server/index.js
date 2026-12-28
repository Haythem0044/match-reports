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

// Secours si le navigateur ne peut pas joindre Lichess directement
app.get('/lichess/game/export/:id', async (req, res) => {
  try {
    const id = req.params.id.replace(/\W/g, '').slice(0, 8);
    const r = await fetch(`https://lichess.org/game/export/${id}?evals=false&clocks=false`, { headers: { Accept: 'application/x-chess-pgn' } });
    res.status(r.status).type('text/plain').send(await r.text());
  } catch {
    res.sendStatus(502);
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));
