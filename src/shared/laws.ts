// The laws of the world. Every line the Terminal shows is data in this file:
// to add a law, add it here and read it in world.ts with `this.law(slot)`.

export const ORES = ['wood', 'copper', 'iron', 'crystal', 'voidstone', 'glitch'] as const;
export type Ore = (typeof ORES)[number];
export type Cost = Partial<Record<Ore, number>>;
export type Value = string | number | boolean;

export interface Option {
  value: Value;
  cost: Cost;
  /** How much instability this choice adds while it is active. */
  chaos: number;
  note: string;
}
export interface Slot {
  key: string; initial: Value; options: Option[];
  /** For laws that are numbers: what may be typed, and the price at the far ends. */
  range?: { min: number; max: number; whole?: boolean; ends: { value: number; cost: Cost; chaos: number }[] };
}
export interface Law {
  id: string;
  group: 'constants' | 'matter' | 'rules';
  /** The line as shown: plain text, with slots where the players can edit. */
  line: (string | Slot)[];
}

const opt = (value: Value, note: string, chaos = 0, cost: Cost = {}): Option => ({ value, note, chaos, cost });

const slot = (key: string, initial: Value, options: Option[], range?: Slot['range']): Slot => {
  if (!options.some((o) => o.value === initial)) throw new Error(`Law ${key} has no option ${initial}`);
  return { key, initial, options, range };
};
const end = (value: number, chaos: number, cost: Cost) => ({ value, chaos, cost });

const triggers = (key: string, initial: string) => slot(key, initial, ([
  ['rock.mined', 'Any ore rock breaks.'],
  ['tree.cut', 'A tree comes down.'],
  ['player.steps', 'Someone walks. Fires every fifth step.'],
  ['player.touches', 'Two players come side by side.'],
  ['player.speaks', 'Someone says something in chat.'],
  ['sun.sets', 'Night falls. Fires once for each player.'],
  ['player.swears', 'Someone swears in chat.'],
] as const).map(([v, n]) => opt(v, n, v === initial ? 0 : 2, v === initial ? {} : { copper: 15, iron: 10 })));

const actions = (key: string) => slot(key, 'nothing', [
  opt('nothing', 'The world behaves.'),
  opt('grow_tree', 'A tree springs up beside it.', 4, { wood: 20, copper: 10 }),
  opt('launch_player', 'Whoever caused it is thrown somewhere nearby.', 6, { copper: 25, iron: 10 }),
  opt('swap_players', 'They trade places with another player.', 5, { copper: 20, iron: 15 }),
  opt('explode', 'Everything around it is mined too. Chains.', 12, { iron: 30, crystal: 6 }),
  opt('rewind_rocks', 'Mined rocks and trees nearby come back.', 10, { crystal: 14 }),
  opt('rain_ore', 'A little ore falls from the sky.', 10, { crystal: 10, glitch: 3 }),
  opt('duplicate_rock', 'A copy of the rock appears next to it.', 14, { voidstone: 5 }),
  opt('transmute_rock', 'The nearest rock becomes the next rarer ore.', 14, { voidstone: 8, glitch: 4 }),
  opt('burn_player', 'They catch fire, die, and start over.', 6, { copper: 30, iron: 20 }),
  opt('freeze_player', 'They are frozen solid for five seconds.', 4, { copper: 20, iron: 10 }),
]);

