// Procedural models and textures: the blocks, the shredder with its hopper,
// the belt and the holes. No model or image files.
//
// x runs to the right, y up and z toward the player. The floor is y = 0.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { BELT_L, BELT_R, COLORS } from './config.js';

const BODY = '#ffc531'; // the shredder
const BODY_DARK = '#f0a01a';
const BODY_LIGHT = '#ffd968';
const FRAME = '#7f95b8'; // legs, posts and shelf
const PANEL = '#c9d8ec'; // the wall the blocks stand against
const STEEL = '#93a1b8';
const RAIL = '#8ea5cc';
const SLATE = '#56647e';
const DECK = '#3c4860';
const WHITE = '#f4f7fc';
const INK = '#263550';

export const BLOCK = 0.78; // edge of a block
export const PITCH = 0.84; // distance from one block to the next
export const PIECE = 0.3; // edge of a piece
export const GRID_Y = 4.0; // underside of the lowest row
export const GRID_Z = -1.25; // the plane the blocks, the gears and the hopper stand in
export const GEAR_Y = 2.62; // the axles of the gears
export const GEAR_X = 0.5;
export const RAMP = { x: 1.08, y: 2.66 }; // lower end of the hopper's right side
export const SPOUT_Y = 0.82; // where the pieces come out
export const PLATE_TOP = 0.4; // the belt's plates
export const LANE_W = 0.58; // how wide they are
export const BIN_R = 0.86; // a hole is a round bin standing on the floor
export const BIN_TOP = 0.46;

let environmentMap = null;
export function setEnvironmentMap(texture) {
  environmentMap = texture;
}

// ------------------------------------------------------------- helpers ----

function paint(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const count = g.attributes.position.count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    data[i * 3] = c.r;
    data[i * 3 + 1] = c.g;
    data[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return g;
}

export function lighten(color, amount) {
  return new THREE.Color(color).lerp(new THREE.Color('#ffffff'), amount);
}

export function darken(color, amount) {
  return new THREE.Color(color).lerp(new THREE.Color('#141a2b'), amount);
}

const css = (color) => `#${color.getHexString()}`;

function box(w, h, d, radius, x = 0, y = 0, z = 0) {
  const geometry = new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2, h / 2, d / 2));
  geometry.translate(x, y, z);
  return geometry;
}

function cylinder(radius, height, x, y, z, axis = 'y') {
  const geometry = new THREE.CylinderGeometry(radius, radius, height, 24);
  if (axis === 'z') geometry.rotateX(Math.PI / 2);
  geometry.translate(x, y, z);
  return geometry;
}

// Turns a profile of [radius, height] points around the y axis.
function lathe(profile, segments = 44) {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
}

function plasticMaterial(extra = {}) {
  return new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0,
    clearcoat: 0.5,
    clearcoatRoughness: 0.28,
    envMap: environmentMap,
    envMapIntensity: 0.35,
    ...extra,
  });
}

function matteMaterial(extra = {}) {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.8,
    metalness: 0,
    envMap: environmentMap,
    envMapIntensity: 0.15,
    ...extra,
  });
}

