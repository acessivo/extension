import { describe, expect, it } from 'vitest';

import { auditPageIssues } from '../scanner.ts';
import type { Issue } from '../scanner.ts';
import { emptyDetails, makeSelection, newAudit } from './audit.ts';
import {
  clearReview,
  deleteFinding,
  emptyFinding,
  findingFingerprint,
  findingFromIssue,
  issuePages,
  sameIssueOn,
  pageFindings,
  parseCriteria,
  reviewFor,
  saveFinding,
  setReview,
} from './findings.ts';
import { addPage } from './pages.ts';
import type { Audit, PageRun } from './types.ts';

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

/** A run in the browser with one image-alt result on the given elements. */
function run(nodes: { selector: string; html: string }[]): PageRun {
  return {
    id: crypto.randomUUID(),
    state: 'in-browser',
    applied: ['image-alt'],
    issues: [
      {
        engine: 'axe-core',
        ruleId: 'image-alt',
        outcome: 'fail',
        impact: 'critical',
        criteria: ['1.1.1'],
        bestPractice: false,
        description: 'Images need alt text',
        help: 'Images must have alternative text',
        helpUrl: 'https://example.com/image-alt',
        nodes: nodes.map((n) => ({ ...n, summary: 'Add alt text' })),
      },
    ],
  } as unknown as PageRun;
}

function twoPages(): Audit {
  let a = audit();
  const added = addPage(a, { url: 'https://shop.example/orders', title: 'Orders' }, { id: 'p2' });
  if (!added.ok) throw new Error('not added');
  a = added.audit;
  const logo = { selector: 'header > img.logo-3f9a2c1', html: '<img  class="logo">' };
  return {
    ...a,
    pages: [
      { ...a.pages[0]!, runs: [run([logo])] },
      {
        ...a.pages[1]!,
        runs: [
          run([
            { selector: 'header > img.logo-77be0d2', html: '<img class="logo">' },
            { selector: 'main img', html: '<img src="x.png">' },
          ]),
        ],
      },
    ],
  };
}

describe('the same result on several pages', () => {
  it('is matched on the shared element, as the scanner groups site-wide issues', () => {
    const a = twoPages();
    const [account, orders] = a.pages;
    const onAccount = auditPageIssues(a, account!)[0]!;
    const onOrders = sameIssueOn(a, orders!, onAccount);
    expect(onOrders?.ruleId).toBe('image-alt');
    // Each page keeps its own fingerprint, from its own address.
    expect(onOrders?.fingerprint).not.toBe(onAccount.fingerprint);
    expect(issuePages(a, onAccount, 'p1')).toEqual(['p1', 'p2']);
    expect(findingFromIssue(onAccount, account!, { audit: a }).pageIds).toEqual(['p1', 'p2']);
  });

  it('is not matched on another element or another rule', () => {
    const a = twoPages();
    const onOrders = auditPageIssues(a, a.pages[1]!)[0]!;
    const elsewhere = { ...onOrders, nodes: onOrders.nodes.slice(1) };
    expect(issuePages(a, elsewhere, 'p2')).toEqual(['p2']);
    expect(sameIssueOn(a, a.pages[0]!, { ...onOrders, ruleId: 'role-img-alt' })).toBeUndefined();
  });
});

describe('finding fingerprints', () => {
  it('are the automated result’s for a confirmed result', () => {
    const f = { ...emptyFinding({ pageIds: ['p1'] }), fromIssue: 'abc' };
    expect(findingFingerprint(audit(), f)).toBe('abc');
  });

  it('are stable for the auditor’s own findings, and kept when saved', () => {
    const a = audit();
    const f = {
      ...emptyFinding({ pageIds: ['p1'], criteria: ['4.1.2', '1.3.1'] }),
      elements: [{ selector: '#field-9c1f2ab', html: '<input>' }],
    };
    const same = {
      ...f,
      id: 'other',
      criteria: ['1.3.1', '4.1.2'],
      elements: [{ selector: '#field-0d0e1f2', html: '' }],
    };
    expect(findingFingerprint(a, f)).toMatch(/^[0-9a-f]{16}$/);
    expect(findingFingerprint(a, same)).toBe(findingFingerprint(a, f));
    expect(findingFingerprint(a, { ...f, criteria: ['1.3.1'] })).not.toBe(findingFingerprint(a, f));
    expect(saveFinding(a, f).findings[0]?.fingerprint).toBe(findingFingerprint(a, f));
  });

  it('leave out the page for a finding on several pages', () => {
    const a = twoPages();
    const f = emptyFinding({ pageIds: ['p1', 'p2'], criteria: ['1.1.1'] });
    const g = emptyFinding({ pageIds: ['p2', 'p1'], criteria: ['1.1.1'] });
    expect(findingFingerprint(a, f)).toBe(findingFingerprint(a, g));
    expect(findingFingerprint(a, f)).not.toBe(
      findingFingerprint(a, emptyFinding({ pageIds: ['p1'], criteria: ['1.1.1'] })),
    );
  });
});
