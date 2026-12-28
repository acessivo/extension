import { inScope, newPage } from './audit.ts';
import type { Audit, AuditPage, PageGate, SampleReason } from './types.ts';

/** How each sample reason is named in the interface and reports, in WCAG-EM terms. */
export const SAMPLE_REASON_LABELS: Record<SampleReason, string> = {
  common: 'Common page',
  essential: 'Essential functionality',
  template: 'Page type or template',
  process: 'Step in a process',
  random: 'Random sample',
  other: 'Other reason',
};

/** How each gate is named in the interface and reports. */
export const GATE_LABELS: Record<PageGate, string> = {
  'sign-in': 'Needs a sign-in',
  paywall: 'Behind a paywall or subscription',
  'earlier-steps': 'Needs earlier steps, such as a form or a basket',
};

export type AddPageResult =
  { ok: true; audit: Audit; page: AuditPage } | { ok: false; reason: 'not-web' | 'out-of-scope' };

/**
 * Adds the page in a tab to the audit, in the sample. Pages may share a URL,
 * since steps of a process or states of a single page application often do.
 */
export function addPage(
  audit: Audit,
  tab: { url: string; title: string },
  options: { reachedBy?: string; gates?: PageGate[]; now?: Date; id?: string } = {},
): AddPageResult {
  let url: URL;
  try {
    url = new URL(tab.url);
  } catch {
    return { ok: false, reason: 'not-web' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return { ok: false, reason: 'not-web' };
  if (!inScope(audit, url.href)) return { ok: false, reason: 'out-of-scope' };
  url.hash = '';
  const page = {
    ...newPage({
      url: url.href,
      title: tab.title.trim() || url.pathname,
      ...(options.reachedBy ? { reachedBy: options.reachedBy.trim() } : {}),
      ...(options.now ? { now: options.now } : {}),
      ...(options.id ? { id: options.id } : {}),
    }),
    gates: options.gates ?? [],
  };
  return { ok: true, audit: { ...audit, pages: [...audit.pages, page] }, page };
}

export function findPage(audit: Audit, pageId: string): AuditPage | undefined {
  return audit.pages.find((p) => p.id === pageId);
}

/** The audit with one page changed. */
export function updatePage(
  audit: Audit,
  pageId: string,
  change: Partial<
    Pick<AuditPage, 'title' | 'reachedBy' | 'gates' | 'inSample' | 'reasons' | 'reasonNote'>
  >,
): Audit {
  return {
    ...audit,
    pages: audit.pages.map((p) => (p.id === pageId ? { ...p, ...change } : p)),
  };
}

/**
 * Whether a page can be deleted rather than taken out of the sample: only
 * when nothing was recorded on it, so no result is ever lost
 * (EXTENSION.md section 5, step 3).
 */
export function canDeletePage(audit: Audit, pageId: string): boolean {
  const page = findPage(audit, pageId);
  if (!page) return false;
  return (
    page.runs.length === 0 &&
    Object.keys(page.results).length === 0 &&
    !audit.findings.some((f) => f.pageIds.includes(pageId)) &&
    !audit.reviews.some((r) => r.pageId === pageId)
  );
}

export function deletePage(audit: Audit, pageId: string): Audit {
  if (!canDeletePage(audit, pageId))
    throw new Error('This page has results and cannot be deleted.');
  return { ...audit, pages: audit.pages.filter((p) => p.id !== pageId) };
}

/** Whether the page needs the auditor's own signed-in session. */
export function isSignedIn(page: Pick<AuditPage, 'gates'>): boolean {
  return page.gates.includes('sign-in');
}

/** The pages in the sample, in the order they were added. */
export function samplePages(audit: Audit): AuditPage[] {
  return audit.pages.filter((p) => p.inSample);
}
