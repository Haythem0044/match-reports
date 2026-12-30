import { detect, loadGame } from './js/sources.js';
import { flattenPgn } from './js/pgn.js';
import { endingKind, moveNumber } from './js/match.js';
import { analyzeChess } from './js/analysis.js';
import { Engine } from './js/engine.js';

const $ = (id) => document.getElementById(id);

// Crée un élément avec du texte (textContent = pas de risque d'injection)
function el(tag, className = '', text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---------------- Données d'affichage ----------------
const KINDS = [
  ['brilliant', 'Brilliant', '!!'], ['great', 'Great', '!'], ['best', 'Best', ''],
  ['excellent', 'Excellent', ''], ['good', 'Good', ''], ['inaccuracy', 'Inaccuracy', '?!'],
  ['mistake', 'Mistake', '?'], ['blunder', 'Blunder', '??'],
];
const MARK = Object.fromEntries(KINDS.map(([k, , m]) => [k, m]));
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

let DATA = null;                                    // réponse du serveur
let EVALS = [{ index: 0, fen: START, cp: 0, mate: null }]; // une position par coup
let CURRENT = 0;
let FLIPPED = false;

const clamp = (cp) => Math.max(-1000, Math.min(1000, cp));
const moveNo = (e) => moveNumber(e, '…');

function fmtEval(e) {
  if (e.mate === 0) return 'mate';
  if (e.mate) return `mate in ${Math.abs(e.mate)}`;
  const v = (Math.abs(e.cp) / 100).toFixed(1);
  return v === '0.0' ? v : (e.cp > 0 ? '+' : '−') + v;
}

// ---------------- Échiquier ----------------
function parseFen(fen) {
  return fen.split(' ')[0].split('/').map((row) =>
    [...row].flatMap((ch) => (/\d/.test(ch) ? Array(Number(ch)).fill(null) : [ch])));
}

function drawBoard(e, animate) {
  const rows = parseFen(e.fen);
  const order = FLIPPED ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const board = $('board');
  board.replaceChildren();
  let moved = null;

  order.forEach((r, y) => order.forEach((f, x) => {
    const name = 'abcdefgh'[f] + (8 - r);
    const sq = el('div', 'sq' + ((r + f) % 2 ? ' dark' : ''));
    if (name === e.from || name === e.to) sq.classList.add('hl');
    if (y === 7) sq.append(el('span', 'coord file', 'abcdefgh'[f]));
    if (x === 0) sq.append(el('span', 'coord rank', 8 - r));
    const p = rows[r][f];
    if (p) {
      const img = el('img');
      img.src = `pieces/${p === p.toUpperCase() ? 'w' : 'b'}${p.toUpperCase()}.svg`;
      img.alt = '';
      sq.append(img);
      if (name === e.to) moved = img;
    }
    if (name === e.to && MARK[e.category]) sq.append(el('span', `stamp c-${e.category}`, MARK[e.category]));
    board.append(sq);
  }));

  // La pièce jouée glisse depuis sa case de départ
  if (animate && moved && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const dir = FLIPPED ? -1 : 1;
    const dx = (e.from.charCodeAt(0) - e.to.charCodeAt(0)) * 100 * dir;
    const dy = (e.to[1] - e.from[1]) * 100 * dir;
    moved.parentElement.style.zIndex = 3;
    moved.animate([{ transform: `translate(${dx}%, ${dy}%)` }, { transform: 'none' }], { duration: 170, easing: 'ease-out' });
  }

  $('evalbar').classList.toggle('flipped', FLIPPED);
  $('evalfill').style.height = `${50 + clamp(e.cp) / 20}%`;
  board.setAttribute('role', 'img');
  board.setAttribute('aria-label', e.san ? `Position after ${moveNo(e)} ${e.san}` : 'Starting position');
}

function drawPlates() {
  const fill = (id, side) => {
    const box = $(id);
    box.replaceChildren();
    if (!DATA) return;
    const p = DATA.match.participants.find((x) => x.side === side);
    const pts = { '1-0': ['1', '0'], '0-1': ['0', '1'], '1/2-1/2': ['½', '½'] }[DATA.match.result];
    box.append(el('span', '', [p.title, p.name].filter(Boolean).join(' ')), el('span', 'rating', p.rating ?? ''));
    if (pts) box.append(el('span', 'pts', pts[side === 'white' ? 0 : 1]));
  };
  fill('plateTop', FLIPPED ? 'white' : 'black');
  fill('plateBottom', FLIPPED ? 'black' : 'white');
}

function goTo(i) {
  const next = Math.max(0, Math.min(EVALS.length - 1, i));
  const animate = next === CURRENT + 1;
  CURRENT = next;
  const e = EVALS[CURRENT];
  drawBoard(e, animate);

  const now = $('now');
  now.replaceChildren();
  if (DATA && CURRENT === 0) {
    now.append(el('p', '', 'Use the arrow keys, or click a move, the chart or the article.'));
  } else if (DATA) {
    const line = el('div');
    line.append(el('strong', '', `${moveNo(e)} ${e.san} `), el('span', `kind c-${e.category}`, e.label), ` ${fmtEval(e)}`);
    now.append(line, el('p', '', e.comment));
  }

  document.querySelectorAll('[data-i]').forEach((n) => n.classList.toggle('on', Number(n.dataset.i) === CURRENT));
  const cursor = $('cursor');
  if (cursor) {
    const x = (CURRENT / Math.max(EVALS.length - 1, 1)) * 100;
    cursor.setAttribute('x1', x); cursor.setAttribute('x2', x);
  }
}

// Aller à un coup depuis la colonne de droite (sur mobile, remonte à l'échiquier)
function jump(i) {
  goTo(i);
  if (matchMedia('(max-width: 940px)').matches) $('board').scrollIntoView({ block: 'center', behavior: 'smooth' });
}

document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
  goTo({ first: 0, prev: CURRENT - 1, next: CURRENT + 1, last: EVALS.length - 1 }[b.dataset.go]);
}));
$('flip').addEventListener('click', () => { FLIPPED = !FLIPPED; drawPlates(); drawBoard(EVALS[CURRENT]); });
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, select, [role=tablist], pre')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); goTo(CURRENT + 1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(CURRENT - 1); }
});

