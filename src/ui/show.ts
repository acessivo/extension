import type { AuditPage } from '../audit/types.ts';
import { highlight } from '../checks/picker.ts';
import { currentWebPage, samePage } from '../tabs.ts';
import type { App } from './app.ts';
import { h, hidden } from './dom.ts';

/**
 * Outlines an element on the live page, when the tab in front of the
 * auditor shows the page (EXTENSION.md section 8, "Highlight").
 */
export async function showOnPage(app: App, page: AuditPage, selector: string): Promise<void> {
  const tab = await currentWebPage();
  if (!tab || !samePage(tab.url, page.url)) {
    app.announce(`Open ${page.url} in a tab first.`);
    return;
  }
  const result = await highlight(tab.tabId, selector).catch((error: unknown) => ({
    error: error instanceof Error ? error.message : String(error),
  }));
  app.announce('error' in result ? result.error : 'Outlined on the page.');
}

/** A "Show on the page" button for an element, naming it for screen reader users. */
export function showButton(app: App, page: AuditPage, selector: string, what = selector) {
  return h(
    'button',
    {
      type: 'button',
      onclick: () => void showOnPage(app, page, selector),
    },
    'Show on the page',
    hidden(` ${what}`),
  );
}
