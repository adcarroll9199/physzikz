// The Ascent in the browser: its join page, and the game screen once joined.

import { Connection } from '../net.ts';
import { h } from '../dom.ts';
import { ASCENT_PROTOCOL } from '../../shared/ascent/universe.ts';
import type { ADelta, APos, AWelcome, BeingView, Vec } from '../../shared/ascent/universe.ts';
import { newBody, stats } from '../../shared/ascent/body.ts';
import { SpaceScene } from './scene.ts';
import { Flight } from './controls.ts';

const ui = () => document.getElementById('ui')!;
const store = {
  get<T>(key: string, fallback: T): T { try { return JSON.parse(localStorage.getItem(`physzikz:${key}`) ?? '') as T; } catch { return fallback; } },
  set(key: string, v: unknown) { try { localStorage.setItem(`physzikz:${key}`, JSON.stringify(v)); } catch { /* private browsing */ } },
};

export function startUniverse(room: string) {
  const saved = store.get<{ name: string; code: string } | null>(`universe:${room}`, null);
  if (saved?.name) play(room, saved); else joinPage(room);
}

function joinPage(room: string, error = '', name = '', askCode = false) {
  const nameBox = h('input', { id: 'name', maxlength: 16, autocomplete: 'nickname', required: true, value: name });
  const codeBox = h('input', { id: 'code', maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  const codeRow = h('div', { hidden: !askCode }, h('label', { for: 'code' }, 'Private code'), codeBox);
  ui().replaceChildren(h('main', { class: 'front ascent' },
    h('h1', {}, 'The Ascent'),
    h('p', { class: 'lead' }, 'You begin as almost nothing, adrift in the dark. Gather what you find, and offer it to the Mind.'),
    h('form', { onsubmit: (e: Event) => { e.preventDefault(); play(room, { name: nameBox.value, code: codeBox.value.trim() || undefined }); } },
      h('label', { for: 'name' }, 'Your name'), nameBox, codeRow,
      error ? h('p', { class: 'error', role: 'alert' }, error) : null,
      h('button', { class: 'primary' }, 'Enter the universe'),
      !askCode && h('button', { type: 'button', class: 'link', onclick: (e: Event) => { codeRow.hidden = false; (e.target as HTMLElement).remove(); codeBox.focus(); } }, 'I already have a being here')),
  ));
  (askCode ? codeBox : nameBox).focus();
}

let scene: SpaceScene | null = null;

function play(room: string, who: { name: string; code?: string }) {
  const game = document.getElementById('game')!;
  const status = h('p', { class: 'status', role: 'status', hidden: true });
  const hint = h('p', { class: 'hint' }, 'Click to look around. W A S D to move, Space to rise, Shift to sink. Esc lets go of the mouse.');
  const hud = h('div', { class: 'ascent-hud' }, status, hint);
  ui().replaceChildren(hud);

  let me = 0, beings: BeingView[] = [];
  let mine: Vec | null = null, server: Vec | null = null;
  let net: Connection<AWelcome, ADelta> | null = null;
  const send = (m: object) => net?.send(m as Record<string, unknown>);
  let flight: Flight | null = null;
  const speed = () => stats(beings.find((b) => b.id === me)?.body ?? newBody()).speed;

  const onPositions = (p: APos[]) => {
    scene!.setPositions(p, me);
    const own = p.find((q) => q[0] === me);
    if (!own) return;
    server = [own[1], own[2], own[3]];
    // Far off means something happened we didn't predict: jump to where the server says.
    if (!mine || Math.hypot(mine[0] - server[0], mine[1] - server[1], mine[2] - server[2]) > 3) mine = [...server];
  };

  net = new Connection<AWelcome, ADelta>(room, who, {
    welcome(m) {
      store.set(`universe:${room}`, { name: who.name, code: m.code });
      me = m.you; beings = m.beings; mine = null;
      game.hidden = false;
      scene ??= new SpaceScene(game, m.seed);
      flight ??= new Flight(scene.canvas, send);
      scene.setClouds(m.clouds); scene.setMind(m.mind); scene.setBeings(beings, me);
      scene.senseRange = stats(beings.find((b) => b.id === me)!.body).sense;
      onPositions(m.p);
      scene.onFrame = (dt) => {
        if (!mine || !flight) return;
        flight.update(performance.now());
        mine = flight.predict(mine, speed(), dt);
        if (server) for (let i = 0; i < 3; i++) mine[i] += (server[i] - mine[i]) * 0.02;
        scene!.camera.position.set(...mine);
        scene!.camera.rotation.set(flight.pitch, flight.yaw, 0);
      };
    },
    update(d) {
      if (!scene) return;
      if (d.c) scene.setClouds(d.c);
      if (d.mind) scene.setMind(d.mind);
      if (d.b) {
        beings = d.b; scene.setBeings(beings, me);
        const mineView = beings.find((b) => b.id === me);
        if (mineView) scene.senseRange = stats(mineView.body).sense;
      }
      onPositions(d.p);
    },
    outdated() { location.reload(); },
    refused(error) { game.hidden = true; joinPage(room, error, who.name, /code/.test(error)); },
    status(text) { status.hidden = !text; status.textContent = text ?? ''; },
    ended(text) { status.hidden = false; status.textContent = text; },
  }, { path: '/wsu/', protocol: ASCENT_PROTOCOL });
}
