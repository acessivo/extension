import { criteriaInScope, criterionName, wcagData } from '../scanner.ts';
import type { Criterion, CriterionResult, CriterionStatus } from '../scanner.ts';
import { automatedCriteria } from './runs.ts';
import { MANUAL_RESULTS } from './types.ts';
import type { Audit, AuditPage, CriterionRecord, ManualResult } from './types.ts';

export const MANUAL_RESULT_LABELS: Record<ManualResult, string> = {
  pass: 'Pass',
  fail: 'Fail',
  'not-applicable': 'Not applicable',
  'not-tested': 'Not tested',
};

/** What automation says, worded so that it is never read as a pass (EXTENSION.md section 3). */
export const AUTOMATED_STATUS_LABELS: Record<CriterionStatus, string> = {
  fail: 'failures found',
  'needs-review': 'items to review',
  'no-failures-found': 'no failures found, which is not a pass',
  'not-tested': 'not tested by automation',
  'satisfied-by-errata': 'always satisfied in HTML, by the W3C errata',
};

export interface ChecklistItem {
  criterion: Criterion;
  name: string;
  automated: CriterionResult;
  /** The auditor's result; "not-tested" until they record one. */
  result: ManualResult;
  notes: string;
  updatedAt?: string;
}

export interface ChecklistGroup {
  principle: { id: string; name: string };
  guidelines: { id: string; name: string; items: ChecklistItem[] }[];
}

/**
 * Every success criterion in scope for the page, grouped by principle and
 * guideline, with what automation found and what the auditor recorded
 * (EXTENSION.md section 5, step 4).
 */
export function checklist(audit: Audit, page: AuditPage): ChecklistGroup[] {
  const { wcagVersion, level } = audit.selection;
  const automated = new Map(automatedCriteria(audit, page).map((c) => [c.id, c]));
  const data = wcagData();
  const items = criteriaInScope(wcagVersion, level).map((c): ChecklistItem => {
    const record = page.results[c.id];
    const auto = automated.get(c.id);
    if (!auto) throw new Error(`No automated status for ${c.id}`);
    return {
      criterion: c,
      name: criterionName(c, wcagVersion),
      automated: auto,
      result: record?.result ?? 'not-tested',
      notes: record?.notes ?? '',
      ...(record ? { updatedAt: record.updatedAt } : {}),
    };
  });
  return data.principles
    .map((principle) => ({
      principle,
      guidelines: data.guidelines
        .filter((g) => g.principle === principle.id)
        .map((g) => ({
          id: g.id,
          name: g.name,
          items: items.filter((i) => i.criterion.guideline === g.id),
        }))
        .filter((g) => g.items.length > 0),
    }))
    .filter((p) => p.guidelines.length > 0);
}

/** How many criteria have each result on the page. */
export function progress(
  groups: ChecklistGroup[],
): Record<ManualResult, number> & { total: number } {
  const counts = Object.fromEntries(MANUAL_RESULTS.map((r) => [r, 0])) as Record<
    ManualResult,
    number
  >;
  let total = 0;
  for (const g of groups)
    for (const gl of g.guidelines)
      for (const i of gl.items) {
        counts[i.result] += 1;
        total += 1;
      }
  return { ...counts, total };
}

/** The audit with the auditor's result for one criterion on one page. */
export function setResult(
  audit: Audit,
  pageId: string,
  criterionId: string,
  record: Omit<CriterionRecord, 'updatedAt'>,
  now: Date = new Date(),
): Audit {
  return {
    ...audit,
    pages: audit.pages.map((p) =>
      p.id === pageId
        ? {
            ...p,
            results: {
              ...p.results,
              [criterionId]: {
                ...record,
                notes: record.notes.trim(),
                updatedAt: now.toISOString(),
              },
            },
          }
        : p,
    ),
  };
}
