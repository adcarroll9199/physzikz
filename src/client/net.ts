import type { Delta, Welcome } from '../shared/world.ts';

export interface Handlers {
  welcome(m: Welcome): void;
  update(m: Delta): void;
  refused(error: string): void;
  status(text: string | null): void;
  ended(text: string): void;
}

export class Connection {
  private ws: WebSocket | null = null;
  private tries = 0;
  private joined = false;
  private room: string;
  private who: { name: string; code?: string };
  private on: Handlers;

  constructor(room: string, who: { name: string; code?: string }, on: Handlers) {
    this.room = room; this.who = who; this.on = on;
    this.open();
  }

  private open() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${this.room}`);
    this.ws = ws;
    let refused = false;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', ...this.who }));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 's') this.on.update(m);
      else if (m.t === 'welcome') {
        this.tries = 0; this.joined = true; this.who.code = m.code;
        this.on.status(null); this.on.welcome(m);
      } else if (m.t === 'refused') { refused = true; ws.close(); this.on.refused(m.error); }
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
