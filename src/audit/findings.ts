import {
  auditFingerprintUrl,
  auditPageIssues,
  compareCriteria,
  criteriaInScope,
  issueFingerprint,
  normalizeSelector,
} from '../scanner.ts';
import type { Impact, Issue } from '../scanner.ts';
import { redactSnippet } from './redact.ts';
import type { Audit, AuditPage, Finding, PickedElement, Review } from './types.ts';

export const SEVERITY_LABELS: Record<Impact, string> = {
  critical: 'Critical',
  serious: 'Serious',
  moderate: 'Moderate',
  minor: 'Minor',
};

/** A finding with nothing filled in yet, on one page. */
export function emptyFinding(options: {
  pageIds: string[];
  criteria?: string[];
  foundWith?: string;
  now?: Date;
  id?: string;
}): Finding {
  const time = (options.now ?? new Date()).toISOString();
  return {
    id: options.id ?? crypto.randomUUID(),
    criteria: options.criteria ?? [],
    pageIds: options.pageIds,
    elements: [],
    title: '',
    description: '',
    userImpact: '',
    severity: 'serious',
    foundWith: options.foundWith ?? '',
    steps: '',
    recommendation: '',
    transcript: '',
    evidence: [],
    // Set by saveFinding, from what the finding holds by then.
    fingerprint: '',
    createdAt: time,
    updatedAt: time,
  };
}

/**
 * A finding pre-filled from an automated result, for the auditor to edit
 * (EXTENSION.md section 5, step 4): its criteria, elements, severity and
 * the engine's description and fixes. A result from a scan keeps its
 * element screenshots, and a site-wide one starts on every page of the
 * audit linked to a scanned page it was found on.
 */
export function findingFromIssue(
  issue: Issue,
  page: AuditPage,
  options: { now?: Date; audit?: Audit } = {},
): Finding {
  const fixes = [...new Set(issue.nodes.map((n) => n.summary).filter(Boolean))];
  const screenshots = options.audit?.scan?.evidence ?? {};
  return {
    ...emptyFinding({
      pageIds: options.audit ? issuePages(options.audit, issue, page.id) : [page.id],
      criteria: issue.criteria,
      ...(options.now ? { now: options.now } : {}),
    }),
    title: issue.help,
    description: issue.description,
    severity: issue.impact ?? 'serious',
    foundWith: `Automated checks: ${issue.engine} rule ${issue.ruleId}`,
    recommendation: [...fixes, `More: ${issue.helpUrl}`].join('\n\n'),
    elements: issue.nodes.map((n): PickedElement => {
      const shot = n.screenshot ? screenshots[n.screenshot] : undefined;
      return {
        selector: n.selector,
        ...(n.xpath ? { xpath: n.xpath } : {}),
        html: redactSnippet(n.html),
        ...(shot ? { screenshot: shot } : {}),
      };
    }),
    fromIssue: issue.fingerprint,
  };
}

/** What makes two results the same kind of result, whatever the page, as the scanner groups them. */
function kindKey(
  i: Pick<Issue, 'engine' | 'ruleId' | 'outcome' | 'criteria' | 'component'>,
): string {
  return [i.engine, i.ruleId, i.outcome, i.criteria.join(','), i.component ?? ''].join('\u0000');
}

/** What makes two elements on different pages the same element, as the scanner groups them. */
function elementKey(n: { selector: string; html: string }): string {
  return [normalizeSelector(n.selector), n.html.replace(/\s+/g, ' ').trim()].join('\u0000');
}

/**
 * The same automated result on another page of the audit: the same
 * fingerprint (a site-wide result of the scan), or, following the
 * scanner's site-wide grouping, the same kind of result on at least one of
 * the same elements, such as a header logo found on every page checked in
 * the browser.
 */
export function sameIssueOn(audit: Audit, page: AuditPage, issue: Issue): Issue | undefined {
  return matchIssue(auditPageIssues(audit, page), issue);
}

/** The result among others that is the same as this one (see sameIssueOn). */
export function matchIssue(candidates: Issue[], issue: Issue): Issue | undefined {
  const elements = new Set(issue.nodes.map(elementKey));
  const kind = kindKey(issue);
  return candidates.find(
    (i) =>
      i.fingerprint === issue.fingerprint ||
      (kindKey(i) === kind && i.nodes.some((n) => elements.has(elementKey(n)))),
  );
}

