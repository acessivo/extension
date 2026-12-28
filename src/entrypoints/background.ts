import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

import { openAuditDb, saveCapture } from '../storage/db.ts';
import { CAPTURE_COMMAND, CAPTURE_MENU_ID, captureMessage } from '../tools/capture.ts';
import type { CaptureMessage } from '../tools/capture.ts';
import { dataUrlToBlob } from '../tools/redaction.ts';

/** Firefox's sidebar, which Chrome's types do not describe. */
interface SidebarAction {
  toggle(): Promise<void>;
  open(): Promise<void>;
}

const sidebar = (): SidebarAction =>
  (browser as unknown as { sidebarAction: SidebarAction }).sidebarAction;

interface CaptureTab {
  windowId?: number | undefined;
  url?: string | undefined;
  title?: string | undefined;
}

/**
 * Opens the audit interface next to the page. Called straight from the
 * shortcut or menu click, before anything is awaited, since browsers only
 * open side panels in response to the user's own action.
 */
function openPanel(tab: CaptureTab): void {
  const opened = import.meta.env.FIREFOX
    ? sidebar().open()
    : tab.windowId !== undefined
      ? browser.sidePanel.open({ windowId: tab.windowId })
      : Promise.resolve();
  opened.catch(() => {
    // Already open, or the browser refused: the screenshot is kept anyway.
  });
}

/** Tells an open side panel; nobody may be listening. */
function tell(message: CaptureMessage): void {
  browser.runtime.sendMessage(message).catch(() => undefined);
}

/**
 * Takes a screenshot of the visible part of the tab and keeps it until the
 * auditor attaches it to a finding (EXTENSION.md section 8). Only possible
 * here: the shortcut and the menu item grant activeTab for this tab, which
 * captureVisibleTab needs, while access to the site does not (milestone 1
 * notes).
 */
async function capture(tab: CaptureTab | undefined): Promise<void> {
  if (tab?.windowId === undefined) {
    tell(captureMessage.failed('There is no tab to take a screenshot of.'));
    return;
  }
  openPanel(tab);
  try {
    const url = await browser.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    const id = crypto.randomUUID();
    const db = await openAuditDb();
    await saveCapture(db, {
      id,
      type: 'image/png',
      data: dataUrlToBlob(url),
      url: tab.url ?? '',
      title: tab.title ?? '',
      takenAt: new Date().toISOString(),
    });
    db.close();
    tell(captureMessage.added(id));
  } catch (error: unknown) {
    tell(
      captureMessage.failed(
        `The screenshot could not be taken: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  }
}

export default defineBackground(() => {
  // The toolbar button opens the audit interface: the side panel in Chrome
  // and Edge, the sidebar in Firefox.
  if (import.meta.env.FIREFOX) {
    browser.action.onClicked.addListener(() => {
      void sidebar().toggle();
    });
  } else {
    browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((error: unknown) => {
      console.error('Could not set the side panel to open from the toolbar button.', error);
    });
  }

  // Menu items outlive the service worker, so they are made once per
  // installation or update, replacing any left from before.
  browser.runtime.onInstalled.addListener(() => {
    void browser.contextMenus.removeAll().then(() => {
      browser.contextMenus.create({
        id: CAPTURE_MENU_ID,
        title: 'Take a screenshot for the audit',
        contexts: ['all'],
      });
    });
  });
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === CAPTURE_MENU_ID) void capture(tab);
  });
  browser.commands.onCommand.addListener((command, tab) => {
    if (command === CAPTURE_COMMAND) void capture(tab);
  });
});
