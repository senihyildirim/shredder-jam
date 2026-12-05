// Shared constants for Shredder Jam.

export const COLORS = {
  red: '#f5384f',
  blue: '#2f8dff',
  yellow: '#ffc61a',
  green: '#49cf33',
  purple: '#a25cff',
};

export const COLOR_LABELS = {
  red: 'RED',
  blue: 'BLUE',
  yellow: 'YELLOW',
  green: 'GREEN',
  purple: 'PURPLE',
};

export const PIECES = 6; // pieces the shredder makes of one block
export const HOLE_BLOCKS = 3; // a hole takes the pieces of this many blocks
export const LANES = 3; // holes open at the same time
export const QUEUE_MAX = 3; // blocks the shredder holds at once: one in the gears, two waiting

// The rules run in ticks: in one tick the belt moves on by one plate.
export const DROP_TICKS = 3; // a tapped block needs this long to reach the gears
export const NEXT_TICKS = 2; // pause between two blocks in the gears
export const SWAP_TICKS = 11; // a full hole needs this long to make room for the next one

export const STORAGE_KEY = 'shredderjam.save.v1';
export const START_COINS = 500;

// ------------------------------------------------------------ the belt ----
//
// The belt is a closed loop lying on the floor: two straights of length
// BELT_L joined by half circles of radius BELT_R. x runs to the right and z
// toward the player. A place on it is given as a distance s along the loop,
// which starts under the shredder in the middle of the back straight and
// runs to the right, round the bend, back along the front straight (past the
// holes, right to left) and round the other bend.

export const BELT_L = 4;
export const BELT_R = 1;
export const BELT_LEN = 2 * BELT_L + 2 * Math.PI * BELT_R;
export const BELT_SPEED = 5.2; // world units a second

// Where the distance s lies: { x, z, angle } with angle the heading there
// (0 = toward +x, a quarter turn = toward +z).
export function beltPoint(s) {
  const half = BELT_L / 2;
  const bend = Math.PI * BELT_R;
  let d = ((s % BELT_LEN) + BELT_LEN) % BELT_LEN;
  if (d < half) return { x: d, z: -BELT_R, angle: 0 };
  d -= half;
  if (d < bend) {
    const a = d / BELT_R;
    return { x: half + Math.sin(a) * BELT_R, z: -Math.cos(a) * BELT_R, angle: a };
  }
  d -= bend;
  if (d < BELT_L) return { x: half - d, z: BELT_R, angle: Math.PI };
  d -= BELT_L;
  if (d < bend) {
    const a = d / BELT_R;
    return { x: -half - Math.sin(a) * BELT_R, z: Math.cos(a) * BELT_R, angle: Math.PI + a };
  }
  d -= bend;
  return { x: -half + d, z: -BELT_R, angle: 0 };
}

// The plates of a belt with `cells` plates that stand under the shredder and
// next to the three holes (left, middle, right) when a tick begins. `reach`
// is how far the outer holes are from the middle one.
export function stations(cells) {
  const pitch = BELT_LEN / cells;
  const k = Math.min(Math.round(1.86 / pitch), Math.floor(BELT_L / 2 / pitch));
  const mid = cells / 2;
  return { chute: 0, holes: [mid + k, mid, mid - k], reach: k * pitch, pitch };
}
