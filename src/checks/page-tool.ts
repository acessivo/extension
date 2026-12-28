/**
 * The element picker and highlight, run inside the audited page with
 * scripting.executeScript in the extension's isolated world. It is one
 * function, serialised on its own, so everything it needs is inside it.
 *
 * What it draws is in a shadow root on a host with aria-hidden="true" and
 * pointer-events: none, so the page's accessibility tree and focus order
 * do not change (EXTENSION.md section 8). It never moves focus, and while
 * the mouse picker is on it only stops the click that picks an element
 * from reaching the page, so nothing on the page is activated.
 */

/** An element as the page tool describes it, before redaction. */
export interface RawElement {
  selector: string;
  xpath: string;
  /** Outer HTML, cut at a few thousand characters; redacted by the extension. */
  html: string;
  /** A simplified accessible name. */
  name: string;
  /** The explicit role, or a simplified implicit one. */
  role: string;
}

export type PageToolCommand =
  | { kind: 'focused' }
  | { kind: 'selector'; selector: string }
  | { kind: 'move'; selector: string; direction: 'parent' | 'first-child' | 'next' | 'previous' }
  | { kind: 'highlight'; selector: string }
  | { kind: 'start-picker' }
  | { kind: 'clear' };

export type PageToolResult = { element: RawElement } | { error: string } | { done: true };

/** The message the mouse picker sends to the extension. */
export type PickerMessage =
  | { type: 'acessivo-audit/picked'; element: RawElement }
  | { type: 'acessivo-audit/pick-cancelled' };

