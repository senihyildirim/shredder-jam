// Solver and bots. The game uses bestMove() for hints; tools/tune.mjs and the
// ?sim=1 page use the rest to pick seeds. All of them tap a column, let the
// belt run until nothing is on its way any more, and look at what is left.

import { Board } from './board.js';
import { QUEUE_MAX } from './config.js';
import { mulberry32, replay } from './generator.js';
import { LEVELS } from './levels.js';

// The position a tap leads to, once it has come to rest.
export function after(board, col) {
  const next = board.clone();
  if (next.queue.length >= QUEUE_MAX) next.settle();
  next.tap(col);
  return next.settle();
}

function search(board, memo, budget) {
  if (board.state === 'won') return true;
  const key = board.key();
  const known = memo.get(key);
  if (known !== undefined) return known >= 0;
  if (budget.left-- <= 0) {
    budget.spent = true;
    return false;
  }
  const options = [];
  for (const col of board.moves()) {
    const next = after(board, col);
    if (next.state !== 'lost') options.push({ col, next });
  }
  options.sort((a, b) => a.next.count - b.next.count || a.next.holesLeft - b.next.holesLeft);
  for (const option of options) {
    if (search(option.next, memo, budget)) {
      memo.set(key, option.col);
      return true;
    }
    if (budget.spent) return false; // unfinished search: do not record a verdict
  }
  memo.set(key, -1);
  return false;
}

// Is there an order of taps from this position that fills every hole?
// Returns { solvable, move, complete } where move is the column to tap first.
// A memo can be passed in to keep what was worked out for later calls.
export function solve(board, limit = 60000, memo = new Map()) {
  const start = board.clone().settle();
  const budget = { left: limit, spent: false };
  const solvable = search(start, memo, budget);
  return { solvable, move: solvable ? memo.get(start.key()) ?? -1 : -1, complete: !budget.spent };
}

// The tap that leaves the fewest pieces on the belt and, among those, the
// most columns whose lowest block has a hole to go to.
export function greedyMove(board) {
  let best = -1;
  let bestScore = Infinity;
  for (const col of board.moves()) {
    const next = after(board, col);
    let ready = 0;
    for (const other of next.moves()) if (next.wanted(next.bottom(other))) ready++;
    const score = next.count * 10 + next.holesLeft * 4 - ready + (next.state === 'lost' ? 1e6 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = col;
    }
  }
  return best;
}

// Hint: a tap that keeps the level winnable, or the least bad one.
export function bestMove(board, memo) {
  if (board.state !== 'playing') return -1;
  const { solvable, move } = solve(board, 2500, memo);
  return solvable && move >= 0 ? move : greedyMove(board);
}

// Smallest belt the level can be won with, looking down from its own size.
// Negative when the search ran out of budget at that size.
export function minBelt(level, limit = 20000) {
  let least = level.belt;
  for (let belt = level.belt - 2; belt >= level.pieces; belt -= 2) {
    const result = solve(new Board({ ...level, belt }), limit);
    if (!result.complete) return -least;
    if (!result.solvable) break;
    least = belt;
  }
  return least;
}

function play(level, choose) {
  let board = new Board(level);
  let taps = 0;
  while (board.state === 'playing') {
    board = after(board, choose(board));
    taps++;
  }
  return { won: board.state === 'won', taps };
}

export const bots = {
  // Taps any column.
  random: (rng) => (board) => {
    const moves = board.moves();
    return moves[Math.floor(rng() * moves.length)];
  },
  // Taps a block that has a hole to go to, if there is one.
  match: (rng) => (board) => {
    const moves = board.moves();
    const wanted = moves.filter((col) => board.wanted(board.bottom(col)));
    const pool = wanted.length ? wanted : moves;
    return pool[Math.floor(rng() * pool.length)];
  },
  greedy: () => (board) => greedyMove(board),
};

export function winRate(level, makeBot, rng, trials = 300) {
  let wins = 0;
  for (let i = 0; i < trials; i++) if (play(level, makeBot(rng)).won) wins++;
  return wins / trials;
}

export function greedyWins(level) {
  return play(level, bots.greedy()).won;
}

// ?sim=1: one row per level with how hard the bots find it.
export function renderReport(target) {
  const pct = (v) => `${Math.round(v * 100)}%`;
  const rows = LEVELS.map((spec) => {
    const level = spec.build();
    const rng = mulberry32(spec.seed);
    return [
      spec.name,
      level.columns.flat().length,
      level.lanes.flat().length,
      `${replay(level, level.solution).peak} / ${level.belt}`,
      pct(winRate(level, bots.random, rng, 200)),
      pct(winRate(level, bots.match, rng, 200)),
      greedyWins(level) ? 'wins' : 'loses',
    ];
  });
  const head = ['Level', 'Blocks', 'Holes', 'Most pieces on the belt in the built-in solution', 'Random taps win', 'Colour-matching taps win', 'Greedy bot'];
  const table = document.createElement('table');
  const line = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
  table.innerHTML = line(head, 'th') + rows.map((r) => line(r, 'td')).join('');
  target.replaceChildren(table);
}
