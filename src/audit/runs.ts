import {
  IN_BROWSER_STATE,
  axeRule,
  criteriaResults,
  isStateName,
  mergeStates,
  orderIssues,
  placeIssues,
} from '../scanner.ts';
import type { CriterionResult, InBrowserStateName, Issue } from '../scanner.ts';
import type { Audit, AuditPage, PageRun } from './types.ts';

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

/** The page's number in the audit, from 1, as the scanner's model numbers pages. */
export function pageNumber(audit: Audit, pageId: string): number {
  return audit.pages.findIndex((p) => p.id === pageId) + 1;
}

/**
 * The automated results of a page, from every run, merged across states and
 * placed with fingerprints exactly as the scanner does, so they can be
 * compared with a scan of the same page.
 */
export function pageIssues(audit: Audit, page: AuditPage): Issue[] {
  const merged = mergeStates(page.runs.map((r) => ({ state: r.state, issues: r.issues })));
  return orderIssues(placeIssues(merged, pageNumber(audit, page.id), page.url));
}

/**
 * What automation says about each criterion in scope on this page, never a
 * pass: "no-failures-found" at best (EXTENSION.md section 3).
 */
export function automatedCriteria(audit: Audit, page: AuditPage): CriterionResult[] {
  const rulesByCriterion = new Map<string, string[]>();
  for (const rule of new Set(page.runs.flatMap((r) => r.applied))) {
    for (const c of axeRule(rule)?.criteria ?? []) {
      rulesByCriterion.set(c, [...(rulesByCriterion.get(c) ?? []), rule]);
    }
  }
  return criteriaResults(
    audit.selection.wcagVersion,
    audit.selection.level,
    pageIssues(audit, page),
    rulesByCriterion,
  );
}
