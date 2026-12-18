// Flying in first person: click to look around with the mouse, W A S D to
// move, Space and Shift to rise and sink, the mouse wheel to fly slower or
// faster. Only the direction is sent to the server, shortened when you fly
// slower; the server never lets anyone go faster than their body can. Your
// own movement is predicted here so it feels instant.

import { moveStep } from '../../shared/ascent/universe.ts';
import type { Vec } from '../../shared/ascent/universe.ts';
import { TICK_MS } from '../../shared/world.ts';

const SEND_EVERY_MS = 125; // at most eight messages a second
/** The slowest you can choose, as a share of your body's top speed, and each wheel notch. */
export const MIN_THROTTLE = 0.1, THROTTLE_STEP = 0.1;

export class Flight {
  yaw = 0;
  pitch = 0;
  /** Off while typing a prayer or a chat line. */
  enabled = true;
  dir: Vec = [0, 0, 0];
  /** How fast you choose to fly, as a share of your body's top speed. */
  throttle = 1;
  /** Called when the wheel changes the throttle. */
  onThrottle: (throttle: number) => void = () => {};
  /** Called when you gain or lose mouse look. */
  onLook: (looking: boolean) => void = () => {};
  private canvas: HTMLElement;
  private keys = new Set<string>();
  private sent = '';
  private lastSend = 0;
  private send: (m: object) => void;

  constructor(canvas: HTMLElement, send: (m: object) => void) {
    this.send = send; this.canvas = canvas;
    canvas.addEventListener('click', () => this.look());
    document.addEventListener('pointerlockchange', () => this.onLook(document.pointerLockElement === canvas));
    addEventListener('wheel', (e) => {
      if (!this.enabled || (e.target as HTMLElement).closest?.('.prayer,.chat,.panel')) return;
      e.preventDefault();
      const notch = e.deltaY < 0 ? THROTTLE_STEP : -THROTTLE_STEP;
      const next = Math.round(Math.max(MIN_THROTTLE, Math.min(1, this.throttle + notch)) * 10) / 10;
      if (next !== this.throttle) { this.throttle = next; this.onThrottle(next); }
    }, { passive: false });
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

  /** Takes the mouse for looking around. Browsers only allow this straight after a click or key press. */
  look() {
    if (!this.enabled || document.pointerLockElement === this.canvas || !this.canvas.requestPointerLock) return;
    try {
      // Newer browsers return a promise that fails when it isn't allowed right now; a click will do it then.
      const p = this.canvas.requestPointerLock() as unknown;
      if (p instanceof Promise) p.catch(() => {});
    } catch { /* not allowed right now */ }
  }

  /** Flying again after typing, taking the mouse straight back so you don't have to click. */
  resume() {
    this.enabled = true;
    this.look();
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
    const scale = len > 0 ? this.throttle / len : 0;
    this.dir = [d[0] * scale, d[1] * scale, d[2] * scale];
    const said = this.dir.map((n) => n.toFixed(2)).join();
    if (said !== this.sent && now - this.lastSend >= SEND_EVERY_MS) {
      this.sent = said; this.lastSend = now;
      this.send({ t: 'move', d: this.dir.map((n) => Math.round(n * 100) / 100), yaw: Math.round(this.yaw * 100) / 100 });
    }
  }

  /** Where you'll be after `dtMs`, flying the way you're going. */
  predict(pos: Vec, speed: number, dtMs: number): Vec { return moveStep(pos, this.dir, speed * dtMs / TICK_MS); }
}
