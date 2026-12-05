// Shredder Jam: boot and game flow (menu -> level -> win / fail).

import { Sfx } from './audio.js';
import { Board } from './board.js';
import { COLORS, COLOR_LABELS, START_COINS, STORAGE_KEY } from './config.js';
import { Fx } from './fx.js';
import { Hud } from './hud.js';
import { LEVELS } from './levels.js';
import { GameScene } from './scene.js';
import { bestMove } from './sim.js';

const IDLE_HINT_DELAY = 5; // seconds without a tap before the first hint
const IDLE_HINT_REPEAT = 3;
const FAIL_CARD_DELAY = 1.3; // seconds the jammed belt is shown before the fail card

function loadSave() {
  const fallback = { coins: START_COINS, done: {}, sound: true };
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (data && typeof data.coins === 'number') return { ...fallback, ...data, done: { ...data.done } };
  } catch {
    // Private mode or corrupted data: start fresh.
  }
  return fallback;
}

function storeSave(save) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Storage unavailable; progress simply lasts for this visit.
  }
}

class Game {
  constructor() {
    this.frame = document.getElementById('frame');
    const glCanvas = document.getElementById('gl');

    this.save = loadSave();
    this.sfx = new Sfx();
    this.sfx.enabled = this.save.sound;
    this.scene = new GameScene(glCanvas);
    this.fx = new Fx(document.getElementById('fx'));
    this.levels = LEVELS.map((spec) => {
      const level = spec.build();
      return { ...spec, level, blocks: level.columns.flat().length, holes: level.lanes.flat().length };
    });

    const withClick = (fn) => () => {
      this.sfx.click();
      fn();
    };
    this.hud = new Hud({
      pickLevel: (i) => {
        this.sfx.click();
        this.startLevel(i);
      },
      next: withClick(() => this.startLevel(this.levelIndex + 1)),
      replay: withClick(() => this.startLevel(this.levelIndex)),
      home: withClick(() => this.showMenu()),
      resume: withClick(() => this.setPaused(false)),
      openSettings: () => {
        // Only while a round is running; the end-of-level cards have their own buttons.
        if (this.state !== 'intro' && this.state !== 'playing') return;
        this.sfx.click();
        this.setPaused(true);
      },
      toggleSound: () => this.toggleSound(),
    });

    this.state = 'boot'; // menu | intro | playing | winning | losing | ended
    this.levelIndex = 0;
    this.board = null;
    this.tutorial = 0;
    this.idle = 0;
    this.paused = false;
    this.peak = 0; // most pieces on the belt at once this round
    this.warned = false;
    this.memo = new Map(); // what the hint solver has worked out for this level
    this.hint = { key: '', move: -1 };

    this.scene.on.shred = () => this.sfx.shred();
    this.scene.on.drop = (color, at) => {
      this.sfx.drop();
      this.fx.spark(at.x, at.y, COLORS[color], 3);
    };
    this.scene.on.swallow = (color, at) => {
      this.sfx.plop();
      this.fx.spark(at.x, at.y, COLORS[color], 2);
    };
    this.scene.on.full = () => this.sfx.full();
    this.scene.on.leave = (color, at) => {
      this.sfx.leave();
      this.fx.burst(at.x, at.y, COLORS[color]);
    };

    glCanvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      this.tapAt(e.clientX, e.clientY);
    });
    glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('pointerdown', () => this.sfx.unlock(), { capture: true });
    new ResizeObserver(() => this.resize()).observe(this.frame);
    this.resize();

    this.hud.setCoins(this.save.coins);
    this.scene.onFrame = (dt) => this.frameTick(dt);
    this.scene.start();
  }

  resize() {
    const rect = this.frame.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (!width || !height) return;
    this.frame.style.fontSize = `${width / 36}px`;
    this.scene.resize(width, height);
    this.fx.resize(width, height);
    if (this.tutorial > 0 && this.state === 'playing') this.showTutorial();
  }

  frameTick(dt) {
    this.fx.update(dt);
    this.hud.update(dt);
    this.watchBoard();
    this.updateIdleHint(dt);
  }

  // ------------------------------------------------------------------ flow --

  setPaused(paused) {
    this.paused = paused;
    this.scene.paused = paused;
    if (paused) {
      this.hud.showSettings(this.save.sound);
    } else {
      this.idle = 0;
      this.hud.hideSettings();
    }
  }

  resetRound() {
    this.paused = false;
    this.scene.paused = false;
    this.peak = 0;
    this.warned = false;
    this.memo = new Map();
    this.hint = { key: '', move: -1 };
    this.fx.clear();
    this.hud.hideModals();
    this.hud.hideHint();
  }

  showMenu() {
    this.resetRound();
    this.state = 'menu';
    this.tutorial = 0;
    this.board = new Board(this.levels[0].level);
    this.scene.loadBoard(this.board, { menu: true });
    this.hud.showMenu(this.levels, this.save.done);
  }

  startLevel(index) {
    this.resetRound();
    this.levelIndex = Math.max(0, Math.min(this.levels.length - 1, index));
    this.hud.hideMenu();

    this.board = new Board(this.levels[this.levelIndex].level);
    const introTime = this.scene.loadBoard(this.board);
    this.hud.setLevel(this.levelIndex + 1);

    this.tutorial = this.levelIndex === 0 ? 2 : 0;
    this.idle = 0;
    this.state = 'intro';
    this.scene.after(introTime, () => {
      this.state = 'playing';
      this.showTutorial();
    });
  }

  // The board runs on its own between taps, so winning and losing are
  // noticed here and not in tap().
  watchBoard() {
    if (this.state !== 'playing') return;
    const board = this.board;
    if (board.count > this.peak) this.peak = board.count;
    const near = board.count > board.cells - board.pieces;
    if (near && !this.warned && board.state === 'playing') this.sfx.warn();
    this.warned = near;

    if (board.state === 'won') {
      this.state = 'winning';
      this.hud.hideHint();
      this.scene.after(Math.max(0, this.scene.busyUntil - this.scene.time) + 0.4, () => this.win());
    } else if (board.state === 'lost') {
      this.state = 'losing';
      this.hud.hideHint();
      this.scene.setStuck(true);
      this.sfx.jam();
      this.scene.after(FAIL_CARD_DELAY, () => this.lose());
    }
  }

  // A tap that keeps the level winnable, worked out once per position.
  hintMove() {
    const key = `${this.board.key()}/${this.board.queue.length}`;
    if (this.hint.key !== key) this.hint = { key, move: bestMove(this.board, this.memo) };
    return this.hint.move;
  }

  showTutorial() {
    if (this.tutorial <= 0 || this.state !== 'playing') return;
    const board = this.board;
    // The first lesson is a block whose pieces have a hole to go to.
    let move = this.hintMove();
    if (this.tutorial === 2) {
      const ready = board.moves().filter((col) => board.wanted(board.bottom(col)));
      if (ready.length && !ready.includes(move)) move = ready[0];
    }
    if (move < 0) return;
    const color = board.palette[board.bottom(move)];
    const label = `<b style="color:${COLORS[color]}">${COLOR_LABELS[color]}</b>`;
    this.hud.showHint(
      this.tutorial === 2
        ? `Tap a block in the bottom row! The shredder sends its pieces to the ${label} hole.`
        : 'Pieces with no hole of their colour keep riding the belt. Do not let it fill up!',
    );
    const at = this.scene.blockClientPos(move);
    const reach = this.frame.getBoundingClientRect().width * 0.12;
    this.hud.setHandPath([{ x: at.x + reach * 0.6, y: at.y + reach }, at]);
  }

  // After a few seconds without a tap, a block that is safe to shred swells.
  updateIdleHint(dt) {
    if (this.state !== 'playing' || this.paused) return;
    this.idle += dt;
    if (this.idle < IDLE_HINT_DELAY) return;
    this.idle = IDLE_HINT_DELAY - IDLE_HINT_REPEAT;
    const move = this.hintMove();
    if (move >= 0) this.scene.nudge(move);
  }

  toggleSound() {
    this.save.sound = !this.save.sound;
    this.sfx.enabled = this.save.sound;
    storeSave(this.save);
    this.hud.setSoundLabel(this.save.sound);
    this.sfx.click();
  }

  // ------------------------------------------------------------------ taps --

  tapAt(clientX, clientY) {
    if (this.state !== 'playing' || this.paused) return;
    const hit = this.scene.pick(clientX, clientY);
    if (!hit) return;
    if (hit.row > 0) {
      // Only the lowest block of a column can go: nothing moves and nothing is lost.
      this.idle = 0;
      this.scene.deny(hit.col, hit.row);
      this.sfx.thud();
      return;
    }
    this.tap(hit.col);
  }

  tap(col) {
    if (this.state !== 'playing') return;
    const result = this.board.tap(col);
    if (!result) return;
    this.idle = 0;
    if (!result.ok) {
      // The shredder holds all the blocks it can.
      this.scene.refuse();
      this.sfx.thud();
      return;
    }
    this.scene.take(result);
    this.sfx.pop();
    if (this.tutorial > 0) {
      this.tutorial -= 1;
      this.hud.hideHint();
      if (this.tutorial > 0) this.scene.after(0.9, () => this.showTutorial());
    }
  }

  win() {
    if (this.state !== 'winning') return;
    this.state = 'ended';
    const level = this.levels[this.levelIndex];
    this.save.done[level.id] = true;
    this.save.coins += level.reward;
    storeSave(this.save);
    this.fx.confetti();
    this.sfx.win();
    this.hud.setCoins(this.save.coins, true);
    this.scene.after(0.75, () => {
      this.hud.showWin({
        reward: level.reward,
        peak: this.peak,
        cells: this.board.cells,
        hasNext: this.levelIndex < this.levels.length - 1,
      });
    });
  }

  lose() {
    if (this.state !== 'losing') return;
    this.state = 'ended';
    this.sfx.lose();
    this.hud.showFail({ blocksLeft: this.board.left });
  }

  // Debug helper: plays the hinted tap.
  autoTap() {
    if (this.state !== 'playing') return -1;
    const move = this.hintMove();
    if (move >= 0) this.tap(move);
    return move;
  }
}

async function boot() {
  const params = new URLSearchParams(location.search);
  const loading = document.getElementById('loading');

  if (params.has('sim')) {
    const target = document.getElementById('sim-report');
    target.classList.add('show');
    loading.classList.add('hidden');
    import('./sim.js').then((sim) => sim.renderReport(target));
    return;
  }

  // The counters over the holes are drawn with the game font, so wait for it (briefly).
  try {
    await Promise.race([document.fonts.load("700 80px 'Fredoka'"), new Promise((resolve) => setTimeout(resolve, 1500))]);
  } catch {
    // The counters fall back to the system font.
  }

  let game;
  try {
    game = new Game();
  } catch (error) {
    console.error(error);
    loading.textContent = 'This device could not start WebGL.';
    return;
  }
  window.SJ = game;

  const level = Number.parseInt(params.get('level') ?? '', 10);
  if (Number.isInteger(level) && level >= 1 && level <= game.levels.length) game.startLevel(level - 1);
  else game.showMenu();
  requestAnimationFrame(() => game.hud.hideLoading());
}

boot();
