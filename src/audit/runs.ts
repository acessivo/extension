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
import { scanIssuesOn, scannedPage } from './scan.ts';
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
 * The URL a page's automated results are fingerprinted with: the scanned
 * page's, when the page is linked to one, so results from the browser
 * match the scan's even when the audited page's address differs.
 */
export function fingerprintUrl(audit: Audit, page: AuditPage): string {
  return scannedPage(audit, page)?.url ?? page.url;
}

/** Two results with the same fingerprint, from the scan and the browser, as one. */
function combine(a: Omit<Issue, 'id'>, b: Omit<Issue, 'id'>): Omit<Issue, 'id'> {
  const nodes = new Map(a.nodes.map((n) => [n.fingerprint, n]));
  for (const n of b.nodes) {
    const known = nodes.get(n.fingerprint);
    nodes.set(
      n.fingerprint,
      known ? { ...known, states: [...new Set([...known.states, ...n.states])] } : n,
    );
  }
  return { ...a, states: [...new Set([...a.states, ...b.states])], nodes: [...nodes.values()] };
}

/**
 * The automated results of a page, from the scan it is linked to and from
 * every run in the browser, merged across states and placed with
 * fingerprints exactly as the scanner does, so they can be compared with a
 * scan of the same page. A result found by both is shown once, with the
 * states of both.
 */
export function pageIssues(audit: Audit, page: AuditPage): Issue[] {
  const number = pageNumber(audit, page.id);
  const merged = mergeStates(page.runs.map((r) => ({ state: r.state, issues: r.issues })));
  const fromBrowser = placeIssues(merged, number, fingerprintUrl(audit, page));
  const scanned = scannedPage(audit, page);
  const fromScan =
    scanned && audit.scan
      ? scanIssuesOn(audit.scan.results, scanned.number).map((i) => ({ ...i, page: number }))
      : [];
  const byFingerprint = new Map<string, Omit<Issue, 'id'>>();
  for (const issue of [...fromScan, ...fromBrowser]) {
    const known = byFingerprint.get(issue.fingerprint);
    byFingerprint.set(issue.fingerprint, known ? combine(known, issue) : issue);
  }
  return orderIssues([...byFingerprint.values()]);
}

/**
 * What automation says about each criterion in scope on this page, never a
 * pass: "no-failures-found" at best (EXTENSION.md section 3).
 */
export function automatedCriteria(audit: Audit, page: AuditPage): CriterionResult[] {
  const rulesByCriterion = new Map<string, Set<string>>();
  const add = (criterion: string, rule: string) => {
    rulesByCriterion.set(criterion, (rulesByCriterion.get(criterion) ?? new Set()).add(rule));
  };
  for (const rule of new Set(page.runs.flatMap((r) => r.applied))) {
    for (const c of axeRule(rule)?.criteria ?? []) add(c, rule);
  }
  // The scan keeps the rules that applied per criterion across the site,
  // not per page: they stand for a scanned page's, which at worst shows
  // "no failures found" where a rule had nothing to test on that page.
  if (scannedPage(audit, page)?.status === 'scanned') {
    for (const c of audit.scan?.results.criteria ?? []) for (const r of c.rules) add(c.id, r);
  }
  return criteriaResults(
    audit.selection.wcagVersion,
    audit.selection.level,
    pageIssues(audit, page),
    new Map([...rulesByCriterion].map(([c, rules]) => [c, [...rules]])),
  );
}
