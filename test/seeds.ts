import assert from 'node:assert/strict';
import { World } from '../src/shared/world.ts';
import { SLOTS } from '../src/shared/laws.ts';
import { seeded, MINE, ISLET } from '../src/shared/map.ts';

const make = (seed: number) => new World(seed, seeded(99));
const join = (w: World, name: string) => {
  const r = w.join(name);
  if (!r.ok) throw new Error(r.error);
  return r.player;
};
const set = (w: World, slot: string, value: unknown) => {
  w.laws[slot] = SLOTS.get(slot)!.options.findIndex((o) => o.value === value); w.lawsChanged();
};
const node = (w: World, kind: string, near: { x: number; y: number }) => [...w.nodes.values()]
  .find((n) => n.kind === kind && Math.hypot(n.x - near.x, n.y - near.y) < 6)!;

/** Every seed makes a playable island, and rare ore needs the intended laws. */
export function checkSeeds(first: number, last: number) {
  for (let seed = first; seed <= last; seed++) {
    const w = make(seed), p = join(w, 'Ada');
    const can = (n: { x: number; y: number; id: number }) => w.canReachNode(p, w.nodes.get(n.id)!);
    const all = [...w.nodes.values()];
    const count = (k: string) => all.filter((n) => n.kind === k).length;
    assert.ok(count('copper') >= 18 && count('iron') >= 12 && count('tree') >= 25, `seed ${seed} is sparse`);
    assert.ok(count('crystal') >= 8 && count('voidstone') >= 6, `seed ${seed} lacks rare ore`);
    for (const n of all) {
      const common = n.kind !== 'crystal' && n.kind !== 'voidstone';
      assert.equal(can(n), common, `seed ${seed}: ${n.kind} at ${n.x},${n.y}`);
    }
    set(w, 'gravity', 0.3);
    assert.ok(all.filter((n) => n.kind === 'crystal' && n.x > 50).every(can), `seed ${seed} sky`);
    assert.ok(!can(node(w, 'voidstone', MINE)), `seed ${seed} mine leaks`);
    set(w, 'gravity', 1); set(w, 'stone', false);
    assert.ok(can(node(w, 'voidstone', MINE)), `seed ${seed} mine`);
    set(w, 'water', 'ice');
    assert.ok(can(node(w, 'crystal', ISLET)), `seed ${seed} islet`);
  }
}
