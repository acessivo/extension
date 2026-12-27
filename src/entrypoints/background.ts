import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

/** Firefox's sidebar, which Chrome's types do not describe. */
interface SidebarAction {
  toggle(): Promise<void>;
}

export default defineBackground(() => {
  // The toolbar button opens the audit interface: the side panel in Chrome
  // and Edge, the sidebar in Firefox.
  if (import.meta.env.FIREFOX) {
    const { sidebarAction } = browser as unknown as { sidebarAction: SidebarAction };
    browser.action.onClicked.addListener(() => {
      void sidebarAction.toggle();
    });
  } else {
    browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((error: unknown) => {
      console.error('Could not set the side panel to open from the toolbar button.', error);
    });
  }
});
