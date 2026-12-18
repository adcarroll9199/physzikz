import test from 'node:test';
import assert from 'node:assert/strict';
import { Universe, moveStep } from '../src/shared/ascent/universe.ts';
import type { Being } from '../src/shared/ascent/universe.ts';
import { spawnPoint, RADIUS } from '../src/shared/ascent/space.ts';
import { emptyHoldings } from '../src/shared/ascent/matter.ts';
import { seeded } from '../src/shared/map.ts';

const make = (seed = 7) => new Universe(seed, seeded(99));
const join = (u: Universe, name: string, code?: string) => {
  const r = u.join(name, code);
  if (!r.ok) throw new Error(r.error);
  return r.player;
};
const run = (u: Universe, n: number) => { for (let i = 0; i < n; i++) u.step(); };
const total = (h: Record<string, number>) => Object.values(h).reduce((a, b) => a + b, 0);
const placeAt = (b: Being, p: { x: number; y: number; z: number }) => { b.x = p.x; b.y = p.y; b.z = p.z; };

test('joining: names, private codes and room for four', () => {
  const u = make(), a = join(u, 'Ada');
  assert.deepEqual([a.x, a.y, a.z], spawnPoint(7, a.id));
  assert.deepEqual(a.held, emptyHoldings());
  const again = u.join('ada');
  assert.equal(again.ok, false);
  assert.equal(u.join('Ada', a.code).ok, true);
  join(u, 'Bo'); join(u, 'Cy'); join(u, 'Di');
  const fifth = u.join('Ed');
  assert.equal(fifth.ok, false);
  assert.match((fifth as { error: string }).error, /four/);
  assert.equal(u.join('   ').ok, false);
});

test('beings fly where they point, as fast as their body allows', () => {
  const u = make(), a = join(u, 'Ada'), x0 = a.x;
  u.command(a, { t: 'move', d: [1, 0, 0], yaw: 0.5 });
  u.step();
  assert.ok(Math.abs(a.x - x0 - 1.5) < 1e-9);
  assert.equal(a.yaw, 0.5);
  u.command(a, { t: 'move', d: [100, 0, 0], yaw: 0 });
  u.step();
  assert.ok(Math.abs(a.x - x0 - 3) < 1e-9, 'long arrows are shortened');
  u.command(a, { t: 'move', d: [0, 0, 0], yaw: 0 });
  u.step();
  assert.ok(Math.abs(a.x - x0 - 3) < 1e-9, 'stops');
});

test('a chosen slower speed flies slower, and no choice goes past the body\'s top speed', () => {
  const u = make(), a = join(u, 'Ada'), x0 = a.x;
  u.command(a, { t: 'move', d: [0.3, 0, 0], yaw: 0 });
  u.step();
  assert.ok(Math.abs(a.x - x0 - 0.45) < 1e-9, 'three tenths of top speed');
  u.command(a, { t: 'move', d: [2, 0, 0], yaw: 0 });
  u.step();
  assert.ok(Math.abs(a.x - x0 - 0.45 - 1.5) < 1e-9, 'capped at top speed');
});

test('nonsense moves are ignored', () => {
  const u = make(), a = join(u, 'Ada');
  u.command(a, { t: 'move', d: [1, 0, 0], yaw: 0 });
  for (const d of [[NaN, 0, 0], 'x', [1, 2], [1, 2, 3, 4], { length: 3 }, [Infinity, 0, 0], null]) u.command(a, { t: 'move', d, yaw: 0 });
  u.command(a, { t: 'move', d: [0, 1, 0], yaw: 'up' });
  assert.deepEqual(a.dir, [1, 0, 0]);
});

test('nobody flies out of the universe', () => {
  const u = make(), a = join(u, 'Ada');
  u.command(a, { t: 'move', d: [1, 0, 0], yaw: 0 });
  run(u, 200);
  assert.ok(Math.hypot(a.x, a.y, a.z) <= RADIUS + 1e-9);
  assert.deepEqual(moveStep([119, 0, 0], [1, 0, 0], 5), [120, 0, 0]);
});