/**
 * The audit pages an automated result is on: the page it was opened from,
 * and every other page where the same result was found (sameIssueOn), in
 * the audit's order, so a problem in a shared header is recorded once.
 */
export function issuePages(audit: Audit, issue: Issue, pageId: string): string[] {
  return audit.pages
    .filter((p) => p.id === pageId || sameIssueOn(audit, p, issue) !== undefined)
    .map((p) => p.id);
}

/**
 * A stable identity for a finding, built like the scanner's issue
 * fingerprints (EXTENSION.md section 5, step 4), so a retest can match it:
 * the automated result it confirms, when it confirms one; otherwise its
 * criteria, its first element's normalized selector, and the path of its
 * first page, or none for a finding on several pages, as for a site-wide
 * issue.
 */
export function findingFingerprint(audit: Audit, finding: Finding): string {
  if (finding.fromIssue) return finding.fromIssue;
  const first = audit.pages.find((p) => finding.pageIds.includes(p.id));
  const siteWide = finding.pageIds.length > 1;
  return issueFingerprint(
    'manual',
    finding.elements[0] ? normalizeSelector(finding.elements[0].selector) : '',
    'fail',
    [...finding.criteria].sort(compareCriteria),
    first ? auditFingerprintUrl(audit, first) : '',
    undefined,
    siteWide,
  );
}

/**
 * Criteria typed by the auditor, such as "1.1.1, 4.1.2", checked against
 * the audit's scope and put in order.
 */
export function parseCriteria(
  text: string,
  audit: Pick<Audit, 'selection'>,
): { ids: string[]; unknown: string[] } {
  const inScope = new Set(
    criteriaInScope(audit.selection.wcagVersion, audit.selection.level).map((c) => c.id),
  );
  const words = text.split(/[\s,;]+/).filter(Boolean);
  const ids = [...new Set(words.filter((w) => inScope.has(w)))].sort(compareCriteria);
  const unknown = words.filter((w) => !inScope.has(w));
  return { ids, unknown };
}

/** The audit with a finding added, or changed when it is already there, with its fingerprint. */
export function saveFinding(audit: Audit, finding: Finding, now: Date = new Date()): Audit {
  const changed = {
    ...finding,
    fingerprint: findingFingerprint(audit, finding),
    updatedAt: now.toISOString(),
  };
  const exists = audit.findings.some((f) => f.id === finding.id);
  return {
    ...audit,
    findings: exists
      ? audit.findings.map((f) => (f.id === finding.id ? changed : f))
      : [...audit.findings, changed],
  };
}

/** Deletes a finding, and the reviews that confirmed an automated result as it. */
export function deleteFinding(audit: Audit, findingId: string): Audit {
  return {
    ...audit,
    findings: audit.findings.filter((f) => f.id !== findingId),
    reviews: audit.reviews.filter((r) => r.findingId !== findingId),
  };
}

export function findFinding(audit: Audit, findingId: string): Finding | undefined {
  return audit.findings.find((f) => f.id === findingId);
}

/** The findings on a page, in the order they were recorded. */
export function pageFindings(audit: Audit, pageId: string): Finding[] {
  return audit.findings.filter((f) => f.pageIds.includes(pageId));
}

/** What the auditor decided about an automated result, if anything. */
export function reviewFor(audit: Audit, pageId: string, fingerprint: string): Review | undefined {
  return audit.reviews.find((r) => r.pageId === pageId && r.fingerprint === fingerprint);
}

/** The audit with a decision about an automated result, replacing an earlier one. */
export function setReview(
  audit: Audit,
  review: Omit<Review, 'decidedAt'>,
  now: Date = new Date(),
): Audit {
  const decided: Review = { ...review, reason: review.reason.trim(), decidedAt: now.toISOString() };
  return {
    ...audit,
    reviews: [
      ...audit.reviews.filter(
        (r) => !(r.pageId === review.pageId && r.fingerprint === review.fingerprint),
      ),
      decided,
    ],
  };
}

/** Undoes a decision about an automated result; a finding made from it is kept. */
export function clearReview(audit: Audit, pageId: string, fingerprint: string): Audit {
  return {
    ...audit,
    reviews: audit.reviews.filter((r) => !(r.pageId === pageId && r.fingerprint === fingerprint)),
  };
}
