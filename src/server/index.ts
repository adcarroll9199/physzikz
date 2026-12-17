// The Cloudflare side: hands out the web pages, and runs one live room per world.

import { DurableObject } from 'cloudflare:workers';
import { World, PROTOCOL, TICK_MS } from '../shared/world.ts';
import type { Player } from '../shared/world.ts';

interface Env { WORLDS: DurableObjectNamespace<WorldRoom> }
interface Seat { player: Player | null; allowance: number; failures: number }

const SAVE_EVERY = 40; // ticks, so every 12 seconds

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const room = url.pathname.match(/^\/ws\/([a-z0-9]{10})$/)?.[1];
    if (!room) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    // Only pages from this same site may open a connection.
    const origin = request.headers.get('Origin');
    if (origin && new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });
    return env.WORLDS.get(env.WORLDS.idFromName(room)).fetch(request);
  },
};

export class WorldRoom extends DurableObject<Env> {
  private world: World | null = null;
  private seats = new Map<WebSocket, Seat>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<string>('world');
      if (saved) this.world = World.load(JSON.parse(saved));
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
    if (seat.player) { this.world!.command(seat.player, m); return; }
    if (m.t !== 'join') return;

    if (m.v !== PROTOCOL) {
      this.send(ws, { t: 'refused', outdated: true, error: 'The game has been updated. Refresh this page to carry on.' });
      return;
    }
    this.world ??= new World(crypto.getRandomValues(new Uint32Array(1))[0]);
    const result = this.world.join(String(m.name ?? ''), typeof m.code === 'string' ? m.code : undefined);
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
    this.send(ws, this.world.welcome(result.player));
    this.save();
    this.timer ??= setInterval(() => this.tick(), TICK_MS);
  }

  private tick() {
    const world = this.world!;
    try { world.step(); } catch (err) { console.error('step failed', err); }
    const delta = world.delta();
    const tells = delta.e?.filter((e) => e.e === 'tell') ?? [];
    if (tells.length) delta.e = delta.e!.filter((e) => e.e !== 'tell');
    const shared = JSON.stringify(delta);
    for (const [ws, seat] of this.seats) {
      seat.allowance = Math.min(30, seat.allowance + 4);
      if (!seat.player) continue;
      const mine = tells.filter((e) => e.to === seat.player!.id);
      try { ws.send(mine.length ? JSON.stringify({ ...delta, e: [...(delta.e ?? []), ...mine] }) : shared); }
      catch { this.drop(ws); }
    }
    if (world.tick % SAVE_EVERY === 0 || delta.e?.some((e) => e.e === 'law')) this.save();
  }

  private save() { void this.ctx.storage.put('world', JSON.stringify(this.world!.save())); }
  private send(ws: WebSocket, m: unknown) { try { ws.send(JSON.stringify(m)); } catch { this.drop(ws); } }
  private kick(ws: WebSocket, code: number, reason: string) {
    this.drop(ws);
    try { ws.close(code, reason); } catch { /* already closed */ }
  }
  private drop(ws: WebSocket) {
    const seat = this.seats.get(ws);
    if (!seat) return;
    this.seats.delete(ws);
    if (seat.player) this.world!.leave(seat.player);
    // With nobody here the world pauses, and Cloudflare can put it to sleep.
    if (![...this.seats.values()].some((s) => s.player) && this.timer) {
      clearInterval(this.timer); this.timer = null;
      this.save();
    }
  }
}
