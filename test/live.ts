// Four real connections against a running `npm run dev`. Run: npm run test:live
import assert from 'node:assert/strict';
import { PROTOCOL } from '../src/shared/world.ts';

const host = process.argv[2] ?? 'localhost:8787';
const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
const newRoom = () => Array.from({ length: 10 }, () => letters[Math.floor(Math.random() * 36)]).join('');
const web = /localhost|127/.test(host) ? 'http' : 'https';

await fetch(`${web}://${host}/`, { signal: AbortSignal.timeout(5000) }).catch(() => {
  console.error(`Nothing is answering at ${host}. Start it with: npm run dev`);
  process.exit(1);
});

class Client {
  ws: WebSocket; log: any[] = []; closed = 0;
  constructor(room: string) {
    this.ws = new WebSocket(`${web.replace('http', 'ws')}://${host}/ws/${room}`);
    this.ws.onmessage = (e) => this.log.push(JSON.parse(String(e.data)));
    this.ws.onclose = (e) => { this.closed = e.code; };
  }
  send(m: unknown) { this.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); }
  async until(what: string, ok: (m: any) => unknown, ms = 12000) {
    for (const end = Date.now() + ms; Date.now() < end;) {
      const hit = this.log.find(ok);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`Timed out: ${what}`);
  }
  async join(name: string, code?: string) {
    while (this.ws.readyState === 0) await new Promise((r) => setTimeout(r, 20));
    this.send({ t: 'join', v: PROTOCOL, name, code });
    return this.until(`join ${name}`, (m) => m.t === 'welcome' || m.t === 'refused');
  }
}
const event = (kind: string) => (m: any) => m.e?.some((e: any) => e.e === kind);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Each check has its own world, so they can all run at the same time.
async function fourPlayers() {
  const room = newRoom(), team = Array.from({ length: 4 }, () => new Client(room)), hello: any[] = [];
  for (const [i, c] of team.entries()) hello.push(await c.join(['Ada', 'Bo', 'Cy', 'Di'][i]));
  assert.ok(hello.every((h) => h.t === 'welcome' && h.seed === hello[0].seed), 'all four share one world');
  const fifth = new Client(room);
  assert.equal((await fifth.join('Ed')).t, 'refused');
  team[1].send({ t: 'say', text: 'hello' });
  await Promise.all(team.map((c) => c.until('chat', event('say'))));
  team[2].send('not json'); team[2].send('null'); team[2].send('{"t":"rewrite","slot":"__proto__","to":0}');
  const copper = hello[0].nodes.filter((n: any) => n[1] === 'copper');
  team.forEach((c, i) => c.send({ t: 'use', id: copper[i][0] }));
  await team[3].until('ore', (m) => m.b?.copper >= 1);
  console.log('ok  four share one world, a fifth is refused, chat and ore reach everyone');
}

async function newTab() {
  const room = newRoom(), first = new Client(room), hello = await first.join('Ada');
  const stranger = new Client(room);
  assert.equal((await stranger.join('Ada')).t, 'refused', 'the name needs its code');
  const second = new Client(room), moved = await second.join('Ada', hello.code);
  assert.equal(moved.you, hello.you);
  await pause(400);
  assert.equal(first.closed, 4001);
  console.log('ok  the same character moves to the new tab');
}

async function comingBack() {
  const room = newRoom(), first = new Client(room), hello = await first.join('Ada');
  first.send({ t: 'use', id: hello.nodes.find((n: any) => n[1] === 'tree')[0] });
  const wood = (await first.until('wood', (m) => m.b?.wood >= 1)).b.wood;
  first.ws.close();
  await pause(800);
  const later = await new Client(room).join('Ada', hello.code);
  assert.ok(later.t === 'welcome' && later.you === hello.you && later.bank.wood >= wood);
  console.log('ok  the world is still there after everyone leaves');
}

const results = await Promise.allSettled([fourPlayers(), newTab(), comingBack()]);
for (const r of results) if (r.status === 'rejected') console.error('FAILED', r.reason);
process.exit(results.some((r) => r.status === 'rejected') ? 1 : 0);
