/* ===================================
   俄罗斯方块 — game.js
   =================================== */

'use strict';

// ─── Canvas setup ────────────────────────────────────────────────────────────
const boardCanvas = document.getElementById('board');
const ctx         = boardCanvas.getContext('2d');
const nextCanvas  = document.getElementById('next');
const nctx        = nextCanvas.getContext('2d');

const COLS       = 10;
const ROWS       = 20;
const BLOCK      = boardCanvas.width / COLS;   // 30px (or scaled on mobile)
const NEXT_BLOCK = nextCanvas.width / 6;       // preview uses a 6-cell grid

// ─── Piece definitions ───────────────────────────────────────────────────────
// Each piece: array of 4 rotation states, each state = array of [row, col] offsets
const PIECES = {
  I: {
    color: '#00f0f0',
    shapes: [
      [[1,0],[1,1],[1,2],[1,3]],
      [[0,2],[1,2],[2,2],[3,2]],
      [[2,0],[2,1],[2,2],[2,3]],
      [[0,1],[1,1],[2,1],[3,1]],
    ],
  },
  O: {
    color: '#f0f000',
    shapes: [
      [[0,1],[0,2],[1,1],[1,2]],
      [[0,1],[0,2],[1,1],[1,2]],
      [[0,1],[0,2],[1,1],[1,2]],
      [[0,1],[0,2],[1,1],[1,2]],
    ],
  },
  T: {
    color: '#a000f0',
    shapes: [
      [[0,1],[1,0],[1,1],[1,2]],
      [[0,1],[1,1],[1,2],[2,1]],
      [[1,0],[1,1],[1,2],[2,1]],
      [[0,1],[1,0],[1,1],[2,1]],
    ],
  },
  S: {
    color: '#00f000',
    shapes: [
      [[0,1],[0,2],[1,0],[1,1]],
      [[0,1],[1,1],[1,2],[2,2]],
      [[1,1],[1,2],[2,0],[2,1]],
      [[0,0],[1,0],[1,1],[2,1]],
    ],
  },
  Z: {
    color: '#f00000',
    shapes: [
      [[0,0],[0,1],[1,1],[1,2]],
      [[0,2],[1,1],[1,2],[2,1]],
      [[1,0],[1,1],[2,1],[2,2]],
      [[0,1],[1,0],[1,1],[2,0]],
    ],
  },
  J: {
    color: '#0000f0',
    shapes: [
      [[0,0],[1,0],[1,1],[1,2]],
      [[0,1],[0,2],[1,1],[2,1]],
      [[1,0],[1,1],[1,2],[2,2]],
      [[0,1],[1,1],[2,0],[2,1]],
    ],
  },
  L: {
    color: '#f0a000',
    shapes: [
      [[0,2],[1,0],[1,1],[1,2]],
      [[0,1],[1,1],[2,1],[2,2]],
      [[1,0],[1,1],[1,2],[2,0]],
      [[0,0],[0,1],[1,1],[2,1]],
    ],
  },
};

const PIECE_KEYS = Object.keys(PIECES);

// SRS wall-kick offsets for J/L/S/T/Z (non-I, non-O)
const KICKS_JLSTZ = [
  [[0,0],[-1,0],[-1,1],[0,-2],[-1,-2]],  // 0→1
  [[0,0],[1,0],[1,-1],[0,2],[1,2]],       // 1→2
  [[0,0],[1,0],[1,1],[0,-2],[1,-2]],      // 2→3
  [[0,0],[-1,0],[-1,-1],[0,2],[-1,2]],   // 3→0
];
const KICKS_I = [
  [[0,0],[-2,0],[1,0],[-2,-1],[1,2]],    // 0→1
  [[0,0],[-1,0],[2,0],[-1,2],[2,-1]],    // 1→2
  [[0,0],[2,0],[-1,0],[2,1],[-1,-2]],    // 2→3
  [[0,0],[1,0],[-2,0],[1,-2],[-2,1]],    // 3→0
];

// ─── Audio (Web Audio API — no external files) ───────────────────────────────
let audioCtx = null;

function getAudioCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function playTone(freq, duration, type = 'square', volume = 0.15) {
  try {
    const ac  = getAudioCtx();
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ac.currentTime);
    gain.gain.setValueAtTime(volume, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
    osc.start(ac.currentTime);
    osc.stop(ac.currentTime + duration);
  } catch (_) { /* silent fail */ }
}

function playClear(lines) {
  // pitch rises with number of cleared lines
  const freqs = [0, 220, 330, 440, 660];
  const dur   = lines === 4 ? 0.6 : 0.25;
  playTone(freqs[lines] || 220, dur, 'sawtooth', 0.18);
}

function playLand() {
  playTone(120, 0.06, 'square', 0.12);
}

function playGameOver() {
  // descending tone
  try {
    const ac = getAudioCtx();
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(440, ac.currentTime);
    osc.frequency.exponentialRampToValueAtTime(55, ac.currentTime + 0.8);
    gain.gain.setValueAtTime(0.2, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.9);
    osc.start(ac.currentTime);
    osc.stop(ac.currentTime + 1);
  } catch (_) { /* silent fail */ }
}

// ─── Game state ──────────────────────────────────────────────────────────────
let board   = [];
let current = null;  // { key, shape, rotation, row, col }
let next    = null;
let score   = 0;
let level   = 1;
let lines   = 0;
let running = false;
let paused  = false;
let lastTime = 0;
let dropAccum = 0;
let animId  = null;

// ─── DOM refs ────────────────────────────────────────────────────────────────
const scoreEl   = document.getElementById('score');
const levelEl   = document.getElementById('level');
const linesEl   = document.getElementById('lines');
const startBtn  = document.getElementById('startBtn');
const pauseBtn  = document.getElementById('pauseBtn');
const overlay   = document.getElementById('overlay');
const ovTitle   = document.getElementById('overlayTitle');
const ovScore   = document.getElementById('overlayScore');
const ovBtn     = document.getElementById('overlayBtn');

// ─── Board helpers ───────────────────────────────────────────────────────────
function createBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}

function inBounds(row, col) {
  return row >= 0 && row < ROWS && col >= 0 && col < COLS;
}

function getShape(key, rotation) {
  return PIECES[key].shapes[rotation];
}

function getCells(key, rotation, row, col) {
  return getShape(key, rotation).map(([dr, dc]) => [row + dr, col + dc]);
}

function collides(key, rotation, row, col) {
  return getCells(key, rotation, row, col).some(([r, c]) => {
    if (!inBounds(r, c)) return true;
    return board[r][c] !== null;
  });
}

// ─── Piece creation ──────────────────────────────────────────────────────────
function randomKey() {
  return PIECE_KEYS[Math.floor(Math.random() * PIECE_KEYS.length)];
}

function spawnPiece(key) {
  return { key, rotation: 0, row: 0, col: 3 };
}

function spawnNext() {
  current = spawnPiece(next ? next.key : randomKey());
  next    = spawnPiece(randomKey());
}

// ─── Ghost piece ─────────────────────────────────────────────────────────────
function getGhostRow() {
  let r = current.row;
  while (!collides(current.key, current.rotation, r + 1, current.col)) r++;
  return r;
}

// ─── Movement ────────────────────────────────────────────────────────────────
function moveLeft() {
  if (!collides(current.key, current.rotation, current.row, current.col - 1)) {
    current.col--;
  }
}

function moveRight() {
  if (!collides(current.key, current.rotation, current.row, current.col + 1)) {
    current.col++;
  }
}

function softDrop(awardPoints = true) {
  if (!collides(current.key, current.rotation, current.row + 1, current.col)) {
    current.row++;
    if (awardPoints) {
      score++;
      updateUI();
    }
    return true;
  }
  return false;
}

function hardDrop() {
  const ghostRow = getGhostRow();
  score += (ghostRow - current.row) * 2;
  current.row = ghostRow;
  updateUI();
  lockPiece();
  draw();
}

function rotateCW() {
  if (current.key === 'O') return;

  const newRot = (current.rotation + 1) % 4;
  const kicks  = current.key === 'I' ? KICKS_I : KICKS_JLSTZ;
  const kickSet = kicks[current.rotation] || [[0,0]];

  for (const [dr, dc] of kickSet) {
    if (!collides(current.key, newRot, current.row + dr, current.col + dc)) {
      current.rotation = newRot;
      current.row += dr;
      current.col += dc;
      return;
    }
  }
}

