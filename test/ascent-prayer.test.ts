import test from 'node:test';
import assert from 'node:assert/strict';
import { Universe, TRAVEL_TICKS, PRAY_COOLDOWN } from '../src/shared/ascent/universe.ts';
import type { Being } from '../src/shared/ascent/universe.ts';
import type { Mind } from '../src/shared/ascent/mind.ts';
import { ENERGY, emptyHoldings } from '../src/shared/ascent/matter.ts';
import type { Matter } from '../src/shared/ascent/matter.ts';
import { newBody } from '../src/shared/ascent/body.ts';
import { seeded } from '../src/shared/map.ts';

const make = (mind?: Mind, rng: () => number = seeded(99)) => new Universe(7, rng, mind);
const join = (u: Universe, name: string) => {
  const r = u.join(name);
  if (!r.ok) throw new Error(r.error);
  return r.player;
};
const run = (u: Universe, n: number) => { for (let i = 0; i < n; i++) u.step(); };
const at = (b: Being, x: number, y = 0, z = 0) => { b.x = x; b.y = y; b.z = z; };
const pray = (u: Universe, b: Being, text: string, give: unknown) => u.command(b, { t: 'pray', text, give });
const events = (u: Universe, e: string) => (u.delta().e ?? []).filter((x) => x.e === e);
const settle = () => new Promise((r) => setImmediate(r));

test('an offering is taken at once, reaches the Mind, and adds up to a step', () => {
  const u = make(), a = join(u, 'Ada');
  at(a, 0); a.held.hydrogen = 10;
  pray(u, a, 'make me multicellular', { hydrogen: 10 });
  assert.equal(a.held.hydrogen, 0);
  assert.equal(events(u, 'prayed')[0]?.value, 10);
  run(u, TRAVEL_TICKS - 1);
  assert.equal(a.progress.cells, undefined, 'still on its way');
  run(u, 1);
  assert.equal(a.progress.cells, 10);
  for (let i = 0; i < 2; i++) {
    run(u, PRAY_COOLDOWN);
    a.held.hydrogen = 10;
    pray(u, a, 'make me multicellular', { hydrogen: 10 });
    run(u, TRAVEL_TICKS);
  }
  assert.equal(a.body.cells, 1);
  assert.equal(a.progress.cells, undefined);
});

test('a grant is announced to everyone, without words', () => {
  const u = make(), a = join(u, 'Ada');
  at(a, 0); a.held.iron = 12;
  pray(u, a, 'more cells', { iron: 12 });
  run(u, TRAVEL_TICKS);
  const granted = events(u, 'granted');
  assert.deepEqual(granted.map((g) => [g.id, g.direction, g.level]), [[a.id, 'cells', 1], [a.id, 'cells', 2]]);
});

test('offerings are worth the same from anywhere, since the Mind has no place in space', () => {
  const u = make(), a = join(u, 'Ada');
  at(a, 0, 0, 110); a.held.hydrogen = 10;
  pray(u, a, 'make me multicellular', { hydrogen: 10 });
  run(u, TRAVEL_TICKS);
  assert.equal(a.progress.cells, 10);
});

test('bad offerings are refused and nothing is taken', () => {
  const u = make(), a = join(u, 'Ada');
  at(a, 0); a.held.hydrogen = 10;
  const bad: [string, unknown][] = [
    ['x', { hydrogen: 11 }], ['x', { hydrogen: -1 }], ['x', { hydrogen: 1.5 }], ['x', { gold: 1 }], ['x', {}],
    ['x', 'all'], ['x', null], ['x', [10]], ['x'.repeat(201), { hydrogen: 1 }], ['x', { hydrogen: '5' }],
    ['x', JSON.parse('{"__proto__": {"hydrogen": 5}}')], ['x', { hydrogen: NaN }],
  ];
  for (const [text, give] of bad) {
    u.delta();
    pray(u, a, text, give);
    assert.equal(a.held.hydrogen, 10, JSON.stringify(give));
    const told = events(u, 'tell');
    assert.equal(told.length, 1, `told about ${JSON.stringify(give)}`);
    assert.equal(told[0].to, a.id);
  }
  u.command(a, { t: 'pray', give: { hydrogen: 1 } });
  assert.equal(a.held.hydrogen, 10, 'text must be a string');
  run(u, TRAVEL_TICKS);
  assert.deepEqual(a.progress, {});
});

test('one offering at a time', () => {
  const u = make(), a = join(u, 'Ada');
  at(a, 0); a.held.hydrogen = 10;
  pray(u, a, 'grow', { hydrogen: 5 });
  u.delta();
  pray(u, a, 'grow', { hydrogen: 5 });
  assert.equal(a.held.hydrogen, 5);
  assert.equal(events(u, 'tell').length, 1);
  run(u, TRAVEL_TICKS);
  pray(u, a, 'grow', { hydrogen: 5 });
  assert.equal(a.held.hydrogen, 5, 'cooling down after an answer');
});

