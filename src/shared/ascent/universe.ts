// The Ascent's whole game, with no network or drawing code: beings drift
// through a universe of gas clouds, gather matter, and pray to the Mind. The
// server owns one Universe per group of friends and calls step() every tick.

import { generateSpace, spawnPoint, clampToSpace } from './space.ts';
import type { Cloud } from './space.ts';
import { MATTER, ENERGY, emptyHoldings, isMatter } from './matter.ts';
import type { Holdings, Matter } from './matter.ts';
import { DIRECTIONS, STEPS, newBody, newLooks, stats, stepCost, addProgress, cleanLooks, cleanName } from './body.ts';
import type { Body, Looks, Progress } from './body.ts';
import { ScriptedMind, newMindState, stageOf, favoured, mindHue, checkDecision, asksToSpeak } from './mind.ts';
import type { Decision, Mind, MindRequest, MindState } from './mind.ts';
import type { GameEvent } from '../world.ts';

/** Raise this when browsers and the server must change together. */
export const ASCENT_PROTOCOL = 1;
export const MAX_ONLINE = 4;
const MAX_BEINGS = 24, MAX_ACTIONS = 40, REGROW_EVERY = 10;
/** A prayer takes this long to reach the Mind, and a being waits this long after an answer. */
export const TRAVEL_TICKS = 4, PRAY_COOLDOWN = 5;
export const MAX_PRAYER = 200;
const SIGN_EVERY = 200, TWIST_SHARE = 0.2, TWIST_HUE = 30;

export interface Pending {
  id: number; request: MindRequest; due: number;
  /** Set once the Mind has been asked; `null` means it failed. */
  answer?: unknown;
  asked?: boolean;
}

export type Vec = [number, number, number];
export interface Being {
  id: number; name: string; code: string;
  x: number; y: number; z: number; yaw: number; dir: Vec;
  held: Holdings; body: Body; looks: Looks; progress: Progress;
  online: boolean;
  /** Ticks before this being may pray again. */
  cooldown: number;
}
export type APos = [id: number, x: number, y: number, z: number, yaw: number];
export interface BeingView { id: number; name: string; online: boolean; body: Body; looks: Looks }
export interface MindView { stage: number; total: number; favour: Matter | null; mood: number }
export interface AWelcome {
  t: 'welcome'; you: number; code: string; seed: number; k: number;
  p: APos[]; clouds: [id: number, total: number][]; beings: BeingView[]; mind: MindView; held: Holdings;
}
export interface ADelta { t: 's'; k: number; p: APos[]; c?: [number, number][]; b?: BeingView[]; mind?: MindView; e?: GameEvent[] }
export type AJoin = { ok: true; player: Being } | { ok: false; error: string };

const round = (n: number) => Math.round(n * 100) / 100;
/** Turns hue `from` up to `by` degrees toward `to`, the short way round. */
const nudge = (from: number, to: number, by: number) => {
  const diff = ((to - from + 540) % 360) - 180;
  return Math.round((from + Math.sign(diff) * Math.min(by, Math.abs(diff)) + 360) % 360);
};
const sum = (h: Holdings) => MATTER.reduce((s, m) => s + h[m], 0);
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
/** A whole number within bounds, or the lowest bound. */
const count = (v: unknown, lo = 0, hi = 1e9) => (Number.isInteger(v) ? Math.max(lo, Math.min(hi, v as number)) : lo);
/** A non-negative number. */
const amount = (v: unknown) => Math.max(0, num(v));
const holdings = (v: any): Holdings => Object.fromEntries(MATTER.map((m) => [m, count(v?.[m])])) as Holdings;

/** One tick of flying. Exported so browsers can predict their own movement. */
export function moveStep(pos: Vec, dir: Vec, speed: number): Vec {
  return clampToSpace(pos[0] + dir[0] * speed, pos[1] + dir[1] * speed, pos[2] + dir[2] * speed);
}

export class Universe {
  seed: number;
  rng: () => number;
  mind: Mind;
  tick = 0;
  clouds: Cloud[];
  beings = new Map<number, Being>();
  state: MindState = newMindState();
  pending: Pending[] = [];
  protected nextId = 1;
  protected events: GameEvent[] = [];
  protected changedClouds = new Set<number>();
  protected changed = { beings: false, mind: false };
  protected actionsThisTick = 0;

