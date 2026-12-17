// Draws The Ascent: a dark universe of glowing gas clouds, the Mind at its
// centre, and other beings built from their bodies and looks. The camera is
// your own eyes; you never see yourself.

import * as THREE from 'three';
import { generateSpace } from '../../shared/ascent/space.ts';
import type { Cloud } from '../../shared/ascent/space.ts';
import { MATTER, MATTER_COLOR } from '../../shared/ascent/matter.ts';
import type { Matter } from '../../shared/ascent/matter.ts';
import { stats } from '../../shared/ascent/body.ts';
import type { APos, BeingView, MindView } from '../../shared/ascent/universe.ts';
import { TICK_MS } from '../../shared/world.ts';
import { seeded } from '../../shared/map.ts';

interface CloudDraw { cloud: Cloud; points: THREE.Points; mat: THREE.PointsMaterial; full: number; now: number; main: Matter; flare: number }
interface BeingDraw { group: THREE.Group; key: string; from: THREE.Vector3; to: THREE.Vector3; t0: number }

const total = (h: Record<string, number>) => Object.values(h).reduce((a, b) => a + b, 0);
const GREY = new THREE.Color('#5a5466');

/** A soft round dot, used for every glowing particle. */
function dotTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!, grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,0.45)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** A name written onto a sprite. Text is drawn, never put into the page as HTML. */
function label(text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '28px "DM Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(246,236,223,0.85)'; g.fillText(text.slice(0, 16), 128, 32);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  s.scale.set(4, 1, 1);
  return s;
}

export class SpaceScene {
  camera: THREE.PerspectiveCamera;
  onFrame: (dt: number) => void = () => {};
  /** How far you can tell what a cloud is made of. */
  senseRange = 20;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private dot = dotTexture();
  private clouds = new Map<number, CloudDraw>();
  private beings = new Map<number, BeingDraw>();
  private mind: THREE.Group;
  private mindCore: THREE.Mesh;
  private mindGlow: THREE.Sprite;
  private mindState: MindView = { stage: 1, total: 0, favour: null, mood: 0 };
  private streams: { points: THREE.Points; from: THREE.Vector3; t0: number }[] = [];
  private flash = 0;
  private flashColor = new THREE.Color('#ffffff');
  private last = performance.now();

  constructor(parent: HTMLElement, seed: number) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    parent.replaceChildren(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 900);
    this.camera.rotation.order = 'YXZ';
    this.scene.background = new THREE.Color('#07050d');
    this.scene.fog = new THREE.FogExp2('#07050d', 0.004);
    this.scene.add(new THREE.HemisphereLight('#8c7fb8', '#140f20', 1.2));

    this.addStars(seed);
    for (const cloud of generateSpace(seed).clouds) this.addCloud(cloud, seed);

