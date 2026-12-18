// The Cloudflare side: hands out the web pages, and runs one live room per
// island world (/ws/…) and per Ascent universe (/wsu/…).

import { World, PROTOCOL } from '../shared/world.ts';
import type { GameEvent, Player } from '../shared/world.ts';
import { Universe, ASCENT_PROTOCOL } from '../shared/ascent/universe.ts';
import type { Being } from '../shared/ascent/universe.ts';
import { Room } from './room.ts';
import { ClaudeMind, askClaude } from './claude-mind.ts';
import type { Env } from './room.ts';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const [, kind, room] = url.pathname.match(/^\/(ws|wsu)\/([a-z0-9]{10})$/) ?? [];
    if (!room) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    // Only pages from this same site may open a connection.
    const origin = request.headers.get('Origin');
    if (origin && new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });
    const rooms = kind === 'ws' ? env.WORLDS : env.UNIVERSES;
    return rooms.get(rooms.idFromName(room)).fetch(request);
  },
};

export class WorldRoom extends Room<World, Player> {
  protected readonly protocol = PROTOCOL;
  protected create(seed: number) { return new World(seed); }
  protected load(saved: any) { return World.load(saved); }
  protected privateTo(e: GameEvent) { return e.e === 'tell' ? (e.to as number) : null; }
  protected urgent(d: { e?: GameEvent[] }) { return !!d.e?.some((e) => e.e === 'law'); }
}

/** Prayers a day each universe may send to Claude, unless AI_PRAYERS_PER_DAY says otherwise. After that the Mind is scripted until tomorrow (UTC). */
const AI_PRAYERS_PER_DAY = 200;

export class UniverseRoom extends Room<Universe, Being> {
  protected readonly protocol = ASCENT_PROTOCOL;
  private ai = { day: '', used: 0 };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => { this.ai = (await ctx.storage.get<{ day: string; used: number }>('ai')) ?? this.ai; });
  }

  protected create(seed: number) { return new Universe(seed, Math.random, this.mind()); }
  protected load(saved: any) { return Universe.load(saved, undefined, this.mind()); }

  /** Claude when there's a key, the ScriptedMind otherwise. */
  private mind() {
    const key = this.env.ANTHROPIC_API_KEY;
    return new ClaudeMind(key ? askClaude(key) : null, () => this.allowAi());
  }

  /** Counts a prayer sent to Claude, or says no once today's allowance is used up. */
  private allowAi(): boolean {
    const day = new Date().toISOString().slice(0, 10), limit = Number(this.env.AI_PRAYERS_PER_DAY) || AI_PRAYERS_PER_DAY;
    if (this.ai.day !== day) this.ai = { day, used: 0 };
    if (this.ai.used >= limit) return false;
    this.ai.used++;
    this.ctx.storage.put('ai', this.ai);
    return true;
  }

  protected privateTo(e: GameEvent) { return typeof e.to === 'number' ? e.to : null; }
  protected urgent(d: { e?: GameEvent[] }) { return !!d.e?.some((e) => e.e === 'granted' || e.e === 'stage'); }
}
