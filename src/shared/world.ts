// The whole game, with no network or drawing code. The server owns one World
// per group of friends and calls step() every tick.

import { SLOTS, ORES, RULE_IDS, initialLaws, instability, canAfford, legal, surcharge, weigh } from './laws.ts';
import type { Cost, LawState, Ore, Value } from './laws.ts';
import { MAX_RULES, against, parse, quote } from './lawscript.ts';
import type { Act, Person, Rule, Who } from './lawscript.ts';
import { swears, wordsIn } from './swears.ts';
import { generateMap, inside, at, SIZE, T, WALL_HEIGHT } from './map.ts';
import type { GameMap, NodeKind } from './map.ts';

/** Raise this when browsers and the server must change together. */
export const PROTOCOL = 5;
export const TICK_MS = 300;
export const MAX_ONLINE = 4;
export const MAX_NODES = 400;
export const DAY = 480; // ticks in a full day at normal time
const MAX_ACTIONS = 40, MAX_CHAIN = 6, MAX_QUEUE = 200, TERMINAL_RANGE = 3;
const REGROW: Record<NodeKind, number> = { tree: 90, copper: 120, iron: 180, crystal: 450, voidstone: 650 };
/** How much harder each kind is than plain rock. */
const TOUGH: Record<NodeKind, number> = { tree: 1, copper: 1, iron: 1.67, crystal: 4, voidstone: 7 };
const RARER: Partial<Record<NodeKind, NodeKind>> = { copper: 'iron', iron: 'crystal', crystal: 'voidstone', voidstone: 'copper' };
/** What each word players can write does here. */
const ACTION: Record<Act['verb'], string> = {
  grow: 'grow_tree', launch: 'launch_player', send: 'send_home', gather: 'gather', swap: 'swap_players', explode: 'explode',
  burn: 'burn_player', freeze: 'freeze_player', rewind: 'rewind_rocks', rain: 'rain_ore', duplicate: 'duplicate_rock', transmute: 'transmute_rock', spawn: 'spawn_glitch',
};
const DEFAULT_AMOUNT: Record<string, number> = { rain_ore: 2 };
const MAX_CREATURES = 12;
/** Three seconds alight, five frozen, and six of mercy after dying so nobody is stuck in a loop. */
const FIRE_TICKS = 10, ICE_TICKS = 17, SAFE_TICKS = 20;
/** About a second and a half to go under. */
const SINK_TICKS = 5;
const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

export interface GameNode {
  id: number; kind: NodeKind; x: number; y: number;
  alive: boolean; hp: number; wait: number; temp: boolean;
}
export interface Creature { id: number; x: number; y: number; life: number }
type Goal = { t: 'walk'; x: number; y: number } | { t: 'mine'; id: number } | { t: 'catch'; id: number };
export interface Player {
  id: number; name: string; code: string; x: number; y: number; mined: number; online: boolean;
  goal: Goal | null; path: [number, number][]; budget: number; cooldown: number; steps: number;
  deaths: number;
  /** Ticks left: on fire, frozen, and safe from fire after dying. */
  fire: number; ice: number; safe: number;
  /** Ticks left before someone who walked into deep water drowns. */
  sink: number;
}
/** What a player is doing, added together, in the fourth number of a position. */
export const BUSY = 1, BURNING = 2, FROZEN = 4, SINKING = 8;
export type Position = [id: number, x: number, y: number, state: number];
interface Context { x: number; y: number; player: Player; kind?: NodeKind; other?: Player; words?: Set<string> }
export type GameEvent = { e: string; [k: string]: unknown };
export type JoinResult = { ok: true; player: Player } | { ok: false; error: string };
export type NodeRow = [id: number, kind: NodeKind, x: number, y: number, alive: 0 | 1];

export interface Delta {
  t: 's'; k: number; c: number; p: Position[]; m: [number, number, number][];
  n?: NodeRow[]; r?: number[]; b?: Record<Ore, number>; l?: LawView; e?: GameEvent[]; who?: Roster;
}
export interface LawView { laws: LawState; active: LawState; undo: string[]; chaos: number; written: WrittenView[] }
export interface Written { text: string; rule: Rule; chaos: number; cost: Cost; /** Who wrote it; 0 if nobody remembers. */ author: number }
/** `against` lists the players a rule names. Only its author can lift such a rule for free. */
export interface WrittenView { text: string; author: number; against: number[]; cost: Cost }
export type Roster = { id: number; name: string; online: boolean; mined: number; deaths: number }[];
export interface Welcome {
  t: 'welcome'; you: number; code: string; seed: number; c: number; nodes: NodeRow[];
  bank: Record<Ore, number>; law: LawView; who: Roster;
  p: Position[]; m: [number, number, number][];
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const emptyBank = () => Object.fromEntries(ORES.map((o) => [o, 0])) as Record<Ore, number>;

export class World {
  map: GameMap;
  rng: () => number;
  tick = 0;
  clock = DAY * 0.1;
  bank = emptyBank();
  laws: LawState = initialLaws();
  history: Record<string, Value[]> = {};
  /** Rules the players typed themselves. */
  written: Written[] = [];
  flicker: { slot: string; to: Value; until: number } | null = null;
  players = new Map<number, Player>();
  nodes = new Map<number, GameNode>();
  creatures = new Map<number, Creature>();
  instability = 0;
  actionsThisTick = 0;
  private nextId = 1;
  private nodeAt = new Map<number, GameNode>();
  private queue: { action: string; ctx: Context; depth: number; at: number; n: number; who: Who; to?: number }[] = [];
  private touching = new Set<string>();
  private events: GameEvent[] = [];
  private changedNodes = new Set<number>();
  private removedNodes: number[] = [];
  private changed = { bank: false, laws: false, roster: false };

