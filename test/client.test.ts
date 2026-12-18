import test from 'node:test';
import assert from 'node:assert/strict';
import { Connection, SILENCE_MS } from '../src/client/net.ts';
import { PROTOCOL } from '../src/shared/world.ts';
import { roomFrom, universeFrom, placeFrom } from '../src/client/room.ts';
import { ASCENT_PROTOCOL } from '../src/shared/ascent/universe.ts';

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

test('universe links are told apart from island links', () => {
  for (const text of ['https://x.dev/u/abcde12345', '/u/abcde12345', 'x.dev/u/abcde12345/', ' ABCDE12345 ']) assert.equal(universeFrom(text), 'abcde12345', text);
  for (const text of ['/w/abcde12345', 'https://x.dev/w/abcde12345', '/u/short', '']) assert.equal(universeFrom(text), null, text);
  assert.equal(roomFrom('/u/abcde12345'), null, 'the island never takes a universe link');
});

test('a universe connection uses its own address and version', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const sockets: any[] = [];
  class FakeSocket {
    readyState = 1; sent: string[] = []; url: string; onopen: any; onmessage: any; onclose: any;
    constructor(url: string) { this.url = url; sockets.push(this); }
    send(m: string) { this.sent.push(m); }
    close() { this.readyState = 3; }
  }
  Object.assign(globalThis, { WebSocket: FakeSocket, location: { protocol: 'https:', host: 'x' } });
  new Connection('abcde12345', { name: 'Ada' }, {
    welcome() {}, update() {}, refused() {}, ended() {}, outdated() {}, status() {},
  }, { path: '/wsu/', protocol: ASCENT_PROTOCOL });
  sockets[0].onopen();
  assert.equal(sockets[0].url, 'wss://x/wsu/abcde12345');
  assert.equal(JSON.parse(sockets[0].sent[0]).v, ASCENT_PROTOCOL);
});

test('the join box takes an island or a universe link and knows which it is', () => {
  assert.deepEqual(placeFrom('https://x.dev/u/abcde12345'), { kind: 'universe', id: 'abcde12345' });
  assert.deepEqual(placeFrom('join me: x.dev/u/ABCDE12345/'), { kind: 'universe', id: 'abcde12345' });
  assert.deepEqual(placeFrom('https://x.dev/w/abcde12345'), { kind: 'world', id: 'abcde12345' });
  assert.deepEqual(placeFrom('abcde12345'), { kind: 'world', id: 'abcde12345' }, 'a bare code is an island, as before');
  for (const text of ['', 'hello', '/u/short', 'https://x.dev/']) assert.equal(placeFrom(text), null, text);
});