function solid(parts, material) {
  const mesh = new THREE.Mesh(mergeGeometries(parts), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// A canvas texture with something drawn on it, made once per key.
const textureCache = new Map();
function drawn(key, width, height, draw) {
  if (!textureCache.has(key)) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    draw(canvas.getContext('2d'), width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    textureCache.set(key, texture);
  }
  return textureCache.get(key);
}

// The closed outline of the belt at a distance r from the middle of its
// loop, in the (x, y) plane of a shape.
function trackPath(r, Type = THREE.Shape) {
  const path = new Type();
  const half = BELT_L / 2;
  path.moveTo(-half, -r);
  path.lineTo(half, -r);
  path.absarc(half, 0, r, -Math.PI / 2, Math.PI / 2, false);
  path.lineTo(-half, r);
  path.absarc(-half, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  return path;
}

// A band that follows the belt, from rIn to rOut wide (rIn 0 fills the
// middle) and from y0 up by `height`.
function trackBand(rIn, rOut, y0, height, bevel = 0.02) {
  const shape = trackPath(rOut);
  if (rIn > 0) shape.holes.push(trackPath(rIn, THREE.Path));
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 2,
    curveSegments: 18,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y0 + bevel, 0);
  return geometry;
}

// ---------------------------------------------------------------- blocks ----

const kept = new Map(); // geometries and materials that live as long as the page

function keep(key, make) {
  if (!kept.has(key)) kept.set(key, make());
  return kept.get(key);
}

export function createBlock(color) {
  const geometry = keep('block', () => new RoundedBoxGeometry(BLOCK, BLOCK, BLOCK, 4, 0.12));
  const material = keep(`block:${color}`, () =>
    new THREE.MeshPhysicalMaterial({
      color: COLORS[color],
      roughness: 0.32,
      clearcoat: 0.7,
      clearcoatRoughness: 0.2,
      envMap: environmentMap,
      envMapIntensity: 0.45,
    }),
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.keep = true;
  return mesh;
}

// All pieces are drawn as one instanced mesh; the scene sets where each is
// and what colour it has.
export function createPieces(max) {
  const geometry = new RoundedBoxGeometry(PIECE, PIECE, PIECE, 2, 0.055);
  const material = new THREE.MeshPhysicalMaterial({
    roughness: 0.35,
    clearcoat: 0.6,
    clearcoatRoughness: 0.25,
    envMap: environmentMap,
    envMapIntensity: 0.4,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, max);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color('#ffffff'));
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

// -------------------------------------------------------------- shredder ----

function gearGeometry(teeth, rOut, rRoot, depth) {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  const at = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const points = [at(rRoot, a), at(rRoot, a + step * 0.2), at(rOut, a + step * 0.34), at(rOut, a + step * 0.66), at(rRoot, a + step * 0.8)];
    points.forEach(([x, y], j) => (i + j === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: depth - 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelOffset: -0.03, bevelSegments: 2 });
  geometry.translate(0, 0, -(depth - 0.06) / 2);
  return geometry;
}

function createGear() {
  const parts = [paint(gearGeometry(9, 0.6, 0.45, 0.82), STEEL), paint(cylinder(0.21, 0.9, 0, 0, 0, 'z'), SLATE), paint(cylinder(0.08, 0.96, 0, 0, 0, 'z'), WHITE)];
  // Three holes in the web, so that the turning shows.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    parts.push(paint(cylinder(0.075, 0.86, Math.cos(a) * 0.32, Math.sin(a) * 0.32, 0, 'z'), SLATE));
  }
  return solid(parts, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.3, envMap: environmentMap, envMapIntensity: 0.55 }));
}

// Where a block that waits for the gears lies on the hopper: side is -1 for
// the left side and 1 for the right one. Returns { x, y, angle }.
export function rampSpot(side, cols) {
  const top = { x: (cols * PITCH) / 2 + 0.14, y: GRID_Y - 0.14 };
  const angle = Math.atan2(top.y - RAMP.y, top.x - RAMP.x);
  const along = 0.52;
  const off = 0.07 + BLOCK / 2;
  const x = RAMP.x + Math.cos(angle) * along - Math.sin(angle) * off;
  const y = RAMP.y + Math.sin(angle) * along + Math.cos(angle) * off;
  return { x: side * x, y, angle: side * angle };
}

// The machine for a level of cols x rows blocks: the wall they stand
// against, the hopper under them, the two gears and the body with its spout
// over the back of the belt. Returns { group, body, gears: [left, right] }.
export function createMachine(cols, rows) {
  const group = new THREE.Group();
  const gridW = cols * PITCH;
  const gridH = rows * PITCH;
  const half = gridW / 2;

  // The frame the blocks stand in.
  const wall = new THREE.Shape();
  const ww = gridW + 0.5;
  const wh = gridH + 0.5;
  const wr = 0.3;
  wall.moveTo(-ww / 2 + wr, 0);
  wall.lineTo(ww / 2 - wr, 0);
  wall.quadraticCurveTo(ww / 2, 0, ww / 2, wr);
  wall.lineTo(ww / 2, wh - wr);
  wall.quadraticCurveTo(ww / 2, wh, ww / 2 - wr, wh);
  wall.lineTo(-ww / 2 + wr, wh);
  wall.quadraticCurveTo(-ww / 2, wh, -ww / 2, wh - wr);
  wall.lineTo(-ww / 2, wr);
  wall.quadraticCurveTo(-ww / 2, 0, -ww / 2 + wr, 0);
  const wallGeometry = new THREE.ExtrudeGeometry(wall, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelOffset: -0.03, bevelSegments: 2 });
  wallGeometry.translate(0, GRID_Y - 0.22, GRID_Z - BLOCK / 2 - 0.27);

  // The back of the hopper, from the wall down to the gears.
  const back = new THREE.Shape();
  back.moveTo(-RAMP.x - 0.1, GEAR_Y - 0.2);
  back.lineTo(RAMP.x + 0.1, GEAR_Y - 0.2);
  back.lineTo(half + 0.24, GRID_Y - 0.1);
  back.lineTo(-half - 0.24, GRID_Y - 0.1);
  back.closePath();
  const backGeometry = new THREE.ExtrudeGeometry(back, { depth: 0.12, bevelEnabled: false });
  backGeometry.translate(0, 0, GRID_Z - BLOCK / 2 - 0.25);

  const frameParts = [paint(wallGeometry, PANEL), paint(backGeometry, PANEL)];
  // Posts at both sides and the shelf the lowest row stands on. The shelf
  // only reaches under the back half of a block, so a block that is pushed
  // forward drops past it.
  const postZ = GRID_Z - 0.12;
  for (const side of [-1, 1]) {
    frameParts.push(paint(box(0.2, gridH + 0.34, 0.62, 0.08, side * (half + 0.17), GRID_Y + gridH / 2 + 0.02, postZ), FRAME));
    frameParts.push(paint(box(0.3, 0.16, 0.72, 0.07, side * (half + 0.17), GRID_Y + gridH + 0.22, postZ), WHITE));
  }
  frameParts.push(paint(box(gridW + 0.54, 0.14, 0.36, 0.06, 0, GRID_Y - 0.075, GRID_Z - 0.27), FRAME));
  // Legs behind the belt.
  for (const side of [-1, 1]) {
    frameParts.push(paint(box(0.4, 1.4, 0.5, 0.1, side * 1.15, 0.7, -1.98), FRAME));
    frameParts.push(paint(box(0.66, 0.14, 0.7, 0.06, side * 1.15, 0.07, -1.98), SLATE));
  }
  group.add(solid(frameParts, plasticMaterial()));

  // The body shakes while the gears chew, so it is a group of its own.
  const body = new THREE.Group();
  const bodyParts = [
    paint(box(3.2, 1.42, 1.5, 0.2, 0, 1.86, -1.5), BODY),
    paint(box(2.0, 0.66, 0.1, 0.04, 0, 1.8, -0.74), BODY_DARK),
    paint(box(1.02, 0.5, 0.84, 0.12, 0, 1.05, -1.02), BODY_DARK),
    paint(box(0.74, 0.06, 0.58, 0.02, 0, SPOUT_Y - 0.005, -1.02), INK),
    paint(box(2.0, 0.06, 0.98, 0.02, 0, 2.565, GRID_Z + 0.02), INK), // the slot the gears turn in
  ];
  // Vents and bolts on the front.
  for (let i = -1; i <= 1; i++) bodyParts.push(paint(box(1.2, 0.07, 0.06, 0.03, 0, 1.8 + i * 0.17, -0.7), INK));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) bodyParts.push(paint(cylinder(0.075, 0.1, sx * 1.33, 1.86 + sy * 0.48, -0.74, 'z'), WHITE));
  // The hopper: two sloping sides that lead to the gears.
  for (const side of [-1, 1]) {
    const top = { x: half + 0.14, y: GRID_Y - 0.14 };
    const angle = Math.atan2(top.y - RAMP.y, top.x - RAMP.x);
    const length = Math.hypot(top.x - RAMP.x, top.y - RAMP.y) + 0.16;
    const plate = box(length, 0.14, 1.0, 0.06);
    plate.rotateZ(side * angle);
    plate.translate(side * (RAMP.x + top.x) * 0.5, (RAMP.y + top.y) / 2, GRID_Z + 0.02);
    bodyParts.push(paint(plate, BODY_LIGHT));
    // The cheeks that hold the axles.
    bodyParts.push(paint(box(0.3, 0.62, 1.06, 0.1, side * (GEAR_X + 0.82), GEAR_Y - 0.06, GRID_Z + 0.02), BODY));
  }
  body.add(solid(bodyParts, plasticMaterial()));

  const gears = [-1, 1].map((side) => {
    const gear = createGear();
    gear.position.set(side * GEAR_X, GEAR_Y, GRID_Z);
    gear.rotation.z = side < 0 ? 0 : Math.PI / 9;
    body.add(gear);
    return gear;
  });
  group.add(body);
  return { group, body, gears };
}

