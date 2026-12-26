# match-reports

Plateforme data -> article : récupère une partie (d'abord les échecs via Lichess),
l'analyse, puis un LLM écrit un article / résumé.

## Structure
- server/adapters  : récupère la data de chaque source (Lichess, API foot...)
- server/core      : format unifié commun à tous les sports
- server/analysis  : calculs (Stockfish, moments clés) — semaine 2-3
- server/writer    : prompts du LLM — semaine 4
- web/             : interface React + Vite — semaine 5

## Lancer le serveur
cd server && npm run dev
http://localhost:3001/game/<id-lichess>
