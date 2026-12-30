# ♟️ Match Reports

**Turn raw match data into a readable analysis.**

**Live demo: https://match-reports-uflm.netlify.app**

![Match Reports: board, evaluation chart and key moments](docs/screenshot.png)

Paste a Lichess or Chess.com link, or the PGN of a game from any other site, and the app replays the game move by move, evaluates every position with the Stockfish engine, labels each move (Brilliant → Blunder) and writes a short comment explaining it.

> First sport: chess. The architecture is built so other sports (football, basketball…) can be added later with the same pipeline.

---

## ✨ Features

- **Any finished game**: Lichess links (games, studies, broadcasts), Chess.com links (tournament games are matched with the Lichess broadcast), pasted PGN or a `.pgn` file from any site
- **Standard chess, Chess960 and custom starting positions**
- **Stockfish analysis** of every position (evaluation in pawns, best move)
- **Move classification** like chess.com: `!! Brilliant`, `! Great`, `★ Best`, `Excellent`, `Good`, `?! Inaccuracy`, `? Mistake`, `?? Blunder`
- **Automatic comment on every move** (e.g. *"Mistake: loses ~2.2 pawns. Nf3 was the move."*)
- **Interactive board**: replay the game with buttons or ← → keys, with an evaluation bar
- **Evaluation chart**: click anywhere to jump to that move
- **Moves cited in the article are clickable** and show the position on the board
- **Light and dark themes**, works on mobile
- **Key moments** and a **summary table** of move quality for each player
- **AI-written article** (English, Spanish or French) built only from the computed data, then reviewed in a second LLM pass and checked by code: cited moves, move numbers, time control and player titles
- **Shareable links**: `?game=<id>` opens the analysis directly
- **Raw JSON view** for developers

---

## 🧱 How it works

```
Browser                                              Server
Link or PGN -> unified format -> Stockfish (WASM) -> POST /report -> LLM writes -> LLM reviews
                                 eval, best move,                    code checks moves, numbers,
                                 category, comment                   time control and titles
```

Stockfish runs in the visitor's browser (Web Worker), so the server does no heavy work and can be hosted for free. The server only holds the API key and talks to the LLM.

| Path | Role |
|---|---|
| `server/public/js/sources.js` | Recognizes the link and downloads the game (Lichess, Chess.com) |
| `server/public/js/events.js` | Finds a Chess.com tournament game in the Lichess broadcasts |
| `server/public/js/pgn.js` | Reads PGN and converts it to the unified format |
| `server/public/js/position.js` | Board rules, with Chess960 castling |
| `server/public/js/match.js` | Unified match format, shared by all sports |
| `server/public/js/engine.js` | Talks to Stockfish (UCI protocol) |
| `server/public/js/analysis.js` | Classifies moves, writes comments, finds key moments |
| `server/public/app.js` | Interface: board, chart, article |
| `server/writer/` | Prompts, LLM call, review pass and fact checks |
| `server/exam/` | Quality exam, compared with Lichess |
| `server/index.js` | Local server (Express) |
| `netlify/functions/report.mjs` | Same endpoint online, rate limited per visitor |

---

## 🛠️ Tech stack

- **JavaScript** without a framework, **Web Workers**, SVG
- **Stockfish 19** compiled to WebAssembly, **chess.js** for the rules
- **Node.js** + **Express** locally, **Netlify Functions** online
- **Groq API** (free tier) with GPT-OSS 120B, Claude as an alternative
- **Lichess and Chess.com public APIs** for the games

---

## 🚀 Run it locally

**Requirement:** Node.js 22.9+

```bash
git clone https://github.com/Haythem0044/match-reports.git
cd match-reports/server
npm install

# For the AI article: free key from console.groq.com
echo "GROQ_API_KEY=your_key" > .env

npm run dev
```

Then open **http://localhost:3001**.

---

## 🎯 Measuring quality

`npm run exam` plays the role of a test for the AI part. It analyzes a fixed set of games and compares the result with the public analysis of Lichess:

- how many Lichess errors we also find, and how many of ours Lichess confirms
- the average difference between the two evaluations, in pawns

`npm run exam -- --articles 3` also writes 3 articles per language and counts the ones with a detected problem (wrong move, wrong player name, English words left in a translation, false headline...). Every run is saved in `server/exam/history.json`, so a change to the prompt or to the rules can be compared with the previous version.

---

## 🗺️ Roadmap

- [x] Games from Lichess, Chess.com and any PGN
- [x] Stockfish evaluation of every move
- [x] Move classification + comments
- [x] Interactive board and evaluation chart
- [x] AI-written match article (LLM)
- [x] Online deployment (Netlify)
- [x] Quality exam against Lichess
- [ ] Football and basketball adapters

---

## 👤 Author

**Haythem Fridhi**, self-taught full-stack developer based in Bilbao, Spain.
GitHub: [@Haythem0044](https://github.com/Haythem0044)

## Credits

- Chess engine: [Stockfish](https://stockfishchess.org), compiled by [stockfish.js 19.0.2](https://github.com/nmrugg/stockfish.js), GPL-3.0 (`server/public/engine/LICENSE.txt`)
- Rules: [chess.js](https://github.com/jhlywa/chess.js), BSD-2-Clause
- Chess pieces: Colin M.L. Burnett (cburnett set)
- Fonts: Archivo and Source Serif 4 (SIL Open Font License)
