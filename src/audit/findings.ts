import { compareCriteria, criteriaInScope } from '../scanner.ts';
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
  options: { now?: Date; audit?: Pick<Audit, 'pages' | 'scan'> } = {},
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

/**
 * The audit pages an automated result is on: the page it was opened from,
 * and for a site-wide result from a scan, every page linked to a scanned
 * page it was found on, in the audit's order.
 */
export function issuePages(
  audit: Pick<Audit, 'pages'>,
  issue: Pick<Issue, 'pages'>,
  pageId: string,
): string[] {
  const scanned = new Set(issue.pages ?? []);
  return audit.pages
    .filter((p) => p.id === pageId || (p.scanPage !== undefined && scanned.has(p.scanPage)))
    .map((p) => p.id);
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

/** The audit with a finding added, or changed when it is already there. */
export function saveFinding(audit: Audit, finding: Finding, now: Date = new Date()): Audit {
  const changed = { ...finding, updatedAt: now.toISOString() };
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
