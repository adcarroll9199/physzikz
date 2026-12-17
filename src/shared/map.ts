// Builds the island from a seed. The server and every browser run this same
// code, so only the seed has to travel over the network.

export const SIZE = 64;
export const T = { water: 0, grass: 1, sand: 2, plaza: 3, wall: 4, cave: 5, sky: 6, hill: 7, hut: 8 } as const;
export type NodeKind = 'tree' | 'copper' | 'iron' | 'crystal' | 'voidstone';
export interface NodeSpawn { kind: NodeKind; x: number; y: number }
export interface GameMap {
  seed: number; height: Uint8Array; type: Uint8Array; nodes: NodeSpawn[];
  home: [number, number]; terminal: [number, number];
}

export const WALL_HEIGHT = 5;
/** North-west corner of each two-by-two hut. */
export const HUTS = [[27, 29], [36, 29], [27, 35], [36, 35]] as const;
export const MINE = { x: 20, y: 24 };
export const SKY = { x: 57, y: 30 };
export const ISLET = { x: 10, y: 54 };
export const at = (x: number, y: number) => y * SIZE + x;
export const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < SIZE && y < SIZE;

export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothNoise(rng: () => number, cell: number) {
  const n = Math.ceil(SIZE / cell) + 2;
  const grid = Array.from({ length: n * n }, rng);
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const gx = x / cell, gy = y / cell, ix = Math.floor(gx), iy = Math.floor(gy);
    const fx = ease(gx - ix), fy = ease(gy - iy);
    const g = (a: number, b: number) => grid[b * n + a];
    const top = g(ix, iy) * (1 - fx) + g(ix + 1, iy) * fx;
    const bottom = g(ix, iy + 1) * (1 - fx) + g(ix + 1, iy + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  };
}

export function generateMap(seed: number): GameMap {
  const rng = seeded(seed);
  const coast = smoothNoise(rng, 8), hills = smoothNoise(rng, 9);
  const height = new Uint8Array(SIZE * SIZE), type = new Uint8Array(SIZE * SIZE);
  const c = SIZE / 2;

  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const d = Math.hypot(x - c, y - c);
    const mine = Math.hypot(x - MINE.x, y - MINE.y);
    const jetty = x >= 40 && x <= 50 && y >= 28 && y <= 32;
    let h = 0, t: number = T.water;
    if ((d < 15 + coast(x, y) * 8 && x <= 50) || mine < 7.5 || jetty) {
      h = 1 + Math.floor(Math.max(0, hills(x, y) - 0.35) * 5);
      if (d < 8 || mine < 7.5 || jetty) h = 1;
      t = h > 1 ? T.hill : T.grass;
      if (d < 4.6) t = T.plaza;
      if (jetty && x > 44) t = T.sand;
    }
    if (mine <= 5.2) { t = mine > 3.7 ? T.wall : T.cave; h = 1; }
    if (Math.hypot(x - ISLET.x, y - ISLET.y) < 5.5) { h = 1; t = T.grass; }
    if (Math.hypot(x - SKY.x, y - SKY.y) < 4.5) { h = 10; t = T.sky; }
    if (y >= 29 && y <= 31 && (x === 51 || x === 52)) { h = x === 51 ? 4 : 7; t = T.sky; }
    if (HUTS.some(([hx, hy]) => x >= hx && x < hx + 2 && y >= hy && y < hy + 2)) t = T.hut;
    height[at(x, y)] = h; type[at(x, y)] = t;
  }

  const ground = (t: number) => t === T.grass || t === T.hill || t === T.sand;
  // Beaches, then smooth the hills so one block of climbing is always enough.
  for (let y = 1; y < SIZE - 1; y++) for (let x = 1; x < SIZE - 1; x++) {
    if (!ground(type[at(x, y)])) continue;
    const wet = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => type[at(x + dx, y + dy)] === T.water);
    if (wet) { type[at(x, y)] = T.sand; height[at(x, y)] = 1; }
  }
  for (let pass = 0; pass < 4; pass++) {
    for (let y = 1; y < SIZE - 1; y++) for (let x = 1; x < SIZE - 1; x++) {
      if (type[at(x, y)] !== T.hill) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = at(x + dx, y + dy);
        if (type[n] !== T.water) height[at(x, y)] = Math.min(height[at(x, y)], height[n] + 1);
      }
      if (height[at(x, y)] === 1) type[at(x, y)] = T.grass;
    }
  }

  // Ground you can walk to from the village under normal laws.
  const walkable = (full: Set<number>) => {
    const seen = new Set([at(32, 34)]);
    for (const i of seen) {
      const x = i % SIZE, y = (i - x) / SIZE;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = at(x + dx, y + dy);
        if (inside(x + dx, y + dy) && !full.has(n) && (ground(type[n]) || type[n] === T.plaza)
          && Math.abs(height[n] - height[i]) <= 1) seen.add(n);
      }
    }
    return seen;
  };
  const full = new Set<number>();
  const linked = walkable(full);
  /** False when a rock here would plug a gap and cut off the ground behind it. */
  const keepsOpen = (i: number) => {
    full.add(i);
    const open = walkable(full).size === linked.size - full.size;
    if (!open) full.delete(i);
    return open;
  };

  const nodes: NodeSpawn[] = [];
  const place = (kind: NodeKind, count: number, gap: number, ok: (x: number, y: number) => boolean) => {
    for (let tries = 0, made = 0; made < count && tries < 6000; tries++) {
      const x = Math.floor(rng() * SIZE), y = Math.floor(rng() * SIZE);
      if (!ok(x, y) || nodes.some((n) => Math.max(Math.abs(n.x - x), Math.abs(n.y - y)) < gap)) continue;
      if (linked.has(at(x, y)) && !keepsOpen(at(x, y))) continue;
      nodes.push({ kind, x, y }); made++;
    }
  };
  const d = (x: number, y: number) => Math.hypot(x - c, y - c);
  const main = (x: number, y: number) => ground(type[at(x, y)]) && linked.has(at(x, y)) && d(x, y) > 6 && d(x, y) < 26 && x < 45;
  const islet = (x: number, y: number) => Math.hypot(x - ISLET.x, y - ISLET.y) < 4.5;
  const cave = (x: number, y: number) => type[at(x, y)] === T.cave;
  const sky = (x: number, y: number) => type[at(x, y)] === T.sky && x > 53;
  place('voidstone', 8, 2, cave);
  place('crystal', 10, 2, sky);
  place('voidstone', 3, 2, islet);
  place('crystal', 4, 2, islet);
  place('copper', 24, 2, main);
  place('iron', 20, 2, (x, y) => main(x, y) && d(x, y) > 9);
  place('tree', 40, 2, (x, y) => main(x, y) && type[at(x, y)] !== T.sand);

  return { seed, height, type, nodes, home: [32, 34], terminal: [32, 31] };
}
