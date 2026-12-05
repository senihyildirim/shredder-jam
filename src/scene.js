// Three.js view of a Board: the wall of blocks, the shredder, the belt with
// its pieces, the holes and every animation. The Board decides what happens;
// this file steps it and shows it.
//
// x runs to the right, y up and z toward the player. The belt lies on the
// floor round the origin, the machine stands behind it and the holes are in
// front of it.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
import { BELT_L, BELT_R, BELT_SPEED, COLORS, DROP_TICKS, beltPoint, stations } from './config.js';
import {
  BIN_R,
  BIN_TOP,
  BLOCK,
  GEAR_Y,
  GRID_Y,
  GRID_Z,
  LANE_W,
  PIECE,
  PITCH,
  PLATE_TOP,
  SPOUT_Y,
  createBelt,
  createBlock,
  createHole,
  createMachine,
  createPieces,
  rampSpot,
  setEnvironmentMap,
} from './models.js';

const TILT = THREE.MathUtils.degToRad(32); // how steeply the camera looks down
const FOV = 24;
const GAME_BAND = { top: 0.095, bottom: 0.99 }; // share of the frame the level may use
const MENU_BAND = { top: 0.3, bottom: 0.635 }; // on the menu the machine is a showpiece

const PLATE_Y = PLATE_TOP - 0.035;
const PIECE_Y = PLATE_TOP + PIECE / 2;
const BELT_EDGE = BELT_R + LANE_W / 2 + 0.18; // outer edge of the belt's rail
const HOLE_Z = BELT_EDGE + 0.2 + BIN_R;
const NEXT_Z = HOLE_Z + BIN_R + 0.46; // the hole that comes up next waits in front, smaller
const NEXT_SCALE = 0.42;
const FRONT = NEXT_Z + BIN_R * NEXT_SCALE + 0.12;
const HEAD_Y = GEAR_Y + 0.44; // where a block meets the gears

const DROP_FALL = 0.14; // a piece falling from the spout onto its plate
const HOP_TIME = 0.3; // a piece jumping from the belt into its hole
const LID_TIME = 0.16;
const LEAVE_TIME = 0.24;
const ENTER_TIME = 0.3;