export const LAWS: Law[] = [
  { id: 'gravity', group: 'constants', line: ['world.gravity = ', slot('gravity', 1, [
    opt(2, 'Heavy. Pickaxes hit twice as hard, legs are slower.', 6, { copper: 20 }),
    opt(1, 'Normal. You can climb one block.'),
    opt(0.5, 'Light. You can jump two blocks.', 4, { copper: 10, iron: 12 }),
    opt(0.3, 'Very light. Three blocks, enough for the floating steps.', 8, { iron: 40 }),
    opt(0.1, 'Barely there. You can clear almost anything.', 16, { iron: 80, crystal: 20 }),
    opt(0, 'Off. You drift over walls and water, and rocks wander.', 34, { iron: 150, crystal: 60, voidstone: 25 }),
  ], { min: 0, max: 3, ends: [end(3, 14, { copper: 60, iron: 30 })] })] },
  { id: 'time', group: 'constants', line: ['time.speed = ', slot('time', 1, [
    opt(0.25, 'Long days. Things grow back slowly.', 3, { copper: 10 }),
    opt(1, 'Normal.'),
    opt(3, 'Rocks and trees return three times as fast.', 7, { copper: 40, iron: 15 }),
    opt(10, 'Days flash past. Rocks barely stay broken.', 18, { iron: 80, crystal: 25 }),
  ], { min: 0.1, max: 20, ends: [end(0.1, 5, { copper: 20 }), end(20, 30, { iron: 160, crystal: 70, voidstone: 10 })] })] },
  { id: 'speed', group: 'constants', line: ['player.speed = ', slot('speed', 1, [
    opt(0.5, 'Wading through syrup.', 2, { wood: 5 }),
    opt(1, 'Normal.'),
    opt(2, 'Twice as fast.', 4, { wood: 20, copper: 25 }),
    opt(3, 'Three times as fast.', 9, { copper: 80, iron: 60 }),
  ], { min: 0.25, max: 5, ends: [end(0.25, 4, { wood: 10 }), end(5, 20, { iron: 120, crystal: 30 })] })] },
  { id: 'size', group: 'constants', line: ['player.size = ', slot('size', 1, [
    opt(0.4, 'Tiny. You slip between rocks and trees.', 4, { wood: 20, copper: 15 }),
    opt(1, 'Normal.'),
    opt(2, 'Big. You reach two tiles and hit twice as hard.', 7, { iron: 35, wood: 20 }),
    opt(4, 'Giant. You reach four tiles, even through walls.', 18, { iron: 80, crystal: 25 }),
  ], { min: 0.25, max: 6, ends: [end(0.25, 6, { wood: 30, copper: 25 }), end(6, 30, { iron: 150, crystal: 60, voidstone: 10 })] })] },
  { id: 'hardness', group: 'constants', line: ['rock.hardness = ', slot('hardness', 3, [
    opt(1, 'Everything breaks three times as fast.', 7, { iron: 50, copper: 60 }),
    opt(3, 'Normal. Rarer ore takes longer.'),
    opt(8, 'Slow to break, but four times the ore.', 5, { copper: 50 }),
  ], { min: 0.5, max: 20, ends: [end(0.5, 16, { iron: 110, crystal: 25 }), end(20, 14, { copper: 120, crystal: 20 })] })] },
  { id: 'yield', group: 'constants', line: ['rock.drops = ', slot('yield', 1, [
    opt(1, 'One ore for each rock.'),
    opt(2, 'Two.', 8, { iron: 60, crystal: 12 }),
    opt(5, 'Five. The rocks did not agree to this.', 20, { crystal: 40, voidstone: 20 }),
  ], { min: 1, max: 8, whole: true, ends: [end(8, 34, { crystal: 90, voidstone: 60 })] })] },
  { id: 'suns', group: 'constants', line: ['sky.suns = ', slot('suns', 1, [
    opt(0, 'Endless night. Crystals regrow four times as fast.', 8, { crystal: 8 }),
    opt(1, 'Normal.'),
    opt(2, 'Trees grow twice as fast.', 5, { copper: 30, wood: 30 }),
    opt(3, 'Trees grow three times as fast. Bring a hat.', 10, { crystal: 10, wood: 40 }),
  ], { min: 0, max: 5, whole: true, ends: [end(5, 20, { crystal: 35, wood: 100 })] })] },
  { id: 'trees', group: 'matter', line: ['tree.grows = ', slot('trees', 'up', [
    opt('up', 'As trees do.'),
    opt('sideways', 'You can walk over them, and they give double wood.', 5, { copper: 25 }),
    opt('everywhere', 'Trees seed new trees.', 10, { wood: 60, iron: 10 }),
  ])] },
  { id: 'stone', group: 'matter', line: ['stone.solid = ', slot('stone', true, [
    opt(true, 'Walls are walls.'),
    opt(false, 'Walk straight through them, into the deep mine.', 14, { iron: 60, crystal: 20 }),
  ])] },
  { id: 'water', group: 'matter', line: ['water.state = ', slot('water', 'liquid', [
    opt('liquid', 'Wet. Keeps you on the island.'),
    opt('ice', 'You can walk on the sea. Something is out there.', 10, { iron: 50, crystal: 15 }),
  ])] },
  ...([['r1', 'rock.mined'], ['r2', 'tree.cut'], ['r3', 'player.touches'], ['r4', 'sun.sets']] as const)
    .map(([id, when]): Law => ({
      id, group: 'rules', line: ['when ', triggers(`${id}.when`, when), ' do ', actions(`${id}.do`)],
    })),
];

