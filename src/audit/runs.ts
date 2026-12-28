import { IN_BROWSER_STATE, isStateName } from '../scanner.ts';
import type { InBrowserStateName } from '../scanner.ts';
import type { Audit, PageRun } from './types.ts';

/**
 * The state name for a run, from what the auditor set up: "in-browser" for
 * the page as it loaded, or "in-browser-" and lower case words from the
 * label ("in-browser-menu-expanded"), as the scanner's model asks
 * (EXTENSION.md section 6).
 */
export function stateFromLabel(label: string): InBrowserStateName {
  const words = label
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  if (!words) return IN_BROWSER_STATE;
  const name = `${IN_BROWSER_STATE}-${words.join('-')}` as const;
  if (!isStateName(name)) throw new Error(`No valid state name for the label: ${label}`);
  return name;
}

/** How a state is named in the interface and reports: "In the browser, menu expanded". */
export function stateTitle(run: Pick<PageRun, 'stateInfo'>): string {
  const label = run.stateInfo.label?.trim();
  return label ? `In the browser, ${label}` : 'In the browser';
}

// A page's automated results, from its scan and its runs merged by
// fingerprint, and what they say about each criterion, come from the
// scanner's core: auditPageIssues and auditPageCriteria.

/**
 * The audit with a run added to a page. A run in the same state replaces the
 * earlier one: it is the same set-up checked again.
 */
export function addRun(
  audit: Audit,
  pageId: string,
  run: PageRun,
): { audit: Audit; replaced: boolean } {
  let replaced = false;
  const pages = audit.pages.map((p) => {
    if (p.id !== pageId) return p;
    replaced = p.runs.some((r) => r.state === run.state);
    return { ...p, runs: [...p.runs.filter((r) => r.state !== run.state), run] };
  });
  return { audit: { ...audit, pages }, replaced };
}

export function deleteRun(audit: Audit, pageId: string, runId: string): Audit {
  return {
    ...audit,
    pages: audit.pages.map((p) =>
      p.id === pageId ? { ...p, runs: p.runs.filter((r) => r.id !== runId) } : p,
    ),
  };
}
