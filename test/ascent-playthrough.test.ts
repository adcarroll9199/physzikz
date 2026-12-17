// Simulated groups of one to four fly out to gather, come back and pray,
// until each of them has grown and the Mind has woken up.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Universe } from '../src/shared/ascent/universe.ts';
import type { Being } from '../src/shared/ascent/universe.ts';
import { MATTER } from '../src/shared/ascent/matter.ts';
import { stats } from '../src/shared/ascent/body.ts';
import { seeded } from '../src/shared/map.ts';

const total = (h: Record<string, number>) => MATTER.reduce((s, m) => s + h[m], 0);
const toward = (b: Being, x: number, y: number, z: number) => {
  const dx = x - b.x, dy = y - b.y, dz = z - b.z, d = Math.hypot(dx, dy, dz) || 1;
  return [dx / d, dy / d, dz / d];
};

for (let players = 1; players <= 4; players++) {
  test(`${players} player(s) grow from nothing and wake the Mind`, () => {
    const u = new Universe(11 + players, seeded(players));
    const beings: Being[] = [];
    for (let i = 0; i < players; i++) {
      const r = u.join(`P${i}`);
      assert.ok(r.ok);
      beings.push(r.player);
    }
    let ticks = 0;
    for (; ticks < 6000; ticks++) {
      for (const b of beings) {
        const full = total(b.held) >= stats(b.body).hold;
        if (full) {
          if (Math.hypot(b.x, b.y, b.z) <= 10) {
            const give = Object.fromEntries(MATTER.filter((m) => b.held[m] > 0).map((m) => [m, b.held[m]]));
            u.command(b, { t: 'pray', text: 'make me multicellular', give });
          } else u.command(b, { t: 'move', d: toward(b, 0, 0, 0), yaw: 0 });
        } else {
          const near = u.clouds.filter((c) => c.kind === 'nebula' && total(c.now) >= 10)
            .sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) - Math.hypot(q.x - b.x, q.y - b.y, q.z - b.z))[0];
          const inside = near && Math.hypot(near.x - b.x, near.y - b.y, near.z - b.z) < near.r * 0.5;
          u.command(b, { t: 'move', d: inside ? [0, 0, 0] : toward(b, near.x, near.y, near.z), yaw: 0 });
        }
      }
      u.step();
      u.delta();
      if (beings.every((b) => b.body.cells >= 1) && u.mindView().stage >= 2) break;
    }
    assert.ok(ticks < 6000, `took too long: cells ${beings.map((b) => b.body.cells)}, mind ${u.state.total}`);
  });
}