export function pageTool(command: PageToolCommand): PageToolResult {
  const HOST = 'acessivo-audit-overlay';
  interface ToolState {
    host?: HTMLElement;
    box?: HTMLElement;
    target?: Element;
    stop?: () => void;
  }
  const w = window as unknown as { __acessivoAudit?: ToolState };
  const state: ToolState = (w.__acessivoAudit ??= {});

  const isOurs = (el: Element | null): boolean => el?.localName === HOST;

  function segment(el: Element): string {
    const tag = el.localName;
    const parent = el.parentElement;
    if (!parent) return tag;
    const same = [...parent.children].filter((c) => c.localName === tag);
    return same.length > 1 ? `${tag}:nth-of-type(${String(same.indexOf(el) + 1)})` : tag;
  }

  function cssPath(el: Element): string {
    const root = el.getRootNode() as Document | ShadowRoot;
    const parts: string[] = [];
    let node: Element | null = el;
    while (node) {
      if (node.id && root.querySelectorAll(`#${CSS.escape(node.id)}`).length === 1) {
        parts.unshift(`#${CSS.escape(node.id)}`);
        break;
      }
      parts.unshift(segment(node));
      // Stop as soon as the path names one element only, like axe-core's selectors.
      if (root.querySelectorAll(parts.join(' > ')).length === 1) break;
      node = node.parentElement;
    }
    const path = parts.join(' > ');
    return root instanceof ShadowRoot ? `${cssPath(root.host)} >>> ${path}` : path;
  }

  function xpath(el: Element): string {
    const steps: string[] = [];
    let node: Element = el;
    for (;;) {
      const tag = node.localName;
      const parent: Element | null = node.parentElement;
      if (!parent) {
        steps.unshift(tag);
        break;
      }
      const same = [...parent.children].filter((c) => c.localName === tag);
      steps.unshift(same.length > 1 ? `${tag}[${String(same.indexOf(node) + 1)}]` : tag);
      node = parent;
    }
    return `/${steps.join('/')}`;
  }

  const clean = (text: string | null | undefined): string =>
    (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 150);

  function accessibleName(el: Element): string {
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const text = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ');
      if (clean(text)) return clean(text);
    }
    const label = el.getAttribute('aria-label');
    if (clean(label)) return clean(label);
    const labels = (el as HTMLInputElement).labels;
    if (labels && labels.length > 0) return clean([...labels].map((l) => l.textContent).join(' '));
    if (el.localName === 'img' || (el.localName === 'input' && el.getAttribute('type') === 'image'))
      return clean(el.getAttribute('alt'));
    const fromContent = /^(a|button|h[1-6]|summary|legend|caption|label|li|td|th|option)$/;
    if (fromContent.test(el.localName) || el.getAttribute('role'))
      if (clean(el.textContent)) return clean(el.textContent);
    return clean(el.getAttribute('title') ?? el.getAttribute('placeholder'));
  }

  function role(el: Element): string {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit.split(/\s+/)[0] ?? explicit;
    const tag = el.localName;
    if (tag === 'a') return el.hasAttribute('href') ? 'link' : 'generic';
    if (tag === 'img') return el.getAttribute('alt') === '' ? 'presentation' : 'img';
    if (tag === 'input') {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
      if (type === 'checkbox' || type === 'radio') return type;
      if (type === 'range') return 'slider';
      if (type === 'number') return 'spinbutton';
      if (type === 'search') return 'searchbox';
      if (type === 'hidden') return 'none';
      return 'textbox';
    }
    if (/^h[1-6]$/.test(tag)) return 'heading';
    const map: Record<string, string> = {
      button: 'button',
      select: 'combobox',
      textarea: 'textbox',
      nav: 'navigation',
      main: 'main',
      header: 'banner',
      footer: 'contentinfo',
      aside: 'complementary',
      ul: 'list',
      ol: 'list',
      li: 'listitem',
      table: 'table',
      dialog: 'dialog',
      form: 'form',
      section: 'region',
      summary: 'button',
      p: 'paragraph',
    };
    return map[tag] ?? 'generic';
  }

  function describe(el: Element): RawElement {
    return {
      selector: cssPath(el),
      xpath: xpath(el),
      html: el.outerHTML.slice(0, 5000),
      name: accessibleName(el),
      role: role(el),
    };
  }

  function find(selector: string): Element | null {
    // Parts inside shadow roots are joined with " >>> ".
    let root: Document | ShadowRoot = document;
    let el: Element | null = null;
    for (const part of selector.split(' >>> ')) {
      try {
        el = root.querySelector(part);
      } catch {
        return null;
      }
      if (!el) return null;
      if (el.shadowRoot) root = el.shadowRoot;
    }
    return el;
  }

  function overlay(): { host: HTMLElement; box: HTMLElement } {
    if (state.host?.isConnected && state.box) return { host: state.host, box: state.box };
    const host = document.createElement(HOST);
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText =
      'all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;';
    const shadow = host.attachShadow({ mode: 'closed' });
    const box = document.createElement('div');
    box.style.cssText =
      'position: fixed; display: none; box-sizing: border-box; outline: 3px solid #c00; box-shadow: 0 0 0 5px #fff; background: rgba(204, 0, 0, 0.08); pointer-events: none;';
    shadow.append(box);
    document.documentElement.append(host);
    const place = (): void => {
      if (state.target && state.box) draw(state.target);
    };
    window.addEventListener('scroll', place, { passive: true, capture: true });
    window.addEventListener('resize', place, { passive: true });
    state.host = host;
    state.box = box;
    return { host, box };
  }

  function draw(el: Element): void {
    const { box } = overlay();
    const r = el.getBoundingClientRect();
    state.target = el;
    box.style.display = 'block';
    box.style.left = `${String(r.left)}px`;
    box.style.top = `${String(r.top)}px`;
    box.style.width = `${String(Math.max(r.width, 4))}px`;
    box.style.height = `${String(Math.max(r.height, 4))}px`;
  }

  function clear(): void {
    state.stop?.();
    state.host?.remove();
    delete state.host;
    delete state.box;
    delete state.target;
  }

  const send = (message: PickerMessage): void => {
    const api = (
      globalThis as unknown as {
        chrome: { runtime: { sendMessage(m: unknown): Promise<unknown> } };
      }
    ).chrome;
    void api.runtime.sendMessage(message).catch(() => undefined);
  };

  switch (command.kind) {
    case 'focused': {
      let el: Element | null = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      if (!el || el === document.body || el === document.documentElement)
        return {
          error: 'Nothing on the page has focus. Move focus to the element with Tab first.',
        };
      if (el.localName === 'iframe')
        return { error: 'Focus is inside a frame. Pick an element of the page itself.' };
      draw(el);
      return { element: describe(el) };
    }
    case 'selector': {
      const el = find(command.selector);
      if (!el || isOurs(el))
        return { error: `No element on the page matches ${command.selector}.` };
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      draw(el);
      return { element: describe(el) };
    }
    case 'move': {
      const from = find(command.selector);
      if (!from) return { error: `No element on the page matches ${command.selector}.` };
      const skip = (el: Element | null, next: (e: Element) => Element | null): Element | null => {
        let e = el;
        while (e && isOurs(e)) e = next(e);
        return e;
      };
      const to =
        command.direction === 'parent'
          ? from.parentElement
          : command.direction === 'first-child'
            ? skip(from.firstElementChild, (e) => e.nextElementSibling)
            : command.direction === 'next'
              ? skip(from.nextElementSibling, (e) => e.nextElementSibling)
              : skip(from.previousElementSibling, (e) => e.previousElementSibling);
      if (!to) {
        const words = {
          parent: 'no parent',
          'first-child': 'no child elements',
          next: 'no next element',
          previous: 'no previous element',
        };
        return { error: `This element has ${words[command.direction]}.` };
      }
      to.scrollIntoView({ block: 'center', inline: 'nearest' });
      draw(to);
      return { element: describe(to) };
    }
    case 'highlight': {
      const el = find(command.selector);
      if (!el) return { error: `No element on the page matches ${command.selector}.` };
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      draw(el);
      return { element: describe(el) };
    }
    case 'start-picker': {
      state.stop?.();
      overlay();
      const block = (event: Event): void => {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
      };
      const over = (event: Event): void => {
        const el = event.target as Element | null;
        if (el && !isOurs(el)) draw(el);
      };
      const pick = (event: Event): void => {
        block(event);
        const el = event.target as Element | null;
        stop();
        if (el && !isOurs(el)) {
          draw(el);
          send({ type: 'acessivo-audit/picked', element: describe(el) });
        }
      };
      const key = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape') return;
        block(event);
        stop();
        if (state.box) state.box.style.display = 'none';
        send({ type: 'acessivo-audit/pick-cancelled' });
      };
      const pressEvents = ['pointerdown', 'mousedown', 'pointerup', 'mouseup'];
      const stop = (): void => {
        document.removeEventListener('mouseover', over, true);
        document.removeEventListener('click', pick, true);
        document.removeEventListener('keydown', key, true);
        for (const type of pressEvents) document.removeEventListener(type, block, true);
        document.documentElement.style.removeProperty('cursor');
        delete state.stop;
      };
      document.addEventListener('mouseover', over, true);
      document.addEventListener('click', pick, true);
      document.addEventListener('keydown', key, true);
      for (const type of pressEvents) document.addEventListener(type, block, true);
      document.documentElement.style.setProperty('cursor', 'crosshair');
      state.stop = stop;
      return { done: true };
    }
    case 'clear':
      clear();
      return { done: true };
  }
}