export const RULE_IDS = ['r1', 'r2', 'r3', 'r4'] as const;
export const SLOTS: Map<string, Slot> = new Map(
  LAWS.flatMap((l) => l.line).filter((p): p is Slot => typeof p !== 'string').map((s) => [s.key, s]),
);

/** What each slot is set to. */
export type LawState = Record<string, Value>;
export const initialLaws = (): LawState => Object.fromEntries([...SLOTS].map(([k, s]) => [k, s.initial]));

/** Whether a law may be set to this value at all. */
export function legal(slot: Slot, value: unknown): value is Value {
  if (slot.options.some((o) => o.value === value)) return true;
  const r = slot.range;
  return !!r && typeof value === 'number' && Number.isFinite(value) && value >= r.min && value <= r.max
    && (!r.whole || Number.isInteger(value));
}

/** Price and instability of a value, before the world's own instability is added. */
export function weigh(slot: Slot, value: Value): { cost: Cost; chaos: number } {
  const exact = [...slot.options, ...(slot.range?.ends ?? [])].find((o) => o.value === value);
  if (exact) return exact;
  // A typed number sits between two known prices, in proportion.
  const points = [...slot.options, ...slot.range!.ends].map((p) => ({ ...p, value: p.value as number })).sort((a, b) => a.value - b.value);
  const hi = points.findIndex((p) => p.value >= (value as number)), a = points[hi - 1], b = points[hi];
  const k = ((value as number) - a.value) / (b.value - a.value);
  const mix = (x = 0, y = 0) => Math.round(x + (y - x) * k);
  const cost: Cost = {};
  for (const o of ORES) if (mix(a.cost[o], b.cost[o]) > 0) cost[o] = mix(a.cost[o], b.cost[o]);
  if (!Object.keys(cost).length) cost.copper = 1;
  return { cost, chaos: Math.max(1, mix(a.chaos, b.chaos)) };
}

/** Everything costs more in an unstable world: double at 100%. */
export const surcharge = (cost: Cost, chaos: number): Cost =>
  Object.fromEntries(Object.entries(cost).map(([o, n]) => [o, Math.ceil(n * (1 + chaos / 100) - 1e-9)]));

export function instability(state: LawState, written = 0): number {
  let sum = written;
  for (const [key, s] of SLOTS) {
    // A rule that does nothing is harmless whatever its trigger is.
    const [rule, part] = key.split('.');
    if (part === 'when' && state[`${rule}.do`] === 'nothing') continue;
    sum += weigh(s, state[key]).chaos;
  }
  return Math.min(100, sum);
}

export const canAfford = (bank: Record<Ore, number>, cost: Cost) =>
  ORES.every((o) => bank[o] >= (cost[o] ?? 0));
