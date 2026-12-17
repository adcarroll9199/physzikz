// The little language players type at the Terminal. Text goes in; either a law
// the world can run comes out, or a helpful message. Only words listed here
// exist, so nothing else can be asked for.

import { LAWS, ORES, SLOTS, legal, weigh } from './laws.ts';
import type { Cost, Slot, Value } from './laws.ts';

export const MAX_RULES = 6;
export const MAX_TEXT = 140;

export type Who = 'player' | 'others' | 'everyone';
export interface Act { verb: string; n: number; who: Who }
export interface Rule { when: string; /** For player.says: the word to listen for. */ word: string; every: number; time: 'day' | 'night' | null; chance: number; acts: Act[] }
export type Parsed =
  | { ok: true; kind: 'set'; slot: Slot; value: Value; text: string }
  | { ok: true; kind: 'rule'; rule: Rule; text: string }
  | { ok: false; error: string };
export interface Quote { cost: Cost; chaos: number; note: string }

/** How often each trigger fires compared with mining a rock, and how it reads. */
const TRIGGERS: Record<string, { rate: number; says: string }> = {
  'rock.mined': { rate: 1, says: 'When any ore rock breaks' },
  'tree.cut': { rate: 1, says: 'When a tree comes down' },
  'copper.mined': { rate: 0.7, says: 'When copper is mined' },
  'iron.mined': { rate: 0.7, says: 'When iron is mined' },
  'crystal.mined': { rate: 0.5, says: 'When crystal is mined' },
  'voidstone.mined': { rate: 0.5, says: 'When voidstone is mined' },
  'glitch.caught': { rate: 0.5, says: 'When someone catches a glitch' },
  'player.steps': { rate: 2, says: 'Every fifth step someone takes' },
  'player.touches': { rate: 0.8, says: 'When two players come side by side' },
  'player.speaks': { rate: 1.5, says: 'When someone chats' },
  'player.swears': { rate: 0.6, says: 'When someone swears in chat' },
  'player.says': { rate: 0.8, says: 'When someone says' },
  'sun.sets': { rate: 0.5, says: 'When night falls, once for each player' },
  'sun.rises': { rate: 0.5, says: 'When morning comes, once for each player' },
};

interface Verb {
  /** Words after the verb. N is an optional amount, WHO a choice of people. */
  form: string[]; max?: number; usual?: number; who?: Who[];
  cost: Cost; crowd?: Cost; chaos: number;
  /** How the price grows with the amount. */
  grows?: (n: number) => number;
  says: (a: Act) => string;
}
const people = (w: Who) => ({ player: 'whoever caused it', others: 'everyone else', everyone: 'everyone' })[w];
const VERBS: Record<string, Verb> = {
  grow: { form: ['N', 'tree'], max: 5, cost: { wood: 20, copper: 10 }, chaos: 4, says: (a) => (a.n > 1 ? `${a.n} trees spring up` : 'a tree springs up') },
  launch: { form: ['WHO'], who: ['player', 'others', 'everyone'], cost: { copper: 25, iron: 10 }, crowd: { iron: 100, crystal: 25 }, chaos: 6, says: (a) => `${people(a.who)} is thrown somewhere nearby` },
  send: { form: ['WHO', 'home'], who: ['player', 'others', 'everyone'], cost: { copper: 15, iron: 5 }, crowd: { iron: 50, crystal: 10 }, chaos: 5, says: (a) => `${people(a.who)} is sent to the village` },
  burn: { form: ['WHO'], who: ['player', 'others', 'everyone'], cost: { copper: 30, iron: 20 }, crowd: { iron: 120, crystal: 30 }, chaos: 6, says: (a) => `${people(a.who)} catches fire, dies and starts over` },
  freeze: { form: ['WHO'], who: ['player', 'others', 'everyone'], cost: { copper: 20, iron: 10 }, crowd: { iron: 70, crystal: 15 }, chaos: 4, says: (a) => `${people(a.who)} is frozen solid for five seconds` },
  gather: { form: ['everyone'], cost: { iron: 60, crystal: 12 }, chaos: 8, says: () => 'everyone is pulled to that spot' },
  swap: { form: ['players'], cost: { copper: 20, iron: 15 }, chaos: 5, says: () => 'they trade places with another player' },
  explode: { form: ['N'], max: 3, cost: { iron: 30, crystal: 6 }, chaos: 12, grows: (n) => n * n, says: (a) => `everything within ${a.n} ${a.n > 1 ? 'tiles' : 'tile'} is mined too` },
  rewind: { form: ['rocks'], cost: { crystal: 14 }, chaos: 10, says: () => 'mined rocks and trees nearby come back' },
  rain: { form: ['N', 'ore'], max: 10, usual: 2, cost: { crystal: 5, glitch: 1.5 }, chaos: 5, says: (a) => `${a.n} ore ${a.n > 1 ? 'fall' : 'falls'} from the sky` },
  duplicate: { form: ['N', 'rock'], max: 3, cost: { voidstone: 5 }, chaos: 14, says: (a) => (a.n > 1 ? `${a.n} copies of the rock appear` : 'a copy of the rock appears') },
  transmute: { form: ['rock'], cost: { voidstone: 8, glitch: 4 }, chaos: 14, says: () => 'the nearest rock becomes the next rarer ore' },
  spawn: { form: ['N', 'glitch'], max: 3, cost: { iron: 15, crystal: 8 }, chaos: 9, says: (a) => (a.n > 1 ? `${a.n} glitches crawl out` : 'a glitch crawls out') },
};
const PLURAL: Record<string, string> = { trees: 'tree', rocks: 'rock', glitches: 'glitch', ores: 'ore', player: 'players' };
const same = (want: string, got: string) => want === got || PLURAL[got] === want || PLURAL[want] === got;