// ─── Locking ─────────────────────────────────────────────────────────────────
function lockPiece() {
  const cells = getCells(current.key, current.rotation, current.row, current.col);
  for (const [r, c] of cells) {
    if (r < 0) { triggerGameOver(); return; }
    board[r][c] = PIECES[current.key].color;
  }
  playLand();
  const cleared = clearLines();
  if (cleared > 0) {
    playClear(cleared);
    const points = [0, 100, 300, 500, 800][cleared] * level;
    score += points;
    lines += cleared;
    level = Math.floor(lines / 10) + 1;
  }
  updateUI();
  spawnNext();
  if (collides(current.key, current.rotation, current.row, current.col)) {
    triggerGameOver();
  }
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(cell => cell !== null)) {
      board.splice(r, 1);
      board.unshift(Array(COLS).fill(null));
      cleared++;
      r++; // re-check same index
    }
  }
  return cleared;
}

// ─── Drop interval ───────────────────────────────────────────────────────────
function dropInterval() {
  // ms per row: 1000 at level 1, decreases, minimum 80ms
  return Math.max(80, 1000 - (level - 1) * 80);
}

// ─── Game loop ───────────────────────────────────────────────────────────────
function gameLoop(timestamp) {
  if (!running) {
    animId = null;
    return;
  }

  if (paused) {
    lastTime = timestamp;
    animId = requestAnimationFrame(gameLoop);
    return;
  }

  const delta = timestamp - lastTime;
  lastTime = timestamp;
  dropAccum += delta;

  if (dropAccum >= dropInterval()) {
    dropAccum = 0;
    if (!softDrop(false)) {
      lockPiece();
    }
  }

  draw();
  animId = requestAnimationFrame(gameLoop);
}

// ─── Drawing ─────────────────────────────────────────────────────────────────
function drawBlock(context, x, y, size, color, alpha = 1) {
  context.save();
  context.globalAlpha = alpha;

  // Main fill
  context.fillStyle = color;
  context.fillRect(x + 1, y + 1, size - 2, size - 2);

  // Highlight (top-left)
  context.fillStyle = 'rgba(255,255,255,0.25)';
  context.fillRect(x + 1, y + 1, size - 2, 4);
  context.fillRect(x + 1, y + 1, 4, size - 2);

  // Shadow (bottom-right)
  context.fillStyle = 'rgba(0,0,0,0.3)';
  context.fillRect(x + 1, y + size - 5, size - 2, 4);
  context.fillRect(x + size - 5, y + 1, 4, size - 2);

  context.restore();
}

function drawGrid() {
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth   = 0.5;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      ctx.strokeRect(c * BLOCK, r * BLOCK, BLOCK, BLOCK);
    }
  }
}

function drawBoard() {
  ctx.clearRect(0, 0, boardCanvas.width, boardCanvas.height);
  drawGrid();

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c]) {
        drawBlock(ctx, c * BLOCK, r * BLOCK, BLOCK, board[r][c]);
      }
    }
  }
}

function drawGhost() {
  const ghostRow = getGhostRow();
  if (ghostRow === current.row) return;
  const cells = getCells(current.key, current.rotation, ghostRow, current.col);
  const color = PIECES[current.key].color;
  for (const [r, c] of cells) {
    if (r >= 0) drawBlock(ctx, c * BLOCK, r * BLOCK, BLOCK, color, 0.18);
  }
}

function drawCurrent() {
  const cells = getCells(current.key, current.rotation, current.row, current.col);
  const color = PIECES[current.key].color;
  for (const [r, c] of cells) {
    if (r >= 0) drawBlock(ctx, c * BLOCK, r * BLOCK, BLOCK, color);
  }
}

function drawNext() {
  nctx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  if (!next) return;

  const shape = getShape(next.key, 0);
  const color = PIECES[next.key].color;
  // Center in a 4×4 grid within the 6-cell canvas
  const offsetX = (nextCanvas.width  - 4 * NEXT_BLOCK) / 2;
  const offsetY = (nextCanvas.height - 4 * NEXT_BLOCK) / 2;

  for (const [dr, dc] of shape) {
    drawBlock(nctx, offsetX + dc * NEXT_BLOCK, offsetY + dr * NEXT_BLOCK, NEXT_BLOCK, color);
  }
}

