/**
 * Functions run inside the audited page with scripting.executeScript, in
 * the extension's isolated world, so the page's own scripts cannot read
 * what they return (EXTENSION.md section 10). Each is serialised on its
 * own: it must not use anything from outside its body. They only read the
 * page; none of them clicks, types or changes it.
 */

import type * as Axe from 'axe-core';
import type { AxeResults } from 'axe-core';

/** The page and the browser set-up, for the state's method record. */
export interface PageEnvironment {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  screen: { width: number; height: number };
  deviceScaleFactor: number;
  isMobile: boolean;
  hasTouch: boolean;
  colorScheme: 'light' | 'dark';
  reducedMotion: 'no-preference' | 'reduce';
  forcedColors: 'none' | 'active';
  userAgent: string;
}

export interface AxeRunResult {
  environment: PageEnvironment;
  axeVersion: string;
  violations: AxeResults['violations'];
  incomplete: AxeResults['incomplete'];
  inapplicable: string[];
}

/**
 * Runs the given axe-core rules on the document, once axe.min.js has been
 * injected into the page and its frames.
 */
export async function runAxeInPage(rules: string[]): Promise<AxeRunResult> {
  const axe = (window as unknown as { axe?: typeof Axe }).axe;
  if (!axe) throw new Error('axe-core is not loaded in the page.');
  const results = await axe.run(document, {
    runOnly: { type: 'rule', values: rules },
    xpath: true,
    resultTypes: ['violations', 'incomplete'],
  });
  const media = (query: string): boolean => window.matchMedia(query).matches;
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  // Copied through JSON so only plain data crosses back to the extension.
  return JSON.parse(
    JSON.stringify({
      environment: {
        url: location.href,
        title: document.title,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        screen: { width: window.screen.width, height: window.screen.height },
        deviceScaleFactor: window.devicePixelRatio,
        isMobile: nav.userAgentData?.mobile ?? navigator.userAgent.includes('Mobi'),
        hasTouch: navigator.maxTouchPoints > 0,
        colorScheme: media('(prefers-color-scheme: dark)') ? 'dark' : 'light',
        reducedMotion: media('(prefers-reduced-motion: reduce)') ? 'reduce' : 'no-preference',
        forcedColors: media('(forced-colors: active)') ? 'active' : 'none',
        userAgent: navigator.userAgent,
      },
      axeVersion: axe.version,
      violations: results.violations,
      incomplete: results.incomplete,
      inapplicable: results.inapplicable.map((r) => r.id),
    }),
  ) as AxeRunResult;
}

/** The address of the document it runs in: run in every frame the extension can reach. */
export function frameAddress(): string {
  return location.href;
}

/** The addresses of the frames in the document, as their elements give them. */
export function frameSources(): string[] {
  return [...document.querySelectorAll('iframe, frame')]
    .map((f) => (f as HTMLIFrameElement).src)
    .filter((src) => /^https?:/.test(src));
}