  constructor(seed: number, rng: () => number = Math.random) {
    this.map = generateMap(seed);
    this.rng = rng;
    for (const n of this.map.nodes) this.addNode(n.kind, n.x, n.y, false);
  }

  // ---- Laws ---------------------------------------------------------------

  law<V extends Value = Value>(slot: string): V { return (this.flicker?.slot === slot ? this.flicker.to : this.laws[slot]) as V; }
  get weightless() { return this.law('gravity') === 0; }
  get night() {
    const suns = this.law<number>('suns');
    return suns === 0 || (suns < 3 && this.clock >= DAY / 2);
  }

  get climb() {
    const g = this.law<number>('gravity');
    return g >= 1 ? 1 : g < 0.1 ? 12 : Math.floor(1 / g + 1e-9);
  }
  get reach() { return Math.max(1, Math.floor(this.law<number>('size'))); }

  lawsChanged() {
    this.instability = instability(this.laws, this.written.reduce((s, r) => s + r.chaos, 0));
    this.changed.laws = true;
    for (const p of this.players.values()) {
      // Washed up, not drowned: it wasn't their doing. Someone already going under stays under.
      if (!p.sink && !this.standable(p.x, p.y)) { this.sendHome(p); this.emit('splash', { id: p.id }); }
    }
  }

  // ---- Ground -------------------------------------------------------------