  constructor(seed: number, rng: () => number = Math.random, mind: Mind = new ScriptedMind()) {
    this.seed = seed;
    this.rng = rng;
    this.mind = mind;
    this.clouds = generateSpace(seed).clouds;
  }

  // ---- Beings ---------------------------------------------------------------

  join(rawName: string, code?: string): AJoin {
    const name = String(rawName ?? '').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
    if (!name) return { ok: false, error: 'Type a name first.' };
    let b = [...this.beings.values()].find((q) => q.name.toLowerCase() === name.toLowerCase());
    if (b && b.code !== String(code ?? '').trim().toUpperCase()) {
      return { ok: false, error: `${b.name} already lives here. If that's you, enter your private code.` };
    }
    const others = [...this.beings.values()].filter((q) => q.online && q !== b).length;
    if (others >= MAX_ONLINE) return { ok: false, error: 'This universe already has four players online.' };
    if (!b) {
      if (this.beings.size >= MAX_BEINGS) return { ok: false, error: 'This universe has no room for new beings.' };
      const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const bytes = crypto.getRandomValues(new Uint8Array(8));
      const id = this.nextId++, [x, y, z] = spawnPoint(this.seed, id);
      b = {
        id, name, code: [...bytes].map((n) => letters[n % 32]).join(''), x, y, z, yaw: 0, dir: [0, 0, 0],
        held: emptyHoldings(), body: newBody(), looks: newLooks(), progress: {}, online: false, cooldown: 0,
      };
      this.beings.set(id, b);
    }
    // New beings start offline, so they're announced like anyone returning.
    if (!b.online || others === 0) this.emit('joined', { id: b.id });
    b.online = true;
    this.changed.beings = true;
    return { ok: true, player: b };
  }

  leave(b: Being) {
    b.online = false; b.dir = [0, 0, 0];
    this.changed.beings = true;
    this.emit('left', { id: b.id });
  }

  /** Handles one message from a player. Anything malformed is ignored. */
  command(b: Being, raw: unknown) {
    if (!raw || typeof raw !== 'object') return;
    const m = raw as Record<string, unknown>;
    switch (m.t) {
      case 'move': this.move(b, m.d, m.yaw); break;
      case 'pray': this.pray(b, m.text, m.give); break;
      case 'say': {
        if (typeof m.text !== 'string') break;
        const text = m.text.replace(/[\p{C}]/gu, ' ').trim().slice(0, 120);
        if (text) this.emit('say', { id: b.id, text });
        break;
      }
    }
  }