// ------------------------------------------------------------------ belt ----

// The belt for `cells` plates. Returns { group, plates, rails, label } where
// plates is an instanced mesh the scene moves round the loop and rails glow
// when the belt is nearly full.
export function createBelt(cells) {
  const group = new THREE.Group();
  const side = LANE_W / 2 + 0.05;
  group.add(solid([paint(trackBand(BELT_R - side - 0.1, BELT_R + side + 0.1, 0, 0.3), SLATE), paint(trackBand(BELT_R - side, BELT_R + side, 0.28, 0.06, 0), DECK)], matteMaterial()));

  const rails = solid(
    [paint(trackBand(BELT_R + side, BELT_R + side + 0.13, 0.02, 0.5, 0.03), RAIL), paint(trackBand(0, BELT_R - side, 0.02, 0.5, 0.03), RAIL)],
    plasticMaterial({ emissive: '#ff3b4a', emissiveIntensity: 0 }),
  );
  group.add(rails);

  const pitch = (2 * BELT_L + 2 * Math.PI * BELT_R) / cells;
  const plateGeometry = new RoundedBoxGeometry(pitch * 0.68, 0.07, LANE_W, 2, 0.03);
  const plates = new THREE.InstancedMesh(plateGeometry, new THREE.MeshStandardMaterial({ color: '#d6deea', roughness: 0.55, metalness: 0.1, envMap: environmentMap, envMapIntensity: 0.3 }), cells);
  plates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  plates.receiveShadow = true;
  plates.frustumCulled = false;
  group.add(plates);

  return { group, plates, rails, label: createLoadLabel() };
}