// ---------------- Graphique : la part claire = les Blancs ----------------
function drawChart() {
  const x = (i) => (i / Math.max(EVALS.length - 1, 1)) * 100;
  const y = (cp) => 50 - clamp(cp) / 20;
  const pts = EVALS.map((e, i) => `${x(i).toFixed(2)},${y(e.cp).toFixed(2)}`).join(' ');
  const errors = EVALS.map((e, i) => (['mistake', 'blunder'].includes(e.category)
    ? `<line x1="${x(i)}" x2="${x(i)}" y1="0" y2="100" stroke="var(--${e.category})" stroke-width="2" vector-effect="non-scaling-stroke"/>` : '')).join('');
  $('chart').innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Evaluation move by move">
    <rect width="100" height="100" fill="#26352f"/>
    <polygon points="0,100 ${pts} 100,100" fill="#fbfcf8"/>
    <line x1="0" x2="100" y1="50" y2="50" stroke="#7f938a" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>
    ${errors}
    <line id="cursor" y1="0" y2="100" stroke="#f0c750" stroke-width="3" vector-effect="non-scaling-stroke"/></svg>`;
}
$('chart').addEventListener('click', (ev) => {
  const r = ev.currentTarget.getBoundingClientRect();
  goTo(Math.round(((ev.clientX - r.left) / r.width) * (EVALS.length - 1)));
});

// ---------------- Colonne de droite ----------------
function moveRow(e) {
  const row = el('button', 'move');
  row.type = 'button';
  row.dataset.i = e.index;
  const n = el('span', 'n');
  n.append(el('span', `disc ${e.side}`), moveNo(e));
  row.append(n, el('span', 'san', e.san), el('span', `kind c-${e.category}`, e.label), el('span', 'ev', fmtEval(e)), el('span', 'why', e.comment));
  row.addEventListener('click', () => jump(e.index));
  return row;
}

function drawQuality() {
  const box = $('quality');
  const { white, black } = DATA.analysis.counts;
  const [w, b] = DATA.match.participants;
  const max = Math.max(1, ...Object.values(white), ...Object.values(black));
  box.replaceChildren(el('span', 'head l', w.name), el('span'), el('span', 'head r', b.name));
  for (const [key, label] of KINDS) {
    const c = `c-${key}`;
    const bar = (n, side) => { const d = el('span', `bar ${side} ${c}`); d.style.width = `${(n / max) * 100}%`; return d; };
    const nw = white[key] || 0, nb = black[key] || 0;
    box.append(el('span', 'num l', nw), bar(nw, 'l'), el('span', `kind ${c}`, label), bar(nb, 'r'), el('span', 'num', nb));
  }
}

// Phrase de résultat : "X wins on time in 56 moves"
function headline() {
  const { match, analysis } = DATA;
  const [w, b] = match.participants;
  const n = Math.ceil(match.events.length / 2);
  const winner = match.result === '1-0' ? w : match.result === '0-1' ? b : null;
  if (!winner) return match.result === '1/2-1/2' ? `${w.name} and ${b.name} draw in ${n} moves` : `${w.name} vs ${b.name}`;
  const how = { time: 'on time', mate: 'by checkmate', resign: 'by resignation' }[endingKind(match, analysis.evaluations.at(-1))];
  return `${winner.name} wins ${how ? how + ' ' : ''}in ${n} moves`;
}

function subline() {
  const { meta } = DATA.match;
  const tc = /^(\d+)\+(\d+)$/.exec(meta.timeControl || '');
  const clock = tc ? `${Number(tc[1]) / 60}+${tc[2]}` : '';
  const game = meta.timeClass ? `${meta.timeClass[0].toUpperCase()}${meta.timeClass.slice(1)} game${clock ? ` ${clock}` : ''}` : '';
  return [meta.event, meta.variant, game, meta.opening].filter(Boolean).join(', ');
}

function render(data) {
  DATA = data;
  EVALS = data.analysis.evaluations;
  $('headline').textContent = headline();
  setSub(subline());
  $('panel').hidden = $('controls').hidden = false;
  $('intro').hidden = true;
  $('article').replaceChildren();
  $('btnCopy').hidden = true;
  $('articleStatus').textContent = $('articleCheck').textContent = '';
  drawPlates();
  drawChart();
  const key = data.analysis.keyMoments.map(moveRow);
  $('moments').replaceChildren(...(key.length ? key : [el('p', 'note', 'No standout moments in this game.')]));
  drawQuality();
  $('moves').replaceChildren(...EVALS.slice(1).map(moveRow));
  $('json').textContent = JSON.stringify(data, null, 2);
  CURRENT = 0;
  goTo(0);
}

function setSub(text, isError = false) {
  $('subline').textContent = text;
  $('subline').classList.toggle('error', isError);
}

// Coller un PGN dans un champ d'une ligne : on garde les espaces entre les coups
$('gameId').addEventListener('paste', (e) => {
  const text = e.clipboardData.getData('text');
  if (!/[\r\n]/.test(text.trim())) return;
  e.preventDefault();
  $('gameId').value = flattenPgn(text);
  $('gameId').dispatchEvent(new Event('input'));
});

// Un lien Chess.com demande aussi le nom d'un des deux joueurs
const askPlayer = () => {
  const needed = detect($('gameId').value)?.kind === 'chesscom';
  $('playerRow').hidden = !needed;
  return needed;
};
$('gameId').addEventListener('input', askPlayer);

$('file').addEventListener('change', async () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (!file) return;
  if (file.size > 2_000_000) return setSub('This file is too big. Open a PGN with a single game.', true);
  $('gameId').value = flattenPgn(await file.text());
  askPlayer();
  $('form').requestSubmit();
});

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('btn').disabled) return;
  const src = detect($('gameId').value);
  if (!src) return setSub('No game found here. Paste a Lichess or Chess.com link, or the PGN of the game.', true);
  if (src.kind === 'pick') return setSub('Open one game of this event, then copy its link.', true);
  if (askPlayer()) {
    src.player = $('player').value;
    if (!src.player.trim()) {
      $('player').focus();
      return setSub('Type the Chess.com username of one of the two players, then click Analyze.');
    }
  }
  $('btn').disabled = true;
  let engine;
  try {
    const match = await loadGame(src, setSub);
    setSub('Starting Stockfish.');
    engine = await new Engine().init({ chess960: match.meta.variant === 'Chess960' });
    const analysis = await analyzeChess(match, engine, {
      onProgress: (done, total) => setSub(`Stockfish is analyzing move ${Math.ceil(done / 2)} of ${Math.ceil(total / 2)}.`),
    });
    render({ match, analysis });
    // Lien à partager. Un PGN collé n'a pas d'adresse, donc pas de lien.
    const q = new URLSearchParams(src.kind === 'chesscom' ? { game: `chess.com/game/${src.id}`, player: src.player.trim() } : { game: src.id });
    history.replaceState(null, '', src.kind === 'pgn' ? location.pathname : `?${q}`);
    $('share').hidden = src.kind === 'pgn';
  } catch (err) {
    setSub(err instanceof TypeError ? 'Could not connect. Check your internet connection and try again.' : err.message, true);
    console.error(err);
  } finally {
    engine?.quit();
    $('btn').disabled = false;
  }
});

// ---------------- Article ----------------
// Un coup cité ("39…Rxg3", "Nf3") devient un bouton qui montre la position
const CITE = /(?:(\d{1,3})\s?(\.\.\.|…|\.)\s?)?(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)([+#]?)(?!\w)/g;
const bare = (san) => san.replace(/[+#]/g, '');

function findMove(num, dots, san) {
  if (num) {
    const first = EVALS[1].ply - 1; // 0, sauf si la partie part d'une position
    const ply = num * 2 - (dots === '.' ? 1 : 0);
    const hit = [ply, ply % 2 ? ply + 1 : ply - 1].map((p) => p - first).find((k) => EVALS[k]?.san && bare(EVALS[k].san) === san);
    if (hit) return hit;
  }
  const all = EVALS.filter((e) => e.san && bare(e.san) === san);
  if (all.length === 1) return all[0].index;
  // Joué plusieurs fois : on prend celui des moments clés, s'il est seul
  const key = all.filter((e) => DATA.analysis.keyMoments.some((k) => k.index === e.index));
  return key.length === 1 ? key[0].index : null;
}

function linkMoves(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(CITE)) {
    if (m.index && /[\wÀ-ÿ]/.test(text[m.index - 1])) continue;
    const i = findMove(Number(m[1]) || null, m[2], m[3]);
    if (!i) continue;
    const b = el('button', 'cite', m[0]);
    b.type = 'button';
    b.dataset.i = i;
    b.addEventListener('click', () => jump(i));
    out.push(text.slice(last, m.index), b);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

function showArticle(out, lang) {
  const [title, ...rest] = out.text.split('\n').map((l) => l.replace(/\*\*/g, '').trim()).filter(Boolean);
  const box = $('article');
  box.lang = lang;
  box.replaceChildren(el('h2', '', title.replace(/^#+\s*/, '')));
  for (const para of rest) { const p = el('p'); p.append(...linkMoves(para)); box.append(p); }
  $('btnCopy').hidden = false;
  const c = out.check;
  $('articleCheck').className = c.ok ? 'check' : 'check bad';
  $('articleCheck').textContent = c.ok
    ? `Moves, move numbers, time control and titles checked.${out.reviewed ? ' Reviewed by AI.' : ''} The story may still contain a mistake.`
    : `Needs fixing: ${c.warnings.join('; ')}.`;
  $('articleStatus').textContent = `Written by ${out.model}. Click a move to see it on the board.`;
}

$('btnArticle').addEventListener('click', async () => {
  const lang = $('lang').value;
  $('btnArticle').disabled = true;
  $('articleStatus').textContent = 'AI is writing the article.';
  $('articleCheck').textContent = '';
  const { match, analysis } = DATA;
  const ask = async (extra, tries = 2) => {
    const res = await fetch('/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ match, analysis, lang, ...extra }),
    });
    if (res.status === 429) throw new Error('too many requests, try again in a minute');
    const out = await res.json().catch(() => ({}));
    // L'IA est occupée (quota par minute) : on attend le temps demandé, puis on réessaie
    if (res.status === 503 && out.retryAfter && out.retryAfter <= 60 && tries) {
      const before = $('articleStatus').textContent;
      $('articleStatus').textContent = `The AI is busy. Trying again in ${out.retryAfter} seconds.`;
      await new Promise((r) => setTimeout(r, out.retryAfter * 1000));
      $('articleStatus').textContent = before;
      return ask(extra, tries - 1);
    }
    if (!res.ok) throw new Error(out.error || `error ${res.status}`);
    return out;
  };
  try {
    const draft = await ask({ step: 'write' });
    $('articleStatus').textContent = 'Reviewing: the article is being checked against the data.';
    // Si la relecture échoue, on garde le premier jet
    const review = (from) => ask({ step: 'review', draft: from.text }).then((o) => ({ ...o, reviewed: true }), () => from);
    let final = await review(draft);
    if (final.reviewed && !final.check.ok) final = await review(final); // il reste une faute : une dernière relecture
    if (DATA.match === match) showArticle(final, lang); // une autre partie a pu être ouverte entre-temps
  } catch (err) {
    $('articleStatus').textContent = `Could not write the article: ${err.message}`;
  } finally {
    $('btnArticle').disabled = false;
  }
});

// ---------------- Copier l'article ou le lien ----------------
async function copy(button, text) {
  const label = button.dataset.label ||= button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; }
  catch { button.textContent = 'Copy failed'; }
  setTimeout(() => { button.textContent = label; }, 1600);
}
$('btnCopy').addEventListener('click', () =>
  copy($('btnCopy'), [...$('article').children].map((n) => n.textContent).join('\n\n')));
$('share').addEventListener('click', () => copy($('share'), location.href));

// ---------------- Onglets et thème ----------------
const tabs = [...document.querySelectorAll('[role=tab]')];
function openTab(tab) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => openTab(t));
  t.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    const n = tabs[(i + d + tabs.length) % tabs.length];
    openTab(n); n.focus();
  });
});

const isDark = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
const nameTheme = () => { $('theme').textContent = isDark() ? 'Light theme' : 'Dark theme'; };
$('theme').addEventListener('click', () => {
  const t = isDark() ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('theme', t); } catch {}
  nameTheme();
});
nameTheme();
goTo(0);

// Lien partagé (?game=ibV3j65S) : l'analyse démarre toute seule
const shared = new URLSearchParams(location.search);
const sharedGame = shared.get('game') || '';
// Une étude est partagée sous la forme "étude/chapitre"
const sharedValue = /^\w{8}\/\w{8}$/.test(sharedGame) ? `https://lichess.org/study/${sharedGame}` : sharedGame;
if (detect(sharedValue)) {
  $('gameId').value = sharedValue;
  $('player').value = shared.get('player') || '';
  askPlayer();
  $('form').requestSubmit();
}
