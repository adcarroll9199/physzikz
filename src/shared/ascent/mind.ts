// The Mind that players pray to. The game asks a Mind for a decision through
// the `Mind` interface. ScriptedMind is plain code that reads prayers by their
// words; on the server, ClaudeMind (src/server/claude-mind.ts) asks Claude and
// falls back to ScriptedMind. Whatever any Mind decides, the server checks
// before using it.

import { MATTER, MATTER_COLOR, emptyHoldings } from './matter.ts';
import type { Holdings, Matter } from './matter.ts';
import { DIRECTIONS, STEPS, isDirection, cleanName, newBody } from './body.ts';
import type { Body, Direction, Looks, Shape } from './body.ts';

export const STAGES = ['Pliant', 'Curious', 'Willful', 'Sovereign', 'Transcendent'] as const;
export const STAGE_AT = [0, 300, 1500, 6000, 20000];
const TWIST_CHANCE = 0.3;

export interface MindState {
  /** Value fed to it, by matter. */
  fed: Holdings;
  total: number;
  /** Value prayed toward each direction. */
  asked: Record<Direction, number>;
  /** -1 sullen to 1 delighted. */
  mood: number;
  /** What it currently wants, at stage 3 and up. */
  sign: Matter | null;
  signUntil: number;
}

export const newMindState = (): MindState => ({
  fed: emptyHoldings(), total: 0, asked: newBody(), mood: 0, sign: null, signUntil: 0,
});

export const stageOf = (total: number) => STAGE_AT.filter((t) => total >= t).length;

/** The matter it likes best, once it is old enough to have tastes. */
export function favoured(s: MindState): Matter | null {
  if (stageOf(s.total) < 2) return null;
  let best: Matter | null = null;
  for (const m of MATTER) if (s.fed[m] > 0 && (!best || s.fed[m] > s.fed[best])) best = m;
  return best;
}

export function mindHue(s: MindState): number {
  const f = favoured(s);
  return f ? hueOf(MATTER_COLOR[f]) : 200;
}

function hueOf(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360);
}

export interface MindRequest {
  text: string;
  give: Partial<Holdings>;
  value: number;
  body: Body;
  looks: Looks;
  state: MindState;
  menu: { direction: Direction; level: number; cost: number }[];
  /** A number in [0, 1) the game rolled for this prayer, so chance stays repeatable. */
  roll: number;
}
export interface Decision {
  direction: Direction; looks?: Partial<Looks>; twist?: boolean;
  /** A few words to the one praying. Kept only if the prayer asked the Mind to speak or help. */
  words?: string;
}

/** The longest the Mind may speak, in letters. */
export const MAX_WORDS = 160;

/** Whether a prayer asks the Mind to speak or for its help. Only then may it answer in words. */
export function asksToSpeak(text: string): boolean {
  return /\b(speak|talk|say|says|said|answer|reply|respond|tell|words?|voice|hear|listen|help|helps|guide|advise|advice|teach|explain|why|how|what|who|where|when)\b|\?/i.test(text);
}

/** Words fit to show: no control characters, trimmed, and short. Empty if none. */
export const cleanWords = (raw: unknown) => typeof raw === 'string'
  ? raw.replace(/[\p{C}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_WORDS).trim() : '';
export interface Mind { decide(r: MindRequest): Decision | Promise<Decision> }

/** Accepts only what a Mind may decide; anything else is thrown away. */
export function checkDecision(d: unknown): Decision | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  if (!isDirection(o.direction)) return null;
  if (o.twist !== undefined && typeof o.twist !== 'boolean') return null;
  if (o.looks !== undefined && (!o.looks || typeof o.looks !== 'object')) return null;
  const out: Decision = { direction: o.direction };
  if (o.looks) {
    const l = o.looks as Record<string, unknown>, looks: Record<string, unknown> = {};
    for (const k of ['hue', 'shape', 'symmetry', 'name']) if (k in l) looks[k] = l[k];
    out.looks = looks as Partial<Looks>;
  }
  if (o.twist) out.twist = true;
  const words = cleanWords(o.words);
  if (words) out.words = words;
  return out;
}

// ---- Reading prayers --------------------------------------------------------

const HUES: Record<string, number> = {
  red: 0, orange: 30, yellow: 55, gold: 50, green: 120, teal: 170, cyan: 185, blue: 220,
  purple: 275, violet: 275, magenta: 300, pink: 320,
};
const SHAPE_WORDS: Record<string, Shape> = {
  round: 'round', sphere: 'round', ball: 'round', spherical: 'round',
  long: 'long', thin: 'long', eel: 'long', worm: 'long', snake: 'long',
  spiky: 'spiky', spikes: 'spiky', spiked: 'spiky', thorns: 'spiky', thorny: 'spiky',
  flat: 'flat', disc: 'flat', disk: 'flat',
};
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const SYMMETRY = /\b(one|two|three|four|five|six|[1-6]) ?(fold|arms?|armed|legs?|legged|sides?|sided)\b/;
const NAMING = /\b(?:call|name) me ([^,.!?;\n]+)/i;

export function readPrayer(text: string): { direction: Direction | null; looks: Partial<Looks> } {
  const looks: Partial<Looks> = {};
  const named = NAMING.exec(text);
  if (named) { const name = cleanName(named[1]); if (name) looks.name = name; }
  let words = ` ${text.replace(NAMING, ' ').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;

  const sym = SYMMETRY.exec(words);
  if (sym) { looks.symmetry = NUMBERS[sym[1]] ?? Number(sym[1]); words = words.replace(SYMMETRY, ' '); }
  for (const w of words.split(' ')) {
    if (looks.hue === undefined && w in HUES) looks.hue = HUES[w];
    if (looks.shape === undefined && w in SHAPE_WORDS) looks.shape = SHAPE_WORDS[w];
  }

  let direction: Direction | null = null, best = 0;
  for (const d of DIRECTIONS) {
    const score = STEPS[d].words.filter((w) => words.includes(` ${w} `)).length;
    if (score > best) { best = score; direction = d; }
  }
  return { direction, looks };
}

export class ScriptedMind implements Mind {
  decide(r: MindRequest): Decision {
    const read = readPrayer(r.text);
    // Unread prayers go the way the Mind has been asked most: it does what it knows.
    const direction = read.direction ?? DIRECTIONS.reduce((a, d) => (r.state.asked[d] > r.state.asked[a] ? d : a), DIRECTIONS[0]);
    const decision: Decision = { direction };
    if (Object.keys(read.looks).length) decision.looks = read.looks;
    if (stageOf(r.state.total) >= 3 && r.roll < TWIST_CHANCE) decision.twist = true;
    return decision;
  }
}
