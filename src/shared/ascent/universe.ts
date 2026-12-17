// The Ascent's whole game, with no network or drawing code: beings drift
// through a universe of gas clouds, gather matter, and pray to the Mind. The
// server owns one Universe per group of friends and calls step() every tick.

import { generateSpace, spawnPoint, clampToSpace } from './space.ts';
import type { Cloud } from './space.ts';
import { MATTER, emptyHoldings } from './matter.ts';
import type { Holdings, Matter } from './matter.ts';
import { newBody, newLooks, stats } from './body.ts';
import type { Body, Looks, Progress } from './body.ts';
import { ScriptedMind, newMindState, stageOf, favoured } from './mind.ts';
import type { Mind, MindState } from './mind.ts';
import type { GameEvent } from '../world.ts';

/** Raise this when browsers and the server must change together. */
export const ASCENT_PROTOCOL = 1;
export const MAX_ONLINE = 4;
const MAX_BEINGS = 24, MAX_ACTIONS = 40, REGROW_EVERY = 10;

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
const sum = (h: Holdings) => MATTER.reduce((s, m) => s + h[m], 0);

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
        held: emptyHoldings(), body: newBody(), looks: newLooks(), progress: {}, online: true, cooldown: 0,
      };
      this.beings.set(id, b);
    }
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
