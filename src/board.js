// Game rules, with no rendering. A Board holds the columns of blocks, the
// shredder, the belt and the three lanes of holes. It runs in ticks: in one
// tick the belt moves on by one plate. The scene steps it and shows what
// happened; the solver steps copies of it to look ahead.
//
// Only the lowest block of a column can be tapped. It drops into the
// shredder, which lets its pieces fall onto the belt one by one, each onto an
// empty plate passing under it. A piece that comes past an open hole of its
// colour falls in; the others ride on round the loop. A hole that is full
// leaves and the next one of its lane takes its place. The level is won when
// every hole is full, and lost when the belt is full and not one piece on it
// has a hole to go to: then nothing can move any more.

import { DROP_TICKS, HOLE_BLOCKS, LANES, NEXT_TICKS, PIECES, QUEUE_MAX, SWAP_TICKS, stations } from './config.js';

export class Board {
  // level: { colors: [name], columns: [[name, ...] from the bottom up], lanes: [[name, ...], ...], belt, pieces?, holeBlocks? }
  constructor(level) {
    this.level = level;
    this.palette = level.colors;
    const index = new Map(level.colors.map((name, i) => [name, i]));

    this.cols = level.columns.map((column) => Int8Array.from(column, (name) => index.get(name)));
    this.heads = new Uint8Array(this.cols.length); // blocks already taken from each column
    this.left = this.cols.reduce((sum, column) => sum + column.length, 0); // blocks still standing

    this.cells = level.belt;
    this.belt = new Int8Array(this.cells).fill(-1); // colour on each plate, or -1
    this.count = 0; // pieces on the belt
    this.counts = new Uint8Array(level.colors.length); // the same, per colour
    this.tick = 0;
    const at = stations(this.cells);
    this.chute = at.chute;
    this.holeAt = at.holes;

    this.pieces = level.pieces ?? PIECES;
    this.cap = (level.holeBlocks ?? HOLE_BLOCKS) * this.pieces; // pieces a hole takes
    let holeId = 0;
    this.lanes = Array.from({ length: LANES }, (_, lane) => (level.lanes[lane] ?? []).map((name, place) => ({ id: holeId++, lane, place, color: index.get(name) })));
    this.holes = this.lanes.flat();
    this.front = new Uint8Array(LANES); // index of the current hole of each lane
    this.fill = new Uint8Array(LANES); // pieces in it
    this.swap = new Uint8Array(LANES); // ticks until the current hole is in place and open
    this.holesLeft = this.holes.length;

    this.queue = []; // blocks in the shredder: { id, col, color, left, at }
    this.nextBlock = 0;
    this.state = 'playing'; // 'playing' | 'won' | 'lost'
  }

  clone() {
    const copy = Object.create(Board.prototype);
    Object.assign(copy, this);
    copy.heads = this.heads.slice();
    copy.belt = this.belt.slice();
    copy.counts = this.counts.slice();
    copy.front = this.front.slice();
    copy.fill = this.fill.slice();
    copy.swap = this.swap.slice();
    copy.queue = this.queue.map((block) => ({ ...block }));
    return copy;
  }

  // Identifies a position once everything has come to rest. Where on the
  // belt the pieces ride makes no difference then.
  key() {
    return `${this.heads.join(',')}|${this.counts.join(',')}|${this.front.join(',')}|${this.fill.join(',')}`;
  }

  // ---------------------------------------------------------------- blocks --

  height(col) {
    return this.cols[col].length - this.heads[col];
  }

  // Colour of the block that can be tapped in a column, or -1.
  bottom(col) {
    return this.heads[col] < this.cols[col].length ? this.cols[col][this.heads[col]] : -1;
  }

  // Colour of the block `row` places above the lowest one, or -1.
  blockAt(col, row) {
    return this.cols[col][this.heads[col] + row] ?? -1;
  }

  // Columns that still have a block.
  moves() {
    if (this.state !== 'playing') return [];
    const out = [];
    for (let col = 0; col < this.cols.length; col++) if (this.heads[col] < this.cols[col].length) out.push(col);
    return out;
  }

  // ----------------------------------------------------------------- holes --

  // The hole of a lane, whether it is open already or still coming up.
  hole(lane) {
    return this.lanes[lane][this.front[lane]] ?? null;
  }

  openHole(lane) {
    return this.swap[lane] === 0 ? this.hole(lane) : null;
  }

