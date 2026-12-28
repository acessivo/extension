import { describe, expect, it } from 'vitest';

import type { Issue } from '../scanner.ts';
import { emptyDetails, makeSelection, newAudit } from './audit.ts';
import {
  clearReview,
  deleteFinding,
  emptyFinding,
  findingFromIssue,
  pageFindings,
  parseCriteria,
  reviewFor,
  saveFinding,
  setReview,
} from './findings.ts';
import { addPage } from './pages.ts';
import type { Audit } from './types.ts';

function audit(): Audit {
  const a = newAudit({
    details: { ...emptyDetails(), baseUrls: ['https://shop.example/'] },
    selection: makeSelection({ profiles: [] }),
    id: 'a',
  });
  const added = addPage(a, { url: 'https://shop.example/account', title: 'Account' }, { id: 'p1' });
  if (!added.ok) throw new Error('not added');
  return added.audit;
}

const issue: Issue = {
  id: 1,
  fingerprint: 'abc123',
  engine: 'axe-core',
  ruleId: 'label',
  outcome: 'fail',
  impact: 'critical',
  criteria: ['1.3.1', '4.1.2'],
  bestPractice: false,
  page: 1,
  pageUrl: 'https://shop.example/account',
  states: ['in-browser'],
  description: 'Ensures every form element has a label',
  help: 'Form elements must have labels',
  helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/label',
  nodes: [
    {
      selector: 'input[name="email"]',
      xpath: '/html/body/main/form/input[2]',
      html: '<input type="email" name="email" value="ana@example.com">',
      summary: 'Fix any of the following: Form element does not have an implicit label',
      states: ['in-browser'],
      fingerprint: 'n1',
    },
  ],
};

describe('findings', () => {
  it('are pre-filled from an automated result, with values redacted', () => {
    const a = audit();
    const f = findingFromIssue(issue, a.pages[0]!, { now: new Date('2026-12-28T00:00:00Z') });
    expect(f).toMatchObject({
      criteria: ['1.3.1', '4.1.2'],
      pageIds: ['p1'],
      title: 'Form elements must have labels',
      severity: 'critical',
      fromIssue: 'abc123',
      foundWith: 'Automated checks: axe-core rule label',
    });
    expect(f.elements[0]).toEqual({
      selector: 'input[name="email"]',
      xpath: '/html/body/main/form/input[2]',
      html: '<input type="email" name="email" value="[redacted]">',
    });
    expect(f.recommendation).toContain('implicit label');
    expect(f.recommendation).toContain('More: https://dequeuniversity.com/rules/axe/4.14/label');
  });

  it('are added, changed and deleted, with the reviews that made them', () => {
    let a = audit();
    const f = { ...emptyFinding({ pageIds: ['p1'], id: 'f1' }), title: 'Logo' };
    a = saveFinding(a, f);
    a = saveFinding(a, { ...f, title: 'Logo without alt' });
    expect(a.findings.map((x) => x.title)).toEqual(['Logo without alt']);
    expect(pageFindings(a, 'p1')).toHaveLength(1);
    a = setReview(a, {
      fingerprint: 'abc123',
      pageId: 'p1',
      decision: 'confirmed',
      reason: '',
      findingId: 'f1',
    });
    a = deleteFinding(a, 'f1');
    expect(a.findings).toEqual([]);
    expect(a.reviews).toEqual([]);
  });

  it('take criteria typed by the auditor, within the audit’s scope', () => {
    expect(parseCriteria('4.1.2, 1.1.1 1.1.1;2.4.12 x', audit())).toEqual({
      ids: ['1.1.1', '4.1.2'],
      unknown: ['2.4.12', 'x'],
    });
  });
});

describe('reviews of automated results', () => {
  it('keep one decision per result, which can be changed or undone', () => {
    let a = audit();
    a = setReview(
      a,
      { fingerprint: 'abc123', pageId: 'p1', decision: 'rejected', reason: ' a false positive ' },
      new Date('2026-12-28T00:00:00Z'),
    );
    expect(reviewFor(a, 'p1', 'abc123')).toEqual({
      fingerprint: 'abc123',
      pageId: 'p1',
      decision: 'rejected',
      reason: 'a false positive',
      decidedAt: '2026-12-28T00:00:00.000Z',
    });
    a = setReview(a, { fingerprint: 'abc123', pageId: 'p1', decision: 'passed', reason: '' });
    expect(a.reviews).toHaveLength(1);
    expect(reviewFor(a, 'p1', 'abc123')?.decision).toBe('passed');
    a = clearReview(a, 'p1', 'abc123');
    expect(reviewFor(a, 'p1', 'abc123')).toBeUndefined();
  });
});