/** Every name a law answers to: `world.gravity` and plain `gravity`. */
const NAMES = new Map<string, Slot>();
const FULL = new Map<string, string>();
for (const law of LAWS) {
  const s = law.line[1];
  if (law.group === 'rules' || typeof s === 'string') continue;
  const full = (law.line[0] as string).replace(/\s*=\s*$/, '');
  NAMES.set(full, s); NAMES.set(law.id, s);
  FULL.set(s.key, full);
}
// Last words too, such as `drops`, unless something already has that name.
for (const [key, full] of FULL) if (!NAMES.has(full.split('.')[1])) NAMES.set(full.split('.')[1], SLOTS.get(key)!);
export const lawNamed = (name: string) => NAMES.get(name.trim().toLowerCase().replace(/\s*=$/, ''));

const IGNORED = new Set(['the', 'a', 'an', 'then']);
const tokenize = (text: string) => text.toLowerCase().replace(/_/g, ' ').replace(/->/g, ' do ').replace(/=/g, ' = ')
  .replace(/[,;"\u201c\u201d]/g, ' ')
  // People write "if you swear" as readily as "when player.swears".
  .replace(/^\s*if\s/, 'when ').replace(/^(\s*when\s+)(?:you|someone|anyone|a player|player)[\s.]+(swear|speak|say|step|touche)s?\b/, '$1player.$2s')
  .replace(/^(\s*when\s+)(rock|tree|copper|iron|crystal|voidstone|glitch|sun)\s+(mined|cut|caught|sets|rises)\b/, '$1$2.$3').split(/\s+/).filter((w) => w && !IGNORED.has(w));

function nearest(word: string, words: Iterable<string>): string | null {
  let best: string | null = null, bestD = Math.min(3, Math.ceil(word.length / 2));
  for (const w of words) {
    let row = Array.from({ length: w.length + 1 }, (_, i) => i);
    for (let i = 1; i <= word.length; i++) {
      const next = [i];
      for (let j = 1; j <= w.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (word[i - 1] === w[j - 1] ? 0 : 1));
      row = next;
    }
    if (row[w.length] < bestD) { bestD = row[w.length]; best = w; }
  }
  return best;
}
const list = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} or ${words.at(-1)}` : words[0]);

class Wrong extends Error {}
function choose(word: string | undefined, words: string[], what: string): string {
  if (!word) throw new Wrong(`Add ${what}: ${list(words)}.`);
  if (words.includes(word)) return word;
  const close = nearest(word, words);
  throw new Wrong(close ? `I don't know "${word}". Did you mean ${close}?` : `I don't know "${word}". ${what[0].toUpperCase()}${what.slice(1)} can be ${list(words)}.`);
}
const numeric = (w: string | undefined) => (w !== undefined && /^-?(\d+\.?\d*|\.\d+)$/.test(w) ? Number(w) : null);

export function parse(text: string): Parsed {
  try {
    if (text.length > MAX_TEXT) throw new Wrong('That law is too long.');
    const w = tokenize(text);
    if (!w.length) throw new Wrong('Type a law, or help.');
    if (w[0] === 'when' || w[0] === 'every') {
      const rule = parseRule(w);
      return { ok: true, kind: 'rule', rule, text: ruleText(rule) };
    }
    return parseSetting(w);
  } catch (e) {
    if (e instanceof Wrong) return { ok: false, error: e.message };
    throw e;
  }
}

function parseSetting(w: string[]): Parsed {
  const slot = NAMES.get(w[0]);
  if (!slot) {
    const close = nearest(w[0], [...NAMES.keys(), 'when', 'every']);
    throw new Wrong(close ? `There is no "${w[0]}" here. Did you mean ${close}?` : `There is no "${w[0]}" here. Start with when, every, or a law such as gravity.`);
  }
  const name = FULL.get(slot.key)!;
  if (w[1] !== '=') throw new Wrong(`Say what ${name} should be, like ${name} = ${slot.options.at(-1)!.value}.`);
  if (w.length > 3) throw new Wrong(`Just one value after the =, please.`);
  const r = slot.range, n = numeric(w[2]);
  let value: Value;
  if (r) {
    if (n === null) throw new Wrong(`${name} is a number from ${r.min} to ${r.max}.`);
    if (n < r.min || n > r.max) throw new Wrong(`${name} can only go from ${r.min} to ${r.max}.`);
    if (r.whole && !Number.isInteger(n)) throw new Wrong(`${name} has to be a whole number.`);
    value = Math.round(n * 100) / 100;
  } else {
    const word = choose(w[2], slot.options.map((o) => String(o.value)), name);
    value = slot.options.find((o) => String(o.value) === word)!.value;
  }
  if (!legal(slot, value)) throw new Wrong(`${name} can't be that.`);
  return { ok: true, kind: 'set', slot, value, text: `${name} = ${value}` };
}

