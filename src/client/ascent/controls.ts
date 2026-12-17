// Flying in first person: click to look around with the mouse, W A S D to
// move, Space and Shift to rise and sink. Only the direction is sent to the
// server; your own movement is predicted here so it feels instant.

import { moveStep } from '../../shared/ascent/universe.ts';
import type { Vec } from '../../shared/ascent/universe.ts';
import { TICK_MS } from '../../shared/world.ts';

const SEND_EVERY_MS = 125; // at most eight messages a second

export class Flight {
  yaw = 0;
  pitch = 0;
  /** Off while typing a prayer or a chat line. */
  enabled = true;
  dir: Vec = [0, 0, 0];
  private keys = new Set<string>();
  private sent = '';
  private lastSend = 0;
  private send: (m: object) => void;

  constructor(canvas: HTMLElement, send: (m: object) => void) {
    this.send = send;
    canvas.addEventListener('click', () => { if (this.enabled) canvas.requestPointerLock?.(); });
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas) return;
      this.yaw -= e.movementX * 0.0025;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - e.movementY * 0.0025));
    });
    addEventListener('keydown', (e) => {
      if (!this.enabled || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.('input,textarea')) return;
      const k = e.code;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) {
        this.keys.add(k); e.preventDefault();
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  /** Stops moving and lets go of the mouse, for typing. */
  pause() {
    this.enabled = false;
    this.keys.clear();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Works out which way to go from the keys held and the way you're looking, and tells the server if it changed. */
  update(now: number) {
    const k = this.keys, cp = Math.cos(this.pitch);
    const fwd: Vec = [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    const right: Vec = [Math.cos(this.yaw), 0, -Math.sin(this.yaw)];
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const r = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const u = (k.has('Space') ? 1 : 0) - (k.has('ShiftLeft') || k.has('ShiftRight') ? 1 : 0);
    const d: Vec = [fwd[0] * f + right[0] * r, fwd[1] * f + u, fwd[2] * f + right[2] * r];
    const len = Math.hypot(...d);
    this.dir = len > 0 ? [d[0] / len, d[1] / len, d[2] / len] : [0, 0, 0];
    const said = this.dir.map((n) => n.toFixed(2)).join();
    if (said !== this.sent && now - this.lastSend >= SEND_EVERY_MS) {
      this.sent = said; this.lastSend = now;
      this.send({ t: 'move', d: this.dir.map((n) => Math.round(n * 100) / 100), yaw: Math.round(this.yaw * 100) / 100 });
    }
  }

  /** Where you'll be after `dtMs`, flying the way you're going. */
  predict(pos: Vec, speed: number, dtMs: number): Vec { return moveStep(pos, this.dir, speed * dtMs / TICK_MS); }
}
