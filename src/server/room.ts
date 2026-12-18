// One live room per world or universe: holds the connections, runs the game's
// clock, sends each player what changed and saves now and then. The island and
// The Ascent share this; each says only how its own game is made and saved.

import { DurableObject } from 'cloudflare:workers';
import { TICK_MS } from '../shared/world.ts';
import type { GameEvent } from '../shared/world.ts';

export interface Env {
  WORLDS: DurableObjectNamespace; UNIVERSES: DurableObjectNamespace;
  /** Secret (`npx wrangler secret put ANTHROPIC_API_KEY`). Without it the Mind stays scripted. */
  ANTHROPIC_API_KEY?: string;
  /** How many prayers a day each universe may send to Claude. Optional; see AI_PRAYERS_PER_DAY in src/server/index.ts. */
  AI_PRAYERS_PER_DAY?: string;
}

/** What a room needs from a game. */
export interface Game<P> {
  tick: number;
  join(name: string, code?: string): { ok: true; player: P } | { ok: false; error: string };
  leave(p: P): void;
  command(p: P, m: unknown): void;
  step(): void;
  welcome(p: P): object;
  delta(): { e?: GameEvent[] };
  save(): object;
}
interface Seat<P> { player: P | null; allowance: number; failures: number }

const SAVE_EVERY = 40; // ticks, so every 12 seconds

export abstract class Room<G extends Game<P>, P extends { id: number }> extends DurableObject<Env> {
  private game: G | null = null;
  private seats = new Map<WebSocket, Seat<P>>();
  private timer: ReturnType<typeof setInterval> | null = null;

  /** Browsers must send this version to join. */
  protected abstract readonly protocol: number;
  protected abstract create(seed: number): G;
  protected abstract load(saved: any): G;
  /** Which player an event is meant for alone, or null if everyone may see it. */
  protected abstract privateTo(e: GameEvent): number | null;
  /** Whether this delta holds something worth saving straight away. */
  protected abstract urgent(d: { e?: GameEvent[] }): boolean;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<string>('world');
      if (saved) this.game = this.load(JSON.parse(saved));
    });
  }

  async fetch(): Promise<Response> {
    if (this.seats.size >= 12) return new Response('Too many connections', { status: 503 });
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    this.seats.set(server, { player: null, allowance: 30, failures: 0 });
    server.addEventListener('message', (e) => this.receive(server, e.data));
    server.addEventListener('close', () => this.drop(server));
    server.addEventListener('error', () => this.drop(server));
    // Nobody may hold a connection open without joining.
    setTimeout(() => { if (this.seats.get(server)?.player === null) this.kick(server, 4002, 'Joining took too long.'); }, 20_000);
    return new Response(null, { status: 101, webSocket: client });
  }

  private receive(ws: WebSocket, data: unknown) {
    const seat = this.seats.get(ws);
    if (!seat || typeof data !== 'string' || data.length > 1000) return;
    if (--seat.allowance < 0) return;
    let m: Record<string, unknown>;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (seat.player) { this.game!.command(seat.player, m); return; }
    if (m.t !== 'join') return;

    if (m.v !== this.protocol) {
      this.send(ws, { t: 'refused', outdated: true, error: 'The game has been updated. Refresh this page to carry on.' });
      return;
    }
    this.game ??= this.create(crypto.getRandomValues(new Uint32Array(1))[0]);
    const result = this.game.join(String(m.name ?? ''), typeof m.code === 'string' ? m.code : undefined);
    if (!result.ok) {
      this.send(ws, { t: 'refused', error: result.error });
      if (++seat.failures >= 8) this.kick(ws, 4003, 'Too many tries.');
      return;
    }
    // Opening the game in a second tab moves the character there.
    for (const [other, s] of this.seats) {
      if (s.player === result.player) { s.player = null; this.kick(other, 4001, 'Opened in another tab.'); }
    }
    seat.player = result.player;
    this.send(ws, this.game.welcome(result.player));
    this.save();
    this.timer ??= setInterval(() => this.tick(), TICK_MS);
  }

  private tick() {
    const game = this.game!;
    try { game.step(); } catch (err) { console.error('step failed', err); }
    const delta = game.delta();
    const mine = new Map<number, GameEvent[]>();
    if (delta.e?.some((e) => this.privateTo(e) !== null)) {
      const shared: GameEvent[] = [];
      for (const e of delta.e) {
        const to = this.privateTo(e);
        if (to === null) shared.push(e);
        else mine.set(to, [...(mine.get(to) ?? []), e]);
      }
      if (shared.length) delta.e = shared; else delete delta.e;
    }
    const everyone = JSON.stringify(delta);
    for (const [ws, seat] of this.seats) {
      seat.allowance = Math.min(30, seat.allowance + 4);
      if (!seat.player) continue;
      const own = mine.get(seat.player.id);
      try { ws.send(own ? JSON.stringify({ ...delta, e: [...(delta.e ?? []), ...own] }) : everyone); }
      catch { this.drop(ws); }
    }
    if (game.tick % SAVE_EVERY === 0 || this.urgent(delta)) this.save();
  }

  private save() { void this.ctx.storage.put('world', JSON.stringify(this.game!.save())); }
  private send(ws: WebSocket, m: unknown) { try { ws.send(JSON.stringify(m)); } catch { this.drop(ws); } }
  private kick(ws: WebSocket, code: number, reason: string) {
    this.drop(ws);
    try { ws.close(code, reason); } catch { /* already closed */ }
  }
  private drop(ws: WebSocket) {
    const seat = this.seats.get(ws);
    if (!seat) return;
    this.seats.delete(ws);
    if (seat.player) this.game!.leave(seat.player);
    // With nobody here the game pauses, and Cloudflare can put it to sleep.
    if (![...this.seats.values()].some((s) => s.player) && this.timer) {
      clearInterval(this.timer); this.timer = null;
      this.save();
    }
  }
}
