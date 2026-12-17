type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Makes an element. Text always goes in as text, so names and chat can't inject HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false || v === null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style') el.style.cssText = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}

export const ORE_COLOR = {
  wood: '#b98252', copper: '#ff8a5c', iron: '#c9c3d6', crystal: '#63e0ee', voidstone: '#9a6bff', glitch: '#ff4fa3',
} as const;
export const PLAYER_COLORS = ['#ffb547', '#56d6c9', '#ff7a8a', '#a9d65c', '#8fb4ff', '#e79bff'];
export const colorOf = (id: number, ids: number[]) => PLAYER_COLORS[Math.max(0, ids.indexOf(id)) % PLAYER_COLORS.length];
