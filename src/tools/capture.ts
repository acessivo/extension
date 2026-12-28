/**
 * Screenshots of the visible tab, taken from the page with a keyboard
 * shortcut or the context menu (EXTENSION.md section 8 and the milestone 1
 * notes): the names shared by the manifest, the background and the side
 * panel.
 */

/** The extension command, in the manifest's commands. */
export const CAPTURE_COMMAND = 'take-screenshot';

/** The suggested shortcut; the auditor can change it in the browser's settings. */
export const CAPTURE_SHORTCUT = 'Alt+Shift+S';

/** The context menu item's id. */
export const CAPTURE_MENU_ID = 'take-screenshot';

/** What the background tells the side panel after a screenshot. */
export type CaptureMessage =
  { type: 'capture-added'; id: string } | { type: 'capture-failed'; message: string };

export const captureMessage = {
  added: (id: string): CaptureMessage => ({ type: 'capture-added', id }),
  failed: (message: string): CaptureMessage => ({ type: 'capture-failed', message }),
};

export function isCaptureMessage(value: unknown): value is CaptureMessage {
  if (typeof value !== 'object' || value === null || !('type' in value)) return false;
  return value.type === 'capture-added' || value.type === 'capture-failed';
}
