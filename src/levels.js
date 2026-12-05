// The three demo levels. Each one is generated from its seed (see
// generator.js). Seeds were picked with tools/tune.mjs: a bot that taps any
// column wins them about 90% / 40% / 5% of the time, and one that prefers
// blocks an open hole takes 100% / 95% / 50%.
//
// cols x rows: the blocks; every hole takes the pieces of three of them.
// belt: how many plates the belt has, which is how many pieces it carries.
// stick: how strongly the built-in solution fills one hole before the next.
// park / hold: how often that solution sends a block whose hole is not open
// yet, and how many of those it lets ride the belt at once.
// run: how often a block lies on the same column as the one before it in
// the solution.

import { generateLevel } from './generator.js';

export const LEVEL_SPECS = [
  {
    id: 'easy',
    name: 'EASY',
    seed: 19,
    cols: 6,
    rows: 3,
    colors: ['red', 'blue', 'yellow', 'green'],
    belt: 30,
    stick: 0.7,
    park: 0.15,
    hold: 1,
    run: 0.2,
    reward: 50,
  },
  {
    id: 'medium',
    name: 'MEDIUM',
    seed: 12,
    cols: 6,
    rows: 5,
    colors: ['red', 'blue', 'yellow', 'green', 'purple'],
    belt: 30,
    stick: 0.5,
    park: 0.35,
    hold: 2,
    run: 0.2,
    reward: 100,
  },
  {
    id: 'hard',
    name: 'HARD',
    seed: 4,
    cols: 7,
    rows: 6,
    colors: ['red', 'blue', 'yellow', 'green', 'purple'],
    belt: 30,
    stick: 0.35,
    park: 0.5,
    hold: 3,
    run: 0.2,
    reward: 200,
  },
];

export const LEVELS = LEVEL_SPECS.map((spec) => ({ ...spec, build: () => generateLevel(spec) }));
