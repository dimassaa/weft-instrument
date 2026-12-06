'use strict';

/* -------------------------------------------------------------------------
   WEFT
   A 10 × 16 woven score. Each stitch is a note; each yarn colour is a voice.
   Everything is drawn and synthesised in the browser. No assets, no network.
   ------------------------------------------------------------------------- */

const canvas = document.getElementById('loom');
let ctx = canvas.getContext('2d');
const hint = document.getElementById('hint');
const playBtn = document.getElementById('play');
const tempoInput = document.getElementById('tempo');
const tempoOut = document.getElementById('tempoOut');
const dyes = document.getElementById('dyes');
const randomBtn = document.getElementById('random');
const saveBtn = document.getElementById('save');
const clearBtn = document.getElementById('clear');

const W = 900;
const H = 620;
const COLS = 10;
const ROWS = 16;

const OPEN = { x: 80, y: 58, w: 740, h: 500 };
const GRID = { x: 130, y: 96, w: 640, h: 432 };
const CW = GRID.w / COLS;
const RH = GRID.h / ROWS;
const CELL_W = 52;
const CELL_H = 19.5;

const DPR = Math.min(2, window.devicePixelRatio || 1);
canvas.width = W * DPR;
canvas.height = H * DPR;
ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

/* -------------------------------------------------------------------------
   Materials
   ------------------------------------------------------------------------- */

const COLOURS = [
  { name: 'amber harp', hex: '#e4ac55', light: '#f7d99e', dark: '#a56824' },
  { name: 'rose glass', hex: '#dc8ea2', light: '#f3c2cd', dark: '#9a4d61' },
  { name: 'sage wood', hex: '#95b67c', light: '#c8dcb5', dark: '#5c7b49' },
  { name: 'indigo air', hex: '#8197d4', light: '#b8c6ef', dark: '#4b5d96' },
  { name: 'bone mute',  hex: '#ded1b9', light: '#f7efdf', dark: '#9d9078' },
];

const NOTES = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33, 698.46, 783.99, 880.0, 1046.5];

/* The demo is deliberately sparse. The generated pad carries the harmony;
   the stitches are a melody that can be pulled out and re-woven. */
const DEMO = [
  [[0, 2], [3, 0], [6, 1]],
  [[5, 0]],
  [[4, 0], [8, 3]],
  [[3, 0], [7, 1]],
  [[1, 2], [4, 0], [6, 1]],
  [[5, 0]],
  [[1, 2], [3, 0]],
  [[8, 1]],
  [[1, 2], [4, 0], [7, 1]],
  [[3, 0]],
  [[2, 2], [5, 0]],
  [[6, 1]],
  [[2, 2], [4, 0], [8, 1]],
  [[5, 0]],
  [[3, 0], [7, 1]],
  [[0, 2], [4, 0], [7, 1]],
];

/* -------------------------------------------------------------------------
   State
   ------------------------------------------------------------------------- */

let pattern = makeEmptyPattern();
let selectedColour = 0;
let bpm = 96;
let rowDur = 60 / bpm / 2;
let playing = false;

let hover = null;
let stroke = null;
let history = [];

let flashes = makeGrid(0);
let particles = [];
let ripples = [];
let STITCH_TILES = [];
let FRAME_LAYER = null;
let VIGNETTE_LAYER = null;

/* Audio */
let ac = null;
let inputBus = null;
let sessionBus = null;
let outputGain = null;
let limiter = null;
let reverb = null;
let noiseBuffer = null;
let schedulerId = null;

/* Playback clock. Absolute row, not modulo: the pattern wraps, the clock does not. */
let anchorAbsRow = 0;
let anchorTime = 0;
let nextIndex = 0;
let nextTime = 0;
let lastTick = null;
let sweptColumns = new Set();

/* -------------------------------------------------------------------------
   Small helpers
   ------------------------------------------------------------------------- */

function makeEmptyPattern() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}

function makeGrid(value) {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(value));
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function cellRect(row, col) {
  return {
    x: GRID.x + col * CW + (CW - CELL_W) / 2,
    y: GRID.y + row * RH + (RH - CELL_H) / 2,
    w: CELL_W,
    h: CELL_H,
    cx: GRID.x + col * CW + CW / 2,
    cy: GRID.y + row * RH + RH / 2,
  };
}

