import test from 'node:test';
import assert from 'node:assert/strict';
import { World, TICK_MS } from '../src/shared/world.ts';
import type { GameNode, Player } from '../src/shared/world.ts';
import { SLOTS } from '../src/shared/laws.ts';
import type { Cost, Ore } from '../src/shared/laws.ts';
import { seeded } from '../src/shared/map.ts';

/** Plays with ordinary commands only, the way a group with a plan would. */
function play(seed: number, names: string[]) {
  const w = new World(seed, seeded(seed));
  const team = names.map((n) => { const r = w.join(n); assert.ok(r.ok); return r.player; });
  const times: Record<string, number> = {};
  const minutes = () => +(w.tick * TICK_MS / 60000).toFixed(1);
  const limit = 60 * 60000 / TICK_MS;
  const tick = () => { w.step(); w.delta(); assert.ok(w.tick < limit, `stuck, bank ${JSON.stringify(w.bank)}`); };

  const gather = (cost: Cost) => {
    const short = () => (Object.entries(cost) as [Ore, number][]).find(([o, n]) => w.bank[o] < n)?.[0];
    for (let ore = short(); ore; ore = short()) {
      const kind = ore === 'wood' ? 'tree' : ore;
      for (const p of team) {
        if (p.goal && (p.goal.t === 'walk' || (w.nodes.get((p.goal as { id: number }).id)?.kind === kind))) continue;
        const target = [...w.nodes.values()].filter((n: GameNode) => n.alive && n.kind === kind)
          .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)).slice(0, 6)
          .find((n) => w.canReachNode(p, n));
        if (target) w.command(p, { t: 'use', id: target.id });
      }
      tick();
    }
  };
  const rewrite = (p: Player, slot: string, value: unknown) => {
    const to = SLOTS.get(slot)!.options.findIndex((o) => o.value === value);
    gather(SLOTS.get(slot)!.options[to].cost);
    w.command(p, { t: 'home' });
    w.command(p, { t: 'rewrite', slot, to });
    assert.equal(w.law(slot), value, `${slot} should be rewritten`);
    times[slot] = minutes();
    tick();
  };
  rewrite(team[0], 'gravity', 0.3);
  rewrite(team[0], 'stone', false);
  rewrite(team[0], 'r1.do', 'duplicate_rock');
  return times;
}

for (const names of [['Ada'], ['Ada', 'Bo', 'Cy', 'Di']]) {
  test(`${names.length} can get from nothing to duplicating rocks`, () => {
    for (const seed of [3, 11, 42]) console.log(`players ${names.length}, seed ${seed}, minutes:`, JSON.stringify(play(seed, names)));
  });
}
