import { PROTOCOL } from '../shared/world.ts';
import type { Delta, Welcome } from '../shared/world.ts';

export interface Handlers<W = Welcome, D = Delta> {
  welcome(m: W): void;
  update(m: D): void;
  refused(error: string): void;
  /** The server is newer than this page. */
  outdated(): void;
  status(text: string | null): void;
  ended(text: string): void;
}

/** The server speaks every 0.3 seconds, so this long without a word means the line is dead. */
export const SILENCE_MS = 6000;

/** Where to connect and which version to say we speak. The island is the default. */
export interface Line { path: string; protocol: number }

export class Connection<W = Welcome, D = Delta> {
  private ws: WebSocket | null = null;
  private tries = 0;
  private joined = false;
  private heard = 0;
  private room: string;
  private who: { name: string; code?: string };
  private on: Handlers<W, D>;
  private line: Line;

  constructor(room: string, who: { name: string; code?: string }, on: Handlers<W, D>, line: Line = { path: '/ws/', protocol: PROTOCOL }) {
    this.room = room; this.who = who; this.on = on; this.line = line;
    this.open();
    setInterval(() => this.checkAlive(), 1000);
  }

  /** Phones that sleep and networks that change can kill a connection without telling us. */
  private checkAlive() {
    const ws = this.ws;
    if (!ws || !this.joined || ws.readyState !== 1 || Date.now() - this.heard < SILENCE_MS) return;
    this.ws = null; // its own close event no longer matters
    ws.close();
    this.on.status('Connection lost. Reconnecting…');
    this.open();
  }

  private open() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${this.line.path}${this.room}`);
    this.ws = ws;
    let refused = false;
    this.heard = Date.now();
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', v: this.line.protocol, ...this.who }));
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      this.heard = Date.now();
      const m = JSON.parse(e.data);
      if (m.t === 's') this.on.update(m);
      else if (m.t === 'welcome') {
        this.tries = 0; this.joined = true; this.who.code = m.code;
        this.on.status(null); this.on.welcome(m);
      } else if (m.t === 'refused') { refused = true; ws.close(); if (m.outdated) this.on.outdated(); else this.on.refused(m.error); }
    };
    ws.onclose = (e) => {
      if (refused || this.ws !== ws) return;
      if (e.code === 4001) return this.on.ended('You opened this world in another tab, so your character moved there.');
      if (!this.joined && this.tries >= 3) return this.on.refused("Can't reach the world. Check your connection and try again.");
      this.on.status('Connection lost. Reconnecting…');
      setTimeout(() => this.open(), Math.min(8000, 500 * 2 ** this.tries++));
    };
  }
  send(m: Record<string, unknown>) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
}