  private move(b: Being, d: unknown, yaw: unknown) {
    if (!Array.isArray(d) || d.length !== 3 || !d.every((n) => typeof n === 'number' && Number.isFinite(n))) return;
    if (typeof yaw !== 'number' || !Number.isFinite(yaw)) return;
    const len = Math.hypot(d[0], d[1], d[2]);
    b.dir = len > 1 ? [d[0] / len, d[1] / len, d[2] / len] : [d[0], d[1], d[2]];
    b.yaw = ((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  }

  // ---- Prayers -----------------------------------------------------------------

  private pray(b: Being, rawText: unknown, rawGive: unknown) {
    if (typeof rawText !== 'string') return;
    const text = rawText.replace(/[\p{C}]/gu, ' ').trim();
    if (text.length > MAX_PRAYER) return this.tell(b, `That prayer is too long. Keep it under ${MAX_PRAYER} letters.`);
    if (b.cooldown > 0 || this.pending.some((p) => p.id === b.id)) return this.tell(b, 'The Mind is still taking your last offering.');
    const give = this.readGive(b, rawGive);
    if (typeof give === 'string') return this.tell(b, give);

    // The Mind has no place in space, so an offering is worth the same from anywhere.
    const fav = favoured(this.state), sign = this.signNow();
    let value = 0;
    for (const m of Object.keys(give) as Matter[]) {
      b.held[m] -= give[m]!;
      value += give[m]! * ENERGY[m] * (m === fav ? 1.5 : 1) * (m === sign ? 2 : 1);
    }
    value = Math.round(value * 100) / 100;
    const menu = DIRECTIONS.filter((d) => b.body[d] < STEPS[d].max).map((d) => ({ direction: d, level: b.body[d] + 1, cost: stepCost(d, b.body[d] + 1) }));
    const request: MindRequest = {
      text, give, value, body: { ...b.body }, looks: { ...b.looks }, state: structuredClone(this.state), menu, roll: this.rng(),
    };
    this.pending.push({ id: b.id, request, due: this.tick + TRAVEL_TICKS });
    this.emit('prayed', { id: b.id, value });
    this.emit('held', { to: b.id, held: { ...b.held } });
  }

  /** What a player offers, or what's wrong with it. Nothing is taken until it all checks out. */
  private readGive(b: Being, raw: unknown): Partial<Holdings> | string {
    if (!raw || typeof raw !== 'object' || Object.getPrototypeOf(raw) !== Object.prototype) return 'Choose what to offer first.';
    const give: Partial<Holdings> = {};
    let any = false;
    for (const [k, v] of Object.entries(raw)) {
      if (!isMatter(k) || typeof v !== 'number' || !Number.isInteger(v) || v < 0) return 'Choose what to offer first.';
      if (v > b.held[k]) return "You're holding less than that.";
      if (v > 0) { give[k] = v; any = true; }
    }
    return any ? give : 'Choose what to offer first.';
  }

  private signNow(): Matter | null { return this.state.sign && this.tick < this.state.signUntil ? this.state.sign : null; }

  /** Asks the Mind about prayers that have arrived, and acts on answers that are in. */
  private answerPrayers() {
    for (const p of this.pending) {
      if (p.asked || p.due > this.tick) continue;
      p.asked = true;
      try {
        const answer = this.mind.decide(p.request);
        if (answer instanceof Promise) answer.then((d) => { p.answer = d ?? null; }, () => { p.answer = null; });
        else p.answer = answer ?? null;
      } catch { p.answer = null; }
    }
    const ready = this.pending.filter((p) => p.answer !== undefined);
    if (!ready.length) return;
    this.pending = this.pending.filter((p) => p.answer === undefined);
    for (const p of ready) this.grant(p);
  }

  private grant(p: Pending) {
    const b = this.beings.get(p.id);
    if (!b) return;
    const r = p.request;
    const d: Decision = checkDecision(p.answer) ?? new ScriptedMind().decide(r);
    const stageBefore = stageOf(this.state.total), fav = favoured(this.state);
    const gained = addProgress(b.body, b.progress, d.direction, r.value);
    b.looks = cleanLooks(d.looks, b.looks);
    if (d.twist) {
      gained.push(...addProgress(b.body, b.progress, 'glow', Math.round(r.value * TWIST_SHARE * 100) / 100));
      b.looks.hue = nudge(b.looks.hue, mindHue(this.state), TWIST_HUE);
    }
    // One announcement per level gained, numbered from the level each direction started at.
    const seen: Progress = {};
    for (const g of gained) {
      seen[g] = (seen[g] ?? 0) + 1;
      const first = b.body[g] - gained.filter((x) => x === g).length;
      this.emit('granted', { id: b.id, direction: g, level: first + seen[g]! });
    }

    for (const m of Object.keys(r.give) as Matter[]) this.state.fed[m] += r.give[m]! * ENERGY[m];
    this.state.total += r.value;
    this.state.asked[d.direction] += r.value;
    const pleased = fav !== null && (r.give[fav] ?? 0) > 0;
    this.state.mood = Math.max(-1, Math.min(1, this.state.mood + (pleased ? 0.1 : -0.05)));
    const stage = stageOf(this.state.total);
    if (stage !== stageBefore) this.emit('stage', { stage });
    // The Mind is silent unless the prayer asked it to speak or for help, and then only the one praying hears.
    if (d.words && asksToSpeak(r.text)) this.emit('spoke', { to: b.id, text: d.words });
    b.cooldown = PRAY_COOLDOWN;
    this.changed.beings = true; this.changed.mind = true;
  }

  private signs() {
    if (stageOf(this.state.total) < 3 || this.tick % SIGN_EVERY !== 0) return;
    const matter = MATTER[Math.floor(this.rng() * MATTER.length)];
    this.state.sign = matter; this.state.signUntil = this.tick + SIGN_EVERY;
    this.emit('sign', { matter });
    this.changed.mind = true;
  }

  // ---- Time -------------------------------------------------------------------

  step() {
    this.tick++;
    this.actionsThisTick = 0;
    for (const b of this.beings.values()) {
      if (b.cooldown > 0) b.cooldown--;
      if (!b.online) continue;
      const s = stats(b.body);
      if (b.dir[0] || b.dir[1] || b.dir[2]) [b.x, b.y, b.z] = moveStep([b.x, b.y, b.z], b.dir, s.speed);
      this.gather(b, s.gather, s.hold, s.pullReach);
    }
    if (this.tick % REGROW_EVERY === 0) this.regrow();
    this.answerPrayers();
    this.signs();
    // Its mood settles back toward calm between offerings.
    this.state.mood = Math.sign(this.state.mood) * Math.max(0, Math.abs(this.state.mood) - 0.01) || 0;
  }

  private gather(b: Being, rate: number, hold: number, reach: number) {
    let room = hold - sum(b.held);
    if (room <= 0 || this.actionsThisTick >= MAX_ACTIONS) return;
    let cloud: Cloud | null = null, best = Infinity;
    for (const c of this.clouds) {
      const gap = Math.hypot(b.x - c.x, b.y - c.y, b.z - c.z) - c.r - reach;
      if (gap <= 0 && gap < best && sum(c.now) > 0) { best = gap; cloud = c; }
    }
    if (!cloud) return;
    this.actionsThisTick++;
    for (let i = 0; i < rate && room > 0; i++) {
      const left = sum(cloud.now);
      if (!left) break;
      let pick = this.rng() * left, m: Matter = MATTER[0];
      for (m of MATTER) { pick -= cloud.now[m]; if (pick < 0 && cloud.now[m] > 0) break; }
      cloud.now[m]--; b.held[m]++; room--;
    }
    this.changedClouds.add(cloud.id);
    this.emit('held', { to: b.id, held: { ...b.held } });
  }

  private regrow() {
    for (const c of this.clouds) {
      let most: Matter | null = null;
      for (const m of MATTER) if (c.now[m] < c.start[m] && (!most || c.start[m] - c.now[m] > c.start[most] - c.now[most])) most = m;
      if (most) { c.now[most]++; this.changedClouds.add(c.id); }
    }
  }

  // ---- Saving -----------------------------------------------------------------

  save() {
    return {
      v: 1 as const, game: 'ascent' as const, seed: this.seed, tick: this.tick, nextId: this.nextId,
      clouds: this.clouds.map((c): [number, Holdings] => [c.id, { ...c.now }]),
      mind: structuredClone(this.state),
      pending: this.pending.map(({ id, request, due }) => ({ id, request, due })),
      beings: [...this.beings.values()].map(({ id, name, code, x, y, z, held, body, looks, progress }) => ({ id, name, code, x, y, z, held, body, looks, progress })),
    };
  }

  /** Loads any save this game ever wrote, and refuses to trust a damaged one. */
  static load(raw: unknown, rng?: () => number, mind?: Mind): Universe {
    const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
    const u = new Universe(count(s.seed, 0, 2 ** 32), rng, mind);
    u.tick = count(s.tick, 0, Number.MAX_SAFE_INTEGER);
    for (const row of list(s.clouds)) {
      const c = Array.isArray(row) ? u.clouds.find((q) => q.id === row[0]) : undefined;
      if (c) for (const m of MATTER) c.now[m] = Math.min(c.start[m], count(row[1]?.[m]));
    }
    const ms = (s.mind ?? {}) as Record<string, any>;
    u.state = {
      fed: holdings(ms.fed), total: amount(ms.total),
      asked: Object.fromEntries(DIRECTIONS.map((d) => [d, amount(ms.asked?.[d])])) as Body,
      mood: Number.isFinite(ms.mood) ? Math.max(-1, Math.min(1, ms.mood)) : 0,
      sign: isMatter(ms.sign) ? ms.sign : null, signUntil: count(ms.signUntil, 0, Number.MAX_SAFE_INTEGER),
    };
    for (const r of list(s.beings).slice(0, MAX_BEINGS)) {
      if (!r || typeof r !== 'object' || !Number.isInteger(r.id) || u.beings.has(r.id)) continue;
      const name = cleanName(r.name);
      if (!name || typeof r.code !== 'string') continue;
      const spot = clampToSpace(num(r.x), num(r.y), num(r.z));
      u.beings.set(r.id, {
        id: r.id, name, code: r.code, x: spot[0], y: spot[1], z: spot[2], yaw: 0, dir: [0, 0, 0],
        held: holdings(r.held), looks: cleanLooks(r.looks, newLooks()),
        body: Object.fromEntries(DIRECTIONS.map((d) => [d, count(r.body?.[d], 0, STEPS[d].max)])) as Body,
        progress: Object.fromEntries(DIRECTIONS.filter((d) => amount(r.progress?.[d]) > 0).map((d) => [d, amount(r.progress[d])])),
        online: false, cooldown: 0,
      });
    }
    u.nextId = Math.max(count(s.nextId, 1, Number.MAX_SAFE_INTEGER), ...[...u.beings.keys()].map((id) => id + 1));
    for (const p of list(s.pending)) {
      const b = p && u.beings.get(p.id);
      if (!b || u.pending.some((q) => q.id === b.id)) continue;
      const r = (p.request ?? {}) as Record<string, any>, give = holdings(r.give);
      const offered = Object.fromEntries(MATTER.filter((m) => give[m] > 0).map((m) => [m, give[m]])) as Partial<Holdings>;
      u.pending.push({
        id: b.id, due: count(p.due, 0, Number.MAX_SAFE_INTEGER),
        request: {
          text: typeof r.text === 'string' ? r.text.slice(0, MAX_PRAYER) : '', give: offered, value: amount(r.value),
          body: { ...b.body }, looks: { ...b.looks }, state: structuredClone(u.state), roll: Math.min(0.999, amount(r.roll)),
          menu: DIRECTIONS.filter((d) => b.body[d] < STEPS[d].max).map((d) => ({ direction: d, level: b.body[d] + 1, cost: stepCost(d, b.body[d] + 1) })),
        },
      });
    }
    return u;
  }

  // ---- Telling browsers -------------------------------------------------------

  protected emit(e: string, data: Record<string, unknown> = {}) { this.events.push({ e, ...data }); }
  protected tell(b: Being, text: string) { this.emit('tell', { to: b.id, text }); }

  positions(): APos[] {
    return [...this.beings.values()].filter((b) => b.online).map((b) => [b.id, round(b.x), round(b.y), round(b.z), round(b.yaw)]);
  }
  beingViews(): BeingView[] {
    return [...this.beings.values()].map(({ id, name, online, body, looks }) => ({ id, name, online, body: { ...body }, looks: { ...looks } }));
  }
  mindView(): MindView {
    return { stage: stageOf(this.state.total), total: Math.round(this.state.total), favour: favoured(this.state), mood: round(this.state.mood) };
  }
  private cloudRow = (c: Cloud): [number, number] => [c.id, sum(c.now)];

  welcome(b: Being): AWelcome {
    return {
      t: 'welcome', you: b.id, code: b.code, seed: this.seed, k: this.tick, p: this.positions(),
      clouds: this.clouds.map(this.cloudRow), beings: this.beingViews(), mind: this.mindView(), held: { ...b.held },
    };
  }

  /** Everything that changed since the last call. Events with `to` are for that player only. */
  delta(): ADelta {
    const d: ADelta = { t: 's', k: this.tick, p: this.positions() };
    if (this.changedClouds.size) d.c = this.clouds.filter((c) => this.changedClouds.has(c.id)).map(this.cloudRow);
    if (this.changed.beings) d.b = this.beingViews();
    if (this.changed.mind) d.mind = this.mindView();
    if (this.events.length) d.e = this.events;
    this.changedClouds.clear(); this.events = [];
    this.changed = { beings: false, mind: false };
    return d;
  }
}