function draw() {
  drawBoard();
  if (current) {
    drawGhost();
    drawCurrent();
  }
  drawNext();
}

// ─── UI helpers ──────────────────────────────────────────────────────────────
function updateUI() {
  scoreEl.textContent = score.toLocaleString();
  levelEl.textContent = level;
  linesEl.textContent = lines;
}

function showOverlay(title, scoreText) {
  ovTitle.textContent = title;
  ovScore.textContent = scoreText || '';
  overlay.classList.remove('hidden');
}

function hideOverlay() {
  overlay.classList.add('hidden');
}

// ─── Game start / over ───────────────────────────────────────────────────────
function startGame() {
  board    = createBoard();
  score    = 0;
  level    = 1;
  lines    = 0;
  dropAccum = 0;
  paused   = false;
  running  = true;
  next     = null;
  spawnNext();
  updateUI();
  hideOverlay();
  ovBtn.textContent = '再来一局';
  startBtn.disabled = true;
  pauseBtn.disabled = false;
  pauseBtn.textContent = '暂停';
  if (animId) cancelAnimationFrame(animId);
  lastTime = performance.now();
  animId = requestAnimationFrame(gameLoop);
}

function triggerGameOver() {
  running = false;
  current = null;
  playGameOver();
  pauseBtn.disabled = true;
  startBtn.disabled = false;
  ovBtn.textContent = '再来一局';
  draw();
  showOverlay('游戏结束', `最终得分：${score.toLocaleString()}`);
}

function togglePause() {
  if (!running) return;
  paused = !paused;
  pauseBtn.textContent = paused ? '继续' : '暂停';
  if (paused) {
    showOverlay('已暂停', '按 P 或点击继续');
    ovBtn.textContent = '继续';
  } else {
    hideOverlay();
    ovBtn.textContent = '再来一局';
    lastTime = performance.now();
    dropAccum = 0;
  }
}

// ─── Input — keyboard ────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (!running && e.code !== 'KeyP') return;

  switch (e.code) {
    case 'ArrowLeft':  e.preventDefault(); if (!paused) moveLeft();  draw(); break;
    case 'ArrowRight': e.preventDefault(); if (!paused) moveRight(); draw(); break;
    case 'ArrowUp':    e.preventDefault(); if (!paused) { rotateCW(); draw(); } break;
    case 'ArrowDown':  e.preventDefault(); if (!paused) { softDrop(); draw(); } break;
    case 'Space':      e.preventDefault(); if (!paused) hardDrop(); break;
    case 'KeyP':       togglePause(); break;
  }
});

// ─── Input — touch ───────────────────────────────────────────────────────────
let touchStartX = 0;
let touchStartY = 0;
const SWIPE_THRESHOLD = 30;

boardCanvas.addEventListener('touchstart', e => {
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
  e.preventDefault();
}, { passive: false });

boardCanvas.addEventListener('touchend', e => {
  if (!running || paused) return;
  const dx = e.changedTouches[0].clientX - touchStartX;
  const dy = e.changedTouches[0].clientY - touchStartY;

  if (Math.abs(dx) > Math.abs(dy)) {
    // Horizontal swipe
    if (Math.abs(dx) > SWIPE_THRESHOLD) {
      if (dx > 0) moveRight(); else moveLeft();
    } else {
      // Tap → rotate
      rotateCW();
    }
  } else {
    // Vertical swipe
    if (dy < -SWIPE_THRESHOLD) {
      rotateCW();
    } else if (dy > SWIPE_THRESHOLD) {
      hardDrop();
    }
  }
  draw();
  e.preventDefault();
}, { passive: false });

// ─── Button listeners ────────────────────────────────────────────────────────
startBtn.addEventListener('click', startGame);
pauseBtn.addEventListener('click', togglePause);
ovBtn.addEventListener('click', () => {
  if (paused) {
    togglePause();
  } else {
    startGame();
  }
});

// ─── Initial draw (empty board) ───────────────────────────────────────────────
board = createBoard();
draw();
