// Level generator. A level is built backwards from a way to win it: first
// the holes are laid out in their three lanes, then an order of blocks is
// written down that fills them one after the other, and last that order is
// dealt out over the columns, so that every column gives up its blocks in
// the order the solution wants them. The finished level is played once with
// that solution to make sure it holds on the real belt.

import { Board } from './board.js';
import { HOLE_BLOCKS, LANES, PIECES, QUEUE_MAX } from './config.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(items, rng) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function pickWeighted(items, weightOf, rng) {
  let total = 0;
  for (const item of items) total += weightOf(item);
  let at = rng() * total;
  for (const item of items) {
    at -= weightOf(item);
    if (at < 0) return item;
  }
  return items[items.length - 1];
}

// The holes of the level, as three lanes of colours. Every colour gets about
// the same number of holes; the three holes that are open at the start have
// different colours and no lane has the same colour twice in a row.
function layHoles(spec, count, rng) {
  const colors = shuffle([...spec.colors], rng);
  const bag = [];
  for (let i = 0; i < count; i++) bag.push(colors[i % colors.length]);

  let best = null;
  let bestFaults = Infinity;
  for (let attempt = 0; attempt < 300 && bestFaults > 0; attempt++) {
    shuffle(bag, rng);
    const lanes = Array.from({ length: LANES }, () => []);
    bag.forEach((color, i) => lanes[i % LANES].push(color));
    let faults = new Set(lanes.map((lane) => lane[0])).size < Math.min(LANES, colors.length, count) ? 4 : 0;
    for (const lane of lanes) for (let i = 1; i < lane.length; i++) if (lane[i] === lane[i - 1]) faults++;
    if (faults < bestFaults) {
      bestFaults = faults;
      best = lanes;
    }
  }
  return best;
}

// An order of blocks that fills the holes. Mostly the next block is one an
// open hole takes (`stick` is how strongly it stays with the hole it fed
// last). With chance `park` it is one that no open hole takes, which then
// has to ride the belt until its hole comes up; at most `hold` blocks do so
// at the same time.
function feedOrder(lanes, spec, rng) {
  const size = spec.holeBlocks;
  const front = lanes.map(() => 0);
  const need = lanes.map((lane) => (lane.length ? size : 0));
  const total = {};
  const sent = {};
  const parked = {};
  for (const color of spec.colors) total[color] = sent[color] = parked[color] = 0;
  for (const lane of lanes) for (const color of lane) total[color] += size;
  let riding = 0;
  let last = -1;
  const order = [];

  const open = (lane) => (front[lane] < lanes[lane].length ? lanes[lane][front[lane]] : null);
  const give = (lane) => {
    if (--need[lane] > 0) return;
    front[lane]++;
    need[lane] = open(lane) ? size : 0;
  };
  // Blocks that ride the belt go into their hole as soon as it is open.
  const absorb = () => {
    for (let changed = true; changed; ) {
      changed = false;
      for (let lane = 0; lane < lanes.length; lane++) {
        const color = open(lane);
        if (!color || parked[color] === 0) continue;
        parked[color]--;
        riding--;
        give(lane);
        changed = true;
      }
    }
  };

  const blocks = lanes.flat().length * size;
  while (order.length < blocks) {
    const feedable = [];
    for (let lane = 0; lane < lanes.length; lane++) if (open(lane)) feedable.push(lane);
    const openColors = new Set(feedable.map(open));
    const parkable = spec.colors.filter((color) => !openColors.has(color) && sent[color] < total[color]);

    if (parkable.length && riding < spec.hold && rng() < spec.park) {
      // Colours whose hole comes up next are the ones worth sending early.
      const soon = new Set(lanes.map((lane, i) => lane[front[i] + 1]));
      const color = pickWeighted(parkable, (c) => (soon.has(c) ? 3 : 1), rng);
      order.push(color);
      sent[color]++;
      parked[color]++;
      riding++;
      continue;
    }
    const lane = feedable.includes(last) && rng() < spec.stick ? last : feedable[Math.floor(rng() * feedable.length)];
    const color = open(lane);
    order.push(color);
    sent[color]++;
    last = lane;
    give(lane);
    absorb();
  }
  return order;
}

// Deals the order out over the columns, from the bottom up. `run` is the
// chance that a block goes onto the same column as the one before it.
function deal(order, spec, rng) {
  const columns = Array.from({ length: spec.cols }, () => []);
  const solution = [];
  let last = -1;
  for (const color of order) {
    const free = [];
    for (let col = 0; col < spec.cols; col++) if (columns[col].length < spec.rows) free.push(col);
    const col = free.includes(last) && rng() < spec.run ? last : free[Math.floor(rng() * free.length)];
    columns[col].push(color);
    solution.push(col);
    last = col;
  }
  return { columns, solution };
}

// Plays a list of taps, each once the one before has come to rest. Returns
// { won, peak } with the most pieces that were on the belt at once.
export function replay(level, taps) {
  const board = new Board(level);
  let peak = 0;
  const run = () => {
    for (let limit = 6000; board.state === 'playing' && limit > 0 && !board.quiet(); limit--) {
      board.step();
      if (board.count > peak) peak = board.count;
    }
  };
  for (const col of taps) {
    if (board.queue.length >= QUEUE_MAX) run();
    if (!board.tap(col)?.ok) return { won: false, peak };
    run();
  }
  return { won: board.state === 'won', peak };
}

// spec: { id, name, seed, cols, rows, colors, belt, stick, park, hold, run }
export function generateLevel(spec) {
  const rng = mulberry32(spec.seed * 7919 + 101);
  const full = { belt: 30, pieces: PIECES, holeBlocks: HOLE_BLOCKS, stick: 0.5, park: 0, hold: 0, run: 0, ...spec };
  const holes = (full.cols * full.rows) / full.holeBlocks;
  if (!Number.isInteger(holes)) throw new Error(`${full.cols} x ${full.rows} blocks do not fill holes of ${full.holeBlocks}`);
  if (full.belt % 2) throw new Error('the belt needs an even number of plates');

  for (let attempt = 0; attempt < 400; attempt++) {
    const lanes = layHoles(full, holes, rng);
    const order = feedOrder(lanes, full, rng);
    const { columns, solution } = deal(order, full, rng);
    const level = {
      id: spec.id,
      name: spec.name,
      colors: full.colors,
      columns,
      lanes,
      belt: full.belt,
      pieces: full.pieces,
      holeBlocks: full.holeBlocks,
      solution,
    };
    const { won, peak } = replay(level, solution);
    // The built-in solution must leave room for at least one more block.
    if (won && peak <= full.belt - full.pieces) return { ...level, peak };
  }
  throw new Error(`no level for seed ${spec.seed}`);
}