  height(x: number, y: number) {
    const i = at(x, y);
    return this.map.type[i] === T.wall && this.law('stone') ? WALL_HEIGHT : this.map.height[i];
  }
  /** Ground someone could stand on, ignoring rocks and trees. */
  standable(x: number, y: number) {
    if (!inside(x, y)) return false;
    const [tx, ty] = this.map.terminal;
    if (x === tx && y === ty) return false;
    const t = this.map.type[at(x, y)];
    return t !== T.hut && (t !== T.water || this.law('water') === 'ice' || this.weightless);
  }
  /** Water that drowns anyone who walks in: liquid, with gravity on. */
  deadly(x: number, y: number) {
    return inside(x, y) && this.map.type[at(x, y)] === T.water && this.law('water') !== 'ice' && !this.weightless;
  }
  private blocked(x: number, y: number) {
    const n = this.nodeAt.get(at(x, y));
    if (!n || !n.alive || this.law<number>('size') < 1) return false;
    return !(n.kind === 'tree' && this.law('trees') === 'sideways');
  }
  /** With `wade`, deep water counts as ground: only for someone who chose to walk into it. */
  private canStep(x: number, y: number, nx: number, ny: number, wade = false) {
    const ok = (ax: number, ay: number) =>
      (this.standable(ax, ay) || (wade && this.deadly(ax, ay))) && !this.blocked(ax, ay) && this.height(ax, ay) - this.height(x, y) <= this.climb;
    if (!ok(nx, ny)) return false;
    return x === nx || y === ny || (ok(nx, y) && ok(x, ny));
  }
  /** A free tile for something new to appear on: next to (x, y), or the nearest within `far`. */
  private freeTile(x: number, y: number, far = 1): [number, number] | null {
    for (let ring = 1; ring <= far; ring++) {
      const spot = this.freeOnRing(x, y, ring);
      if (spot) return spot;
    }
    return null;
  }
  private freeOnRing(x: number, y: number, ring: number): [number, number] | null {
    const around: [number, number][] = [];
    for (let dy = -ring; dy <= ring; dy++) for (let dx = -ring; dx <= ring; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) === ring) around.push([dx, dy]);
    }
    const start = Math.floor(this.rng() * around.length);
    for (let i = 0; i < around.length; i++) {
      const [dx, dy] = around[(i + start) % around.length], nx = x + dx, ny = y + dy;
      if (!this.standable(nx, ny) || this.nodeAt.has(at(nx, ny))) continue;
      const t = this.map.type[at(nx, ny)];
      if (t === T.plaza || t === T.water || t === T.wall) continue;
      if (this.map.type[at(x, y)] !== T.water && Math.abs(this.height(nx, ny) - this.height(x, y)) > 1) continue;
      if ([...this.players.values()].some((p) => p.x === nx && p.y === ny)) continue;
      return [nx, ny];
    }
    return null;
  }

  /** Breadth-first search. Goes as near as possible when the goal is out of reach. */
  private findPath(p: Player, done: (x: number, y: number) => boolean, toward?: { x: number; y: number }, wade = false) {
    const from = new Int32Array(SIZE * SIZE).fill(-1);
    const start = at(p.x, p.y), list = [start];
    from[start] = start;
    let end = -1, best = start, bestD = Infinity;
    for (let i = 0; i < list.length; i++) {
      const here = list[i], x = here % SIZE, y = (here - x) / SIZE;
      if (done(x, y)) { end = here; break; }
      if (toward) {
        const d = Math.hypot(x - toward.x, y - toward.y);
        if (d < bestD) { bestD = d; best = here; }
      }
      for (const [dx, dy] of AROUND) {
        const nx = x + dx, ny = y + dy;
        if (!inside(nx, ny) || from[at(nx, ny)] !== -1 || !this.canStep(x, y, nx, ny, wade)) continue;
        from[at(nx, ny)] = here; list.push(at(nx, ny));
      }
    }
    const found = end !== -1;
    const path: [number, number][] = [];
    for (let i = found ? end : best; i !== start; i = from[i]) path.unshift([i % SIZE, Math.floor(i / SIZE)]);
    return { found, path };
  }
  private inReach(x: number, y: number, n: { x: number; y: number }) {
    return Math.max(Math.abs(x - n.x), Math.abs(y - n.y)) <= this.reach
      && Math.abs(this.height(x, y) - this.height(n.x, n.y)) <= Math.max(2, this.climb);
  }
  canReachNode(p: Player, n: GameNode) { return this.findPath(p, (x, y) => this.inReach(x, y, n)).found; }

  // ---- Players ------------------------------------------------------------

  join(rawName: string, code?: string): JoinResult {
    const name = String(rawName ?? '').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
    if (!name) return { ok: false, error: 'Type a name first.' };
    let p = [...this.players.values()].find((q) => q.name.toLowerCase() === name.toLowerCase());
    if (p && p.code !== String(code ?? '').trim().toUpperCase()) {
      return { ok: false, error: `${p.name} already lives here. If that's you, enter your private code.` };
    }
    const others = [...this.players.values()].filter((q) => q.online && q !== p).length;
    if (others >= MAX_ONLINE) return { ok: false, error: 'This world already has four players online.' };
    if (!p) {
      if (this.players.size >= 24) return { ok: false, error: 'This world has no room for new characters.' };
      const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const bytes = crypto.getRandomValues(new Uint8Array(8));
      p = {
        id: this.nextId++, name, code: [...bytes].map((b) => letters[b % 32]).join(''), x: 0, y: 0, mined: 0,
        online: false, goal: null, path: [], budget: 0, cooldown: 0, steps: 0,
        deaths: 0, fire: 0, ice: 0, safe: 0, sink: 0,
      };
      this.players.set(p.id, p);
      this.sendHome(p);
    }
    // New characters start offline, so they're announced like anyone returning.
    if (!p.online || others === 0) this.emit('joined', { id: p.id });
    p.online = true;
    this.changed.roster = true;
    return { ok: true, player: p };
  }
  leave(p: Player) {
    p.online = false; p.goal = null; p.path = [];
    this.changed.roster = true;
    this.emit('left', { id: p.id });
  }
  get online() { return [...this.players.values()].filter((p) => p.online); }

  private sendHome(p: Player) {
    const [hx, hy] = this.map.home, taken = this.online;
    const spot = [[0, 0], [1, 0], [-1, 0], [0, 1], [1, 1], [-1, 1]]
      .find(([dx, dy]) => !taken.some((q) => q !== p && q.x === hx + dx && q.y === hy + dy)) ?? [0, 0];
    p.x = hx + spot[0]; p.y = hy + spot[1];
    p.goal = null; p.path = [];
  }

  /** Handles one message from a player. Anything malformed is ignored. */
  command(p: Player, raw: unknown) {
    if (!raw || typeof raw !== 'object') return;
    const m = raw as Record<string, unknown>;
    const id = Number.isInteger(m.id) ? (m.id as number) : -1;
    switch (m.t) {
      case 'walk':
        if (Number.isInteger(m.x) && Number.isInteger(m.y) && inside(m.x as number, m.y as number)) {
          this.setGoal(p, { t: 'walk', x: m.x as number, y: m.y as number });
        }
        break;
      case 'use': if (this.nodes.get(id)?.alive) this.setGoal(p, { t: 'mine', id }); break;
      case 'catch': if (this.creatures.has(id)) this.setGoal(p, { t: 'catch', id }); break;
      case 'home':
        if (p.ice) { this.tell(p, "You're frozen solid. Give it a moment."); break; }
        if (p.sink) { this.tell(p, "Too late. You're going under."); break; }
        this.sendHome(p); this.emit('home', { id: p.id }); break;
      case 'say': {
        if (typeof m.text !== 'string') break;
        const text = m.text.replace(/[\p{C}]/gu, ' ').trim().slice(0, 120);
        if (!text) break;
        this.emit('say', { id: p.id, text });
        const ctx: Context = { x: p.x, y: p.y, player: p, words: wordsIn(text) };
        this.fire('player.speaks', ctx, 0);
        this.fire('player.says', ctx, 0);
        if (swears(text)) this.fire('player.swears', ctx, 0);
        break;
      }
      case 'rewrite': this.rewrite(p, m.slot, m.to); break;
      case 'rollback': this.rollback(p, m.slot); break;
      case 'write': this.write(p, m.text); break;
      case 'erase': this.erase(p, m.text); break;
    }
  }

  private rewrite(p: Player, key: unknown, to: unknown) {
    const slot = typeof key === 'string' ? SLOTS.get(key) : undefined;
    if (!slot || !legal(slot, to) || this.laws[slot.key] === to) return;
    if (!this.pay(p, weigh(slot, to).cost)) return;
    (this.history[slot.key] ??= []).push(this.laws[slot.key]);
    this.history[slot.key].splice(0, this.history[slot.key].length - 10);
    this.applyLaw(p, slot.key, to, false);
  }
  /** Takes the price from the bank, if this player may change laws right now. */
  private pay(p: Player, base: Cost): boolean {
    const [tx, ty] = this.map.terminal;
    if (dist(p, { x: tx, y: ty }) > TERMINAL_RANGE) { this.tell(p, 'Stand next to the Terminal to change a law.'); return false; }
    return this.charge(p, base);
  }
  private charge(p: Player, base: Cost): boolean {
    const cost = surcharge(base, this.instability);
    if (!canAfford(this.bank, cost)) { this.tell(p, 'The bank is short of ore for that.'); return false; }
    for (const o of ORES) this.bank[o] -= cost[o] ?? 0;
    this.changed.bank = true;
    return true;
  }
  private write(p: Player, text: unknown) {
    if (typeof text !== 'string') return;
    const law = parse(text, this.online.map(({ id, name }) => ({ id, name })));
    if (!law.ok) return this.tell(p, law.error);
    if (law.kind === 'set') {
      if (this.laws[law.slot.key] === law.value) return this.tell(p, 'It already is.');
      return this.rewrite(p, law.slot.key, law.value);
    }
    if (this.written.some((r) => r.text === law.text)) return this.tell(p, 'That rule is already in force.');
    if (this.written.length >= MAX_RULES) return this.tell(p, `A world holds ${MAX_RULES} written rules. Erase one first.`);
    const { cost, chaos } = quote(law);
    if (!this.pay(p, cost)) return;
    this.written.push({ text: law.text, rule: law.rule, chaos, cost, author: p.id });
    this.emit('wrote', { id: p.id, text: law.text, against: against(law.rule) });
    this.lawsChanged();
  }
  /** Erases by the rule's own text, so two people erasing at once can't hit the wrong one. */
  private erase(p: Player, text: unknown) {
    const i = this.written.findIndex((r) => r.text === text);
    if (i < 0) return;
    const { rule, author, cost } = this.written[i];
    // A rule that names someone has to be bought off, except by whoever wrote it. That works
    // from anywhere: the rule itself might be what keeps them away from the Terminal.
    const paid = against(rule).length > 0 && author !== p.id;
    if (paid && !this.charge(p, cost)) return;
    this.written.splice(i, 1);
    this.emit('erased', { id: p.id, text, paid });
    this.lawsChanged();
  }
  private rollback(p: Player, key: unknown) {
    const slot = typeof key === 'string' ? SLOTS.get(key) : undefined;
    if (!slot || this.laws[slot.key] === slot.initial && !this.history[slot.key]?.length) return;
    this.applyLaw(p, slot.key, this.history[slot.key]?.pop() ?? slot.initial, true);
  }
  private applyLaw(p: Player, slot: string, to: Value, undo: boolean) {
    this.laws[slot] = to;
    if (this.flicker?.slot === slot) this.flicker = null;
    this.emit('law', { id: p.id, slot, to, undo });
    this.lawsChanged();
  }

  private setGoal(p: Player, goal: Goal) {
    p.goal = goal;
    const { found } = this.repath(p);
    if (!found) this.tell(p, goal.t === 'walk' ? "You can't get there. Not with these laws." : "You can't reach that. Not with these laws.");
  }
  private repath(p: Player) {
    const g = p.goal!;
    let r: { found: boolean; path: [number, number][] };
    // Only a walk that ends in deep water may go into it, so no path to dry land ever crosses the sea.
    if (g.t === 'walk') r = this.findPath(p, (x, y) => x === g.x && y === g.y, g, this.deadly(g.x, g.y));
    else {
      const target = g.t === 'mine' ? this.nodes.get(g.id) : this.creatures.get(g.id);
      if (!target) { p.goal = null; p.path = []; return { found: true, path: [] }; }
      r = this.findPath(p, (x, y) => this.inReach(x, y, target), target);
      if (!r.found) p.goal = { t: 'walk', x: target.x, y: target.y };
    }
    p.path = r.path;
    return r;
  }

  // ---- Time ---------------------------------------------------------------

  step() {
    this.tick++;
    this.actionsThisTick = 0;
    this.advanceClock();
    const due = this.queue.filter((q) => q.at <= this.tick);
    this.queue = this.queue.filter((q) => q.at > this.tick);
    for (const q of due) this.act(q.action, q.ctx, q.depth, q.n, q.who, q.to);
    this.fireTimers();
    for (const p of this.online) {
      this.suffer(p);
      if (p.ice || p.sink) continue;
      this.movePlayer(p); this.work(p);
    }
    this.checkTouches();
    this.regrow();
    this.glitch();
  }

  private advanceClock() {
    const before = this.clock;
    this.clock = (this.clock + this.law<number>('time')) % DAY;
    if (before < DAY / 2 && this.clock >= DAY / 2 && this.law<number>('suns') > 0) {
      for (const p of this.online) this.fire('sun.sets', { x: p.x, y: p.y, player: p }, 0);
    }
    if (this.clock < before && this.law<number>('suns') > 0) {
      for (const p of this.online) this.fire('sun.rises', { x: p.x, y: p.y, player: p }, 0);
    }
  }

  private suffer(p: Player) {
    if (p.safe) p.safe--;
    // A moment of mercy after thawing too, or a fast rule could freeze someone for good.
    if (p.ice && --p.ice === 0) p.safe = SAFE_TICKS;
    if (p.fire && --p.fire === 0) this.die(p, 'fire');
    // A law that freezes the sea or switches gravity off in time is a rescue.
    if (!p.sink && this.deadly(p.x, p.y)) { this.sendHome(p); this.emit('splash', { id: p.id }); }
    else if (p.sink && !this.deadly(p.x, p.y)) p.sink = 0;
    else if (p.sink && --p.sink === 0) this.die(p, 'water');
  }
  /** Back to the village with nothing to your name. The shared bank is left alone. */
  private die(p: Player, cause: 'fire' | 'water') {
    this.emit('died', { id: p.id, x: p.x, y: p.y, lost: p.mined, cause });
    p.deaths++; p.mined = 0; p.ice = 0; p.fire = 0; p.sink = 0; p.safe = SAFE_TICKS;
    this.changed.roster = true;
    this.sendHome(p);
  }

  private movePlayer(p: Player) {
    if (!p.path.length) { p.budget = 0; return; }
    p.budget = Math.min(6, p.budget + this.law<number>('speed') * (1 - Math.max(0, this.law<number>('gravity') - 1) * 0.25));
    while (p.budget >= 1 && p.path.length) {
      const [nx, ny] = p.path[0];
      const wade = p.goal?.t === 'walk' && this.deadly(p.goal.x, p.goal.y);
      if (dist(p, { x: nx, y: ny }) !== 1 || !this.canStep(p.x, p.y, nx, ny, wade)) {
        if (p.goal) this.repath(p); else p.path = [];
        return;
      }
      p.path.shift(); p.x = nx; p.y = ny; p.budget--;
      if (this.deadly(nx, ny)) {
        p.sink = SINK_TICKS; p.fire = 0; p.goal = null; p.path = [];
        this.emit('sinking', { id: p.id, x: nx, y: ny });
        return;
      }
      if (++p.steps % 5 === 0) {
        this.fire('player.steps', { x: nx, y: ny, player: p }, 0);
      }
    }
  }

  private work(p: Player) {
    if (p.cooldown > 0) p.cooldown--;
    if (p.goal?.t === 'walk' && !p.path.length) p.goal = null;
    if (!p.goal || p.goal.t === 'walk') return;
    const g = p.goal;
    const target = g.t === 'mine' ? this.nodes.get(g.id) : this.creatures.get(g.id);
    if (!target || (g.t === 'mine' && !(target as GameNode).alive)) {
      p.goal = null; p.path = [];
      return;
    }
    if (!this.inReach(p.x, p.y, target)) {
      // Creatures wander, so keep following them.
      if (!p.path.length || (g.t === 'catch' && this.tick % 3 === 0)) this.repath(p);
      return;
    }
    p.path = [];
    if (p.cooldown > 0) return;
    p.cooldown = 2;
    if (g.t === 'catch') {
      this.creatures.delete(g.id);
      this.gain(p, 'glitch', 1, target.x, target.y);
      this.emit('caught', { id: p.id, x: target.x, y: target.y });
      this.fire('glitch.caught', { x: target.x, y: target.y, player: p }, 0);
      p.goal = null;
      return;
    }
    const n = target as GameNode;
    n.hp -= this.hitPower() / (this.law<number>('hardness') * TOUGH[n.kind]);
    this.emit('hit', { id: p.id, node: n.id });
    if (n.hp <= 0.001) {
      // One click, one rock. Choosing the next is up to the player.
      p.goal = null;
      this.breakNode(n, p, 0);
    }
  }
  private hitPower() {
    return Math.max(1, Math.floor(this.law<number>('size'))) * Math.max(1, this.law<number>('gravity'));
  }

  private gain(p: Player, ore: Ore, amount: number, x: number, y: number) {
    this.bank[ore] = Math.min(9999, this.bank[ore] + amount);
    p.mined += amount;
    this.changed.bank = true; this.changed.roster = true;
    this.emit('gain', { id: p.id, ore, amount, x, y });
  }
  private breakNode(n: GameNode, p: Player, depth: number) {
    const tree = n.kind === 'tree';
    const amount = this.law<number>('yield') * Math.max(1, Math.round(1 + (this.law<number>('hardness') - 3) * 0.6))
      * (tree && this.law('trees') === 'sideways' ? 2 : 1);
    this.gain(p, tree ? 'wood' : n.kind as Ore, amount, n.x, n.y);
    this.deplete(n);
    this.fire(tree ? 'tree.cut' : 'rock.mined', { x: n.x, y: n.y, player: p, kind: n.kind }, depth);
  }

  // ---- Rocks and trees ----------------------------------------------------

  private addNode(kind: NodeKind, x: number, y: number, temp: boolean) {
    if (this.nodes.size >= MAX_NODES || this.nodeAt.has(at(x, y))) return null;
    const n: GameNode = { id: this.nextId++, kind, x, y, alive: true, hp: 1, wait: 0, temp };
    this.nodes.set(n.id, n); this.nodeAt.set(at(x, y), n); this.changedNodes.add(n.id);
    return n;
  }
  private deplete(n: GameNode) {
    if (n.temp) {
      this.nodes.delete(n.id); this.nodeAt.delete(at(n.x, n.y));
      this.changedNodes.delete(n.id); this.removedNodes.push(n.id);
      n.alive = false;
      return;
    }
    n.alive = false; n.hp = 1; n.wait = REGROW[n.kind];
    this.changedNodes.add(n.id);
  }
  private revive(n: GameNode) {
    if (this.online.some((p) => p.x === n.x && p.y === n.y)) return;
    n.alive = true; n.hp = 1; n.wait = 0;
    this.changedNodes.add(n.id);
  }
  private regrow() {
    const time = this.law<number>('time'), suns = this.law<number>('suns');
    for (const n of this.nodes.values()) {
      if (n.alive) continue;
      const pace = n.kind === 'tree' ? Math.max(0.25, suns) : n.kind === 'crystal' && suns === 0 ? 4 : 1;
      n.wait -= time * pace;
      if (n.wait <= 0) this.revive(n);
    }
    if (this.law('trees') === 'everywhere' && this.tick % Math.max(4, Math.round(24 / time)) === 0) {
      const trees = [...this.nodes.values()].filter((n) => n.kind === 'tree' && n.alive);
      if (trees.length && trees.length < 160) {
        const t = trees[Math.floor(this.rng() * trees.length)], spot = this.freeTile(t.x, t.y);
        if (spot) this.addNode('tree', ...spot, true);
      }
    }
  }

  // ---- Rules --------------------------------------------------------------

  private fire(trigger: string, ctx: Context, depth: number) {
    if (depth >= MAX_CHAIN) return;
    for (const r of RULE_IDS) {
      if (this.law(`${r}.when`) !== trigger) continue;
      const action = this.law<string>(`${r}.do`);
      if (action !== 'nothing') this.enqueue(action, ctx, depth);
    }
    for (const { rule } of this.written) {
      let cause = ctx;
      if (rule.by && rule.by.id !== ctx.player.id) {
        // Touching takes two, and either of them may be the one named.
        if (ctx.other?.id !== rule.by.id) continue;
        cause = { ...ctx, x: ctx.other.x, y: ctx.other.y, player: ctx.other, other: ctx.player };
      }
      if ((rule.when === trigger && (!rule.word || ctx.words?.has(rule.word))) || (trigger === 'rock.mined' && rule.when === `${ctx.kind}.mined`)) this.runRule(rule, cause, depth);
    }
  }
  private enqueue(action: string, ctx: Context, depth: number, n = DEFAULT_AMOUNT[action] ?? 1, who: Who = 'player', to?: number) {
    if (this.queue.length < MAX_QUEUE) this.queue.push({ action, ctx, depth, at: this.tick + 1, n, who, to });
  }
  private runRule(rule: Rule, ctx: Context, depth: number) {
    if (rule.time && (rule.time === 'night') !== this.night) return;
    if (rule.chance < 100 && this.rng() * 100 >= rule.chance) return;
    for (const a of rule.acts) this.enqueue(ACTION[a.verb], ctx, depth, a.n, a.who, a.to?.id);
  }
  /** `every 30 seconds` rules happen next to one player, picked at random. */
  private fireTimers() {
    const all = this.online;
    if (!all.length) return;
    for (const { rule } of this.written) {
      if (!rule.every || this.tick % Math.round(rule.every * 1000 / TICK_MS)) continue;
      const p = all[Math.floor(this.rng() * all.length)];
      this.runRule(rule, { x: p.x, y: p.y, player: p }, 0);
    }
  }
  private launch(p: Player) {
    for (let i = 0; i < 40; i++) {
      const nx = p.x + Math.round((this.rng() - 0.5) * 18), ny = p.y + Math.round((this.rng() - 0.5) * 18);
      if (!this.standable(nx, ny) || this.blocked(nx, ny) || dist({ x: nx, y: ny }, p) < 3) continue;
      this.teleport(p, nx, ny);
      return;
    }
  }
  private teleport(p: Player, x: number, y: number) {
    p.x = x; p.y = y; p.goal = null; p.path = [];
    this.emit('launch', { id: p.id });
  }

  act(action: string, ctx: Context, depth: number, n = DEFAULT_AMOUNT[action] ?? 1, who: Who = 'player', to?: number) {
    if (this.actionsThisTick >= MAX_ACTIONS) return;
    this.actionsThisTick++;
    const { x, y, player } = ctx;
    const near = (r: number) => [...this.nodes.values()].filter((k) => dist(k, { x, y }) <= r);
    const people = who === 'player' ? [player] : this.online.filter((q) => (who === 'named' ? q.id === to : who === 'everyone' || q !== player));
    switch (action) {
      case 'grow_tree': case 'duplicate_rock': {
        const kind = action === 'grow_tree' ? 'tree' : ctx.kind && ctx.kind !== 'tree' ? ctx.kind : 'copper';
        for (let i = 0; i < n; i++) {
          const spot = this.freeTile(x, y, 7);
          if (spot) this.addNode(kind, ...spot, true);
        }
        break;
      }
      case 'explode':
        for (const k of near(n)) if (k.alive) this.breakNode(k, player, depth + 1);
        break;
      case 'rewind_rocks':
        for (const k of near(4)) if (!k.alive) this.revive(k);
        break;
      case 'rain_ore':
        for (let i = 0; i < n; i++) {
          const r = this.rng();
          this.gain(player, r < 0.08 ? 'crystal' : r < 0.45 ? 'iron' : 'copper', 1, x, y);
        }
        break;
      case 'transmute_rock': {
        const rocks = near(3).filter((k) => k.kind !== 'tree')
          .sort((a, b) => dist(a, { x, y }) - dist(b, { x, y }));
        if (rocks[0]) { rocks[0].kind = RARER[rocks[0].kind]!; this.changedNodes.add(rocks[0].id); }
        break;
      }
      case 'launch_player':
        for (const q of people) this.launch(q);
        break;
      case 'send_home':
        for (const q of people) { this.sendHome(q); this.emit('launch', { id: q.id }); }
        break;
      case 'burn_player':
        for (const q of people) {
          if (q.fire || q.safe || q.sink) continue;
          q.fire = FIRE_TICKS; q.ice = 0;
          this.emit('fire', { id: q.id });
        }
        break;
      case 'freeze_player':
        for (const q of people) {
          if (q.ice || q.fire || q.safe || q.sink) continue;
          q.ice = ICE_TICKS;
          this.emit('frozen', { id: q.id });
        }
        break;
      case 'gather':
        for (const q of this.online) {
          if (dist(q, { x, y }) <= 1) continue;
          const spot = [[0, 0], ...AROUND].map(([dx, dy]) => [x + dx, y + dy] as const)
            .find(([sx, sy]) => this.standable(sx, sy) && !this.blocked(sx, sy) && !this.online.some((o) => o.x === sx && o.y === sy));
          if (spot) this.teleport(q, ...spot);
        }
        break;
      case 'spawn_glitch':
        for (let i = 0; i < n && this.creatures.size < MAX_CREATURES; i++) {
          const spot = this.freeTile(x, y, 7);
          if (spot) this.addCreature(...spot);
        }
        break;
      case 'swap_players': {
        const others = this.online.filter((q) => q !== player);
        const o = ctx.other?.online ? ctx.other : others[Math.floor(this.rng() * others.length)];
        if (!o) break;
        [player.x, player.y, o.x, o.y] = [o.x, o.y, player.x, player.y];
        for (const q of [player, o]) { q.goal = null; q.path = []; this.emit('launch', { id: q.id }); }
        break;
      }
    }
    this.emit('rule', { action, x, y });
  }

  private checkTouches() {
    const now = new Set<string>(), all = this.online;
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j], key = `${a.id}:${b.id}`;
      if (dist(a, b) > 1) continue;
      now.add(key);
      if (!this.touching.has(key)) this.fire('player.touches', { x: a.x, y: a.y, player: a, other: b }, 0);
    }
    this.touching = now;
  }

  // ---- Instability --------------------------------------------------------

  private glitch() {
    const chaos = this.instability / 100;
    if (this.rng() < (this.weightless ? 0.6 : chaos * 0.15)) this.driftSomething();
    if (chaos >= 0.12 && this.creatures.size < Math.ceil(chaos * 5) && this.rng() < 0.01 + chaos * 0.02) {
      const all = [...this.nodes.values()].filter((n) => n.kind === 'copper' || n.kind === 'iron' || n.kind === 'tree');
      const n = all[Math.floor(this.rng() * all.length)], spot = n && this.freeTile(n.x, n.y);
      if (spot) this.addCreature(...spot);
    }
    for (const c of this.creatures.values()) {
      if (--c.life <= 0 || !this.standable(c.x, c.y)) { this.creatures.delete(c.id); continue; }
      if (this.tick % 3) continue;
      const [dx, dy] = AROUND[Math.floor(this.rng() * 8)];
      if (this.canStep(c.x, c.y, c.x + dx, c.y + dy)) { c.x += dx; c.y += dy; }
      const food = this.nodeAt.get(at(c.x + dx, c.y + dy));
      if (food?.alive && food.kind !== 'tree' && this.rng() < 0.15) {
        this.emit('eaten', { x: food.x, y: food.y });
        this.deplete(food);
      }
    }
    if (this.flicker && (this.tick >= this.flicker.until || chaos < 0.6)) { this.flicker = null; this.changed.laws = true; }
    if (!this.flicker && chaos >= 0.6 && this.rng() < 0.004) {
      const slot = ['gravity', 'time', 'speed', 'size', 'suns'][Math.floor(this.rng() * 5)];
      const options = SLOTS.get(slot)!.options, to = options[Math.floor(this.rng() * options.length)].value;
      // Never switch zero gravity on by surprise: people would be dropped in the sea when it ended.
      if (to !== this.laws[slot] && !(slot === 'gravity' && (to === 0 || this.weightless))) {
        this.flicker = { slot, to, until: this.tick + 25 };
        this.changed.laws = true;
        this.emit('flicker', { slot, to });
      }
    }
  }
  private addCreature(x: number, y: number) {
    const id = this.nextId++;
    this.creatures.set(id, { id, x, y, life: 300 });
  }
  private driftSomething() {
    const all = [...this.nodes.values()].filter((n) => n.alive);
    const n = all[Math.floor(this.rng() * all.length)], spot = n && this.freeTile(n.x, n.y);
    if (!spot) return;
    this.nodeAt.delete(at(n.x, n.y));
    [n.x, n.y] = spot;
    this.nodeAt.set(at(n.x, n.y), n);
    this.changedNodes.add(n.id);
  }

  // ---- Talking to browsers ------------------------------------------------

  private emit(e: string, data: Record<string, unknown> = {}) {
    if (this.events.length < 300) this.events.push({ e, ...data });
  }
  private tell(p: Player, text: string) { this.emit('tell', { to: p.id, text }); }
  private row = (n: GameNode): NodeRow => [n.id, n.kind, n.x, n.y, n.alive ? 1 : 0];
  private positions = () => this.online.map((p): Position =>
    [p.id, p.x, p.y, (p.goal?.t === 'mine' && !p.path.length && !p.ice ? BUSY : 0) + (p.fire ? BURNING : 0) + (p.ice ? FROZEN : 0) + (p.sink ? SINKING : 0)]);
  private creatureRows = () => [...this.creatures.values()].map((c): [number, number, number] => [c.id, c.x, c.y]);
  private roster = (): Roster => [...this.players.values()].map(({ id, name, online, mined, deaths }) => ({ id, name, online, mined, deaths }));
  private lawView = (): LawView => ({
    laws: this.laws,
    active: this.flicker ? { ...this.laws, [this.flicker.slot]: this.flicker.to } : this.laws,
    undo: [...SLOTS.values()].filter((s) => this.laws[s.key] !== s.initial || this.history[s.key]?.length).map((s) => s.key),
    chaos: this.instability,
    written: this.written.map((r) => ({ text: r.text, author: r.author, against: against(r.rule), cost: r.cost })),
  });

  welcome(p: Player): Welcome {
    return {
      t: 'welcome', you: p.id, code: p.code, seed: this.map.seed, c: this.clock, nodes: [...this.nodes.values()].map(this.row),
      bank: this.bank, law: this.lawView(), who: this.roster(), p: this.positions(), m: this.creatureRows(),
    };
  }
  /** Everything that changed since the last call. */
  delta(): Delta {
    const d: Delta = { t: 's', k: this.tick, c: this.clock, p: this.positions(), m: this.creatureRows() };
    if (this.changedNodes.size) d.n = [...this.changedNodes].map((id) => this.row(this.nodes.get(id)!));
    if (this.removedNodes.length) d.r = this.removedNodes;
    if (this.changed.bank) d.b = { ...this.bank };
    if (this.changed.laws) d.l = this.lawView();
    if (this.changed.roster) d.who = this.roster();
    if (this.events.length) d.e = this.events;
    this.changedNodes.clear(); this.removedNodes = []; this.events = [];
    this.changed = { bank: false, laws: false, roster: false };
    return d;
  }

  // ---- Saving -------------------------------------------------------------

  save() {
    return {
      v: 2, seed: this.map.seed, tick: this.tick, clock: this.clock, nextId: this.nextId,
      bank: this.bank, laws: this.laws, history: this.history, written: this.written.map(({ text, rule, author }) => ({ text, author, named: [rule.by, ...rule.acts.map((a) => a.to)].filter((p): p is Person => !!p) })),
      nodes: [...this.nodes.values()],
      players: [...this.players.values()].map(({ id, name, code, x, y, mined, deaths }) => ({ id, name, code, x, y, mined, deaths })),
    };
  }
  static load(s: ReturnType<World['save']>, rng?: () => number): World {
    const w = new World(s.seed, rng);
    w.tick = s.tick; w.clock = s.clock; w.nextId = s.nextId;
    for (const o of ORES) w.bank[o] = s.bank?.[o] ?? 0;
    // Laws may have been added or removed since this world was saved.
    for (const [key, slot] of SLOTS) {
      // The first version stored which option was picked instead of its value.
      const read = (v: unknown) => (s.v === 1 ? slot.options[v as number]?.value : v);
      const now = read(s.laws?.[key]);
      if (legal(slot, now)) w.laws[key] = now;
      const past = s.history?.[key]?.map(read).filter((v): v is Value => legal(slot, v));
      if (past?.length) w.history[key] = past;
    }
    for (const r of (s.written ?? []).slice(0, MAX_RULES)) {
      // Rules used to be saved as plain text.
      const { text, author, named } = typeof r === 'string' ? { text: r as string, author: 0, named: [] } : r;
      const law = parse(text, named.filter((p, i) => named.findIndex((q) => q.id === p.id) === i));
      if (law.ok && law.kind === 'rule') w.written.push({ text: law.text, rule: law.rule, author, ...quote(law) });
    }
    w.nodes.clear(); w.nodeAt.clear(); w.changedNodes.clear();
    for (const n of s.nodes) { w.nodes.set(n.id, { ...n }); w.nodeAt.set(at(n.x, n.y), w.nodes.get(n.id)!); }
    for (const p of s.players) {
      w.players.set(p.id, { ...p, deaths: p.deaths ?? 0, online: false, goal: null, path: [], budget: 0, cooldown: 0, steps: 0, fire: 0, ice: 0, safe: 0, sink: 0 });
    }
    w.lawsChanged();
    return w;
  }
}