function roundRectPath(x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillRoundRect(x, y, w, h, r, fill) {
  roundRectPath(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function patternSnapshot() {
  return pattern.map((row) => row.map((cell) => (cell ? cell.voice : null)));
}

function pushHistory() {
  history.push(patternSnapshot());
  if (history.length > 40) history.shift();
}

function restoreSnapshot(snapshot) {
  pattern = snapshot.map((row) => row.map((voice) => (voice === null ? null : { voice })));
}

function loadDemo() {
  pattern = makeEmptyPattern();
  for (let r = 0; r < ROWS; r += 1) {
    for (const [c, voice] of DEMO[r]) {
      pattern[r][c] = { voice };
    }
  }
}

/* -------------------------------------------------------------------------
   Audio: a small room, a plucked string, a glass, a log, a breath.
   ------------------------------------------------------------------------- */

function makeImpulse(seconds, decay) {
  const length = Math.floor(ac.sampleRate * seconds);
  const buffer = ac.createBuffer(2, length, ac.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
    }
  }
  return buffer;
}

function makeNoise(seconds) {
  const length = Math.floor(ac.sampleRate * seconds);
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function initAudio() {
  if (ac) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  ac = new Ctx();

  outputGain = ac.createGain();
  outputGain.gain.value = 2.8;

  const compressor = ac.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 20;
  compressor.ratio.value = 3.5;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.28;

  inputBus = ac.createGain();
  inputBus.gain.value = 1;

  const dry = ac.createGain();
  dry.gain.value = 0.88;
  inputBus.connect(dry);
  dry.connect(compressor);

  reverb = ac.createConvolver();
  reverb.buffer = makeImpulse(2.8, 3.1);

  const reverbFilter = ac.createBiquadFilter();
  reverbFilter.type = 'lowpass';
  reverbFilter.frequency.value = 4300;
  reverbFilter.Q.value = 0.4;

  const wet = ac.createGain();
  wet.gain.value = 0.4;
  inputBus.connect(reverbFilter);
  reverbFilter.connect(reverb);
  reverb.connect(wet);
  wet.connect(compressor);

  compressor.connect(outputGain);

  // A very gentle final limiter protects the mix when every stitch is lit.
  limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 14;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.16;

  outputGain.connect(limiter);
  limiter.connect(ac.destination);

  noiseBuffer = makeNoise(0.08);
}

function unlockAudio() {
  if (!ac) initAudio();
  if (ac && ac.state === 'suspended') ac.resume();
}

const VOICES = [
  {
    attack: 0.006,
    decay: 1.15,
    filter: 3200,
    parts: [[1, 0.95, 'triangle'], [2.01, 0.2, 'sine'], [3.02, 0.055, 'sine']],
  },
  {
    attack: 0.003,
    decay: 1.9,
    filter: 7600,
    parts: [[1, 0.72, 'sine'], [2.76, 0.2, 'sine'], [5.4, 0.055, 'sine']],
  },
  {
    attack: 0.003,
    decay: 0.48,
    filter: 2600,
    parts: [[1, 0.86, 'sine'], [3.93, 0.18, 'sine'], [7.1, 0.04, 'sine']],
  },
  {
    attack: 0.11,
    decay: 1.55,
    filter: 4400,
    vibrato: true,
    parts: [[1, 0.6, 'sine'], [2, 0.07, 'triangle'], [3, 0.025, 'sine']],
  },
  {
    attack: 0.004,
    decay: 0.34,
    filter: 1100,
    parts: [[1, 0.82, 'triangle'], [2.02, 0.15, 'sine']],
  },
];

function playVoice(freq, voiceIndex, when, amp, pan, destination) {
  if (!ac || !destination) return;
  const voice = VOICES[voiceIndex] || VOICES[0];
  const start = Math.max(when, ac.currentTime + 0.005);

  const noteGain = ac.createGain();
  noteGain.gain.setValueAtTime(0.0001, start);
  noteGain.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), start + voice.attack);
  noteGain.gain.exponentialRampToValueAtTime(0.0001, start + voice.decay);

  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(voice.filter, start);
  filter.frequency.exponentialRampToValueAtTime(Math.max(300, voice.filter * 0.55), start + voice.decay);
  filter.Q.value = 0.55;

  const panner = ac.createStereoPanner();
  panner.pan.value = clamp(pan, -1, 1);

  noteGain.connect(filter);
  filter.connect(panner);
  panner.connect(destination);

  const oscillators = [];
  for (const [multiple, level, type] of voice.parts) {
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq * multiple, start);
    osc.detune.value = (Math.random() - 0.5) * 5;
    const partialGain = ac.createGain();
    partialGain.gain.value = level;
    osc.connect(partialGain);
    partialGain.connect(noteGain);
    osc.start(start);
    osc.stop(start + voice.decay + 0.08);
    oscillators.push(osc);
  }

  if (voice.vibrato) {
    const lfo = ac.createOscillator();
    const lfoGain = ac.createGain();
    lfo.frequency.value = 4.7 + Math.random() * 0.7;
    lfoGain.gain.value = 3.6;
    for (const osc of oscillators) lfoGain.connect(osc.detune);
    lfo.connect(lfoGain);
    lfo.start(start);
    lfo.stop(start + voice.decay + 0.08);
  }

  if (voiceIndex !== 3) {
    playPick(start, pan, destination, voiceIndex === 2 ? 0.007 : 0.0045);
  }
}

function playPick(when, pan, destination, amp) {
  if (!ac || !noiseBuffer) return;
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 1400;
  const gain = ac.createGain();
  const panner = ac.createStereoPanner();
  panner.pan.value = clamp(pan, -1, 1);
  gain.gain.setValueAtTime(amp, when);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.035);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(panner);
  panner.connect(destination);
  src.start(when);
  src.stop(when + 0.06);
}

const PROGRESSION = [
  {
    name: 'Dm7',
    root: 73.416,
    pad: [146.832, 174.614, 220.0, 261.626],
  },
  {
    name: 'Bbmaj7',
    root: 58.27,
    pad: [116.541, 146.832, 174.614, 220.0],
  },
  {
    name: 'F6',
    root: 87.307,
    pad: [87.307, 110.0, 130.813, 146.832],
  },
  {
    name: 'C6',
    root: 65.406,
    pad: [130.813, 164.814, 196.0, 220.0],
  },
];

function schedulePad(chordIndex, when, destination) {
  if (!ac || !destination) return;
  const chord = PROGRESSION[chordIndex % PROGRESSION.length];
  const duration = rowDur * 4.25;
  for (let i = 0; i < chord.pad.length; i += 1) {
    const freq = chord.pad[i];
    const osc = ac.createOscillator();
    osc.type = i < 2 ? 'triangle' : 'sine';
    osc.frequency.value = freq;
    osc.detune.value = (Math.random() - 0.5) * 5;

    const gain = ac.createGain();
    const level = 0.0135 / (1 + i * 0.18);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(level, when + Math.min(0.6, rowDur * 1.4));
    gain.gain.setValueAtTime(level, when + duration * 0.72);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900 + i * 140;
    filter.Q.value = 0.3;

    const panner = ac.createStereoPanner();
    panner.pan.value = -0.5 + (i / (chord.pad.length - 1)) * 1.0;

    osc.connect(gain);
    gain.connect(filter);
    filter.connect(panner);
    panner.connect(destination);
    osc.start(when);
    osc.stop(when + duration + 0.1);
  }
}

function scheduleBass(chordIndex, when, destination) {
  if (!ac || !destination) return;
  const chord = PROGRESSION[chordIndex % PROGRESSION.length];
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = chord.root;
  const gain = ac.createGain();
  const duration = rowDur * 3.2;
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(0.08, when + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  const panner = ac.createStereoPanner();
  panner.pan.value = 0;
  osc.connect(gain);
  gain.connect(panner);
  panner.connect(destination);
  osc.start(when);
  osc.stop(when + duration + 0.05);
}

function scheduleTick(when, strong, destination) {
  if (!ac || !noiseBuffer || !destination) return;
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = strong ? 2300 : 3600;
  filter.Q.value = 1.4;
  const gain = ac.createGain();
  const level = strong ? 0.012 : 0.005;
  gain.gain.setValueAtTime(level, when);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.035);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  src.start(when);
  src.stop(when + 0.05);
}