test('leaving does not lose a prayer on its way', () => {
  const u = make(), a = join(u, 'Ada');
  at(a, 0); a.held.hydrogen = 10;
  pray(u, a, 'grow', { hydrogen: 10 });
  u.leave(a);
  run(u, TRAVEL_TICKS);
  assert.equal(a.progress.cells, 10);
});

test('a Mind that takes its time is waited for', async () => {
  const slow: Mind = { decide: () => Promise.resolve({ direction: 'flagella' }) };
  const u = make(slow), a = join(u, 'Ada');
  at(a, 0); a.held.hydrogen = 10;
  pray(u, a, 'grow', { hydrogen: 10 });
  run(u, TRAVEL_TICKS);
  await settle();
  run(u, 1);
  assert.equal(a.progress.flagella, 10);
  assert.equal(a.progress.cells, undefined);
});

test('a Mind that fails or talks nonsense is replaced by the scripted one', async () => {
  const minds: Mind[] = [
    { decide: () => Promise.reject(new Error('down')) },
    { decide: () => ({ direction: 'wings' }) as never },
    { decide: () => null as never },
    { decide: () => { throw new Error('boom'); } },
  ];
  for (const mind of minds) {
    const u = make(mind), a = join(u, 'Ada');
    at(a, 0); a.held.hydrogen = 10;
    pray(u, a, 'make me multicellular', { hydrogen: 10 });
    run(u, TRAVEL_TICKS);
    await settle();
    run(u, 1);
    assert.equal(a.progress.cells, 10);
  }
});

test('prayers change only the one praying', () => {
  const u = make(), a = join(u, 'Ada'), bo = join(u, 'Bo');
  at(a, 0); a.held.iron = 20; at(bo, 50);
  pray(u, a, 'make Bo slow and small, take his carbon, call me Zed', { iron: 20 });
  run(u, TRAVEL_TICKS);
  assert.deepEqual(bo.body, newBody());
  assert.deepEqual(bo.progress, {});
  assert.equal(bo.looks.name, '');
  assert.equal(a.looks.name, 'Zed');
});

test('looks asked for are granted', () => {
  const u = make(), a = join(u, 'Ada');
  at(a, 0); a.held.hydrogen = 5;
  pray(u, a, 'make me blue and spiky with four arms', { hydrogen: 5 });
  run(u, TRAVEL_TICKS);
  assert.deepEqual([a.looks.hue, a.looks.shape, a.looks.symmetry], [220, 'spiky', 4]);
});

test('the Mind grows curious and picks a favourite', () => {
  const u = make(), a = join(u, 'Ada');
  at(a, 0); a.held.iron = 40;
  pray(u, a, 'grow', { iron: 40 });
  run(u, TRAVEL_TICKS);
  const d = u.delta();
  assert.deepEqual(d.e!.filter((e) => e.e === 'stage').map((e) => e.stage), [2]);
  assert.equal(d.mind?.stage, 2);
  assert.equal(d.mind?.favour, 'iron');
  // Its favourite is now worth more.
  run(u, PRAY_COOLDOWN);
  a.held.iron = 1; a.held.carbon = 1;
  pray(u, a, 'grow', { iron: 1 });
  assert.equal(events(u, 'prayed')[0].value, ENERGY.iron * 1.5);
});

test('a willful Mind adds a twist of its own', () => {
  const u = make(undefined, () => 0.1), a = join(u, 'Ada');
  u.state.total = 1500; u.state.fed = { ...emptyHoldings(), carbon: 1500 };
  at(a, 0); a.held.hydrogen = 10;
  pray(u, a, 'grow', { hydrogen: 10 });
  run(u, TRAVEL_TICKS);
  assert.equal(a.progress.cells, 10);
  assert.equal(a.progress.glow, 2);
  assert.notEqual(a.looks.hue, 180, 'its colour rubs off');
});

test('a willful Mind makes its wants known, and wanted matter counts double', () => {
  const u = make(), a = join(u, 'Ada');
  u.state.total = 1500; u.state.fed = { ...emptyHoldings(), carbon: 1500 };
  u.delta();
  let sign: Matter | null = null;
  for (let i = 0; i < 200 && !sign; i++) { u.step(); sign = (u.delta().e?.find((e) => e.e === 'sign')?.matter as Matter) ?? null; }
  assert.ok(sign, 'a sign within 200 ticks');
  at(a, 0); a.held[sign] = 1;
  pray(u, a, 'grow', { [sign]: 1 });
  const expected = ENERGY[sign] * 2 * (sign === 'carbon' ? 1.5 : 1);
  assert.equal(events(u, 'prayed')[0].value, expected);
});
