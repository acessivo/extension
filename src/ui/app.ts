import type { Db } from '../storage/db.ts';
import type { CaptureMessage } from '../tools/capture.ts';
import { h, replace } from './dom.ts';

/** The screens of the side panel. */
export type View =
  | { name: 'list' }
  | { name: 'new' }
  | { name: 'audit'; id: string; focus?: string }
  | { name: 'page'; id: string; pageId: string; focus?: string }
  | {
      name: 'finding';
      id: string;
      pageId: string;
      findingId?: string;
      /** The fingerprint of the automated result it confirms. */
      fromIssue?: string;
      /** A criterion to start with. */
      criterion?: string;
    };

export interface App {
  db: Db;
  /** Shows a screen, moves focus to its main heading, or to the element with the id in focus. */
  show(view: View): Promise<void>;
  /** Says something to screen reader users, and shows it, without moving focus. */
  announce(message: string): void;
  /** Runs when the current screen is replaced: to remove its listeners and free its images. */
  onLeave(cleanup: () => void): void;
  /**
   * What the current screen does when a screenshot is taken from the page;
   * cleared when the screen changes. Without one, the screenshot is only announced.
   */
  onCapture: ((message: CaptureMessage) => void) | undefined;
}

export type Render = (app: App, view: View) => Promise<Node[]>;

/**
 * The side panel: one screen at a time in main, a status message area that
 * screen readers announce, and focus moved to the new screen's heading so
 * keyboard and screen reader users know the screen changed.
 */
export function startApp(options: {
  db: Db;
  main: HTMLElement;
  status: HTMLElement;
  render: Render;
}): App {
  const { main, status, render } = options;
  let clear: number | undefined;
  let cleanups: (() => void)[] = [];
  const app: App = {
    db: options.db,
    onCapture: undefined,
    onLeave(cleanup) {
      cleanups.push(cleanup);
    },
    async show(view) {
      const leaving = cleanups;
      cleanups = [];
      app.onCapture = undefined;
      for (const cleanup of leaving) cleanup();
      const nodes = await render(app, view);
      replace(main, ...nodes);
      const heading = main.querySelector('h1');
      document.title = heading?.textContent
        ? `${heading.textContent} - Acessivo Audit`
        : 'Acessivo Audit';
      const target =
        ('focus' in view && view.focus ? document.getElementById(view.focus) : null) ?? heading;
      if (target) {
        if (!target.hasAttribute('tabindex') && !isFocusable(target))
          target.setAttribute('tabindex', '-1');
        target.focus();
      }
    },
    announce(message) {
      window.clearTimeout(clear);
      // Emptied first so the same message twice is still announced.
      replace(status);
      window.setTimeout(() => {
        replace(status, h('p', {}, message));
      }, 50);
      clear = window.setTimeout(() => {
        replace(status);
      }, 15_000);
    },
  };
  return app;
}

function isFocusable(el: Element): boolean {
  return el.matches('a[href], button, input, select, textarea, summary, [tabindex]');
}
