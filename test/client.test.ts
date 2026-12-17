import test from 'node:test';
import assert from 'node:assert/strict';
import { Connection, SILENCE_MS } from '../src/client/net.ts';
import { PROTOCOL } from '../src/shared/world.ts';
import { roomFrom } from '../src/client/room.ts';

test('a pasted link, path or code finds the same world', () => {
  for (const text of ['abc123defg', ' ABC123DEFG ', '/w/abc123defg', 'https://x.workers.dev/w/abc123defg', 'x.workers.dev/w/abc123defg/', 'join me: https://x.workers.dev/w/abc123defg?a=1']) {
    assert.equal(roomFrom(text), 'abc123defg', text);
  }
  for (const text of ['', 'hello', 'https://x.workers.dev/', '/w/short', 'abc123defgh']) assert.equal(roomFrom(text), null, text);
});

test('a connection that goes quiet is replaced, with the same character', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const sockets: any[] = [];
  class FakeSocket {
    readyState = 1; sent: string[] = []; onopen: any; onmessage: any; onclose: any;
    constructor() { sockets.push(this); }
    send(m: string) { this.sent.push(m); }
    close() { this.readyState = 3; }
  }
  Object.assign(globalThis, { WebSocket: FakeSocket, location: { protocol: 'https:', host: 'x' } });
  const status: (string | null)[] = [];
  new Connection('abc123defg', { name: 'Ada' }, {
    welcome() {}, update() {}, refused() {}, ended() {}, outdated() {}, status: (s) => status.push(s),
  });
  const say = (i: number, m: unknown) => sockets[i].onmessage({ data: JSON.stringify(m) });
  sockets[0].onopen();
  say(0, { t: 'welcome', code: 'SECRET22' });
  for (let i = 0; i < 20; i++) { t.mock.timers.tick(1000); say(0, { t: 's' }); }
  assert.equal(sockets.length, 1, 'a healthy connection is left alone');

  t.mock.timers.tick(SILENCE_MS + 3000);
  assert.equal(sockets.length, 2, 'a silent one is replaced');
  assert.match(status.at(-1)!, /Reconnecting/);
  sockets[1].onopen();
  assert.deepEqual(JSON.parse(sockets[1].sent[0]), { t: 'join', v: PROTOCOL, name: 'Ada', code: 'SECRET22' });
  say(1, { t: 'welcome', code: 'SECRET22' });
  assert.equal(status.at(-1), null);
});
