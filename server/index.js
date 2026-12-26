import express from 'express';
import cors from 'cors';
import { fetchLichessGame, parseHeaders, toEvents } from './adapters/chess.js';
import { createMatch } from './core/schema.js';
import { analyzeChess } from './analysis/chess.js';

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(new URL('./public', import.meta.url).pathname)); // la page web

// Récupère une partie Lichess et la met au format unifié
async function loadMatch(id) {
  const pgn = await fetchLichessGame(id);
  const h = parseHeaders(pgn);
  return createMatch({
    sport: 'chess',
    source: 'lichess',
    sourceId: id.slice(0, 8),
    date: h.UTCDate || h.Date || null,
    participants: [
      { side: 'white', name: h.White, rating: Number(h.WhiteElo) || null },
      { side: 'black', name: h.Black, rating: Number(h.BlackElo) || null },
    ],
    result: h.Result || null,
    meta: { opening: h.Opening || null, timeControl: h.TimeControl || null },
    events: toEvents(pgn),
  });
}

app.get('/health', (req, res) => res.json({ ok: true }));

// J1 : la partie
app.get('/game/:id', async (req, res) => {
  try {
    res.json(await loadMatch(req.params.id));
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// J2 : la partie + l'analyse Stockfish   (ex : /analyze/ibV3j65S?depth=12)
app.get('/analyze/:id', async (req, res) => {
  try {
    const depth = Math.min(Number(req.query.depth) || 12, 20);
    const match = await loadMatch(req.params.id);
    const analysis = await analyzeChess(match, { depth });
    res.json({ match, analysis });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));