    this.mind = new THREE.Group();
    this.mindCore = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), new THREE.MeshBasicMaterial({ color: '#cfe8ff' }));
    this.mindGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: '#7fb7ff', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    const light = new THREE.PointLight('#bcd6ff', 40, 0, 1.2);
    this.mind.add(this.mindCore, this.mindGlow, light);
    this.scene.add(this.mind);

    const fit = () => {
      this.renderer.setSize(innerWidth, innerHeight);
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
    };
    addEventListener('resize', fit); fit();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  get canvas() { return this.renderer.domElement; }

  private addStars(seed: number) {
    const rng = seeded(seed ^ 0x57a7), n = 2500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const z = rng() * 2 - 1, a = rng() * Math.PI * 2, s = Math.sqrt(1 - z * z), d = 500 + rng() * 300;
      pos.set([s * Math.cos(a) * d, z * d, s * Math.sin(a) * d], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, color: '#d9d0ff', fog: false, sizeAttenuation: false, transparent: true, opacity: 0.8 })));
  }

  private addCloud(cloud: Cloud, seed: number) {
    const rng = seeded(seed * 97 + cloud.id), n = Math.round(cloud.r * 22), pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      // Denser in the middle, wispy at the edges.
      const z = rng() * 2 - 1, a = rng() * Math.PI * 2, s = Math.sqrt(1 - z * z), d = cloud.r * Math.pow(rng(), 0.6);
      pos.set([cloud.x + s * Math.cos(a) * d, cloud.y + z * d, cloud.z + s * Math.sin(a) * d], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const main = MATTER.reduce((a, m) => (cloud.start[m] > cloud.start[a] ? m : a), MATTER[0]);
    const mat = new THREE.PointsMaterial({
      size: 2.4, map: this.dot, color: MATTER_COLOR[main], transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const points = new THREE.Points(g, mat);
    this.scene.add(points);
    this.clouds.set(cloud.id, { cloud, points, mat, full: total(cloud.start), now: total(cloud.start), main, flare: 0 });
  }

  setClouds(rows: [number, number][]) {
    for (const [id, now] of rows) { const c = this.clouds.get(id); if (c) c.now = now; }
  }

  setMind(m: MindView) { this.mindState = m; }

  setBeings(views: BeingView[], me: number) {
    for (const v of views) {
      const key = JSON.stringify([v.body, v.looks, v.name]);
      const old = this.beings.get(v.id);
      if (v.id === me || !v.online) { if (old) { this.scene.remove(old.group); this.beings.delete(v.id); } continue; }
      if (old?.key === key) continue;
      const group = creature(v);
      if (old) { group.position.copy(old.group.position); group.rotation.copy(old.group.rotation); this.scene.remove(old.group); }
      this.scene.add(group);
      this.beings.set(v.id, { group, key, from: old?.from ?? new THREE.Vector3(), to: old?.to ?? new THREE.Vector3(), t0: old?.t0 ?? 0 });
    }
  }

  setPositions(p: APos[], me: number) {
    const now = performance.now();
    for (const [id, x, y, z, yaw] of p) {
      const b = this.beings.get(id);
      if (!b || id === me) continue;
      if (!b.t0) b.group.position.set(x, y, z);
      b.from.copy(b.group.position); b.to.set(x, y, z); b.t0 = now;
      b.group.rotation.y = yaw;
    }
  }

  /** Clouds of the matter the Mind wants shine for a while. */
  flare(matter: Matter) { for (const c of this.clouds.values()) if (c.cloud.start[matter] > 0) c.flare = 1; }

  /** An offering streaming from a being (or from here, for yourself) to the Mind. */
  stream(from: THREE.Vector3) {
    const n = 40, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const points = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.2, map: this.dot, color: '#fff2c4', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.scene.add(points);
    this.streams.push({ points, from: from.clone(), t0: performance.now() });
  }

  positionOf(id: number): THREE.Vector3 | null { return this.beings.get(id)?.group.position.clone() ?? null; }

  /** The whole universe lights up for a moment. */
  pulse(color: string) { this.flash = 1; this.flashColor.set(color); }

  private frame() {
    const now = performance.now(), dt = Math.min(100, now - this.last);
    this.last = now;
    this.onFrame(dt);
    const eye = this.camera.position;

    for (const b of this.beings.values()) {
      const t = Math.min(1, (now - b.t0) / TICK_MS);
      b.group.position.lerpVectors(b.from, b.to, t);
    }
    for (const c of this.clouds.values()) {
      const near = Math.hypot(eye.x - c.cloud.x, eye.y - c.cloud.y, eye.z - c.cloud.z) - c.cloud.r <= this.senseRange;
      c.flare = Math.max(0, c.flare - dt / 3000);
      c.mat.color.set(MATTER_COLOR[c.main]);
      if (!near) c.mat.color.lerp(GREY, 0.55);
      c.mat.opacity = 0.12 + 0.6 * (c.now / c.full) + 0.6 * c.flare * (0.5 + 0.5 * Math.sin(now / 120));
    }

    const m = this.mindState, size = 1.5 + m.stage * 1.2;
    const beat = 1 + 0.08 * Math.sin(now / (500 - 300 * Math.max(0, m.mood)));
    this.mindCore.scale.setScalar(size * beat);
    this.mindGlow.scale.setScalar(size * 9 * beat);
    const tint = m.favour ? MATTER_COLOR[m.favour] : '#7fb7ff';
    (this.mindGlow.material as THREE.SpriteMaterial).color.set(tint);
    this.mindCore.rotation.y += dt / 4000;

    for (const s of [...this.streams]) {
      const t = (now - s.t0) / 1400, pos = s.points.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const k = Math.min(1, Math.max(0, t * 1.4 - i / pos.count * 0.4));
        pos.setXYZ(i, s.from.x * (1 - k) + Math.sin(i * 3.1 + t * 6) * 0.4 * (1 - k), s.from.y * (1 - k) + Math.cos(i * 1.7) * 0.4 * (1 - k), s.from.z * (1 - k));
      }
      pos.needsUpdate = true;
      if (t > 1.2) { this.scene.remove(s.points); this.streams.splice(this.streams.indexOf(s), 1); }
    }

    this.flash = Math.max(0, this.flash - dt / 900);
    (this.scene.background as THREE.Color).set('#07050d').lerp(this.flashColor, this.flash * 0.35);
    this.renderer.render(this.scene, this.camera);
  }
}

/** Builds a being from its body and looks. */
export function creature(v: BeingView): THREE.Group {
  const s = stats(v.body), color = new THREE.Color().setHSL(v.looks.hue / 360, 0.65, 0.6);
  const skin = s.glow ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color, emissive: color.clone().multiplyScalar(0.25) });
  const g = new THREE.Group(), body = new THREE.Group();
  const cells = Math.min(16, s.cells), cellR = 0.5, spread = cells === 1 ? 0 : 0.45 * Math.cbrt(cells);
  for (let i = 0; i < cells; i++) {
    // Cells spread evenly round a sphere (a Fibonacci spiral).
    const y = cells === 1 ? 0 : 1 - (i / (cells - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    const cell = new THREE.Mesh(new THREE.IcosahedronGeometry(cellR, 1), skin);
    cell.position.set(Math.cos(a) * r * spread, y * spread, Math.sin(a) * r * spread);
    body.add(cell);
  }
  const reach = spread + cellR;
  const sym = v.looks.symmetry;
  for (let i = 0; i < sym; i++) {
    const a = (i / sym) * Math.PI * 2;
    if (v.body.flagella > 0) {
      const len = 1 + v.body.flagella * 0.6, tail = new THREE.Mesh(new THREE.ConeGeometry(0.08, len, 5), skin);
      tail.rotation.x = Math.PI / 2;
      tail.position.set(Math.cos(a) * reach * 0.4, Math.sin(a) * reach * 0.4, reach + len / 2);
      body.add(tail);
    }
    if (v.looks.shape === 'spiky') {
      for (const tilt of [-0.6, 0.6]) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.7, 4), skin);
        const dir = new THREE.Vector3(Math.cos(a), tilt, Math.sin(a)).normalize();
        spike.position.copy(dir.clone().multiplyScalar(reach + 0.25));
        spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        body.add(spike);
      }
    }
  }
  if (v.body.membrane > 0) {
    body.add(new THREE.Mesh(new THREE.SphereGeometry(reach + 0.35, 20, 14), new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.12 + 0.08 * v.body.membrane, depthWrite: false })));
  }
  if (v.looks.shape === 'long') body.scale.set(0.7, 0.7, 1.8);
  if (v.looks.shape === 'flat') body.scale.set(1.3, 0.45, 1.3);
  g.add(body);
  if (s.glow) g.add(new THREE.PointLight(color, 6, 20));
  const tag = label(v.looks.name || v.name);
  tag.position.y = reach + 1.4;
  g.add(tag);
  return g;
}