test('drifting through a cloud gathers its matter until full', () => {
  const u = make(), a = join(u, 'Ada');
  const cloud = u.clouds.find((c) => c.kind === 'nebula')!;
  const before = total(cloud.now);
  placeAt(a, cloud);
  u.delta();
  u.step();
  assert.equal(total(a.held), 1);
  assert.equal(total(cloud.now), before - 1);
  assert.ok(a.held.hydrogen + a.held.helium === 1, 'only what the cloud holds');
  const d = u.delta();
  assert.deepEqual(d.c, [[cloud.id, before - 1]]);
  const held = d.e?.find((e) => e.e === 'held');
  assert.equal(held?.to, a.id);
  run(u, 40);
  assert.equal(total(a.held), 20, 'a new being holds twenty');
});

test('drained clouds slowly fill back up', () => {
  const u = make(), a = join(u, 'Ada');
  const cloud = u.clouds.find((c) => c.kind === 'nebula')!;
  const start = total(cloud.start);
  placeAt(a, cloud);
  run(u, 10);
  placeAt(a, { x: 0, y: 0, z: 0 });
  const low = total(cloud.now);
  assert.ok(low < start);
  run(u, 20);
  assert.ok(total(cloud.now) > low);
  run(u, 2000);
  assert.deepEqual(cloud.now, cloud.start, 'never more than it started with');
});

test('deltas send what changed, and positions always', () => {
  const u = make();
  const first = u.delta();
  assert.ok(Array.isArray(first.p));
  join(u, 'Ada');
  const d = u.delta();
  assert.equal(d.b?.length, 1);
  assert.equal(d.c, undefined);
  assert.equal(d.p.length, 1);
  assert.equal(d.p[0].length, 5);
  assert.equal(u.delta().b, undefined);
});

test('welcome tells a newcomer everything', () => {
  const u = make(), a = join(u, 'Ada');
  const w = u.welcome(a);
  assert.equal(w.t, 'welcome');
  assert.equal(w.you, a.id);
  assert.equal(w.clouds.length, 60);
  assert.equal(w.mind.stage, 1);
  assert.deepEqual(w.held, emptyHoldings());
});

test('chat works like on the island', () => {
  const u = make(), a = join(u, 'Ada');
  u.delta();
  u.command(a, { t: 'say', text: '  hello\u0007 there  ' + 'x'.repeat(200) });
  const say = u.delta().e!.find((e) => e.e === 'say')!;
  assert.equal(say.id, a.id);
  assert.equal((say.text as string).length, 120);
  assert.ok((say.text as string).startsWith('hello  there'));
});

test('leaving stops a being where it is', () => {
  const u = make(), a = join(u, 'Ada');
  u.command(a, { t: 'move', d: [1, 0, 0], yaw: 0 });
  u.leave(a);
  const x = a.x;
  run(u, 5);
  assert.equal(a.x, x);
  assert.equal(a.online, false);
});

test('everyone hears when someone arrives, new or returning, and when they leave', () => {
  const u = make();
  const arrivals = () => (u.delta().e ?? []).filter((e) => e.e === 'joined').map((e) => e.id);
  const a = u.join('Ada'); assert.ok(a.ok);
  assert.deepEqual(arrivals(), [a.player.id], 'the first arrival');
  const b = u.join('Bo'); assert.ok(b.ok);
  assert.deepEqual(arrivals(), [b.player.id], 'a brand-new being while someone is here');
  u.leave(b.player);
  u.delta();
  assert.ok(u.join('Bo', b.player.code).ok);
  assert.deepEqual(arrivals(), [b.player.id], 'coming back');
  assert.ok(u.join('Bo', b.player.code).ok);
  assert.deepEqual(arrivals(), [], 'opening a second tab is not a new arrival');
});
