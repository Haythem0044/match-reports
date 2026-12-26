import express from 'express';
import cors from 'cors';
import { fetchLichessGame, parseHeaders, toEvents } from './adapters/chess.js';
import { createMatch } from './core/schema.js';

const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', (req, res) => res.json({ ok: true }));

app.get('/game/:id', async (req, res) => {
  try {
    const pgn = await fetchLichessGame(req.params.id);
    const h = parseHeaders(pgn);
    const match = createMatch({
      sport: 'chess',
      source: 'lichess',
      sourceId: req.params.id.slice(0, 8),
      date: h.UTCDate || h.Date || null,
      participants: [
        { side: 'white', name: h.White, rating: Number(h.WhiteElo) || null },
        { side: 'black', name: h.Black, rating: Number(h.BlackElo) || null },
      ],
      result: h.Result || null,
      meta: { opening: h.Opening || null, timeControl: h.TimeControl || null },
      events: toEvents(pgn),
    });
    res.json(match);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));
