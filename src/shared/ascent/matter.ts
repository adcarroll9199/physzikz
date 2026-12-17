// What the universe is made of. Every unit of matter carries energy, and
// energy is what an offering to the Mind is worth.

export const MATTER = ['hydrogen', 'helium', 'carbon', 'nitrogen', 'oxygen', 'iron', 'water', 'methane', 'ammonia'] as const;
export type Matter = typeof MATTER[number];
export type Holdings = Record<Matter, number>;

export const ENERGY: Record<Matter, number> = {
  hydrogen: 1, helium: 1, carbon: 3, nitrogen: 3, oxygen: 3, iron: 8, water: 5, methane: 6, ammonia: 6,
};

export const MATTER_COLOR: Record<Matter, string> = {
  hydrogen: '#ff6b8b', helium: '#ffc46b', carbon: '#9a8cff', nitrogen: '#6bb7ff', oxygen: '#6bffb0',
  iron: '#ff8f4d', water: '#5fe3ff', methane: '#c9ff6b', ammonia: '#e88bff',
};

export const emptyHoldings = (): Holdings => Object.fromEntries(MATTER.map((m) => [m, 0])) as Holdings;

export const isMatter = (k: unknown): k is Matter => typeof k === 'string' && (MATTER as readonly string[]).includes(k);

export function valueOf(h: Partial<Holdings>): number {
  let v = 0;
  for (const m of MATTER) v += (h[m] ?? 0) * ENERGY[m];
  return v;
}