function scheduleRow(row, when, destination) {
  if (row % 4 === 0) {
    const chordIndex = row / 4;
    schedulePad(chordIndex, when, destination);
    scheduleBass(chordIndex, when, destination);
  }
  scheduleTick(when, row % 4 === 0, destination);

  const cells = pattern[row];
  if (!cells) return;

  for (let c = 0; c < COLS; c += 1) {
    const cell = cells[c];
    if (!cell) continue;
    const delay = rowDur * 0.78 * ((c + 0.5) / COLS);
    const pan = (c / (COLS - 1)) * 1.3 - 0.65;
    const amp = 0.075 * (1 - c * 0.013);
    playVoice(NOTES[c], cell.voice, when + delay, amp, pan, destination);
  }
}

function scheduleAhead() {
  if (!playing || !ac) return;
  const horizon = ac.currentTime + 0.24;
  while (nextTime < horizon) {
    scheduleRow(nextIndex % ROWS, nextTime, sessionBus);
    nextIndex += 1;
    nextTime += rowDur;
  }
}

async function togglePlay() {
  unlockAudio();
  if (ac && ac.state === 'suspended') await ac.resume();
  if (playing) stopPlayback();
  else startPlayback();
}

function startPlayback() {
  if (!ac) unlockAudio();
  if (!ac) return;
  if (ac.state === 'suspended') ac.resume();
  if (playing) return;

  if (sessionBus) {
    try { sessionBus.disconnect(); } catch (err) { /* already disconnected */ }
  }
  sessionBus = ac.createGain();
  sessionBus.gain.value = 1;
  sessionBus.connect(inputBus);

  playing = true;
  anchorAbsRow = 0;
  anchorTime = ac.currentTime + 0.12;
  nextIndex = 0;
  nextTime = anchorTime;
  lastTick = null;
  sweptColumns.clear();
  flashes = makeGrid(0);
  updatePlayUI();
  scheduleAhead();
  schedulerId = window.setInterval(scheduleAhead, 25);
  hint.classList.add('gone');
}

function stopPlayback() {
  if (!playing) return;
  playing = false;
  if (schedulerId) {
    window.clearInterval(schedulerId);
    schedulerId = null;
  }
  if (sessionBus && ac) {
    const now = ac.currentTime;
    const oldBus = sessionBus;
    sessionBus = null;
    oldBus.gain.cancelScheduledValues(now);
    oldBus.gain.setValueAtTime(oldBus.gain.value, now);
    oldBus.gain.linearRampToValueAtTime(0.0001, now + 0.22);
    window.setTimeout(() => {
      try { oldBus.disconnect(); } catch (err) { /* no-op */ }
    }, 420);
  }
  lastTick = null;
  updatePlayUI();
}

function updatePlayUI() {
  playBtn.classList.toggle('playing', playing);
  playBtn.setAttribute('aria-label', playing ? 'Stop the woven song' : 'Play the woven song');
  playBtn.querySelector('.play-text').textContent = playing ? 'rest' : 'weave';
}

function tempoChanged() {
  const newRowDur = 60 / bpm / 2;
  if (playing && ac) {
    const now = ac.currentTime;
    const absolute = anchorAbsRow + Math.max(0, now - anchorTime) / rowDur;
    const base = Math.floor(absolute);
    const fraction = absolute - base;
    rowDur = newRowDur;
    anchorAbsRow = base;
    anchorTime = now - fraction * rowDur;
    nextIndex = base + 1;
    nextTime = anchorTime + rowDur;
    lastTick = null;
  } else {
    rowDur = newRowDur;
  }
  updateTempoFill();
}

function updateTempoFill() {
  const fraction = (bpm - 60) / (140 - 60);
  tempoInput.style.setProperty('--played', `${fraction * 100}%`);
}

/* -------------------------------------------------------------------------
   Pattern actions
   ------------------------------------------------------------------------- */

function paintCell(row, col, mode) {
  if (row < 0 || row >= ROWS || col < 0 || col >= COLS) return;
  const existing = pattern[row][col];
  if (mode === 'erase') {
    if (existing) {
      pattern[row][col] = null;
      flashes[row][col] = Math.max(flashes[row][col], 0.35);
    }
    return;
  }

  if (!existing || existing.voice !== selectedColour) {
    pattern[row][col] = { voice: selectedColour };
    flashes[row][col] = 1;
    const rect = cellRect(row, col);
    spawnBurst(rect.cx, rect.cy, COLOURS[selectedColour].light, 3);
    addRipple(rect.cx, rect.cy, COLOURS[selectedColour].hex);
    if (ac) {
      const pan = (col / (COLS - 1)) * 1.3 - 0.65;
      playVoice(NOTES[col], selectedColour, ac.currentTime + 0.01, 0.05, pan, inputBus);
    }
  }
}

function paintRange(row, fromCol, toCol, mode) {
  const step = fromCol <= toCol ? 1 : -1;
  for (let c = fromCol; c !== toCol + step; c += step) {
    paintCell(row, c, mode);
  }
}

function randomPattern() {
  pushHistory();
  pattern = makeEmptyPattern();
  flashes = makeGrid(0);

  const chordTones = [
    [0, 3, 6],
    [1, 4, 6],
    [1, 3, 7],
    [2, 4, 8],
  ];
  const passing = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

  for (let r = 0; r < ROWS; r += 1) {
    const chord = chordTones[Math.floor(r / 4)];
    const isDownbeat = r % 4 === 0;
    const isSecond = r % 4 === 2;
    const density = isDownbeat ? 0.96 : isSecond ? 0.62 : 0.42;

    if (Math.random() < density) {
      const c = chord[Math.floor(Math.random() * chord.length)];
      pattern[r][c] = { voice: voiceForColumn(c) };
    }
    if (Math.random() < (isDownbeat ? 0.65 : 0.28)) {
      const c = chord[Math.floor(Math.random() * chord.length)];
      pattern[r][c] = { voice: voiceForColumn(c) };
    }
    if (Math.random() < 0.14) {
      const c = passing[Math.floor(Math.random() * passing.length)];
      if (!pattern[r][c]) pattern[r][c] = { voice: Math.random() < 0.55 ? 3 : voiceForColumn(c) };
    }
  }
}

