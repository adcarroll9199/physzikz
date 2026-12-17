// What a being is: the steps it has grown (its body) and how it looks.
// Every step is something the Mind can grant; offerings fill progress
// toward the next one.

export const DIRECTIONS = ['cells', 'flagella', 'hold', 'pull', 'sense', 'membrane', 'glow'] as const;
export type Direction = typeof DIRECTIONS[number];
export type Body = Record<Direction, number>;
export type Progress = Partial<Record<Direction, number>>;

export interface StepInfo { max: number; base: number; mult: number; words: string[] }

export const STEPS: Record<Direction, StepInfo> = {
  cells: { max: 6, base: 30, mult: 2, words: ['multicellular', 'multi cellular', 'cells', 'cell', 'colony', 'bigger', 'big', 'grow', 'larger', 'whale', 'organism', 'divide', 'split', 'more of me'] },
  flagella: { max: 4, base: 25, mult: 3, words: ['fast', 'faster', 'quick', 'quicker', 'swim', 'speed', 'tail', 'tails', 'flagellum', 'flagella', 'move', 'fly', 'zoom'] },
  hold: { max: 5, base: 20, mult: 3, words: ['carry', 'hold', 'store', 'stomach', 'room', 'more space', 'pocket', 'keep'] },
  pull: { max: 4, base: 30, mult: 3, words: ['pull', 'reach', 'gather', 'attract', 'suck', 'grab', 'collect', 'tentacle', 'tentacles', 'arms'] },
  sense: { max: 3, base: 20, mult: 3, words: ['see', 'sense', 'eyes', 'eye', 'vision', 'know', 'find', 'smell', 'feel', 'senses'] },
  membrane: { max: 3, base: 40, mult: 3, words: ['membrane', 'skin', 'shell', 'protect', 'protection', 'armour', 'armor', 'wall', 'tough', 'safe'] },
  glow: { max: 2, base: 50, mult: 3, words: ['glow', 'light', 'shine', 'bright', 'luminous', 'radiant', 'sparkle'] },
};

export const newBody = (): Body => Object.fromEntries(DIRECTIONS.map((d) => [d, 0])) as Body;
export const isDirection = (k: unknown): k is Direction => typeof k === 'string' && (DIRECTIONS as readonly string[]).includes(k);

/** What the step to `nextLevel` costs, in value. */
export const stepCost = (d: Direction, nextLevel: number) => STEPS[d].base * STEPS[d].mult ** (nextLevel - 1);

export function stats(b: Body) {
  return {
    cells: 2 ** b.cells,
    speed: 1.5 + 0.75 * b.flagella,
    hold: 20 + 5 * b.cells + 20 * b.hold + 10 * b.membrane,
    pullReach: 3 * b.pull,
    gather: 1 + b.pull,
    sense: 20 + 20 * b.sense + 15 * b.glow,
    glow: b.glow > 0,
  };
}

/**
 * Puts `value` toward direction `d`, levelling up as often as it pays for.
 * Nothing is lost: a maxed-out direction passes its share to the next one in
 * order, and when everything is maxed the value waits in `progress[d]`.
 */
export function addProgress(b: Body, progress: Progress, d: Direction, value: number): Direction[] {
  const gained: Direction[] = [];
  let left = value, at = d;
  for (let hops = 0; left > 0 && hops < DIRECTIONS.length * 2; hops++) {
    const next = nextOpen(b, at);
    if (!next) { progress[d] = (progress[d] ?? 0) + left; break; }
    at = next;
    progress[at] = (progress[at] ?? 0) + left;
    left = 0;
    while (b[at] < STEPS[at].max && progress[at]! >= stepCost(at, b[at] + 1)) {
      progress[at]! -= stepCost(at, b[at] + 1);
      b[at]++;
      gained.push(at);
    }
    if (b[at] >= STEPS[at].max) { left = progress[at]!; delete progress[at]; }
    else if (progress[at] === 0) delete progress[at];
  }
  return gained;
}

function nextOpen(b: Body, from: Direction): Direction | null {
  const start = DIRECTIONS.indexOf(from);
  for (let i = 0; i < DIRECTIONS.length; i++) {
    const d = DIRECTIONS[(start + i) % DIRECTIONS.length];
    if (b[d] < STEPS[d].max) return d;
  }
  return null;
}

// ---- Looks ----------------------------------------------------------------

export const SHAPES = ['round', 'long', 'spiky', 'flat'] as const;
export type Shape = typeof SHAPES[number];
export interface Looks { hue: number; shape: Shape; symmetry: number; name: string }

export const newLooks = (): Looks => ({ hue: 180, shape: 'round', symmetry: 1, name: '' });

export const cleanName = (raw: unknown) => String(raw ?? '').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16).trim();

/** Takes whatever parts of `l` are valid and keeps `current` for the rest. */
export function cleanLooks(l: unknown, current: Looks): Looks {
  const out = { ...current };
  if (!l || typeof l !== 'object') return out;
  const o = l as Record<string, unknown>;
  if (Number.isInteger(o.hue) && (o.hue as number) >= 0 && (o.hue as number) <= 359) out.hue = o.hue as number;
  if ((SHAPES as readonly unknown[]).includes(o.shape)) out.shape = o.shape as Shape;
  if (Number.isInteger(o.symmetry) && (o.symmetry as number) >= 1 && (o.symmetry as number) <= 6) out.symmetry = o.symmetry as number;
  if (typeof o.name === 'string') out.name = cleanName(o.name);
  return out;
}
