import { browser } from 'wxt/browser';

/**
 * Host access, asked for at run time for the origins of an audit only
 * (EXTENSION.md section 9). The manifest lists every http and https site as
 * optional, which shows no warning at install and grants nothing.
 */

/** Which of the patterns the extension has access to. */
export async function grantedPatterns(patterns: string[]): Promise<Set<string>> {
  const checks = await Promise.all(
    patterns.map(async (p) => [p, await browser.permissions.contains({ origins: [p] })] as const),
  );
  return new Set(checks.filter(([, ok]) => ok).map(([p]) => p));
}

/**
 * Asks the auditor for access to the patterns. Call it straight from a click
 * or key press, before anything is awaited: browsers only show the prompt in
 * response to the user's own action.
 */
export function requestPatterns(patterns: string[]): Promise<boolean> {
  if (patterns.length === 0) return Promise.resolve(true);
  return browser.permissions.request({ origins: patterns });
}

export function removePatterns(patterns: string[]): Promise<boolean> {
  if (patterns.length === 0) return Promise.resolve(true);
  return browser.permissions.remove({ origins: patterns });
}
