// Builds a universe from a seed: gas clouds scattered round the Mind, which
// sits at the centre. The server and every browser run this same code.

import { seeded } from '../map.ts';
import { emptyHoldings } from './matter.ts';
import type { Holdings, Matter } from './matter.ts';

export const RADIUS = 120;
export const CLOUD_COUNT = 60;
const NEAREST = 15, FURTHEST = 110, SPAWN = 30;

export type CloudKind = 'nebula' | 'dust' | 'ice';
export interface Cloud { id: number; kind: CloudKind; x: number; y: number; z: number; r: number; start: Holdings; now: Holdings }

const MIX: Record<CloudKind, Partial<Record<Matter, number>>> = {
  nebula: { hydrogen: 70, helium: 30 },
  dust: { carbon: 35, oxygen: 35, nitrogen: 20, iron: 10 },
  ice: { water: 50, ammonia: 25, methane: 25 },
};

/** A random direction, evenly spread over a sphere. */
function direction(rng: () => number): [number, number, number] {
  const z = rng() * 2 - 1, a = rng() * Math.PI * 2, s = Math.sqrt(1 - z * z);
  return [s * Math.cos(a), s * Math.sin(a), z];
}

export function generateSpace(seed: number): { seed: number; clouds: Cloud[] } {
  const rng = seeded(seed ^ 0x5eed);
  const clouds: Cloud[] = [];
  for (let id = 1; id <= CLOUD_COUNT; id++) {
    const roll = rng();
    const kind: CloudKind = roll < 0.5 ? 'nebula' : roll < 0.8 ? 'dust' : 'ice';
    const [dx, dy, dz] = direction(rng);
    // Cube root keeps clouds evenly spread through the volume, not bunched in the middle.
    const d = Math.cbrt(NEAREST ** 3 + rng() * (FURTHEST ** 3 - NEAREST ** 3));
    const r = Math.round((4 + rng() * 8) * 10) / 10;
    const amount = Math.round(r * 20), start = emptyHoldings();
    for (const [m, pct] of Object.entries(MIX[kind]) as [Matter, number][]) start[m] = Math.round(amount * pct / 100);
    const round = (n: number) => Math.round(n * 100) / 100;
    clouds.push({ id, kind, x: round(dx * d), y: round(dy * d), z: round(dz * d), r, start, now: { ...start } });
  }
  return { seed, clouds };
}

export function spawnPoint(seed: number, id: number): [number, number, number] {
  const [x, y, z] = direction(seeded((seed * 31 + id * 7919) >>> 0));
  return [x * SPAWN, y * SPAWN, z * SPAWN];
}

export function clampToSpace(x: number, y: number, z: number): [number, number, number] {
  const d = Math.hypot(x, y, z);
  if (d <= RADIUS) return [x, y, z];
  const k = RADIUS / d;
  return [x * k, y * k, z * k];
}

/** How much of an offering reaches the Mind from here: all of it close by, half from far away. */
export function closeness(x: number, y: number, z: number): number {
  const d = Math.hypot(x, y, z);
  if (d <= 10) return 1;
  if (d >= 100) return 0.5;
  return 1 - 0.5 * (d - 10) / 90;
}