function voiceForColumn(col) {
  if (col <= 2) return Math.random() < 0.16 ? 4 : 2;
  if (col <= 5) return Math.random() < 0.1 ? 3 : 0;
  return Math.random() < 0.18 ? 3 : 1;
}

function clearPattern() {
  if (!pattern.some((row) => row.some(Boolean))) return;
  pushHistory();
  pattern = makeEmptyPattern();
  flashes = makeGrid(0);
}

function undo() {
  if (!history.length) return;
  restoreSnapshot(history.pop());
  flashes = makeGrid(0);
}

/* -------------------------------------------------------------------------
   Pointer interaction
   ------------------------------------------------------------------------- */

function pointerToCanvas(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * W,
    y: ((event.clientY - rect.top) / rect.height) * H,
  };
}

function pointToCell(x, y) {
  if (x < GRID.x || x > GRID.x + GRID.w || y < GRID.y || y > GRID.y + GRID.h) return null;
  return {
    row: clamp(Math.floor((y - GRID.y) / RH), 0, ROWS - 1),
    col: clamp(Math.floor((x - GRID.x) / CW), 0, COLS - 1),
  };
}

function columnFromX(x) {
  return clamp(Math.floor((x - GRID.x) / CW), 0, COLS - 1);
}

canvas.addEventListener('pointerdown', (event) => {
  const p = pointerToCanvas(event);
  const cell = pointToCell(p.x, p.y);
  if (!cell) return;
  event.preventDefault();
  unlockAudio();
  canvas.setPointerCapture(event.pointerId);
  canvas.focus();

  pushHistory();
  const mode = pattern[cell.row][cell.col] ? 'erase' : 'paint';
  stroke = { row: cell.row, col: cell.col, mode };
  hover = cell;
  paintCell(cell.row, cell.col, mode);
  hint.classList.add('gone');
});

canvas.addEventListener('pointermove', (event) => {
  const p = pointerToCanvas(event);
  if (stroke) {
    const col = columnFromX(p.x);
    paintRange(stroke.row, stroke.col, col, stroke.mode);
    stroke.col = col;
    hover = { row: stroke.row, col };
  } else {
    hover = pointToCell(p.x, p.y);
  }
});

function endStroke(event) {
  if (!stroke) return;
  stroke = null;
  if (event && event.pointerId !== undefined) {
    try { canvas.releasePointerCapture(event.pointerId); } catch (err) { /* no-op */ }
  }
}

canvas.addEventListener('pointerup', endStroke);
canvas.addEventListener('pointercancel', endStroke);
canvas.addEventListener('pointerleave', () => {
  if (!stroke) hover = null;
});

canvas.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  const p = pointerToCanvas(event);
  const cell = pointToCell(p.x, p.y);
  if (!cell) return;
  pushHistory();
  pattern[cell.row][cell.col] = null;
  flashes[cell.row][cell.col] = 0.5;
});

/* -------------------------------------------------------------------------
   UI wiring
   ------------------------------------------------------------------------- */

COLOURS.forEach((colour, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dye';
  button.style.setProperty('--dye', colour.hex);
  button.dataset.colour = String(index);
  button.title = colour.name;
  button.setAttribute('aria-label', colour.name);
  button.setAttribute('aria-pressed', index === selectedColour ? 'true' : 'false');
  button.addEventListener('click', () => {
    selectedColour = index;
    for (const dye of dyes.querySelectorAll('.dye')) {
      dye.classList.toggle('active', Number(dye.dataset.colour) === selectedColour);
      dye.setAttribute('aria-pressed', Number(dye.dataset.colour) === selectedColour ? 'true' : 'false');
    }
    unlockAudio();
  });
  dyes.appendChild(button);
});
dyes.firstElementChild.classList.add('active');

playBtn.addEventListener('click', togglePlay);

tempoInput.addEventListener('input', () => {
  bpm = Number(tempoInput.value);
  tempoOut.textContent = String(bpm);
  tempoChanged();
});

randomBtn.addEventListener('click', () => {
  unlockAudio();
  randomPattern();
  hint.classList.add('gone');
});

clearBtn.addEventListener('click', () => {
  unlockAudio();
  clearPattern();
});

