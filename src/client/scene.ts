import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SIZE, T, HUTS, WALL_HEIGHT, SKY, at, generateMap, inside } from '../shared/map.ts';
import type { GameMap, NodeKind } from '../shared/map.ts';
import { initialLaws } from '../shared/laws.ts';
import type { LawState, Value } from '../shared/laws.ts';
import { BURNING, BUSY, DAY, FROZEN, SINKING, TICK_MS } from '../shared/world.ts';
import type { NodeRow, Position } from '../shared/world.ts';
import { ORE_COLOR } from './dom.ts';

const H = 0.5; // height of one block step, in tiles
const SEA = 0.28;

export type Pick =
  | { t: 'node'; id: number; kind: NodeKind }
  | { t: 'creature'; id: number }
  | { t: 'terminal' }
  | { t: 'tile'; x: number; y: number };

interface Mover { group: THREE.Group; from: THREE.Vector3; to: THREE.Vector3; t0: number; ms: number; arc: number; x: number; y: number; fresh: boolean }
interface Body extends Mover { legs: THREE.Object3D[]; arm: THREE.Object3D; busy: boolean; face: number; state: number; flames: THREE.Group; ice: THREE.Mesh; sinkFrom: number }
interface Rock { mesh: THREE.Mesh; kind: NodeKind; x: number; y: number; alive: boolean; born: number; shake: number; id: number }

const paint = (g: THREE.BufferGeometry, color: string) => {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, ry = 0, rz = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  g.rotateZ(rz); g.rotateY(ry); g.translate(x, y, z);
  return paint(g, color);
};
const shard = (r: number, h: number, x: number, z: number, color: string, tilt: number) => {
  const g = new THREE.ConeGeometry(r, h, 5);
  g.translate(0, h / 2, 0); g.rotateZ(tilt); g.translate(x, 0, z);
  return paint(g, color);
};
const merge = (...g: THREE.BufferGeometry[]) => mergeGeometries(g)!;

const oreRock = (body: string, ore: string) => merge(
  box(0.72, 0.5, 0.66, 0, 0.25, 0, body, 0.3), box(0.42, 0.36, 0.44, 0.1, 0.6, -0.04, body, 0.9),
  box(0.2, 0.2, 0.2, -0.3, 0.42, 0.2, ore, 0.5), box(0.18, 0.18, 0.18, 0.28, 0.34, 0.3, ore, 1.1),
  box(0.2, 0.16, 0.2, 0.12, 0.8, 0.08, ore, 0.2), box(0.16, 0.18, 0.16, 0.3, 0.46, -0.28, ore, 0.7),
);
const SHAPES: Record<NodeKind, THREE.BufferGeometry> = {
  tree: merge(
    box(0.2, 0.8, 0.2, 0, 0.4, 0, '#6d4636'), box(0.95, 0.5, 0.95, 0, 0.98, 0, '#3f8f6b', 0.2),
    box(0.7, 0.42, 0.7, 0.04, 1.4, 0, '#57a876', 0.6), box(0.38, 0.34, 0.38, 0, 1.74, 0, '#7cc389', 0.3),
  ),
  copper: oreRock('#7d6474', ORE_COLOR.copper),
  iron: oreRock('#5c5468', '#efeaf7'),
  crystal: merge(
    shard(0.18, 1.1, 0, 0, ORE_COLOR.crystal, 0.06), shard(0.14, 0.75, 0.2, 0.12, '#a5f2f7', -0.4),
    shard(0.13, 0.65, -0.2, 0.06, '#3fb9d1', 0.45), shard(0.1, 0.5, 0.02, -0.22, '#a5f2f7', 0.2),
  ),
  voidstone: merge(
    box(0.6, 0.6, 0.6, 0, 0.34, 0, '#23163d', 0.5, 0.4), box(0.3, 0.3, 0.3, 0.3, 0.2, 0.25, ORE_COLOR.voidstone, 0.2, 0.6),
    box(0.24, 0.24, 0.24, -0.26, 0.64, 0.06, ORE_COLOR.voidstone, 1, 0.3), box(0.16, 0.16, 0.16, 0.08, 0.85, -0.14, '#c9aeff', 0.4, 0.9),
  ),
};
const STUMP = box(0.26, 0.2, 0.26, 0, 0.1, 0, '#8a5b43', 0.3);
const RUBBLE = merge(box(0.3, 0.12, 0.26, -0.12, 0.06, 0.05, '#6a5c6c', 0.4), box(0.2, 0.1, 0.2, 0.2, 0.05, -0.1, '#7a6b7a', 1));

