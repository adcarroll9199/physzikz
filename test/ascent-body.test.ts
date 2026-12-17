import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTIONS, STEPS, newBody, stepCost, stats, newLooks, cleanLooks, addProgress } from '../src/shared/ascent/body.ts';
import type { Body, Direction } from '../src/shared/ascent/body.ts';

const maxed = (): Body => Object.fromEntries(DIRECTIONS.map((d) => [d, STEPS[d].max])) as Body;

test('a new being is a single cell with the basics', () => {
  assert.deepEqual(stats(newBody()), { cells: 1, speed: 1.5, hold: 20, pullReach: 0, gather: 1, sense: 20, glow: false });
});

test('each step costs more than the last', () => {
  assert.equal(stepCost('cells', 1), 30);
  assert.equal(stepCost('cells', 2), 60);
  assert.equal(stepCost('cells', 3), 120);
  assert.equal(stepCost('flagella', 2), 75);
});

test('small offerings add up to a step', () => {
  const b = newBody(), progress: Partial<Record<Direction, number>> = {};
  assert.deepEqual(addProgress(b, progress, 'cells', 10), []);
  assert.deepEqual(addProgress(b, progress, 'cells', 10), []);
  assert.deepEqual(addProgress(b, progress, 'cells', 10), ['cells']);
  assert.equal(b.cells, 1);
  assert.equal(progress.cells ?? 0, 0);
  assert.equal(stats(b).cells, 2);
});

test('a big offering buys several steps and keeps the change', () => {
  const b = newBody(), progress: Partial<Record<Direction, number>> = {};
  assert.deepEqual(addProgress(b, progress, 'cells', 100), ['cells', 'cells']);
  assert.equal(b.cells, 2);
  assert.equal(progress.cells, 10);
});

test('asking for more of something maxed out goes to the next thing', () => {
  const b = newBody(), progress: Partial<Record<Direction, number>> = {};
  b.flagella = STEPS.flagella.max;
  assert.deepEqual(addProgress(b, progress, 'flagella', 50), ['hold']);
  assert.equal(b.hold, 1);
  assert.equal(progress.hold, 30);
});

test('when everything is maxed out the offering is kept, not lost', () => {
  const b = maxed(), progress: Partial<Record<Direction, number>> = {};
  assert.deepEqual(addProgress(b, progress, 'cells', 50), []);
  assert.equal(progress.cells, 50);
});

test('steps change what a body can do', () => {
  const b = newBody();
  b.cells = 2; b.flagella = 1; b.hold = 1; b.pull = 2; b.sense = 1; b.membrane = 1; b.glow = 1;
  assert.deepEqual(stats(b), { cells: 4, speed: 2.25, hold: 20 + 10 + 20 + 10, pullReach: 6, gather: 3, sense: 20 + 20 + 15, glow: true });
});

test('looks are checked, and bad parts are ignored', () => {
  const looks = cleanLooks({ hue: 999, shape: 'cube', symmetry: 2.5, name: '<b>Zed</b>\u0000' }, newLooks());
  assert.deepEqual(looks, { hue: 180, shape: 'round', symmetry: 1, name: '<b>Zed</b>' });
  assert.deepEqual(cleanLooks({ hue: 220, shape: 'spiky', symmetry: 5 }, newLooks()), { hue: 220, shape: 'spiky', symmetry: 5, name: '' });
  assert.deepEqual(cleanLooks(null, newLooks()), newLooks());
  assert.deepEqual(cleanLooks({ name: 'a very long name that keeps going' }, newLooks()).name, 'a very long name');
});