function parseRule(w: string[]): Rule {
  const rule: Rule = { when: '', word: '', every: 0, time: null, chance: 100, acts: [] };
  let i = 1;
  if (w[0] === 'every') {
    const n = numeric(w[i++]);
    if (n === null) throw new Wrong('Every how many seconds? For example, every 30 seconds do grow tree.');
    if (!Number.isInteger(n) || n < 5 || n > 600) throw new Wrong('Every can be 5 to 600 seconds, in whole seconds.');
    if (w[i] && /^sec(ond)?s?$/.test(w[i])) i++;
    rule.every = n;
  } else rule.when = choose(w[i++], Object.keys(TRIGGERS), 'what sets it off');
  if (rule.when === 'player.says') {
    const word = w[i++];
    if (!word || ['do', 'at', 'chance'].includes(word)) throw new Wrong('Which word? For example, when player.says banana do freeze player.');
    if (!/^[\p{L}\p{N}]{2,16}$/u.test(word)) throw new Wrong('Listen for a single word of 2 to 16 letters.');
    rule.word = word;
  }

  for (; w[i] !== 'do'; i++) {
    if (w[i] === 'at') rule.time = choose(w[++i], ['night', 'day'], 'a time') as 'night' | 'day';
    else if (w[i] === 'chance') {
      const n = numeric(w[++i]?.replace(/%$/, ''));
      if (n === null || !Number.isInteger(n) || n < 1 || n > 100) throw new Wrong('Chance is a whole percentage, like chance 25%.');
      rule.chance = n;
    } else if (!w[i]) throw new Wrong('Now say what should happen, starting with do.');
    else choose(w[i], ['do', 'at', 'chance'], 'the next word');
  }
  do {
    i++;
    if (rule.acts.length === 2) throw new Wrong('One rule can do two things at most.');
    const verb = choose(w[i++], Object.keys(VERBS), 'what it does'), v = VERBS[verb];
    const act: Act = { verb, n: v.usual ?? 1, who: 'player' };
    for (const part of v.form) {
      if (part === 'N') {
        const n = numeric(w[i]);
        if (n === null) continue;
        if (!Number.isInteger(n) || n < 1 || n > v.max!) throw new Wrong(`${verb} goes from 1 to ${v.max}.`);
        act.n = n; i++;
      } else if (part === 'WHO') act.who = choose(w[i++], v.who!, `who to ${verb}`) as Who;
      else {
        if (!w[i] || !same(part, w[i])) throw new Wrong(`Finish it with "${part}": ${actText(act)}.`);
        i++;
      }
    }
    rule.acts.push(act);
  } while (w[i] === 'and');
  if (w[i]) throw new Wrong(`I got lost at "${w[i]}". After an action you can add and, or stop there.`);
  return rule;
}

