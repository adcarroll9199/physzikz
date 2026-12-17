// The Cloudflare side: hands out the web pages, and runs one live room per
// island world (/ws/…) and per Ascent universe (/wsu/…).

import { World, PROTOCOL } from '../shared/world.ts';
import type { GameEvent, Player } from '../shared/world.ts';
import { Universe, ASCENT_PROTOCOL } from '../shared/ascent/universe.ts';
import type { Being } from '../shared/ascent/universe.ts';
import { Room } from './room.ts';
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

export class UniverseRoom extends Room<Universe, Being> {
  protected readonly protocol = ASCENT_PROTOCOL;
  protected create(seed: number) { return new Universe(seed); }
  protected load(saved: any) { return Universe.load(saved); }
  protected privateTo(e: GameEvent) { return typeof e.to === 'number' ? e.to : null; }
  protected urgent(d: { e?: GameEvent[] }) { return !!d.e?.some((e) => e.e === 'granted' || e.e === 'stage'); }
}