export class Scene {
  readonly canvas: HTMLCanvasElement;
  map!: GameMap;
  laws: LawState = initialLaws();
  chaos = 0;
  me = 0;
  clock = 0;
  /** How far to slide the view sideways so the Terminal window doesn't cover you. */
  slide = 0;
  private shift = 0;
  bodies = new Map<number, Body>();
  rocks = new Map<number, Rock>();
  creatures = new Map<number, Mover>();
  onPick: (p: Pick) => void = () => {};
  onHover: (p: Pick | null, x: number, y: number) => void = () => {};
  onFrame: () => void = () => {};

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.5, 220);
  private yaw = Math.PI / 5;
  /** Which way north points on screen, clockwise from up. */
  get heading() { return this.yaw; }
  private pitch = 0.86;
  private zoom = 24;
  private focus = new THREE.Vector3(32, 0.5, 34);
  private sky = new THREE.HemisphereLight('#fff1dc', '#5a4a78', 1.4);
  private sun = new THREE.DirectionalLight('#ffe2b0', 2.6);
  private sun2 = new THREE.DirectionalLight('#ff9d7a', 0);
  private land = new THREE.Group();
  private ground!: THREE.InstancedMesh;
  private walls!: THREE.InstancedMesh;
  private water: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private terminal = new THREE.Group();
  private screenMat = new THREE.MeshBasicMaterial({ color: '#ffb547' });
  private nodeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true });
  private glowMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, flatShading: true, emissive: '#5b5bd0', emissiveIntensity: 0.45 });
  private marker: THREE.Mesh;
  private bits: THREE.InstancedMesh;
  private bitData: { p: THREE.Vector3; v: THREE.Vector3; life: number }[] = [];
  private nextBit = 0;
  private ray = new THREE.Raycaster();
  private nodeAt = new Map<number, number>();
  private lastFrame = 0;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(parent: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.canvas = this.renderer.domElement;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    parent.append(this.canvas);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -24; s.right = s.top = 24; s.near = 1; s.far = 120;
    this.sun.shadow.normalBias = 0.04;
    this.scene.fog = new THREE.Fog('#9fd0cf', 40, 110);
    this.scene.add(this.sky, this.sun, this.sun.target, this.sun2, this.sun2.target, this.land, this.terminal);

    this.water = new THREE.Mesh(new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: '#2f9aa0', roughness: 0.35, transparent: true, opacity: 0.9 }));
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.set(SIZE / 2, SEA, SIZE / 2);
    this.water.receiveShadow = true;
    this.scene.add(this.water);

    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.4, 4),
      new THREE.MeshBasicMaterial({ color: '#ffb547', transparent: true, depthWrite: false }));
    this.marker.rotation.x = -Math.PI / 2; this.marker.visible = false;
    this.scene.add(this.marker);

    this.bits = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), new THREE.MeshStandardMaterial({ flatShading: true }), 160);
    this.bits.frustumCulled = false;
    for (let i = 0; i < 160; i++) {
      this.bitData.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 });
      this.bits.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
      this.bits.setColorAt(i, new THREE.Color('#fff'));
    }
    this.scene.add(this.bits);
    this.controls();
    const fit = () => {
      this.renderer.setSize(innerWidth, innerHeight);
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.fov = innerWidth < innerHeight ? 46 : 34;
      this.camera.updateProjectionMatrix();
    };
    addEventListener('resize', fit); fit();
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  law<V extends Value = Value>(slot: string): V { return this.laws[slot] as V; }

  // ---- Building the world -------------------------------------------------

  reset(seed: number, me: number) {
    this.me = me;
    for (const b of this.bodies.values()) this.scene.remove(b.group);
    for (const c of this.creatures.values()) this.scene.remove(c.group);
    for (const r of this.rocks.values()) this.scene.remove(r.mesh);
    this.bodies.clear(); this.creatures.clear(); this.rocks.clear(); this.nodeAt.clear();
    if (this.map?.seed === seed) return;
    this.map = generateMap(seed);
    this.land.clear(); this.terminal.clear();
    this.buildLand(); this.buildVillage();
    this.focus.set(this.map.home[0], 0.5, this.map.home[1]);
  }

  private buildLand() {
    const { height, type } = this.map;
    const tiles: number[] = [], walls: number[] = [];
    for (let i = 0; i < SIZE * SIZE; i++) {
      if (type[i] === T.water) continue;
      tiles.push(i);
      if (type[i] === T.wall) walls.push(i);
    }
    const colors: Record<number, string[]> = {
      [T.grass]: ['#8fbf6f', '#86b669'], [T.sand]: ['#f0d2a0', '#eacb97'], [T.plaza]: ['#d9a79a', '#cf9b90'], [T.hut]: ['#d9a79a', '#d9a79a'],
      [T.wall]: ['#6b5a72', '#6b5a72'], [T.cave]: ['#54456a', '#4c3e61'], [T.sky]: ['#b9a5e8', '#ad98e0'], [T.hill]: ['#b2bf6b', '#a8b563'],
    };
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    this.ground = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, tiles.length);
    tiles.forEach((i, n) => {
      const x = i % SIZE, y = Math.floor(i / SIZE), top = height[i] * H, deep = type[i] === T.sky ? 0.7 : top + 1;
      m.compose(new THREE.Vector3(x, top - deep / 2, y), q, new THREE.Vector3(1, deep, 1));
      this.ground.setMatrixAt(n, m);
      c.set(colors[type[i]][(x + y) % 2]);
      if (type[i] === T.hill) c.offsetHSL(0, -0.04 * (height[i] - 2), 0.035 * (height[i] - 2));
      this.ground.setColorAt(n, c);
    });
    this.ground.userData.tiles = tiles;
    this.walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: '#85718d', roughness: 1, transparent: true, opacity: 1 }), walls.length);
    walls.forEach((i, n) => {
      const x = i % SIZE, y = Math.floor(i / SIZE), rough = ((x * 7 + y * 13) % 5) * 0.05;
      const tall = (WALL_HEIGHT - 1) * H + 0.002 - rough;
      m.compose(new THREE.Vector3(x, H + tall / 2, y), q, new THREE.Vector3(1, tall, 1));
      this.walls.setMatrixAt(n, m);
    });
    this.walls.userData.tiles = walls;
    for (const mesh of [this.ground, this.walls]) { mesh.castShadow = mesh.receiveShadow = true; mesh.computeBoundingSphere(); }
    // The rocky underside of the floating island.
    const under = new THREE.Mesh(new THREE.ConeGeometry(4.2, 3.4, 7), new THREE.MeshStandardMaterial({ color: '#75609c', flatShading: true }));
    under.rotation.x = Math.PI; under.position.set(SKY.x, 10 * H - 2.3, SKY.y);
    under.castShadow = true;
    this.land.add(this.ground, this.walls, under);
  }

  private buildVillage() {
    const std = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true });
    const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    HUTS.forEach(([hx, hy], i) => {
      const x = hx + 0.5, z = hy + 0.5, front = hy < 32 ? 1 : -1;
      add(this.land, new THREE.BoxGeometry(1.7, 1.2, 1.7), std('#f3e0c8'), x, H + 0.6, z);
      const roof = add(this.land, new THREE.ConeGeometry(1.55, 1.1, 4), std(['#c9566b', '#3f7f96', '#c9803f', '#6c5aa8'][i]), x, H + 1.72, z);
      roof.rotation.y = Math.PI / 4;
      add(this.land, new THREE.BoxGeometry(0.42, 0.75, 0.08), std('#4b3350'), x, H + 0.38, z + front * 0.86);
      add(this.land, new THREE.BoxGeometry(0.3, 0.3, 0.06), new THREE.MeshBasicMaterial({ color: '#ffd98a' }), x + 0.55, H + 0.7, z + front * 0.86);
    });
    const [tx, ty] = this.map.terminal;
    this.terminal.position.set(tx, H, ty);
    add(this.terminal, new THREE.BoxGeometry(1.1, 0.2, 0.9), std('#3a2b4e'), 0, 0.1, 0);
    add(this.terminal, new THREE.BoxGeometry(0.9, 1.9, 0.34), std('#241a33'), 0, 1.1, -0.1);
    add(this.terminal, new THREE.BoxGeometry(0.74, 1.1, 0.04), this.screenMat, 0, 1.36, 0.09).castShadow = false;
    const dark = std('#241a33');
    [0.5, 0.3, 0.58, 0.42].forEach((w, i) => {
      add(this.terminal, new THREE.BoxGeometry(w, 0.07, 0.03), dark, -0.29 + w / 2, 1.74 - i * 0.24, 0.12);
    });
    add(this.terminal, new THREE.BoxGeometry(0.8, 0.08, 0.3), std('#5a4672'), 0, 0.62, 0.22).rotation.x = 0.35;
  }

  applyLaws(laws: LawState, chaos: number) {
    this.laws = laws; this.chaos = chaos;
    const solid = this.law('stone') as boolean, ice = this.law('water') === 'ice';
    const wm = this.walls.material as THREE.MeshStandardMaterial;
    wm.opacity = solid ? 1 : 0.22; wm.depthWrite = solid; this.walls.castShadow = solid;
    this.water.material.color.set(ice ? '#d5eef2' : '#2f9aa0');
    this.water.material.opacity = ice ? 1 : 0.9;
  }

  heightOf(x: number, y: number) {
    if (!inside(x, y)) return 0;
    const i = at(x, y), t = this.map.type[i];
    if (t === T.water) return SEA;
    return (t === T.wall && this.law('stone') ? WALL_HEIGHT : this.map.height[i]) * H;
  }

  // ---- Things that change -------------------------------------------------

  setNodes(rows: NodeRow[], first = false) {
    for (const [id, kind, x, y, alive] of rows) {
      let r = this.rocks.get(id);
      if (!r) {
        const mesh = new THREE.Mesh(SHAPES[kind], this.nodeMat);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.position.set(x, this.heightOf(x, y), y);
        mesh.userData.node = id;
        this.scene.add(mesh);
        r = { id, mesh, kind, x, y, alive: !!alive, born: first ? -1e4 : performance.now(), shake: 0 };
        this.rocks.set(id, r);
      } else {
        if (this.nodeAt.get(at(r.x, r.y)) === id) this.nodeAt.delete(at(r.x, r.y));
        if (!!alive !== r.alive || kind !== r.kind) r.born = performance.now();
        Object.assign(r, { kind, x, y, alive: !!alive });
      }
      this.nodeAt.set(at(x, y), id);
      r.mesh.geometry = alive ? SHAPES[kind] : kind === 'tree' ? STUMP : RUBBLE;
      r.mesh.material = alive && (kind === 'crystal' || kind === 'voidstone') ? this.glowMat : this.nodeMat;
    }
  }
  removeNodes(ids: number[]) {
    for (const id of ids) {
      const r = this.rocks.get(id);
      if (!r) continue;
      this.scene.remove(r.mesh); this.rocks.delete(id);
      if (this.nodeAt.get(at(r.x, r.y)) === id) this.nodeAt.delete(at(r.x, r.y));
    }
  }

  private move(m: Mover, x: number, y: number, ms: number) {
    const to = new THREE.Vector3(x, this.heightOf(x, y), y), now = performance.now();
    if (m.fresh) { m.group.position.copy(to); m.fresh = false; m.from.copy(to); m.to.copy(to); }
    else if (m.x !== x || m.y !== y || Math.abs(to.y - m.to.y) > 0.01) {
      const far = Math.hypot(x - m.x, y - m.y);
      const g = this.law<number>('gravity');
      m.from.copy(m.group.position); m.to.copy(to); m.t0 = now;
      m.ms = far > 4 ? 750 : ms;
      m.arc = far > 4 ? 4 : Math.abs(to.y - m.from.y) > 0.2 ? 0.35 : g < 1 && g > 0 ? Math.min(1.2, 0.12 / g) : 0;
    }
    m.x = x; m.y = y;
  }
  private mover(group: THREE.Group): Mover {
    this.scene.add(group);
    return { group, from: new THREE.Vector3(), to: new THREE.Vector3(), t0: 0, ms: 1, arc: 0, x: 0, y: 0, fresh: true };
  }

  setPlayers(rows: Position[], color: (id: number) => string) {
    const seen = new Set(rows.map((r) => r[0]));
    for (const [id, b] of this.bodies) if (!seen.has(id)) { this.scene.remove(b.group); this.bodies.delete(id); }
    for (const [id, x, y, state] of rows) {
      let b = this.bodies.get(id);
      if (!b) { b = this.makeBody(color(id)); this.bodies.set(id, b); }
      if (b.x !== x || b.y !== y) b.face = Math.atan2(x - b.x, y - b.y);
      this.move(b, x, y, TICK_MS * 1.08);
      b.busy = !!(state & BUSY);
      if (state & SINKING && !(b.state & SINKING)) b.sinkFrom = performance.now();
      b.state = state; b.flames.visible = !!(state & BURNING); b.ice.visible = !!(state & FROZEN);
    }
  }
  private makeBody(color: string): Body {
    const group = new THREE.Group();
    const part = (g: THREE.BufferGeometry, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(g, this.nodeMat);
      mesh.castShadow = true; mesh.position.set(x, y, z); parent.add(mesh);
      return mesh;
    };
    part(merge(
      box(0.42, 0.46, 0.26, 0, 0.6, 0, color), box(0.34, 0.32, 0.32, 0, 1.02, 0, '#f2c9a5'),
      box(0.38, 0.12, 0.36, 0, 1.2, 0, '#3a2b4e'), box(0.05, 0.06, 0.02, -0.08, 1.02, 0.17, '#241a33'), box(0.05, 0.06, 0.02, 0.08, 1.02, 0.17, '#241a33'),
      box(0.12, 0.4, 0.16, -0.28, 0.62, 0, color),
    ), group);
    const leg = () => { const g = new THREE.BoxGeometry(0.16, 0.38, 0.18); g.translate(0, -0.19, 0); return paint(g, '#3a2b4e'); };
    const legs = [part(leg(), group, -0.11, 0.38), part(leg(), group, 0.11, 0.38)];
    const arm = part(merge(
      box(0.12, 0.4, 0.16, 0, -0.18, 0, color), box(0.05, 0.62, 0.05, 0, -0.34, 0.26, '#8a5b43', 0, 0), box(0.07, 0.09, 0.5, 0, -0.04, 0.28, '#d7d0e6'),
    ), group, 0.28, 0.8);
    const flames = new THREE.Group();
    for (const [x, z, r, tall, c] of [[0, 0, 0.34, 1.5, '#ff6a2b'], [-0.2, 0.14, 0.2, 1, '#ffb547'], [0.2, 0.1, 0.18, 1.15, '#ff8a3c'], [0.04, -0.2, 0.2, 0.9, '#ffd98a']] as const) {
      const g = new THREE.ConeGeometry(r, tall, 5);
      g.translate(0, tall / 2, 0);
      const flame = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.72, depthWrite: false }));
      flame.position.set(x, 0.15, z); flames.add(flame);
    }
    const ice = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.45, 0.8),
      new THREE.MeshStandardMaterial({ color: '#bdf0ff', transparent: true, opacity: 0.5, roughness: 0.1, depthWrite: false }));
    ice.position.y = 0.72; ice.rotation.y = 0.2;
    flames.visible = ice.visible = false;
    group.add(flames, ice);
    return { ...this.mover(group), legs, arm, busy: false, face: 0, state: 0, flames, ice, sinkFrom: 0 };
  }

  setCreatures(rows: [number, number, number][]) {
    const seen = new Set(rows.map((r) => r[0]));
    for (const [id, c] of this.creatures) if (!seen.has(id)) { this.scene.remove(c.group); this.creatures.delete(id); }
    for (const [id, x, y] of rows) {
      let c = this.creatures.get(id);
      if (!c) {
        const g = new THREE.Group();
        for (const [w, px, py, pz, col] of [[0.5, 0, 0.4, 0, '#ff4fa3'], [0.3, 0.2, 0.75, 0.1, '#56d6c9'], [0.26, -0.22, 0.2, 0.2, '#241a33'], [0.12, 0.1, 0.5, 0.27, '#fff']] as const) {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, w, w), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.35 }));
          mesh.position.set(px, py, pz); mesh.castShadow = true; mesh.userData = { creature: id, home: mesh.position.clone() };
          g.add(mesh);
        }
        c = this.mover(g); this.creatures.set(id, c);
      }
      this.move(c, x, y, 500);
    }
  }

  // ---- Effects ------------------------------------------------------------

  burst(x: number, y: number, color: string, count = 8) {
    const c = new THREE.Color(color), base = this.heightOf(Math.round(x), Math.round(y)) + 0.5;
    for (let i = 0; i < count; i++) {
      const b = this.bitData[this.nextBit];
      b.p.set(x, base, y); b.life = 1;
      b.v.set((Math.random() - 0.5) * 3.4, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 3.4);
      this.bits.setColorAt(this.nextBit, c);
      this.nextBit = (this.nextBit + 1) % this.bitData.length;
    }
    this.bits.instanceColor!.needsUpdate = true;
  }
  hit(player: number, node: number) {
    const r = this.rocks.get(node), b = this.bodies.get(player);
    if (!r) return;
    r.shake = 1;
    if (b) b.face = Math.atan2(r.x - b.x, r.y - b.y);
    this.burst(r.x, r.y, r.kind === 'tree' ? '#57a876' : ORE_COLOR[r.kind], 3);
  }
  mark(x: number, y: number) {
    this.marker.position.set(x, this.heightOf(x, y) + 0.04, y);
    this.marker.visible = true; this.marker.userData.t = performance.now();
  }
  /** Where a point above a tile or body is on screen, or null when behind the camera. */
  screen(p: THREE.Vector3, up: number): [number, number] | null {
    const v = p.clone(); v.y += up; v.project(this.camera);
    return v.z > 1 ? null : [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight];
  }
  tilePoint(x: number, y: number) { return new THREE.Vector3(x, this.heightOf(x, y), y); }

  // ---- Input --------------------------------------------------------------

  private pickAt(cx: number, cy: number): Pick | null {
    if (!this.map) return null;
    this.ray.setFromCamera(new THREE.Vector2(cx / innerWidth * 2 - 1, 1 - cy / innerHeight * 2), this.camera);
    const things = [...[...this.rocks.values()].filter((r) => r.alive).map((r) => r.mesh),
      ...[...this.creatures.values()].map((c) => c.group), this.terminal, this.ground, this.water];
    if (this.law('stone')) things.push(this.walls);
    const hit = this.ray.intersectObjects(things, true)[0];
    if (!hit) return null;
    const { creature, node, tiles } = hit.object.userData;
    if (creature) return { t: 'creature', id: creature };
    if (node) return { t: 'node', id: node, kind: this.rocks.get(node)!.kind };
    if (hit.object.parent === this.terminal) return { t: 'terminal' };
    const i = tiles ? tiles[hit.instanceId!] : -1;
    const x = tiles ? i % SIZE : Math.round(hit.point.x), y = tiles ? Math.floor(i / SIZE) : Math.round(hit.point.z);
    if (!inside(x, y)) return null;
    const here = this.rocks.get(this.nodeAt.get(at(x, y)) ?? -1);
    if (here?.alive && this.law<number>('size') >= 1) return { t: 'node', id: here.id, kind: here.kind };
    return { t: 'tile', x, y };
  }

  private controls() {
    const down = new Map<number, { x: number; y: number }>();
    let moved = 0, pinch = 0, lastHover = 0;
    const c = this.canvas;
    const zoomBy = (f: number) => { this.zoom = Math.min(46, Math.max(9, this.zoom * f)); };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (down.size === 1) moved = 0; else moved = 99;
      pinch = 0;
      (document.activeElement as HTMLElement | null)?.blur();
    });
    c.addEventListener('pointermove', (e) => {
      const was = down.get(e.pointerId);
      if (!was) {
        if (e.pointerType === 'mouse' && e.timeStamp - lastHover > 60) {
          lastHover = e.timeStamp; this.onHover(this.pickAt(e.clientX, e.clientY), e.clientX, e.clientY);
        }
        return;
      }
      const dx = e.clientX - was.x, dy = e.clientY - was.y;
      moved += Math.abs(dx) + Math.abs(dy);
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (down.size === 2) {
        const [a, b] = [...down.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) zoomBy(pinch / d);
        pinch = d;
      } else if (moved > 8) {
        this.yaw -= dx * 0.006;
        this.pitch = Math.min(1.35, Math.max(0.4, this.pitch + dy * 0.004));
      }
    });
    const up = (e: PointerEvent) => {
      const was = down.delete(e.pointerId);
      if (e.type === 'pointerup' && was && moved <= 8 && !down.size) {
        const p = this.pickAt(e.clientX, e.clientY);
        if (p) this.onPick(p);
      }
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => this.onHover(null, 0, 0));
    c.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    const held = new Set<string>();
    addEventListener('keydown', (e) => { if (!(e.target as HTMLElement).closest('input,button')) held.add(e.key); });
    addEventListener('keyup', (e) => held.delete(e.key));
    addEventListener('blur', () => held.clear());
    this.turn = (dt) => {
      if (held.has('ArrowLeft')) this.yaw -= dt * 1.8;
      if (held.has('ArrowRight')) this.yaw += dt * 1.8;
      if (held.has('ArrowUp')) zoomBy(1 - dt);
      if (held.has('ArrowDown')) zoomBy(1 + dt);
    };
  }
  private turn: (dt: number) => void = () => {};

  // ---- Every frame --------------------------------------------------------

  private frame(now: number) {
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (!this.map) return;
    this.turn(dt);
    const t = performance.now(), gravity = this.law<number>('gravity'), size = this.law<number>('size');
    const sideways = this.law('trees') === 'sideways', wobble = this.calm ? 0 : Math.max(0, this.chaos - 35) / 65;

    const glide = (m: Mover) => {
      const k = Math.min(1, (t - m.t0) / m.ms), p = m.group.position;
      p.lerpVectors(m.from, m.to, k);
      p.y += Math.sin(Math.PI * k) * m.arc;
      return k < 1;
    };
    for (const b of this.bodies.values()) {
      const walking = glide(b);
      if (gravity === 0) b.group.position.y += 0.55 + Math.sin(t * 0.0016 + b.x) * 0.16;
      let turn = b.face - b.group.rotation.y;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      b.group.rotation.y += turn * Math.min(1, dt * 12);
      const s = b.group.scale.x + (size - b.group.scale.x) * Math.min(1, dt * 6);
      b.group.scale.setScalar(s);
      const swing = walking ? Math.sin(t * 0.016) * 0.7 : 0;
      b.legs[0].rotation.x = swing; b.legs[1].rotation.x = -swing;
      if (b.state & SINKING) {
        // Going under: down past the head over about a second and a half, arms up, bubbles.
        const k = Math.min(1, (t - b.sinkFrom) / 1400);
        b.group.position.y -= k * k * 1.5;
        b.arm.rotation.x = -2.8 + Math.sin(t * 0.03) * 0.4;
        if (Math.random() < dt * 18) this.burst(b.group.position.x + (Math.random() - 0.5) * 0.4, b.group.position.z + (Math.random() - 0.5) * 0.4, '#d5f4f6', 1);
      }
      if (b.flames.visible) {
        b.flames.children.forEach((f, i) => { f.scale.set(1, 0.75 + Math.abs(Math.sin(t * 0.012 + i * 1.9)) * 0.5, 1); f.rotation.y = t * 0.004 + i; });
        b.legs[0].rotation.x = Math.sin(t * 0.03) * 0.9; b.legs[1].rotation.x = -b.legs[0].rotation.x;
        if (Math.random() < dt * 14) this.burst(b.group.position.x, b.group.position.z, Math.random() < 0.5 ? '#ff8a3c' : '#ffd98a', 1);
      }
      if (!(b.state & SINKING)) b.arm.rotation.x = b.flames.visible ? -2.6 + Math.sin(t * 0.025) * 0.5 : b.busy ? -1.2 + Math.sin(t * 0.0105) * 0.9 : -swing * 0.6;
    }
    for (const c of this.creatures.values()) {
      glide(c);
      for (const part of c.group.children) {
        const home = part.userData.home as THREE.Vector3;
        if (Math.random() < 0.08) part.position.set(home.x + (Math.random() - 0.5) * 0.2, home.y + (Math.random() - 0.5) * 0.16, home.z + (Math.random() - 0.5) * 0.2);
      }
    }
    for (const r of this.rocks.values()) {
      const m = r.mesh, k = Math.min(1, (t - r.born) / 350), grow = k < 1 ? 1 + Math.sin(k * Math.PI) * 0.25 - (1 - k) * 0.7 : 1;
      m.scale.setScalar(grow);
      m.position.x += (r.x - m.position.x) * Math.min(1, dt * 5);
      m.position.z += (r.y - m.position.z) * Math.min(1, dt * 5);
      // In weak gravity loose rocks stop sitting properly on the ground.
      const lift = gravity < 0.5 && r.alive && r.kind !== 'tree' ? (0.12 + Math.sin(t * 0.0015 + r.id) * 0.08) * (0.3 / Math.max(0.02, gravity)) ** 0.5 : 0;
      m.position.y = this.heightOf(r.x, r.y) + lift;
      r.shake = Math.max(0, r.shake - dt * 5);
      const flat = sideways && r.alive && r.kind === 'tree';
      if (flat) m.position.y += 0.12;
      m.rotation.z = (flat ? Math.PI / 2 - 0.12 : 0) + Math.sin(t * 0.05) * r.shake * 0.14;
      m.rotation.y = (r.id * 2.4) % 6.28;
      m.rotation.x = wobble && r.id % 4 === 0 ? Math.sin(t * 0.002 + r.id) * 0.25 * wobble : 0;
    }
    this.animateBits(dt, gravity);

    const age = (t - (this.marker.userData.t ?? 0)) / 600;
    this.marker.visible = age < 1;
    this.marker.scale.setScalar(1.3 - age * 0.5); (this.marker.material as THREE.MeshBasicMaterial).opacity = 1 - age;

    const mine = this.bodies.get(this.me);
    if (mine) this.focus.lerp(new THREE.Vector3(mine.group.position.x, mine.to.y + 0.6 * size, mine.group.position.z), Math.min(1, dt * 6));
    const d = this.zoom * (size > 2 ? 1.25 : 1);
    this.camera.position.set(
      this.focus.x + Math.sin(this.yaw) * Math.cos(this.pitch) * d,
      this.focus.y + Math.sin(this.pitch) * d,
      this.focus.z + Math.cos(this.yaw) * Math.cos(this.pitch) * d,
    );
    if (Math.abs(this.slide - this.shift) > 0.5) this.shift += (this.slide - this.shift) * Math.min(1, dt * 10);
    this.camera.setViewOffset(innerWidth, innerHeight, this.shift, 0, innerWidth, innerHeight);
    this.camera.lookAt(this.focus);
    this.light(dt, t);
    this.onFrame();
    this.renderer.render(this.scene, this.camera);
  }

  private animateBits(dt: number, gravity: number) {
    const m = new THREE.Matrix4();
    this.bitData.forEach((b, i) => {
      if (b.life <= 0) return;
      b.life -= dt * (gravity < 0.5 ? 0.5 : 1.1);
      b.v.y -= 9 * gravity * dt;
      b.p.addScaledVector(b.v, dt);
      const s = Math.max(0, b.life);
      this.bits.setMatrixAt(i, m.makeScale(s, s, s).setPosition(b.p));
    });
    this.bits.instanceMatrix.needsUpdate = true;
  }

  private dayness = 1;
  private light(dt: number, t: number) {
    const suns = this.law<number>('suns'), phase = this.clock / DAY;
    this.clock = (this.clock + dt * (1000 / TICK_MS) * this.law<number>('time')) % DAY;
    const up = suns === 0 ? 0 : suns >= 3 ? 1 : Math.min(1, Math.max(0, Math.sin(phase * Math.PI * 2) * 3 + 0.45));
    this.dayness += (up - this.dayness) * Math.min(1, dt * 2);
    const d = this.dayness, a = phase < 0.5 ? phase * 2 : 0.5;
    const spot = new THREE.Vector3(Math.cos(a * Math.PI) * 26, 30, 16);
    this.sun.position.copy(this.focus).add(spot); this.sun.target.position.copy(this.focus);
    this.sun2.position.copy(this.focus).add(new THREE.Vector3(-spot.x - 10, 22, -20)); this.sun2.target.position.copy(this.focus);
    this.sun.intensity = 0.5 + d * 2.1;
    this.sun.color.set('#8fa6ff').lerp(new THREE.Color('#ffe2b0'), d);
    this.sun2.intensity = Math.min(2, Math.max(0, suns - 1)) * 0.6 * d;
    this.sky.intensity = 0.75 + d * 0.75;
    const air = new THREE.Color('#2a2550').lerp(new THREE.Color(suns >= 3 ? '#ffc79a' : '#9fd0cf'), d);
    if (this.chaos > 60 && !this.calm) air.offsetHSL(Math.sin(t * 0.0006) * 0.12 * (this.chaos / 100), 0, 0);
    this.scene.background = air; this.scene.fog!.color.copy(air);
    this.glowMat.emissiveIntensity = 0.3 + (1 - d) * 0.7;
  }
}
