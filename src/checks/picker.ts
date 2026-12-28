import { browser } from 'wxt/browser';

import { redactSnippet } from '../audit/redact.ts';
import type { PickedElement } from '../audit/types.ts';
import { pageTool } from './page-tool.ts';
import type { PageToolCommand, PageToolResult, PickerMessage, RawElement } from './page-tool.ts';

/** An element as the extension keeps it: the snippet redacted before it is saved. */
export function toPicked(raw: RawElement): PickedElement {
  return {
    selector: raw.selector,
    xpath: raw.xpath,
    html: redactSnippet(raw.html),
    ...(raw.name ? { name: raw.name } : {}),
    role: raw.role,
  };
}

/** Runs a page tool command in the tab's top frame. */
export async function runPageTool(
  tabId: number,
  command: PageToolCommand,
): Promise<PageToolResult> {
  const [injection] = await browser.scripting.executeScript({
    target: { tabId },
    func: pageTool,
    args: [command],
  });
  if (!injection?.result) throw new Error('The page did not answer.');
  return injection.result;
}

/** An element picked on the page, or a message saying why none was. */
export type PickOutcome = { element: PickedElement } | { error: string };

function outcome(result: PageToolResult): PickOutcome {
  if ('element' in result) return { element: toPicked(result.element) };
  if ('error' in result) return { error: result.error };
  return { error: 'No element was picked.' };
}

export async function pickFocused(tabId: number): Promise<PickOutcome> {
  return outcome(await runPageTool(tabId, { kind: 'focused' }));
}

export async function pickBySelector(tabId: number, selector: string): Promise<PickOutcome> {
  return outcome(await runPageTool(tabId, { kind: 'selector', selector }));
}

export async function moveFrom(
  tabId: number,
  selector: string,
  direction: 'parent' | 'first-child' | 'next' | 'previous',
): Promise<PickOutcome> {
  return outcome(await runPageTool(tabId, { kind: 'move', selector, direction }));
}

export async function highlight(tabId: number, selector: string): Promise<PickOutcome> {
  return outcome(await runPageTool(tabId, { kind: 'highlight', selector }));
}

export async function clearOverlay(tabId: number): Promise<void> {
  await runPageTool(tabId, { kind: 'clear' });
}

/**
 * Turns on the mouse picker in the tab and waits until the auditor clicks
 * an element or presses Escape on the page.
 */
export async function pickWithMouse(tabId: number): Promise<PickOutcome> {
  let listener: ((message: unknown) => void) | undefined;
  const picked = new Promise<PickOutcome>((resolve) => {
    listener = (message: unknown) => {
      const m = message as PickerMessage | undefined;
      if (m?.type === 'acessivo-audit/picked') {
        resolve({ element: toPicked(m.element) });
      } else if (m?.type === 'acessivo-audit/pick-cancelled') {
        resolve({ error: 'Picking was stopped.' });
      }
    };
    browser.runtime.onMessage.addListener(listener);
  });
  try {
    await runPageTool(tabId, { kind: 'start-picker' });
    return await picked;
  } finally {
    if (listener) browser.runtime.onMessage.removeListener(listener);
  }
}
