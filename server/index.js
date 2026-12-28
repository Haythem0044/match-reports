import express from 'express';
import cors from 'cors';
import { fetchLichessGame, parseHeaders, toEvents } from './adapters/chess.js';
import { createMatch } from './core/schema.js';
import { analyzeChess } from './analysis/chess.js';
import { buildPrompt, buildReviewPrompt, timeClass } from './writer/prompt.js';
import { writeArticle } from './writer/llm.js';
import { verifyArticle } from './writer/verify.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));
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
      { side: 'white', name: h.White, title: h.WhiteTitle || null, rating: Number(h.WhiteElo) || null },
      { side: 'black', name: h.Black, title: h.BlackTitle || null, rating: Number(h.BlackElo) || null },
    ],
    result: h.Result || null,
    meta: { opening: h.Opening || null, timeControl: h.TimeControl || null, timeClass: timeClass(h.TimeControl), termination: h.Termination || null },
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

// J4 : l'IA écrit l'article à partir de la partie + de l'analyse déjà calculée
// (le navigateur renvoie les données, pour ne pas relancer Stockfish)
app.post('/report', async (req, res) => {
  try {
    const { match, analysis, lang = 'fr' } = req.body || {};
    if (!match || !analysis) return res.status(400).json({ error: 'Il faut match et analysis.' });
    const prompt = buildPrompt(match, analysis, lang);
    // 1er passage : écrire. 2e passage : relire avec les données et corriger.
    const draft = await writeArticle(prompt);
    let article = draft;
    let reviewed = false;
    try {
      const { warnings } = verifyArticle(draft.text, match, analysis);
      const final = await writeArticle(buildReviewPrompt(draft.text, prompt.facts, warnings, lang));
      if (final.text) { article = final; reviewed = true; }
    } catch (err) {
      console.warn('Relecture impossible, on garde le premier jet :', err.message);
    }
    const check = verifyArticle(article.text, match, analysis);
    res.json({ ...article, reviewed, check });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));
