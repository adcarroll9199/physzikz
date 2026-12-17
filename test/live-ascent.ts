// Four real connections to a universe on a running `npm run dev`. Run: npm run test:live:ascent
import assert from 'node:assert/strict';
import { ASCENT_PROTOCOL } from '../src/shared/ascent/universe.ts';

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
    this.ws = new WebSocket(`${web.replace('http', 'ws')}://${host}/wsu/${room}`);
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
  async join(name: string, code?: string, v = ASCENT_PROTOCOL) {
    while (this.ws.readyState === 0) await new Promise((r) => setTimeout(r, 20));
    this.send({ t: 'join', v, name, code });
    return this.until(`join ${name}`, (m) => m.t === 'welcome' || m.t === 'refused');
  }
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fourBeings() {
  const room = newRoom(), team = Array.from({ length: 4 }, () => new Client(room)), hello: any[] = [];
  for (const [i, c] of team.entries()) hello.push(await c.join(['Ada', 'Bo', 'Cy', 'Di'][i]));
  assert.ok(hello.every((h) => h.t === 'welcome' && h.seed === hello[0].seed && h.clouds.length === 60), 'all four share one universe');
  assert.equal((await new Client(room).join('Ed')).t, 'refused', 'a fifth is refused');
  const me = hello[0].you, start = hello[0].p.find((p: any) => p[0] === me);
  team[0].send({ t: 'move', d: [1, 0, 0], yaw: 0 });
  await team[1].until('sees Ada move', (m) => m.t === 's' && m.p.some((p: any) => p[0] === me && Math.abs(p[1] - start[1]) > 1), 2000);
  team[2].send('not json'); team[2].send('null');
  team[2].send({ t: 'pray', text: 'make me a god', give: { gold: 999 } });
  await team[2].until('told no', (m) => m.e?.some((e: any) => e.e === 'tell'));
  assert.ok(!team[1].log.some((m) => m.e?.some((e: any) => e.e === 'tell')), 'refusals are private');
  assert.ok(!team[1].log.some((m) => m.e?.some((e: any) => e.e === 'held')), 'holdings are private');
  console.log('ok  four share one universe, a fifth is refused, moves reach everyone, refusals stay private');
}

async function outdated() {
  const c = new Client(newRoom()), r = await c.join('Ada', undefined, 999);
  assert.ok(r.t === 'refused' && r.outdated);
  console.log('ok  an outdated page is told to refresh');
}

async function comingBack() {
  const room = newRoom(), first = new Client(room), hello = await first.join('Ada');
  first.send({ t: 'say', text: 'still here?' });
  await pause(300);
  first.ws.close();
  await pause(800);
  const later = await new Client(room).join('Ada', hello.code);
  assert.ok(later.t === 'welcome' && later.you === hello.you && later.seed === hello.seed);
  console.log('ok  the universe is still there after everyone leaves');
}

const results = await Promise.allSettled([fourBeings(), outdated(), comingBack()]);
for (const r of results) if (r.status === 'rejected') console.error('FAILED', r.reason);
process.exit(results.some((r) => r.status === 'rejected') ? 1 : 0);