export const ease = {
  linear: (t) => t,
  outCubic: (t) => 1 - (1 - t) ** 3,
  inCubic: (t) => t * t * t,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
  outBounce: (t) => {
    const n = 7.5625;
    const d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
};

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.min(1, Math.max(0, t));

export class GameScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.NoToneMapping; // keeps the toy colours fully saturated
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envMap = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    setEnvironmentMap(this.envMap);

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#cfe0f5', 1.25));
    this.keyLight = new THREE.DirectionalLight('#ffffff', 1.7);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.03;
    this.keyLight.shadow.radius = 3;
    const shadowCam = this.keyLight.shadow.camera;
    shadowCam.near = 1;
    shadowCam.far = 60;
    shadowCam.left = shadowCam.bottom = -9;
    shadowCam.right = shadowCam.top = 9;
    this.scene.add(this.keyLight, this.keyLight.target);

    // The floor everything stands on; it only catches shadows.
    const floorGeometry = new THREE.PlaneGeometry(80, 80);
    floorGeometry.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(floorGeometry, new THREE.ShadowMaterial({ opacity: 0.16 }));
    floor.position.y = -0.002;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.camera = new THREE.PerspectiveCamera(FOV, 9 / 16, 2, 300);

    this.world = new THREE.Group();
    this.scene.add(this.world);

    this.board = null;
    this.menu = false;
    this.paused = false;
    this.cols = 0;
    this.rows = 0;
    this.cells = 0;
    this.pitch = 1;
    this.reach = 1;
    this.tps = 10; // ticks of the board a second
    this.acc = 0; // how far the belt is into the next tick, 0..1
    this.columns = []; // per column, the blocks still standing: { mesh, color }, lowest first
    this.chew = []; // blocks in the shredder: { id, mesh, side, landed }
    this.holes = []; // hole views, by hole id
    this.flyers = []; // pieces on their way from the belt into a hole
    this.machine = null;
    this.belt = null;
    this.pieces = null;
    this.tint = [];
    this.born = null; // per plate, the scene time its piece fell onto it
    this.turn = null; // per plate, how its piece lies
    this.danger = 0;
    this.shake = 0;
    this.jolt = 0;
    this.stuck = false;
    this.busyUntil = 0; // scene time at which the last queued animation ends

    // Hooks for sound and effects; main.js fills these in.
    this.on = { shred: null, drop: null, swallow: null, full: null, leave: null };

    this.tweens = [];
    this.events = [];
    this.time = 0;
    this.width = 360;
    this.height = 640;
    this.onFrame = null;
    this.raf = 0;

    this.v3 = new THREE.Vector3();
    this.dummy = new THREE.Object3D();
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(GRID_Z + BLOCK / 2));
  }

  // ------------------------------------------------------------ sizing ----

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.fitCamera();
  }

  // Backs the camera off until the level fits its band of the frame, then
  // slides the picture to centre it there.
  fitCamera() {
    if (!this.board) return;
    const band = this.menu ? MENU_BAND : GAME_BAND;
    const top = GRID_Y + this.rows * PITCH + 0.45;
    const hw = Math.max(BELT_L / 2 + BELT_EDGE + 0.05, (this.cols * PITCH) / 2 + 0.4);
    const points = [];
    for (const x of [-hw, hw]) points.push([x, top, GRID_Z - 0.7], [x, top, GRID_Z + 0.4], [x, 0, FRONT], [x, 0.5, FRONT - 0.4], [x, 0, -2.3]);

    const target = new THREE.Vector3(0, top * 0.42, 0.6);
    const back = new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT));
    const camera = this.camera;
    camera.aspect = this.width / this.height;
    camera.clearViewOffset();

    const probe = new THREE.Vector3();
    const measure = (distance) => {
      camera.position.copy(target).addScaledVector(back, distance);
      camera.up.set(0, 1, 0);
      camera.lookAt(target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      let maxX = 0;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [x, y, z] of points) {
        probe.set(x, y, z).project(camera);
        maxX = Math.max(maxX, Math.abs(probe.x));
        minY = Math.min(minY, probe.y);
        maxY = Math.max(maxY, probe.y);
      }
      return { maxX, minY, maxY };
    };

    let lo = 6;
    let hi = 300;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      const m = measure(mid);
      if (m.maxX <= 0.97 && m.maxY - m.minY <= 2 * (band.bottom - band.top)) hi = mid;
      else lo = mid;
    }
    const m = measure(hi);
    const wanted = 1 - (band.top + band.bottom); // where the middle of the band is, in NDC
    const shift = (((m.maxY + m.minY) / 2 - wanted) / 2) * this.height;
    camera.setViewOffset(this.width, this.height, 0, -shift, this.width, this.height);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    this.keyLight.target.position.set(0, top * 0.4, 0.5);
    this.keyLight.position.copy(this.keyLight.target.position).add(new THREE.Vector3(-2.5, 13, 11));

    // The signs always face the camera.
    this.belt.label.mesh.quaternion.copy(camera.quaternion);
    for (const view of this.holes) view.label.quaternion.copy(camera.quaternion);
  }

  // ------------------------------------------------------------- level ----

  clearWorld() {
    this.tweens.length = 0;
    this.world.traverse((o) => {
      if (!o.isMesh || o.userData.keep) return;
      o.geometry.dispose();
      o.material.dispose();
    });
    this.belt?.label.dispose();
    this.world.clear();
    this.columns = [];
    this.chew = [];
    this.holes = [];
    this.flyers = [];
    this.machine = null;
    this.belt = null;
    this.pieces = null;
    this.acc = 0;
    this.danger = 0;
    this.shake = 0;
    this.jolt = 0;
    this.stuck = false;
    this.busyUntil = 0;
  }

  colX(col) {
    return (col - (this.cols - 1) / 2) * PITCH;
  }

  rowY(row) {
    return GRID_Y + (row + 0.5) * PITCH;
  }

  laneX(lane) {
    return (lane - 1) * this.reach;
  }

  // Puts a hole where the open one of its lane stands, or where the next
  // one waits.
  seat(view, main) {
    view.group.visible = true;
    view.group.position.set(this.laneX(view.lane), 0, main ? HOLE_Z : NEXT_Z);
    view.group.scale.setScalar(main ? 1 : NEXT_SCALE);
    view.label.visible = main;
  }

  // Builds the scene for a board. Returns how long the intro takes.
  loadBoard(board, { intro = true, menu = false } = {}) {
    this.clearWorld();
    this.board = board;
    this.menu = menu;
    this.cols = board.cols.length;
    this.rows = Math.max(...board.cols.map((column) => column.length));
    this.cells = board.cells;
    const at = stations(this.cells);
    this.pitch = at.pitch;
    this.reach = at.reach;
    this.tps = BELT_SPEED / at.pitch;
    this.tint = board.palette.map((name) => new THREE.Color(COLORS[name]));
    this.born = new Float32Array(this.cells).fill(-10);
    this.turn = new Float32Array(this.cells);

    this.machine = createMachine(this.cols, this.rows);
    this.belt = createBelt(this.cells);
    this.belt.label.mesh.position.set(0, 0.82, 0.34);
    this.belt.label.set(0, this.cells, false);
    this.pieces = createPieces(this.cells + 64);
    this.world.add(this.machine.group, this.belt.group, this.belt.label.mesh, this.pieces);

    this.columns = board.cols.map((column, col) =>
      Array.from(column, (index, row) => {
        const mesh = createBlock(board.palette[index]);
        mesh.position.set(this.colX(col), this.rowY(row), GRID_Z);
        this.world.add(mesh);
        return { mesh, color: board.palette[index] };
      }),
    );

    this.holes = board.holes.map((hole) => {
      const view = createHole(board.palette[hole.color], board.cap);
      Object.assign(view, { id: hole.id, lane: hole.lane, place: hole.place, color: board.palette[hole.color], shown: 0 });
      view.group.visible = false;
      this.world.add(view.group);
      return view;
    });
    for (const view of this.holes) if (view.place < 2) this.seat(view, view.place === 0);

    this.fitCamera();
    if (!intro) return 0;

    // The blocks drop into their frame and the holes pop up.
    let last = 0;
    this.columns.forEach((column, col) =>
      column.forEach(({ mesh }, row) => {
        const y = mesh.position.y;
        const delay = 0.1 + col * 0.03 + row * 0.07;
        last = Math.max(last, delay + 0.42);
        mesh.position.y = y + 7;
        mesh.visible = false;
        this.tween({
          key: mesh,
          delay,
          dur: 0.42,
          ease: ease.outBounce,
          update: (k) => {
            mesh.visible = true;
            mesh.position.y = y + 7 * (1 - k);
          },
        });
      }),
    );
    for (const view of this.holes) {
      if (view.place > 1) continue;
      const size = view.group.scale.x;
      view.group.scale.setScalar(0.001);
      this.tween({ delay: 0.15 + view.lane * 0.08 + view.place * 0.1, dur: 0.35, ease: ease.outBack, update: (k) => view.group.scale.setScalar(Math.max(0.001, size * k)) });
    }
    return last + 0.1;
  }

  // -------------------------------------------------------------- taps ----

  // Plays a tap the board has taken: the lowest block of the column goes to
  // the shredder and the ones above it come down.
  take(result) {
    const column = this.columns[result.col];
    const view = column.shift();
    column.forEach(({ mesh }, row) => {
      const from = mesh.position.y;
      const to = this.rowY(row);
      this.tween({ key: mesh, delay: 0.07 + row * 0.03, dur: 0.3, ease: ease.outBounce, update: (k) => (mesh.position.y = lerp(from, to, k)) });
    });

    // The first block in goes straight between the gears; the next ones
    // wait on the sides of the hopper.
    let side = 0;
    if (this.board.queue.length > 1) {
      const taken = this.chew.map((item) => item.side);
      const near = view.mesh.position.x <= 0 ? -1 : 1;
      side = taken.includes(near) ? -near : near;
    }
    const item = { id: result.block, mesh: view.mesh, side, landed: false };
    this.chew.push(item);

    const mesh = view.mesh;
    this.cancel(mesh);
    mesh.scale.setScalar(1);
    mesh.rotation.set(0, 0, 0);
    const from = mesh.position.clone();
    const spot = side ? rampSpot(side, this.cols) : { x: 0, y: HEAD_Y, angle: 0 };
    const roll = spot.angle + (from.x > spot.x ? 1 : -1) * (Math.PI / 2);
    this.tween({
      key: mesh,
      dur: DROP_TICKS / this.tps,
      update: (k) => {
        const e = ease.inOutCubic(k);
        mesh.position.set(lerp(from.x, spot.x, e), lerp(from.y, spot.y, k * k) + Math.sin(Math.PI * k) * 0.12, GRID_Z + Math.sin(Math.PI * k) * 0.34);
        mesh.rotation.z = roll * e;
      },
      done: () => {
        mesh.rotation.z = spot.angle; // a cube looks the same a quarter turn on
        item.landed = true;
      },
    });
  }

  // The blocks in the shredder follow the board's queue: the first one sinks
  // between the gears as its pieces come out, the others wait their turn.
  stepChew(dt) {
    const queue = this.board.queue;
    const follow = Math.min(1, dt * 16);
    this.chew = this.chew.filter((item) => {
      const index = queue.findIndex((block) => block.id === item.id);
      if (index < 0) {
        this.world.remove(item.mesh);
        return false;
      }
      if (!item.landed) return true;
      const mesh = item.mesh;
      let x = 0;
      let y = HEAD_Y;
      let angle = 0;
      let wide = 1;
      let tall = 1;
      if (index === 0) {
        item.side = 0;
        const gone = 1 - queue[0].left / this.board.pieces;
        y = HEAD_Y - gone * 0.5;
        tall = 1 - gone * 0.72;
        wide = 1 - gone * 0.2;
        if (this.board.tick >= queue[0].at) x = Math.sin(this.time * 46) * 0.014;
      } else {
        const spot = rampSpot(item.side, this.cols);
        x = spot.x;
        y = spot.y;
        angle = spot.angle;
      }
      mesh.position.x += (x - mesh.position.x) * follow;
      mesh.position.y += (y - mesh.position.y) * follow;
      mesh.position.z = GRID_Z;
      mesh.rotation.z += (angle - mesh.rotation.z) * follow;
      mesh.scale.set(wide, mesh.scale.y + (tall - mesh.scale.y) * follow, 1);
      return true;
    });
  }

  // Is the shredder working on a block right now?
  chewing() {
    const head = this.board?.queue[0];
    return Boolean(head) && this.board.tick >= head.at && this.board.state === 'playing';
  }

  // ------------------------------------------------------------ events ----

  // Shows what one tick of the board did.
  play(events) {
    const board = this.board;
    for (const event of events) {
      if (event.type === 'drop') {
        this.born[event.cell] = this.time;
        this.turn[event.cell] = (Math.random() - 0.5) * 0.9;
        if (event.left === board.pieces - 1) this.on.shred?.(board.palette[event.color], this.toClient({ x: 0, y: GEAR_Y + 0.5, z: GRID_Z + 0.4 }));
        this.on.drop?.(board.palette[event.color], this.toClient({ x: 0, y: GEAR_Y + 0.55, z: GRID_Z + 0.4 }));
      } else if (event.type === 'swallow') {
        const view = this.holes[event.hole];
        const point = beltPoint(board.holeAt[event.lane] * this.pitch);
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.3;
        this.flyers.push({
          from: new THREE.Vector3(point.x, PIECE_Y, point.z),
          to: new THREE.Vector3(this.laneX(event.lane) + Math.cos(a) * r, BIN_TOP - 0.12, HOLE_Z + Math.sin(a) * r),
          t: 0,
          spin: (Math.random() - 0.5) * 9,
          color: event.color,
          view,
        });
        this.busyUntil = Math.max(this.busyUntil, this.time + HOP_TIME);
      } else if (event.type === 'full') {
        this.finish(this.holes[event.hole], event.next);
      } else if (event.type === 'open' && event.hole >= 0) {
        const group = this.holes[event.hole].group;
        this.tween({ dur: 0.26, update: (k) => group.scale.setScalar(1 + Math.sin(Math.PI * k) * 0.07) });
      }
    }
  }

  // A hole is full: once the last pieces are in, its lid comes down, it
  // leaves and the next one of its lane moves up.
  finish(view, nextId) {
    const wait = HOP_TIME + 0.06;
    const here = () => this.toClient({ x: view.group.position.x, y: BIN_TOP, z: HOLE_Z });
    this.tween({ delay: wait, dur: LID_TIME, ease: ease.outCubic, update: (k) => view.close(k), done: () => this.on.full?.(view.color, here()) });
    this.tween({
      delay: wait + LID_TIME + 0.1,
      dur: LEAVE_TIME,
      ease: ease.inCubic,
      update: (k) => {
        view.group.scale.setScalar(Math.max(0.001, 1 - k));
        view.group.position.y = k * 0.5;
      },
      done: () => {
        view.group.visible = false;
        this.on.leave?.(view.color, here());
      },
    });
    this.busyUntil = Math.max(this.busyUntil, this.time + wait + LID_TIME + 0.1 + LEAVE_TIME + 0.1);
    if (nextId < 0) return;

    const next = this.holes[nextId];
    const after = this.holes.find((other) => other.lane === view.lane && other.place === next.place + 1);
    const start = wait + LID_TIME + 0.2;
    this.tween({
      delay: start,
      dur: ENTER_TIME,
      ease: ease.outBack,
      update: (k, raw) => {
        next.group.visible = true;
        next.group.position.z = lerp(NEXT_Z, HOLE_Z, ease.outCubic(raw));
        next.group.scale.setScalar(lerp(NEXT_SCALE, 1, k));
      },
      done: () => this.seat(next, true),
    });
    if (after) {
      this.tween({
        delay: start + 0.12,
        dur: 0.3,
        ease: ease.outBack,
        update: (k) => {
          this.seat(after, false);
          after.group.scale.setScalar(Math.max(0.001, NEXT_SCALE * k));
        },
      });
    }
    this.busyUntil = Math.max(this.busyUntil, this.time + start + ENTER_TIME);
  }

  // ------------------------------------------------------------- hints ----

  // The lowest block of a column swells for a moment.
  nudge(col, size = 0.16) {
    const mesh = this.columns[col]?.[0]?.mesh;
    if (!mesh) return;
    this.tween({
      key: `nudge${col}`,
      dur: 0.5,
      update: (k) => {
        const s = 1 + Math.sin(Math.PI * k) * size;
        mesh.scale.setScalar(s);
        mesh.rotation.z = Math.sin(Math.PI * 4 * k) * 0.07 * (1 - k);
      },
      done: () => {
        mesh.scale.setScalar(1);
        mesh.rotation.z = 0;
      },
    });
  }

  // A block that is not the lowest of its column was tapped: it shakes its
  // head and the one that can be tapped shows itself.
  deny(col, row) {
    const mesh = this.columns[col]?.[row]?.mesh;
    if (!mesh) return;
    this.tween({ key: `deny${col}`, dur: 0.32, update: (k) => (mesh.rotation.z = Math.sin(Math.PI * 5 * k) * 0.1 * (1 - k)), done: () => (mesh.rotation.z = 0) });
    this.nudge(col, 0.1);
  }

  // The shredder is full: it jolts.
  refuse() {
    this.jolt = 1;
  }

  setStuck(stuck) {
    this.stuck = stuck;
    if (stuck) this.shake = 1;
  }

  // ------------------------------------------------------------- frame ----

  // Places the plates and every piece: those riding the belt and those in
  // the air on their way into a hole.
  drawBelt(dt) {
    const board = this.board;
    const dummy = this.dummy;
    const plates = this.belt.plates;
    const pieces = this.pieces;
    const phase = board.tick + this.acc;
    let n = 0;
    for (let cell = 0; cell < this.cells; cell++) {
      const point = beltPoint(((cell + phase) % this.cells) * this.pitch);
      dummy.position.set(point.x, PLATE_Y, point.z);
      dummy.rotation.set(0, -point.angle, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      plates.setMatrixAt(cell, dummy.matrix);

      const color = board.belt[cell];
      if (color < 0) continue;
      const k = clamp01((this.time - this.born[cell]) / DROP_FALL);
      dummy.position.y = lerp(SPOUT_Y - 0.08, PIECE_Y, k * k);
      dummy.rotation.y = -point.angle + this.turn[cell];
      dummy.scale.setScalar(0.7 + 0.3 * k);
      dummy.updateMatrix();
      pieces.setMatrixAt(n, dummy.matrix);
      pieces.setColorAt(n, this.tint[color]);
      n++;
    }

    this.flyers = this.flyers.filter((flyer) => {
      if (!this.paused) flyer.t += dt / HOP_TIME;
      if (flyer.t >= 1) {
        const view = flyer.view;
        view.shown++;
        view.setFill(view.shown);
        this.on.swallow?.(view.color, this.toClient(flyer.to), view.shown);
        return false;
      }
      const k = flyer.t;
      const e = ease.inOutCubic(k);
      dummy.position.set(lerp(flyer.from.x, flyer.to.x, e), lerp(flyer.from.y, flyer.to.y, k * k) + Math.sin(Math.PI * k) * 0.55, lerp(flyer.from.z, flyer.to.z, e));
      dummy.rotation.set(flyer.spin * k, flyer.spin * k * 0.7, 0);
      dummy.scale.setScalar(1 - 0.2 * k);
      dummy.updateMatrix();
      pieces.setMatrixAt(n, dummy.matrix);
      pieces.setColorAt(n, this.tint[flyer.color]);
      n++;
      return true;
    });

    pieces.count = n;
    plates.instanceMatrix.needsUpdate = true;
    pieces.instanceMatrix.needsUpdate = true;
    if (pieces.instanceColor) pieces.instanceColor.needsUpdate = true;
  }

  drawMachine(dt) {
    const chewing = this.chewing();
    const speed = this.board.state === 'lost' ? 0 : chewing ? 7.5 : 0.7;
    const [left, right] = this.machine.gears;
    left.rotation.z -= speed * dt;
    right.rotation.z += speed * dt;

    this.jolt = Math.max(0, this.jolt - dt * 3.5);
    const tremble = chewing ? 0.012 : 0;
    this.machine.body.position.set(Math.sin(this.time * 53) * tremble + Math.sin(this.time * 38) * 0.06 * this.jolt, Math.cos(this.time * 61) * tremble, 0);

    // The rails glow when one more block would fill the belt, and flash when
    // it is jammed.
    const board = this.board;
    const near = board.state !== 'won' && board.count > this.cells - board.pieces;
    this.danger += ((near ? 1 : 0) - this.danger) * Math.min(1, dt * 6);
    this.shake = Math.max(0, this.shake - dt * 1.6);
    const glow = this.stuck ? 0.55 + 0.3 * Math.sin(this.time * 14) : this.danger * (0.3 + 0.2 * Math.sin(this.time * 7));
    this.belt.rails.material.emissiveIntensity = glow;
    this.belt.group.position.x = Math.sin(this.time * 58) * 0.05 * this.shake;
    this.belt.label.set(board.count, this.cells, near || this.stuck);
  }

  // --------------------------------------------------------- projection ----

  toClient(world) {
    const rect = this.canvas.getBoundingClientRect();
    const v = this.v3.set(world.x, world.y, world.z ?? 0).project(this.camera);
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  // The block under a client position: { col, row } with row counted from
  // the lowest block that still stands, or null.
  pick(clientX, clientY) {
    if (!this.board) return null;
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2);
    this.ray.setFromCamera(ndc, this.camera);
    const hit = this.ray.ray.intersectPlane(this.plane, this.v3);
    if (!hit) return null;
    const col = Math.round(hit.x / PITCH + (this.cols - 1) / 2);
    if (col < 0 || col >= this.cols) return null;
    const height = this.board.height(col);
    const at = (hit.y - GRID_Y) / PITCH;
    // A little below the lowest row still counts as that row.
    if (height === 0 || at < -0.45 || at >= height + 0.1) return null;
    return { col, row: Math.min(height - 1, Math.max(0, Math.floor(at))) };
  }

  // Where on screen the block of a column is that can be tapped.
  blockClientPos(col) {
    return this.toClient({ x: this.colX(col), y: this.rowY(0), z: GRID_Z + BLOCK / 2 });
  }

  // ---------------------------------------------------------- animation ----

  tween({ key = null, delay = 0, dur = 0.3, ease: fn = ease.linear, update, done }) {
    if (key) this.cancel(key);
    this.tweens.push({ key, t: -delay, dur, fn, update, done });
  }

  cancel(key) {
    this.tweens = this.tweens.filter((tw) => tw.key !== key);
  }

  after(seconds, done) {
    this.tween({ delay: Math.max(0, seconds), dur: 0.0001, update: () => {}, done });
  }

  step(dt) {
    this.time += dt;
    const active = this.tweens;
    this.tweens = [];
    const finished = [];
    for (const tw of active) {
      tw.t += dt;
      if (tw.t < 0) {
        this.tweens.push(tw);
        continue;
      }
      const k = Math.min(1, tw.t / tw.dur);
      tw.update(tw.fn(k), k);
      if (k < 1) this.tweens.push(tw);
      else if (tw.done) finished.push(tw.done);
    }
    for (const done of finished) done();

    const board = this.board;
    if (!board) return;
    if (!this.paused && board.state !== 'lost') {
      this.acc += dt * this.tps;
      while (this.acc >= 1) {
        this.acc -= 1;
        this.events.length = 0;
        board.step(this.events);
        this.play(this.events);
        if (board.state === 'lost') {
          this.acc = 0;
          break;
        }
      }
    }
    this.stepChew(dt);
    this.drawBelt(dt);
    this.drawMachine(dt);
  }

  start() {
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.step(dt);
      this.renderer.render(this.scene, this.camera);
      if (this.onFrame) this.onFrame(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
}
