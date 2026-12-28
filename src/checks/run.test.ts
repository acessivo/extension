import { describe, expect, it } from 'vitest';

import { emptyDetails, makeSelection, newAudit } from '../audit/audit.ts';
import { addPage } from '../audit/pages.ts';
import { addRun, stateFromLabel, stateTitle } from '../audit/runs.ts';
import type { Audit } from '../audit/types.ts';
import { auditPageCriteria, auditPageIssues, selectAxeRules } from '../scanner.ts';
import type { AxeRunResult } from './page-functions.ts';
import { toRun } from './run.ts';

const environment: AxeRunResult['environment'] = {
  url: 'https://shop.example/account',
  title: 'Your account',
  viewport: { width: 1280, height: 720 },
  screen: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
  colorScheme: 'light',
  reducedMotion: 'no-preference',
  forcedColors: 'none',
  userAgent: 'Test browser',
};

const node = (target: string, html: string) => ({
  target: [target],
  xpath: [`/html/body/${target}`],
  html,
  any: [],
  all: [],
  none: [],
  impact: 'critical' as const,
  failureSummary: 'Fix any of the following: Element does not have an alt attribute',
});

const result = (violations: string[], incomplete: string[] = []): AxeRunResult => ({
  environment,
  axeVersion: '4.14.1',
  violations: violations.map((id) => ({
    id,
    impact: 'critical',
    tags: ['wcag2a'],
    description: `${id} description`,
    help: `${id} help`,
    helpUrl: `https://dequeuniversity.com/rules/axe/4.14/${id}?application=axeAPI`,
    nodes: [node('img', '<img src="a.png">')],
  })),
  incomplete: incomplete.map((id) => ({
    id,
    impact: 'serious',
    tags: ['wcag2aa'],
    description: `${id} description`,
    help: `${id} help`,
    helpUrl: `https://dequeuniversity.com/rules/axe/4.14/${id}`,
    nodes: [node('p', '<p>text</p>')],
  })),
  inapplicable: ['video-caption'],
});

const selection = makeSelection({ profiles: [] });
const request = { label: '', signedIn: true, selection };
const rules = selectAxeRules({ version: '2.2', level: 'AA', bestPractices: false });

function auditWithPage(): Audit {
  const audit = newAudit({
    details: { ...emptyDetails(), baseUrls: ['https://shop.example/'] },
    selection,
    id: 'a',
  });
  const added = addPage(
    audit,
    { url: 'https://shop.example/account', title: 'Account' },
    { id: 'p1' },
  );
  if (!added.ok) throw new Error('not added');
  return added.audit;
}

describe('state names', () => {
  it('names the page as it loaded "in-browser"', () => {
    expect(stateFromLabel('')).toBe('in-browser');
    expect(stateFromLabel('  !! ')).toBe('in-browser');
  });

  it('turns the auditor’s label into lower case words', () => {
    expect(stateFromLabel('Menu expanded')).toBe('in-browser-menu-expanded');
    expect(stateFromLabel('Erreurs affichées, étape 2')).toBe(
      'in-browser-erreurs-affichees-etape-2',
    );
  });
});

