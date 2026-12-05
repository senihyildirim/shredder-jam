# Shredder Jam

A small HTML5 puzzle demo. Coloured blocks stand in columns over a shredder,
and only the lowest block of a column can be tapped. It drops between the
gears and comes out as six pieces on a belt that runs in a loop. A piece that
passes an open hole of its colour falls in; the others keep riding and take up
room. A hole that holds eighteen pieces leaves and the next one of its lane
moves up. Fill every hole before the belt is full of pieces that have nowhere
to go.

**Play:** https://senihyildirim.github.io/shredder-jam/

Three levels: Easy, Medium and Hard.

## Run locally

The game is plain static files with no build step. ES modules do not load from
`file://`, so start the small local server:

```
python serve.py
```

Then open http://localhost:8776.

## Handy URLs

- `?level=1` … `?level=3` starts a level directly.
- `?sim=1` shows how the tuning bots do on each level.

## How it runs

The rules (`src/board.js`) run in ticks, one for every plate the belt moves
on, and know nothing about drawing. The scene steps the board and shows what
happened; the hint solver steps copies of it to look ahead. The level is lost
only when the belt is full and not one piece on it has a hole to go to, so
how fast you tap makes no difference, only the order.

## Tuning levels

Levels are generated from a seed (`src/generator.js`, specs in
`src/levels.js`). The generator lays out the holes, writes down an order of
blocks that fills them and deals that order out over the columns, so every
level has a solution; `park` and `hold` decide how many blocks that solution
sends before their hole is open. To look for other seeds:

```
node tools/tune.mjs hard 30
```

It prints, per seed, how full the belt gets in the built-in solution and how
often a bot that taps any column and a colour-matching bot win. A third
argument overrides the spec, and `show` draws each level:

```
node tools/tune.mjs medium 20 '{"park":0.5}' show
```

## Credits

- [three.js](https://threejs.org) (MIT), vendored in `vendor/three`.
- [Fredoka](https://fonts.google.com/specimen/Fredoka) font (OFL), vendored in `vendor/fonts`.

All models are generated in code (`src/models.js`) and all sounds are
synthesized with WebAudio (`src/audio.js`).
