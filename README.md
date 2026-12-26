# ♟️ Match Reports

**Turn raw match data into a readable analysis.**
Paste a Lichess game link, and the app replays the game move by move, evaluates every position with the Stockfish engine, labels each move (Brilliant → Blunder) and writes a short comment explaining it.

> First sport: chess. The architecture is built so other sports (football, basketball…) can be added later with the same pipeline.

---

## ✨ Features

- **Fetch any Lichess game** by ID or link (players, ratings, result, opening, all moves)
- **Stockfish analysis** of every position (evaluation in pawns, best move)
- **Move classification** like chess.com: `!! Brilliant`, `! Great`, `★ Best`, `Excellent`, `Good`, `?! Inaccuracy`, `? Mistake`, `?? Blunder`
- **Automatic comment on every move** (e.g. *"Mistake: loses ~2.2 pawns. Nf3 was better."*)
- **Interactive board**: replay the game with buttons or ← → keys, with an evaluation bar
- **Evaluation chart**: click anywhere to jump to that move
- **Key moments** and a **summary table** of move quality for each player
- **Raw JSON view** for developers

---

## 🧱 How it works

```
Lichess API ──► adapter ──► unified format ──► Stockfish analysis ──► web page
                (PGN)        (same for every     (eval, best move,       (board, chart,
                              sport)              category, comment)      comments)
```

| Folder | Role |
|---|---|
| `server/adapters/` | Fetches data from a source (Lichess today) and converts it |
| `server/core/` | Unified match format shared by all sports |
| `server/analysis/` | Talks to Stockfish (UCI), classifies moves, writes comments |
| `server/writer/` | *(coming next)* LLM prompt to write a full match article |
| `server/public/` | The web interface (HTML/CSS/JS, no framework) |

---

## 🛠️ Tech stack

- **Node.js** + **Express** (API server)
- **chess.js** (PGN parsing, move validation)
- **Stockfish** (chess engine, via the UCI protocol)
- **Vanilla JavaScript** + SVG for the board and chart
- **Lichess public API** (game data)

---

## 🚀 Run it locally

**Requirements:** Node.js 18+ and Stockfish

```bash
# 1. Install Stockfish (Ubuntu/Debian)
sudo apt install stockfish

# 2. Clone and install
git clone https://github.com/Haythem0044/match-reports.git
cd match-reports/server
npm install

# 3. Start the server
npm run dev
```

Then open **http://localhost:3001** and click **Analyser**.

### API endpoints

| Endpoint | Returns |
|---|---|
| `GET /game/:id` | The game in the unified format |
| `GET /analyze/:id?depth=12` | The game + full Stockfish analysis |

---

## 🗺️ Roadmap

- [x] Fetch games from Lichess
- [x] Stockfish evaluation of every move
- [x] Move classification + comments
- [x] Interactive board and evaluation chart
- [ ] AI-written match article (LLM)
- [ ] Online deployment
- [ ] Football and basketball adapters

---

## 👤 Author

**Haythem Fridhi**, self-taught full-stack developer based in Bilbao, Spain.
GitHub: [@Haythem0044](https://github.com/Haythem0044)