// The sign in the middle of the belt: how many pieces ride on it and how
// many it carries.
function createLoadLabel() {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 168;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.656), new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false, depthTest: false }));
  mesh.renderOrder = 4;
  let shown = '';
  const set = (count, cells, danger) => {
    const key = `${count}/${cells}/${danger}`;
    if (key === shown) return;
    shown = key;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 384, 168);
    ctx.beginPath();
    ctx.roundRect(8, 8, 368, 152, 76);
    ctx.fillStyle = danger ? '#ff4d5e' : '#ffffff';
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = danger ? '#c2253a' : 'rgba(38, 53, 80, 0.3)';
    ctx.stroke();
    // A little cube in front of the numbers.
    ctx.fillStyle = danger ? '#ffffff' : '#8fa3c4';
    ctx.beginPath();
    ctx.roundRect(42, 54, 60, 60, 14);
    ctx.fill();
    ctx.fillStyle = danger ? '#ffffff' : INK;
    ctx.font = "700 92px 'Fredoka', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${count}/${cells}`, 232, 90);
    texture.needsUpdate = true;
  };
  return { mesh, set, dispose: () => texture.dispose() };
}

// ----------------------------------------------------------------- holes ----

// The counter over a hole: "7/18" in a white pill.
export function counterTexture(text) {
  return drawn(`counter:${text}`, 256, 128, (ctx) => {
    ctx.beginPath();
    ctx.roundRect(6, 6, 244, 116, 58);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(38, 53, 80, 0.3)';
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = "700 78px 'Fredoka', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 70);
  });
}

