// Level tuning helper:
//   node tools/tune.mjs [easy|medium|hard|all] [seedCount] [specOverridesJson] [show|sum|min]
// For each seed it prints how full the belt gets in the built-in solution
// and how often simple bots win the level. Seeds in src/levels.js were picked
// here. "show" also draws each level, "min" also looks for the smallest belt
// the level can be won with (slow), "sum" prints only the totals.

import { generateLevel, mulberry32 } from '../src/generator.js';
import { LEVEL_SPECS } from '../src/levels.js';
import { bots, greedyWins, minBelt, winRate } from '../src/sim.js';

const which = process.argv[2];
const seedCount = Number(process.argv[3] ?? 30);
const overrides = JSON.parse(process.argv[4] ?? '{}');
const mode = process.argv[5] ?? '';
const pct = (v) => `${Math.round(v * 100)}%`.padStart(4);
const letter = { red: 'R', blue: 'B', yellow: 'Y', green: 'G', purple: 'P' };

// The columns as they stand, lowest row last, and the lanes of holes under them.
function draw(level) {
  const rows = Math.max(...level.columns.map((column) => column.length));
  for (let row = rows - 1; row >= 0; row--) console.log('     ' + level.columns.map((column) => letter[column[row]] ?? '.').join(' '));
  console.log('     holes: ' + level.lanes.map((lane) => lane.map((c) => letter[c]).join('')).join(' | '));
}

for (const base of LEVEL_SPECS) {
  if (which && which !== 'all' && base.id !== which) continue;
  const spec = { ...base, ...overrides };
  console.log(`\n== ${spec.id}  ${spec.cols}x${spec.rows}  colors=${spec.colors.length}  belt=${spec.belt}  (current seed ${base.seed})`);
  if (mode !== 'sum') console.log('seed  peak minBelt | random match greedy');
  let random = 0;
  let match = 0;
  let made = 0;
  for (let seed = 1; seed <= seedCount; seed++) {
    let level;
    try {
      level = generateLevel({ ...spec, seed });
    } catch (error) {
      console.log(String(seed).padStart(4), ' ', error.message);
      continue;
    }
    const rng = mulberry32(seed);
    const r = winRate(level, bots.random, rng, 200);
    const m = winRate(level, bots.match, rng, 200);
    random += r;
    match += m;
    made++;
    if (mode === 'sum') continue;
    console.log(
      String(seed).padStart(4),
      String(level.peak).padStart(5),
      String(mode === 'min' ? minBelt(level) : '-').padStart(7),
      '|',
      pct(r).padStart(6),
      pct(m).padStart(5),
      greedyWins(level) ? '  wins' : '  loses',
    );
    if (mode === 'show') draw(level);
  }
  console.log(`random ${pct(random / made)}  match ${pct(match / made)}`);
}
