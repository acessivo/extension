/**
 * A small helper to build the interface from native HTML elements, with text
 * always set as text, never parsed as HTML (EXTENSION.md section 12).
 */

type Child = Node | string | false | null | undefined;
type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (typeof value === 'function') {
      el.addEventListener(key.replace(/^on/, '').toLowerCase(), value);
    } else if (key in el && typeof value !== 'string' && key !== 'tabindex') {
      // Properties such as checked, disabled and value.
      (el as unknown as Record<string, unknown>)[key] = value;
    } else if (value === true) {
      el.setAttribute(key, '');
    } else {
      el.setAttribute(key, String(value));
    }
  }
  append(el, children);
  return el;
}

function append(el: Element, children: (Child | Child[])[]): void {
  for (const child of children.flat()) {
    if (child === false || child === null || child === undefined) continue;
    el.append(child);
  }
}

/** Replaces an element's content. */
export function replace(el: Element, ...children: (Child | Child[])[]): void {
  el.replaceChildren();
  append(el, children);
}

/**
 * A "label: value" line, the record style of the scanner's reports
 * (EXTENSION.md section 3).
 */
export function record(label: string, value: Child | Child[]): HTMLLIElement {
  return h('li', {}, `${label}: `, ...[value].flat());
}

let ids = 0;
/** A unique id for labels and descriptions. */
export function uid(prefix: string): string {
  ids += 1;
  return `${prefix}-${String(ids)}`;
}

/** A date and time in the auditor's locale and time zone. */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** An element that must be there, or an error naming what is missing. */
export function found<T extends Element>(el: T | null, what: string): T {
  if (!el) throw new Error(`Missing element: ${what}`);
  return el;
}