function wellTexture(color) {
  return drawn(`well:${color}`, 128, 128, (ctx) => {
    const gradient = ctx.createRadialGradient(64, 76, 6, 64, 64, 64);
    gradient.addColorStop(0, '#10141f');
    gradient.addColorStop(0.7, css(darken(COLORS[color], 0.72)));
    gradient.addColorStop(1, css(darken(COLORS[color], 0.5)));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
}

function checkTexture() {
  return drawn('check', 128, 128, (ctx) => {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 20;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(30, 68);
    ctx.lineTo(54, 92);
    ctx.lineTo(100, 38);
    ctx.stroke();
  });
}

const WELL_R = 0.6;
const PILE_LOW = 0.11;
const PILE_HIGH = 0.4;
// Where the pieces lie that show on top of the pile, in shares of the well.
const BITS = [
  [0, 0, 0.3],
  [0.52, 0.1, 1.2],
  [-0.48, 0.22, 2.1],
  [0.16, 0.56, 0.8],
  [-0.2, -0.52, 1.7],
  [0.5, -0.42, 2.6],
  [-0.6, -0.26, 0.5],
  [-0.28, 0.66, 1.1],
  [0.66, 0.48, 1.9],
];

// A hole for one colour that takes `cap` pieces. Returns { group, label,
// setFill(n), close(k), dispose } where close shows the lid coming down.
export function createHole(color, cap) {
  const group = new THREE.Group();
  const hex = COLORS[color];

  const bin = new THREE.Mesh(
    lathe([
      [WELL_R, 0.04],
      [WELL_R, BIN_TOP - 0.06],
      [WELL_R + 0.05, BIN_TOP],
      [BIN_R - 0.12, BIN_TOP],
      [BIN_R - 0.06, BIN_TOP - 0.06],
      [BIN_R - 0.05, 0.12],
      [BIN_R, 0.06],
      [BIN_R, 0],
      [WELL_R, 0],
    ]),
    new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25, envMap: environmentMap, envMapIntensity: 0.4, side: THREE.DoubleSide }),
  );
  bin.castShadow = true;
  bin.receiveShadow = true;

  const floorGeometry = new THREE.CircleGeometry(WELL_R, 40);
  floorGeometry.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(floorGeometry, new THREE.MeshBasicMaterial({ map: wellTexture(color), toneMapped: false }));
  floor.position.y = 0.05;

  const pileGeometry = new THREE.CylinderGeometry(WELL_R - 0.005, WELL_R - 0.005, 1, 36);
  pileGeometry.translate(0, 0.5, 0);
  const pile = new THREE.Mesh(pileGeometry, new THREE.MeshStandardMaterial({ color: darken(hex, 0.16), roughness: 0.7 }));
  pile.position.y = 0.045;
  pile.receiveShadow = true;
  pile.visible = false;

  const bitGeometry = new RoundedBoxGeometry(PIECE, PIECE, PIECE, 2, 0.055);
  const bitMaterial = new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.35, clearcoat: 0.6, envMap: environmentMap, envMapIntensity: 0.4 });
  const bits = BITS.map(([x, z, turn]) => {
    const bit = new THREE.Mesh(bitGeometry, bitMaterial);
    bit.position.set(x * (WELL_R - 0.17), 0, z * (WELL_R - 0.17));
    bit.rotation.set(0.25 * Math.sin(turn * 3), turn, 0.25 * Math.cos(turn * 2));
    bit.visible = false;
    return bit;
  });

  const lid = new THREE.Group();
  const cap3d = new THREE.Mesh(
    lathe([
      [0, 0.16],
      [WELL_R - 0.1, 0.16],
      [WELL_R + 0.1, 0.1],
      [WELL_R + 0.14, 0],
      [0, 0],
    ]),
    new THREE.MeshPhysicalMaterial({ color: lighten(hex, 0.12), roughness: 0.36, clearcoat: 0.6, envMap: environmentMap, envMapIntensity: 0.4, side: THREE.DoubleSide }),
  );
  cap3d.castShadow = true;
  const checkGeometry = new THREE.PlaneGeometry(0.72, 0.72);
  checkGeometry.rotateX(-Math.PI / 2);
  const check = new THREE.Mesh(checkGeometry, new THREE.MeshBasicMaterial({ map: checkTexture(), transparent: true, toneMapped: false }));
  check.position.y = 0.165;
  lid.add(cap3d, check);
  lid.visible = false;

  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.48), new THREE.MeshBasicMaterial({ map: counterTexture(`0/${cap}`), transparent: true, toneMapped: false, depthTest: false }));
  label.position.set(0, 0.56, BIN_R - 0.06);
  label.renderOrder = 5;

  group.add(bin, floor, pile, ...bits, lid, label);

  const setFill = (n) => {
    const ratio = Math.min(1, n / cap);
    const top = PILE_LOW + (PILE_HIGH - PILE_LOW) * ratio;
    pile.visible = n > 0;
    pile.scale.y = top - pile.position.y;
    bits.forEach((bit, i) => {
      bit.visible = n > 0 && i < Math.ceil(ratio * bits.length);
      bit.position.y = top + PIECE * 0.18;
    });
    label.material.map = counterTexture(`${Math.min(n, cap)}/${cap}`);
  };

  // k from 0 (lid high above, unseen) to 1 (lid on the hole).
  const close = (k) => {
    lid.visible = k > 0;
    lid.position.y = BIN_TOP - 0.04 + (1 - k) * 1.1;
    lid.scale.setScalar(0.4 + 0.6 * Math.min(1, k * 1.4));
    label.visible = k <= 0;
  };

  return { group, label, setFill, close };
}
