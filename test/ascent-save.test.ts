import test from 'node:test';
import assert from 'node:assert/strict';
import { Universe, TRAVEL_TICKS, PRAY_COOLDOWN } from '../src/shared/ascent/universe.ts';
import { seeded } from '../src/shared/map.ts';

const make = () => new Universe(7, seeded(99));
const run = (u: Universe, n: number) => { for (let i = 0; i < n; i++) u.step(); };
const roundTrip = (u: Universe) => Universe.load(JSON.parse(JSON.stringify(u.save())), seeded(5));
const withoutTick = <T extends { k: number }>(w: T) => ({ ...w, k: 0 });

test('a universe saves and loads with everything in it, prayers on their way included', () => {
  const u = make();
  const a = (u.join('Ada') as { player: never; ok: true }).player as ReturnType<Universe['beings']['get']> & object;
  const cloud = u.clouds[0];
  a.x = cloud.x; a.y = cloud.y; a.z = cloud.z;
  run(u, 5);
  a.x = 0; a.y = 0; a.z = 0;
  a.held.iron = 40;
  u.command(a, { t: 'pray', text: 'grow, call me Zed', give: { iron: 40 } });
  run(u, TRAVEL_TICKS + PRAY_COOLDOWN);
  a.held.iron = 2;
  u.command(a, { t: 'pray', text: 'swim', give: { iron: 2 } });
  assert.equal(u.pending.length, 1);

  const v = roundTrip(u);
  const back = v.join('Ada', a.code);
  assert.ok(back.ok);
  assert.deepEqual(withoutTick(v.welcome(back.player)), withoutTick(u.welcome(a)));
  assert.equal(v.tick, u.tick);
  assert.equal(v.mindView().stage, 2);
  run(v, TRAVEL_TICKS);
  assert.ok((back.player.progress.flagella ?? 0) > 0, 'the saved prayer still arrives');
});

test('a damaged or tampered save loads safely', () => {
  const u = make(), a = (u.join('Ada') as { ok: true; player: never }).player;
  const s = JSON.parse(JSON.stringify(u.save()));
  s.beings[0].held = { gold: 5, hydrogen: 2, helium: -3, carbon: 1.5 };
  s.beings[0].body = { wings: 3, cells: 2, flagella: 99 };
  s.beings[0].looks = { hue: 'red', shape: 'cube' };
  s.beings[0].progress = { wings: 10, cells: 'lots', hold: 4 };
  s.mind.mood = 50;
  s.mind.sign = 'gold';
  s.pending = [{ id: 999, due: 1, request: {} }, null];
  s.clouds = [[1, { hydrogen: -5, gold: 3 }], 'junk'];
  const v = Universe.load(s);
  const b = v.beings.get((a as { id: number }).id)!;
  assert.equal((b.held as Record<string, number>).gold, undefined);
  assert.deepEqual([b.held.hydrogen, b.held.helium, b.held.carbon], [2, 0, 0]);
  assert.equal((b.body as Record<string, number>).wings, undefined);
  assert.equal(b.body.cells, 2);
  assert.equal(b.body.flagella, 4, 'no more than the most a step allows');
  assert.deepEqual([b.looks.hue, b.looks.shape], [180, 'round']);
  assert.deepEqual(b.progress, { hold: 4 });
  assert.equal(v.state.mood, 1);
  assert.equal(v.state.sign, null);
  assert.equal(v.pending.length, 0);
  assert.equal(v.clouds[0].now.hydrogen, 0);
  assert.doesNotThrow(() => run(v, 20));
});

test('hostile messages change nothing and break nothing', () => {
  const u = make(), a = (u.join('Ada') as { ok: true; player: never }).player;
  (a as { held: Record<string, number> }).held.hydrogen = 5;
  const before = JSON.stringify(u.save());
  const nasty: unknown[] = [
    null, 42, 'pray', [], { t: 'pray' }, { t: 'pray', text: 'x', give: { __proto__: { hydrogen: 5 } } },
    { t: 'pray', text: 'x', give: Object.create(null) }, { t: 'x'.repeat(100000) }, { t: 'move', d: { length: 3 } },
    { t: 'move', d: [1, 0, 0] }, { t: 'say', text: 7 }, { t: 'constructor' }, { t: '__proto__' },
  ];
  for (const m of nasty) assert.doesNotThrow(() => u.command(a, m));
  assert.equal(JSON.stringify(u.save()), before);
});