function actText(a: Act): string {
  const v = VERBS[a.verb], many = a.n > 1;
  return [a.verb, ...v.form.flatMap((p) => (p === 'N' ? (many ? [String(a.n)] : []) : p === 'WHO' ? [a.who]
    : [many && v.form.includes('N') && p !== 'ore' ? (p === 'glitch' ? 'glitches' : `${p}s`) : p]))].join(' ');
}
/** The tidy way to write a rule. This is what gets stored and shown. */
export function ruleText(r: Rule): string {
  return [r.every ? `every ${r.every} seconds` : `when ${r.when}${r.word && ` ${r.word}`}`, r.time && `at ${r.time}`, r.chance < 100 && `chance ${r.chance}%`,
    `do ${r.acts.map(actText).join(' and ')}`].filter(Boolean).join(' ');
}

/** What it costs in a calm world. */
export function quote(p: Parsed & { ok: true }): Quote {
  if (p.kind === 'set') {
    const { cost, chaos } = weigh(p.slot, p.value);
    const known = p.slot.options.find((o) => o.value === p.value);
    return { cost, chaos, note: known?.note ?? between(p.slot, p.value as number) };
  }
  const r = p.rule;
  const rate = r.every ? Math.min(4, Math.max(0.4, 20 / r.every)) : TRIGGERS[r.when].rate;
  const often = rate * (r.time ? 0.6 : 1) * (0.25 + 0.75 * r.chance / 100);
  const raw: Record<string, number> = {};
  let chaos = 0;
  for (const a of r.acts) {
    const v = VERBS[a.verb], crowd = a.who !== 'player' && v.crowd;
    const power = often * (v.grows ?? ((n: number) => n))(a.n);
    for (const [o, n] of Object.entries(crowd || v.cost)) raw[o] = (raw[o] ?? 0) + n * power;
    chaos += v.chaos * (crowd ? 2 : 1) * Math.sqrt(power);
  }
  const cost: Cost = {};
  for (const o of ORES) if (raw[o]) cost[o] = Math.max(1, Math.round(raw[o]));
  const start = r.every ? `Every ${r.every} seconds, near one of you` : `${TRIGGERS[r.when].says}${r.word && ` "${r.word}"`}`;
  const note = `${start}${r.time ? `, but only ${r.time === 'night' ? 'at night' : 'by day'}` : ''}${r.chance < 100 ? `, ${r.chance}% of the time` : ''}: ${r.acts.map((a) => VERBS[a.verb].says(a)).join(', and ')}.`;
  return { cost, chaos: Math.max(1, Math.round(chaos)), note };
}
function between(slot: Slot, v: number): string {
  const near = slot.options.reduce((a, b) => (Math.abs((b.value as number) - v) < Math.abs((a.value as number) - v) ? b : a));
  return `Close to ${near.value}: ${near.note}`;
}

/** Words that could come next, for the suggestions under the prompt. */
export function suggest(text: string): string[] {
  const w = tokenize(text), open = !!text && !/\s$/.test(text), part = open ? w.pop() ?? '' : '';
  const next = following(w);
  return next.filter((x) => x.startsWith(part) && x !== part);
}
function following(w: string[]): string[] {
  if (!w.length) return ['when', 'every', ...FULL.values()];
  if (w[0] !== 'when' && w[0] !== 'every') {
    const s = NAMES.get(w[0]);
    if (!s) return [];
    return w.length === 1 ? ['='] : w.length === 2 ? s.options.map((o) => String(o.value)) : [];
  }
  const go = w.lastIndexOf('do'), last = w.at(-1)!;
  if (go < 0) {
    if (w.length === 1) return w[0] === 'every' ? ['10', '30', '60'] : Object.keys(TRIGGERS);
    if (w[0] === 'every' && w.length === 2) return ['seconds'];
    if (w[1] === 'player.says' && w.length === 2) return ['banana', 'sorry', 'lag'];
    if (last === 'at') return ['night', 'day'];
    if (last === 'chance') return ['10%', '25%', '50%'];
    return ['do', ...(w.includes('at') ? [] : ['at']), ...(w.includes('chance') ? [] : ['chance'])];
  }
  const start = Math.max(go, w.lastIndexOf('and')), act = w.slice(start + 1);
  if (!act.length) return Object.keys(VERBS);
  const v = VERBS[act[0]];
  if (!v) return [];
  const rest = act.slice(1), numbered = numeric(rest[0]) !== null;
  const form = v.form.filter((p) => p !== 'N'), at = rest.length - (numbered ? 1 : 0);
  if (at < form.length) {
    const p = form[at];
    return [...(v.max && !rest.length ? ['2', '3'].slice(0, v.max - 1) : []), ...(p === 'WHO' ? v.who! : [p])];
  }
  return [...(v.max && !rest.length ? ['2', '3'] : []), ...(w.includes('and') ? [] : ['and'])];
}