describe('a run in the scanner’s model', () => {
  it('records the method: state, zoom, signed in, engine and rules', () => {
    const run = toRun({
      request: { ...request, label: ' Menu expanded ' },
      rules,
      result: result(['image-alt']),
      zoom: 1.25,
      frames: { sources: [], reached: [] },
      now: new Date('2026-12-28T12:00:00Z'),
      id: 'r1',
    });
    expect(run).toMatchObject({
      id: 'r1',
      state: 'in-browser-menu-expanded',
      ranAt: '2026-12-28T12:00:00.000Z',
      url: 'https://shop.example/account',
      engine: { name: 'axe-core', version: '4.14.1', rulesRun: rules.length },
      framesNotChecked: [],
    });
    expect(run.stateInfo).toMatchObject({
      name: 'in-browser-menu-expanded',
      label: 'Menu expanded',
      zoom: 125,
      signedIn: true,
      viewport: { width: 1280, height: 720 },
    });
    expect(stateTitle(run)).toBe('In the browser, Menu expanded');
    expect(run.applied).not.toContain('video-caption');
    expect(run.applied.length).toBe(rules.length - (rules.includes('video-caption') ? 1 : 0));
  });

  it('maps results to criteria through the scanner, with redacted snippets', () => {
    const run = toRun({
      request,
      rules,
      result: {
        ...result([]),
        violations: [
          {
            ...result(['label']).violations[0]!,
            nodes: [node('input', '<input type="hidden" name="csrf" value="s3cret">')],
          },
        ],
      },
      zoom: 1,
      frames: { sources: [], reached: [] },
    });
    expect(run.issues[0]).toMatchObject({ ruleId: 'label', outcome: 'fail' });
    expect(run.issues[0]?.criteria).toContain('4.1.2');
    expect(run.issues[0]?.nodes[0]?.html).not.toContain('s3cret');
    expect(run.issues[0]?.helpUrl).not.toContain('application=');
  });

  it('lists frames it could not reach', () => {
    const run = toRun({
      request,
      rules,
      result: result([]),
      zoom: 1,
      frames: {
        sources: [
          'https://shop.example/frame',
          'https://pay.example/card',
          'https://pay.example/card',
        ],
        reached: ['https://shop.example/account', 'https://shop.example/frame'],
      },
    });
    expect(run.framesNotChecked).toEqual([
      {
        url: 'https://pay.example/card',
        reason: 'The audit has no access to https://pay.example, so this frame was not checked.',
      },
    ]);
  });
});

describe('results of a page', () => {
  const run = (label: string, violations: string[], incomplete: string[] = []) =>
    toRun({
      request: { ...request, label },
      rules,
      result: result(violations, incomplete),
      zoom: 1,
      frames: { sources: [], reached: [] },
    });

  it('merges runs across states, with the scanner’s fingerprints', () => {
    let audit = auditWithPage();
    audit = addRun(audit, 'p1', run('', ['image-alt'])).audit;
    audit = addRun(audit, 'p1', run('menu expanded', ['image-alt'], ['color-contrast'])).audit;
    const page = audit.pages[0]!;
    const issues = auditPageIssues(audit, page);
    expect(issues.map((i) => [i.id, i.ruleId, i.outcome, i.states])).toEqual([
      [1, 'image-alt', 'fail', ['in-browser', 'in-browser-menu-expanded']],
      [2, 'color-contrast', 'needs-review', ['in-browser-menu-expanded']],
    ]);
    expect(issues[0]?.fingerprint).toMatch(/^[0-9a-f]+$/);
    expect(issues[0]?.page).toBe(1);
  });

  it('replaces a run of the same state', () => {
    let audit = auditWithPage();
    audit = addRun(audit, 'p1', run('', ['image-alt'])).audit;
    const again = addRun(audit, 'p1', run('', []));
    expect(again.replaced).toBe(true);
    expect(again.audit.pages[0]?.runs).toHaveLength(1);
    expect(auditPageIssues(again.audit, again.audit.pages[0]!)).toEqual([]);
  });

  it('never gives a pass: no failures found at best', () => {
    let audit = auditWithPage();
    const none = auditPageCriteria(audit, audit.pages[0]!);
    // 4.1.1 is not in WCAG 2.2.
    expect(new Set(none.map((c) => c.status))).toEqual(new Set(['not-tested']));
    audit = addRun(audit, 'p1', run('', ['image-alt'])).audit;
    const criteria = auditPageCriteria(audit, audit.pages[0]!);
    expect(criteria.find((c) => c.id === '1.1.1')?.status).toBe('fail');
    expect(criteria.find((c) => c.id === '4.1.2')?.status).toBe('no-failures-found');
    expect(criteria.find((c) => c.id === '1.3.3')?.status).toBe('not-tested');
  });
});
