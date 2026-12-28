import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type * as Axe from 'axe-core';
import type { Page } from 'playwright';

export const root = new URL('../../', import.meta.url);

/** The built extension for a browser, as WXT writes it; chrome-e2e is the end-to-end test build. */
export function extensionDir(browser: 'chrome' | 'chrome-e2e' | 'firefox'): string {
  const dir = browser === 'chrome-e2e' ? 'chrome-mv3-e2e' : `${browser}-mv3`;
  return fileURLToPath(new URL(`.output/${dir}/`, root));
}

export function readManifest(browser: 'chrome' | 'firefox'): Record<string, unknown> {
  return JSON.parse(
    readFileSync(new URL(`.output/${browser}-mv3/manifest.json`, root), 'utf8'),
  ) as Record<string, unknown>;
}

export interface KnownPage {
  path: string;
  signedIn: boolean;
  failures: string[];
}

export const knownPages: KnownPage[] = (
  JSON.parse(readFileSync(new URL('fixtures/known-issues.json', root), 'utf8')) as {
    pages: KnownPage[];
  }
).pages;

const axeSource = readFileSync(new URL('node_modules/axe-core/axe.min.js', root), 'utf8');

/** The WCAG 2.2 AA tags, as the scanner uses them. */
const WCAG22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Runs axe-core on the page and returns the ids of the rules that fail. */
export async function axeFailures(page: Page): Promise<string[]> {
  // Evaluated rather than added as a script element, so pages with a strict
  // Content Security Policy, such as the extension's own, can be checked.
  await page.evaluate(axeSource);
  const ids = await page.evaluate(async (tags) => {
    const axe = (window as unknown as { axe: typeof Axe }).axe;
    const results = await axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return results.violations.map((v) => v.id);
  }, WCAG22_AA);
  return ids.sort();
}