  // Does a hole take this colour, now or as soon as it is in place?
  wanted(color) {
    for (let lane = 0; lane < this.lanes.length; lane++) if (this.hole(lane)?.color === color) return true;
    return false;
  }

  // ------------------------------------------------------------------ belt --

  // The plate that stands at a station in this tick.
  cellAt(station) {
    return (((station - this.tick) % this.cells) + this.cells) % this.cells;
  }

  // The station a plate stands at.
  stationOf(cell) {
    return (cell + this.tick) % this.cells;
  }

  // Full, and not one piece on it has a hole to go to.
  jammed() {
    if (this.count < this.cells) return false;
    for (let lane = 0; lane < this.lanes.length; lane++) {
      const hole = this.hole(lane);
      if (hole && this.counts[hole.color] > 0) return false;
    }
    return true;
  }

  // Nothing is on its way any more: the shredder is empty, every hole is in
  // place and no piece on the belt has a hole to go to.
  quiet() {
    if (this.queue.length) return false;
    for (let lane = 0; lane < this.lanes.length; lane++) {
      if (this.swap[lane] > 0) return false;
      const hole = this.hole(lane);
      if (hole && this.counts[hole.color] > 0) return false;
    }
    return true;
  }

  // ------------------------------------------------------------------- tap --

  // Sends the lowest block of a column to the shredder. Returns null when
  // there is nothing to tap, { ok: false } when the shredder cannot take
  // another block yet, and otherwise { ok: true, col, color, block, at }.
  tap(col) {
    if (this.state !== 'playing' || this.heads[col] >= this.cols[col].length) return null;
    if (this.queue.length >= QUEUE_MAX) return { ok: false, col };
    const color = this.cols[col][this.heads[col]++];
    this.left--;
    const block = { id: this.nextBlock++, col, color, left: this.pieces, at: this.tick + DROP_TICKS };
    this.queue.push(block);
    return { ok: true, col, color, block: block.id, at: block.at };
  }

  // ------------------------------------------------------------------ tick --

  // Moves the belt on by one plate. Events, in order:
  //   { type: 'open', lane, hole }           the next hole is in place
  //   { type: 'swallow', lane, hole, cell, color, fill }
  //   { type: 'full', lane, hole, next }     next is -1 when the lane has run out
  //   { type: 'drop', cell, color, block, left }
  step(events = null) {
    if (this.state === 'lost') return;
    this.tick++;
    if (this.state === 'won') return; // the empty belt just keeps turning

    for (let lane = 0; lane < this.lanes.length; lane++) {
      if (this.swap[lane] > 0 && --this.swap[lane] === 0) events?.push({ type: 'open', lane, hole: this.hole(lane)?.id ?? -1 });
    }

    for (let lane = 0; lane < this.lanes.length; lane++) {
      const hole = this.openHole(lane);
      if (!hole) continue;
      const cell = this.cellAt(this.holeAt[lane]);
      if (this.belt[cell] !== hole.color) continue;
      this.belt[cell] = -1;
      this.count--;
      this.counts[hole.color]--;
      this.fill[lane]++;
      events?.push({ type: 'swallow', lane, hole: hole.id, cell, color: hole.color, fill: this.fill[lane] });
      if (this.fill[lane] < this.cap) continue;
      this.front[lane]++;
      this.fill[lane] = 0;
      this.holesLeft--;
      const next = this.hole(lane);
      this.swap[lane] = next ? SWAP_TICKS : 0;
      events?.push({ type: 'full', lane, hole: hole.id, next: next?.id ?? -1 });
    }

    const head = this.queue[0];
    if (head && this.tick >= head.at) {
      const cell = this.cellAt(this.chute);
      if (this.belt[cell] < 0) {
        this.belt[cell] = head.color;
        this.count++;
        this.counts[head.color]++;
        head.left--;
        events?.push({ type: 'drop', cell, color: head.color, block: head.id, left: head.left });
        if (head.left === 0) {
          this.queue.shift();
          if (this.queue.length) this.queue[0].at = Math.max(this.queue[0].at, this.tick + NEXT_TICKS);
        }
      }
    }

    if (this.holesLeft === 0) this.state = 'won';
    else if (this.jammed()) this.state = 'lost';
  }

  // Runs on until nothing is on its way any more.
  settle(limit = 6000) {
    while (this.state === 'playing' && limit-- > 0 && !this.quiet()) this.step();
    return this;
  }
}