saveBtn.addEventListener('click', () => {
  saveBtn.disabled = true;
  canvas.toBlob((blob) => {
    saveBtn.disabled = false;
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `weft-${stamp}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);

    const label = saveBtn.querySelector('span');
    const original = label.textContent;
    label.textContent = 'kept';
    saveBtn.classList.add('saved');
    window.setTimeout(() => {
      label.textContent = original;
      saveBtn.classList.remove('saved');
    }, 1200);
  }, 'image/png');
});

window.addEventListener('keydown', (event) => {
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (event.code === 'Space') {
    event.preventDefault();
    togglePlay();
  } else if (event.key === 'r' || event.key === 'R') {
    event.preventDefault();
    unlockAudio();
    randomPattern();
  } else if (event.key === 'Backspace' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z')) {
    event.preventDefault();
    undo();
  }
});

/* -------------------------------------------------------------------------
   Draw
   ------------------------------------------------------------------------- */

function playheadPosition() {
  if (!playing || !ac) return null;
  const now = ac.currentTime;
  if (now < anchorTime) return { row: 0, progress: 0, abs: anchorAbsRow, tick: anchorAbsRow };
  const absolute = anchorAbsRow + (now - anchorTime) / rowDur;
  const tick = Math.floor(absolute);
  return {
    row: ((tick % ROWS) + ROWS) % ROWS,
    progress: absolute - tick,
    abs: absolute,
    tick,
  };
}

function spawnBurst(x, y, colour, count) {
  for (let i = 0; i < count; i += 1) {
    particles.push({
      x: x + (Math.random() - 0.5) * 18,
      y: y + (Math.random() - 0.5) * 6,
      vx: (Math.random() - 0.5) * 16,
      vy: -8 - Math.random() * 22,
      life: 0.55 + Math.random() * 0.45,
      maxLife: 1,
      colour,
      size: 0.8 + Math.random() * 1.7,
    });
  }
  if (particles.length > 260) particles = particles.slice(-260);
}

function addRipple(x, y, colour) {
  ripples.push({ x, y, colour, age: 0, life: 0.7, maxRadius: 25 + Math.random() * 12 });
  if (ripples.length > 40) ripples.shift();
}

function updateAndDrawParticles(dt) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    p.vy += 11 * dt;
    p.vx *= 0.985;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const alpha = Math.min(1, p.life * 1.8);
    ctx.globalAlpha = alpha * 0.8;
    ctx.fillStyle = p.colour;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  for (let i = ripples.length - 1; i >= 0; i -= 1) {
    const r = ripples[i];
    r.age += dt;
    if (r.age >= r.life) {
      ripples.splice(i, 1);
      continue;
    }
    const f = r.age / r.life;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (1 - f) * 0.25;
    ctx.strokeStyle = r.colour;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(r.x, r.y, 2 + f * r.maxRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawNoiseVignette() {
  const gradient = ctx.createRadialGradient(
    OPEN.x + OPEN.w * 0.5,
    OPEN.y + OPEN.h * 0.42,
    40,
    OPEN.x + OPEN.w * 0.5,
    OPEN.y + OPEN.h * 0.5,
    OPEN.w * 0.66
  );
  gradient.addColorStop(0, 'rgba(38, 27, 17, 0.0)');
  gradient.addColorStop(0.68, 'rgba(8, 5, 4, 0.2)');
  gradient.addColorStop(1, 'rgba(3, 2, 1, 0.72)');
  ctx.fillStyle = gradient;
  ctx.fillRect(OPEN.x, OPEN.y, OPEN.w, OPEN.h);
}

function drawInner(t) {
  ctx.save();
  roundRectPath(OPEN.x, OPEN.y, OPEN.w, OPEN.h, 16);
  ctx.clip();

  const bg = ctx.createLinearGradient(0, OPEN.y, 0, OPEN.y + OPEN.h);
  bg.addColorStop(0, '#1e160f');
  bg.addColorStop(0.38, '#15100b');
  bg.addColorStop(1, '#0a0705');
  ctx.fillStyle = bg;
  ctx.fillRect(OPEN.x, OPEN.y, OPEN.w, OPEN.h);

  const warm = ctx.createRadialGradient(
    OPEN.x + OPEN.w * 0.5,
    OPEN.y + OPEN.h * 0.15,
    20,
    OPEN.x + OPEN.w * 0.5,
    OPEN.y + OPEN.h * 0.15,
    OPEN.w * 0.6
  );
  warm.addColorStop(0, 'rgba(157, 102, 45, 0.12)');
  warm.addColorStop(0.55, 'rgba(80, 49, 22, 0.035)');
  warm.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = warm;
  ctx.fillRect(OPEN.x, OPEN.y, OPEN.w, OPEN.h);

  /* the cloth body: a slightly lighter field behind the weave */
  const cloth = ctx.createLinearGradient(0, GRID.y, 0, GRID.y + GRID.h);
  cloth.addColorStop(0, 'rgba(235, 217, 188, 0.025)');
  cloth.addColorStop(0.55, 'rgba(235, 217, 188, 0.012)');
  cloth.addColorStop(1, 'rgba(235, 217, 188, 0.022)');
  fillRoundRect(GRID.x - 12, GRID.y - 10, GRID.w + 24, GRID.h + 20, 10, cloth);

  /* row guides */
  for (let r = 0; r <= ROWS; r += 1) {
    const y = GRID.y + r * RH;
    const strong = r % 4 === 0;
    ctx.strokeStyle = strong ? 'rgba(231, 178, 94, 0.09)' : 'rgba(240, 226, 203, 0.035)';
    ctx.lineWidth = strong ? 1 : 0.7;
    ctx.beginPath();
    ctx.moveTo(GRID.x - 4, y);
    ctx.lineTo(GRID.x + GRID.w + 4, y);
    ctx.stroke();
  }

  /* beat marks */
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let bar = 0; bar < 4; bar += 1) {
    const y = GRID.y + bar * 4 * RH + RH / 2;
    ctx.fillStyle = 'rgba(231, 178, 94, 0.34)';
    ctx.font = '8px "SFMono-Regular", Consolas, monospace';
    ctx.fillText(String(bar + 1), GRID.x - 23, y);
    ctx.strokeStyle = 'rgba(231, 178, 94, 0.23)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(GRID.x - 15, y);
    ctx.lineTo(GRID.x - 8, y);
    ctx.stroke();
  }

  /* chord names in the margin */
  if (window.innerWidth > 700) {
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(231, 178, 94, 0.32)';
    ctx.font = '8px "SFMono-Regular", Consolas, monospace';
    for (let bar = 0; bar < 4; bar += 1) {
      const y = GRID.y + bar * 4 * RH + RH / 2;
      ctx.fillText(PROGRESSION[bar].name, GRID.x + GRID.w + 19, y);
    }
  }

  /* warp threads, with a breath of sway */
  for (let c = 0; c < COLS; c += 1) {
    const x = GRID.x + c * CW + CW / 2;
    const sway = Math.sin(t * 0.55 + c * 0.9) * 0.9;
    ctx.strokeStyle = 'rgba(242, 232, 213, 0.15)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, OPEN.y + 22);
    ctx.bezierCurveTo(x + sway * 0.2, OPEN.y + 150, x + sway, OPEN.y + 350, x + sway * 0.25, OPEN.y + OPEN.h - 10);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 247, 228, 0.045)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(x - 1.2, OPEN.y + 22);
    ctx.bezierCurveTo(x - 1 + sway * 0.2, OPEN.y + 150, x - 1 + sway, OPEN.y + 350, x - 1 + sway * 0.25, OPEN.y + OPEN.h - 10);
    ctx.stroke();
  }

  /* a thread across each occupied row — the ghost of the shuttle */
  for (let r = 0; r < ROWS; r += 1) {
    const cells = pattern[r];
    if (!cells.some(Boolean)) continue;
    const first = cells.find(Boolean);
    const y = GRID.y + r * RH + RH / 2;
    const g = ctx.createLinearGradient(GRID.x, 0, GRID.x + GRID.w, 0);
    const colour = COLOURS[first.voice].hex;
    g.addColorStop(0, hexToRgba(colour, 0));
    g.addColorStop(0.12, hexToRgba(colour, 0.13));
    g.addColorStop(0.88, hexToRgba(colour, 0.13));
    g.addColorStop(1, hexToRgba(colour, 0));
    ctx.strokeStyle = g;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(GRID.x - 8, y);
    ctx.lineTo(GRID.x + GRID.w + 8, y);
    ctx.stroke();
  }

  /* a plucked warp thread runs bright from beam to beam */
  for (let c = 0; c < COLS; c += 1) {
    let intensity = 0;
    let colour = COLOURS[0];
    for (let r = 0; r < ROWS; r += 1) {
      const cell = pattern[r][c];
      if (cell && flashes[r][c] > intensity) {
        intensity = flashes[r][c];
        colour = COLOURS[cell.voice];
      }
    }
    if (intensity <= 0.03) continue;
    const x = GRID.x + c * CW + CW / 2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createLinearGradient(0, GRID.y, 0, GRID.y + GRID.h);
    glow.addColorStop(0, hexToRgba(colour.light, 0));
    glow.addColorStop(0.16, hexToRgba(colour.light, 0.12 * intensity));
    glow.addColorStop(0.82, hexToRgba(colour.light, 0.1 * intensity));
    glow.addColorStop(1, hexToRgba(colour.light, 0));
    ctx.strokeStyle = glow;
    ctx.lineWidth = 1.6;
    ctx.shadowColor = hexToRgba(colour.hex, 0.5);
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(x, GRID.y + 4);
    ctx.lineTo(x, GRID.y + GRID.h - 4);
    ctx.stroke();
    ctx.restore();
  }

  /* stitches */
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const cell = pattern[r][c];
      if (cell) drawStitch(r, c, cell, t);
    }
  }

  /* hover / stroke outline */
  if (hover) {
    const rect = cellRect(hover.row, hover.col);
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = 'rgba(247, 213, 158, 0.55)';
    ctx.lineWidth = 1;
    roundRectPath(rect.x - 2, rect.y - 2, rect.w + 4, rect.h + 4, 6);
    ctx.stroke();
    ctx.restore();
  }

  drawPlayhead();
  ctx.restore();
}

function buildStitchTile(colour) {
  const pad = 4;
  const tileW = CELL_W + pad * 2;
  const tileH = CELL_H + pad * 2;
  const c = document.createElement('canvas');
  c.width = Math.ceil(tileW * DPR);
  c.height = Math.ceil(tileH * DPR);
  const g = c.getContext('2d');
  g.setTransform(DPR, 0, 0, DPR, 0, 0);

  const mainContext = ctx;
  ctx = g;

  const x = pad;
  const y = pad;
  const w = CELL_W;
  const h = CELL_H;
  const cx = x + w / 2;

  /* soft contact shadow */
  fillRoundRect(x + 1.5, y + 3.2, w, h, 5.5, 'rgba(0, 0, 0, 0.34)');

  const gradient = ctx.createLinearGradient(0, y, 0, y + h);
  gradient.addColorStop(0, colour.light);
  gradient.addColorStop(0.34, colour.hex);
  gradient.addColorStop(1, colour.dark);
  roundRectPath(x, y, w, h, 5);
  ctx.fillStyle = gradient;
  ctx.fill();

  /* upper sheen and lower shadow */
  ctx.strokeStyle = 'rgba(255, 250, 236, 0.35)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x + 5, y + 1.2);
  ctx.lineTo(x + w - 5, y + 1.2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(22, 11, 4, 0.22)';
  ctx.beginPath();
  ctx.moveTo(x + 5, y + h - 1.2);
  ctx.lineTo(x + w - 5, y + h - 1.2);
  ctx.stroke();

  /* woven ridges */
  ctx.strokeStyle = 'rgba(35, 20, 9, 0.11)';
  ctx.lineWidth = 0.55;
  for (let i = 1; i <= 3; i += 1) {
    const ridgeY = y + (h / 4) * i;
    ctx.beginPath();
    ctx.moveTo(x + 4, ridgeY);
    ctx.lineTo(x + w - 4, ridgeY);
    ctx.stroke();
  }

  /* a warp thread crossing the weft */
  ctx.strokeStyle = 'rgba(255, 248, 234, 0.13)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(cx, y + 1.5);
  ctx.lineTo(cx, y + h - 1.5);
  ctx.stroke();

  ctx = mainContext;
  return { canvas: c, w: tileW, h: tileH, pad };
}

function drawStitch(r, c, cell) {
  const rect = cellRect(r, c);
  const colour = COLOURS[cell.voice] || COLOURS[0];
  const tile = STITCH_TILES[cell.voice] || STITCH_TILES[0];

  ctx.drawImage(tile.canvas, rect.x - tile.pad, rect.y - tile.pad, tile.w, tile.h);

  const flash = flashes[r][c];
  if (flash > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(rect.cx, rect.cy, 0, rect.cx, rect.cy, 28);
    glow.addColorStop(0, hexToRgba(colour.light, 0.26 * flash));
    glow.addColorStop(0.45, hexToRgba(colour.hex, 0.1 * flash));
    glow.addColorStop(1, hexToRgba(colour.hex, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(rect.cx - 30, rect.cy - 30, 60, 60);

    fillRoundRect(rect.x - 1, rect.y - 1, rect.w + 2, rect.h + 2, 6, `rgba(255, 247, 229, ${0.27 * flash})`);
    ctx.restore();
  }
}

function drawPlayhead() {
  const pos = playheadPosition();
  if (!pos) return;

  const y = GRID.y + pos.row * RH;
  const x = GRID.x + pos.progress * GRID.w;

  ctx.save();

  /* active row */
  fillRoundRect(GRID.x - 6, y + 1, GRID.w + 12, RH - 2, 5, 'rgba(231, 178, 94, 0.035)');
  ctx.strokeStyle = 'rgba(231, 178, 94, 0.18)';
  ctx.lineWidth = 0.8;
  roundRectPath(GRID.x - 6, y + 1, GRID.w + 12, RH - 2, 5);
  ctx.stroke();

  /* progress wash */
  const wash = ctx.createLinearGradient(GRID.x, 0, GRID.x + GRID.w, 0);
  wash.addColorStop(0, 'rgba(231, 178, 94, 0.065)');
  wash.addColorStop(Math.max(0.01, pos.progress), 'rgba(231, 178, 94, 0.02)');
  wash.addColorStop(Math.min(1, pos.progress + 0.02), 'rgba(231, 178, 94, 0)');
  wash.addColorStop(1, 'rgba(231, 178, 94, 0)');
  ctx.fillStyle = wash;
  ctx.fillRect(GRID.x - 4, y + 2, GRID.w + 8, RH - 4);

  /* scanning thread */
  const beam = ctx.createLinearGradient(0, y - 4, 0, y + RH + 4);
  beam.addColorStop(0, 'rgba(247, 215, 160, 0)');
  beam.addColorStop(0.45, 'rgba(247, 215, 160, 0.7)');
  beam.addColorStop(1, 'rgba(247, 215, 160, 0)');
  ctx.strokeStyle = beam;
  ctx.lineWidth = 1.4;
  ctx.shadowColor = 'rgba(231, 178, 94, 0.7)';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(x, y + 1.5);
  ctx.lineTo(x, y + RH - 1.5);
  ctx.stroke();

  /* the weft already laid on this pass */
  if (x > GRID.x + 2) {
    ctx.shadowBlur = 0;
    const trail = ctx.createLinearGradient(GRID.x, 0, x, 0);
    trail.addColorStop(0, 'rgba(231, 178, 94, 0)');
    trail.addColorStop(0.7, 'rgba(231, 178, 94, 0.12)');
    trail.addColorStop(1, 'rgba(247, 215, 160, 0.4)');
    ctx.strokeStyle = trail;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(GRID.x, y + RH / 2);
    ctx.lineTo(x, y + RH / 2);
    ctx.stroke();
  }

  /* the shuttle, riding the light */
  ctx.save();
  ctx.translate(x, y + RH / 2);
  ctx.shadowColor = 'rgba(231, 178, 94, 0.55)';
  ctx.shadowBlur = 8;
  const shuttle = ctx.createLinearGradient(0, -5, 0, 5);
  shuttle.addColorStop(0, '#7d5429');
  shuttle.addColorStop(0.42, '#4b2e17');
  shuttle.addColorStop(1, '#24140a');
  ctx.fillStyle = shuttle;
  ctx.beginPath();
  ctx.moveTo(-8.5, 0);
  ctx.bezierCurveTo(-7, -4.6, -2.4, -4.5, 0, -4.5);
  ctx.bezierCurveTo(2.4, -4.5, 7, -4.6, 8.5, 0);
  ctx.bezierCurveTo(7, 4.6, 2.4, 4.5, 0, 4.5);
  ctx.bezierCurveTo(-2.4, 4.5, -7, 4.6, -8.5, 0);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255, 229, 180, 0.42)';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  ctx.fillStyle = 'rgba(231, 178, 94, 0.85)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 2.2, 0.9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  /* the current chord glows in the margin */
  if (window.innerWidth > 700) {
    const bar = Math.floor(pos.row / 4);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '8px "SFMono-Regular", Consolas, monospace';
    ctx.fillStyle = 'rgba(247, 215, 160, 0.66)';
    ctx.fillText(PROGRESSION[bar].name, GRID.x + GRID.w + 19, GRID.y + bar * 4 * RH + RH / 2);
  }

  ctx.restore();
}

function woodRingPath() {
  ctx.beginPath();
  const outerRadius = 26;
  const x = 18;
  const y = 16;
  const w = 864;
  const h = 588;
  ctx.moveTo(x + outerRadius, y);
  ctx.arcTo(x + w, y, x + w, y + h, outerRadius);
  ctx.arcTo(x + w, y + h, x, y + h, outerRadius);
  ctx.arcTo(x, y + h, x, y, outerRadius);
  ctx.arcTo(x, y, x + w, y, outerRadius);
  ctx.closePath();

  const ix = OPEN.x - 2;
  const iy = OPEN.y - 2;
  const iw = OPEN.w + 4;
  const ih = OPEN.h + 4;
  const ir = 17;
  ctx.moveTo(ix + ir, iy);
  ctx.arcTo(ix + iw, iy, ix + iw, iy + ih, ir);
  ctx.arcTo(ix + iw, iy + ih, ix, iy + ih, ir);
  ctx.arcTo(ix, iy + ih, ix, iy, ir);
  ctx.arcTo(ix, iy, ix + iw, iy, ir);
  ctx.closePath();
}

function drawFrame() {
  ctx.save();
  woodRingPath();
  ctx.fillStyle = '#1e130c';
  ctx.fill('evenodd');

  /* wood grain */
  ctx.save();
  woodRingPath();
  ctx.clip('evenodd');
  const grain = ctx.createLinearGradient(18, 16, 882, 604);
  grain.addColorStop(0, '#3d2918');
  grain.addColorStop(0.35, '#2c1c11');
  grain.addColorStop(0.68, '#432c19');
  grain.addColorStop(1, '#1d120b');
  ctx.fillStyle = grain;
  ctx.fillRect(18, 16, 864, 588);

  for (let i = 0; i < 26; i += 1) {
    const y = 18 + i * 23 + Math.sin(i * 1.7) * 4;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(255, 219, 164, 0.035)' : 'rgba(0, 0, 0, 0.075)';
    ctx.lineWidth = i % 4 === 0 ? 1.1 : 0.6;
    ctx.beginPath();
    ctx.moveTo(8, y);
    ctx.bezierCurveTo(260, y + Math.sin(i) * 14, 610, y - Math.cos(i * 0.7) * 10, 892, y + Math.sin(i * 2) * 5);
    ctx.stroke();
  }
  ctx.restore();

  /* rim light and inner shadow */
  roundRectPath(18, 16, 864, 588, 26);
  ctx.strokeStyle = 'rgba(255, 224, 174, 0.09)';
  ctx.lineWidth = 1;
  ctx.stroke();

  roundRectPath(OPEN.x - 2, OPEN.y - 2, OPEN.w + 4, OPEN.h + 4, 17);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.lineWidth = 5;
  ctx.stroke();
  roundRectPath(OPEN.x - 1, OPEN.y - 1, OPEN.w + 2, OPEN.h + 2, 16);
  ctx.strokeStyle = 'rgba(252, 223, 176, 0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  /* brass screws */
  const screws = [
    [48, 46], [852, 46], [48, 574], [852, 574],
  ];
  for (const [x, y] of screws) drawScrew(x, y);

  /* top warp beam */
  const beamGradient = ctx.createLinearGradient(0, OPEN.y + 18, 0, OPEN.y + 37);
  beamGradient.addColorStop(0, '#5a3c23');
  beamGradient.addColorStop(0.28, '#382314');
  beamGradient.addColorStop(1, '#21140c');
  fillRoundRect(OPEN.x + 18, OPEN.y + 17, OPEN.w - 36, 16, 8, beamGradient);
  ctx.strokeStyle = 'rgba(255, 223, 177, 0.09)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(OPEN.x + 28, OPEN.y + 20);
  ctx.lineTo(OPEN.x + OPEN.w - 28, OPEN.y + 20);
  ctx.stroke();

  /* beater bar */
  const beaterGradient = ctx.createLinearGradient(0, 530, 0, 546);
  beaterGradient.addColorStop(0, '#634225');
  beaterGradient.addColorStop(0.45, '#3c2615');
  beaterGradient.addColorStop(1, '#22140b');
  fillRoundRect(OPEN.x + 10, 530, OPEN.w - 20, 13, 6, beaterGradient);
  ctx.strokeStyle = 'rgba(255, 226, 180, 0.07)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(OPEN.x + 20, 533);
  ctx.lineTo(OPEN.x + OPEN.w - 20, 533);
  ctx.stroke();

  /* beater handle */
  fillRoundRect(OPEN.x + OPEN.w - 29, 524, 30, 20, 7, '#2a190e');
  drawScrew(OPEN.x + OPEN.w - 9, 534, 3.3);

  /* bottom cloth beam */
  const lower = ctx.createLinearGradient(0, OPEN.y + OPEN.h - 18, 0, OPEN.y + OPEN.h - 3);
  lower.addColorStop(0, '#24150c');
  lower.addColorStop(0.6, '#4a2f1b');
  lower.addColorStop(1, '#24150c');
  fillRoundRect(OPEN.x + 18, OPEN.y + OPEN.h - 17, OPEN.w - 36, 12, 6, lower);

  ctx.restore();
}

function drawScrew(x, y, r = 4.2) {
  const g = ctx.createRadialGradient(x - 1, y - 1.5, 0.5, x, y, r);
  g.addColorStop(0, '#e8c98d');
  g.addColorStop(0.45, '#a5793c');
  g.addColorStop(1, '#52371b');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(35, 19, 7, 0.65)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x - r * 0.55, y);
  ctx.lineTo(x + r * 0.55, y);
  ctx.stroke();
}

function hexToRgba(hex, alpha) {
  const clean = hex.replace('#', '');
  const bigint = parseInt(clean, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function buildStaticLayers() {
  STITCH_TILES = COLOURS.map((colour) => buildStitchTile(colour));

  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = W * DPR;
  frameCanvas.height = H * DPR;
  const frameContext = frameCanvas.getContext('2d');
  frameContext.setTransform(DPR, 0, 0, DPR, 0, 0);
  const mainContext = ctx;
  ctx = frameContext;
  drawFrame();
  ctx = mainContext;
  FRAME_LAYER = frameCanvas;

  const vignetteCanvas = document.createElement('canvas');
  vignetteCanvas.width = W * DPR;
  vignetteCanvas.height = H * DPR;
  const vignetteContext = vignetteCanvas.getContext('2d');
  vignetteContext.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx = vignetteContext;
  drawNoiseVignette();
  ctx = mainContext;
  VIGNETTE_LAYER = vignetteCanvas;
}

/* -------------------------------------------------------------------------
   Visual clock
   ------------------------------------------------------------------------- */

let previousTime = performance.now();

function frame(now) {
  const dt = Math.min(0.05, (now - previousTime) / 1000);
  previousTime = now;
  const t = now / 1000;

  /* decay flashes */
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      if (flashes[r][c] > 0) flashes[r][c] = Math.max(0, flashes[r][c] - dt * 2.8);
    }
  }

  /* trigger visual flashes in step with the audio strum */
  const pos = playheadPosition();
  if (pos) {
    if (lastTick !== pos.tick) {
      lastTick = pos.tick;
      sweptColumns.clear();
    }
    for (let c = 0; c < COLS; c += 1) {
      const cell = pattern[pos.row][c];
      if (!cell || sweptColumns.has(c)) continue;
      const delayFraction = 0.78 * ((c + 0.5) / COLS);
      if (pos.progress >= delayFraction) {
        sweptColumns.add(c);
        flashes[pos.row][c] = 1;
        const rect = cellRect(pos.row, c);
        spawnBurst(rect.cx, rect.cy, COLOURS[cell.voice].light, 2);
        addRipple(rect.cx, rect.cy, COLOURS[cell.voice].hex);
      }
    }
  }

  ctx.clearRect(0, 0, W, H);

  /* a warm halo behind the whole loom */
  const halo = ctx.createRadialGradient(W / 2, H * 0.46, 40, W / 2, H * 0.5, 470);
  halo.addColorStop(0, 'rgba(128, 76, 31, 0.11)');
  halo.addColorStop(0.55, 'rgba(50, 31, 16, 0.04)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, W, H);

  drawInner(t);
  if (VIGNETTE_LAYER) ctx.drawImage(VIGNETTE_LAYER, 0, 0, W, H);
  if (FRAME_LAYER) ctx.drawImage(FRAME_LAYER, 0, 0, W, H);
  updateAndDrawParticles(dt);

  requestAnimationFrame(frame);
}

/* -------------------------------------------------------------------------
   Boot
   ------------------------------------------------------------------------- */

loadDemo();
buildStaticLayers();
tempoOut.textContent = String(bpm);
updateTempoFill();
requestAnimationFrame(frame);

/* One gentle surprise: if the page is left open and untouched, the loom
   quietly sways in the dark. There is no autoplay audio, only breath. */
