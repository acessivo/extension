import { readFileSync, readdirSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { auditPageCriteria, auditPageIssues, scanIssuesOn } from '../scanner.ts';
import type { ScanResults } from '../scanner.ts';
import { addPage } from './pages.ts';
import { findingFromIssue, setReview } from './findings.ts';
import {
  auditFromScan,
  canRelink,
  checkScan,
  linkPage,
  readScan,
  sampleReasons,
  scanRoot,
  screenshotPaths,
  setPageUrl,
} from './scan.ts';
import type { ScanFile } from './scan.ts';
import type { PageRun } from './types.ts';

// A real scan of the fixture site by @acessivo/scanner 1.0.0 (fixtures/scan):
// the home page with an image-alt failure, the sign-in page, and the
// account link, which the scanner was sent to the sign-in form from. The
// two sign-in pages share a site-wide page-title-duplicate item to review.
const dir = new URL('../../fixtures/scan/', import.meta.url);
const results = JSON.parse(readFileSync(new URL('results.json', dir), 'utf8')) as ScanResults;

function folder(prefix: string): ScanFile[] {
  const evidence = readdirSync(new URL('evidence/', dir)).map((name) => ({
    path: `${prefix}evidence/${name}`,
    data: new Blob([readFileSync(new URL(`evidence/${name}`, dir))]),
  }));
  return [
    { path: `${prefix}results.json`, data: new Blob([readFileSync(new URL('results.json', dir))]) },
    { path: `${prefix}report.html`, data: new Blob(['<html></html>']) },
    ...evidence,
  ];
}

const fromScan = () =>
  auditFromScan(
    { results },
    { source: 'fixture-scan', evidence: {}, now: new Date('2026-12-28T12:00:00Z'), id: 'a1' },
  );

describe('reading a scan', () => {
  it('finds results.json at the top of a folder or zip', () => {
    expect(scanRoot(['scan/report.html', 'scan/results.json', 'scan/manual/x/results.json'])).toBe(
      'scan/',
    );
    expect(scanRoot(['results.json'])).toBe('');
    expect(scanRoot(['scan\\results.json'])).toBe('scan/');
    expect(scanRoot(['report.html'])).toBeUndefined();
  });

  it('reads the results and the screenshots they point to', async () => {
    const read = await readScan(folder('fixture-scan/'));
    expect(read.results.pages).toHaveLength(3);
    expect(read.missing).toEqual([]);
    expect(read.evidence.map((e) => e.path).sort()).toEqual(screenshotPaths(results).sort());
    expect(read.evidence.every((e) => e.data.type === 'image/png')).toBe(true);
  });

  it('says which screenshots are missing', async () => {
    const files = folder('').filter((f) => !f.path.endsWith('image-alt-1.png'));
    expect((await readScan(files)).missing).toEqual(['evidence/page-01-desktop-image-alt-1.png']);
  });

  it('refuses folders without results, and results it cannot read', async () => {
    await expect(readScan([{ path: 'a/report.html', data: new Blob([]) }])).rejects.toThrow(
      /no results.json/,
    );
    await expect(readScan([{ path: 'results.json', data: new Blob(['{']) }])).rejects.toThrow(
      /not valid JSON/,
    );
    expect(() => checkScan({ ...results, schemaVersion: '2.0.0' })).toThrow(
      /version 2.0.0.*Update the extension/,
    );
    expect(() => checkScan({ schemaVersion: '1.0.0' })).toThrow(/no pages/);
    expect(() =>
      checkScan({ ...results, settings: { ...results.settings, level: 'AAAA' } }),
    ).toThrow(/WCAG version and level/);
  });

  it('only follows screenshot paths inside the folder', () => {
    const odd = {
      ...results,
      pages: [{ ...results.pages[0]!, states: [{ screenshot: '../secret.png' }] }],
      issues: [],
    } as unknown as ScanResults;
    expect(screenshotPaths(odd)).toEqual([]);
  });
});

describe('an audit from a scan', () => {
  it('takes the scope, WCAG version and level, and sample from the scan', () => {
    const audit = fromScan();
    expect(audit.start).toBe('scan');
    expect(audit.details.baseUrls).toEqual(['http://127.0.0.1:4174/']);
    expect(audit.details.siteName).toBe('127.0.0.1:4174');
    expect(audit.selection).toEqual({
      profiles: ['wcag22-aa'],
      wcagVersion: '2.2',
      level: 'AA',
      bestPractices: false,
    });
    expect(audit.pages.map((p) => [p.scanPage, p.url, p.reasons])).toEqual([
      [1, 'http://127.0.0.1:4174/', ['other', 'common']],
      [2, 'http://127.0.0.1:4174/sign-in', ['essential', 'common', 'template']],
      [3, 'http://127.0.0.1:4174/sign-in?next=%2Faccount', ['common']],
    ]);
    expect(audit.pages[0]?.reasonNote).toBe('Chosen by the scanner: start page; home page.');
    expect(audit.scan?.results).toBe(results);
  });

  it('names WCAG-EM reasons for the scanner’s', () => {
    expect(
      sampleReasons([
        'random sample',
        'listed in the sitemap',
        'accessibility statement',
        'one page of the article layout (12 pages found)',
      ]),
    ).toEqual(['random', 'essential', 'template']);
  });

  it('gives each page its own issues and the site-wide ones found on it', () => {
    expect(scanIssuesOn(results, 1).map((i) => i.ruleId)).toEqual(['image-alt']);
    expect(scanIssuesOn(results, 2).map((i) => i.ruleId)).toEqual(['page-title-duplicate']);
    expect(scanIssuesOn(results, 3).map((i) => i.ruleId)).toEqual(['page-title-duplicate']);
  });

  it('shows the scan’s results on the linked page, and its automated status', () => {
    const audit = fromScan();
    const home = audit.pages[0]!;
    const issues = auditPageIssues(audit, home);
    expect(issues.map((i) => [i.ruleId, i.states])).toEqual([['image-alt', ['desktop']]]);
    expect(issues[0]?.fingerprint).toBe(
      results.issues.find((i) => i.ruleId === 'image-alt')?.fingerprint,
    );
    const status = new Map(auditPageCriteria(audit, home).map((c) => [c.id, c.status]));
    expect(status.get('1.1.1')).toBe('fail');
    // Rules the scan ran stand for the page's: not "not tested".
    expect(status.get('4.1.2')).toBe('no-failures-found');
    expect(status.get('1.2.1')).toBe('not-tested');
  });

  it('merges the same result from the scan and the browser into one', () => {
    const audit = fromScan();
    const home = audit.pages[0]!;
    const scanned = results.issues.find((i) => i.ruleId === 'image-alt')!;
    const run = {
      id: 'r1',
      state: 'in-browser',
      issues: [
        {
          engine: scanned.engine,
          ruleId: scanned.ruleId,
          outcome: scanned.outcome,
          impact: scanned.impact,
          criteria: scanned.criteria,
          bestPractice: false,
          description: scanned.description,
          help: scanned.help,
          helpUrl: scanned.helpUrl,
          nodes: scanned.nodes.map((n) => ({
            selector: n.selector,
            html: n.html,
            summary: n.summary,
          })),
        },
      ],
      applied: ['image-alt'],
    } as unknown as PageRun;
    // Audited at another address: still fingerprinted with the scanned one.
    const moved = setPageUrl(
      { ...audit, pages: [{ ...home, runs: [run] }, ...audit.pages.slice(1)] },
      home.id,
      'http://127.0.0.1:4174/?signed-in#top',
    );
    expect(moved.pages[0]?.url).toBe('http://127.0.0.1:4174/?signed-in');
    const issues = auditPageIssues(moved, moved.pages[0]!);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.states).toEqual(['desktop', 'in-browser']);
    expect(issues[0]?.nodes).toHaveLength(1);
  });

  it('links a page added in the browser to a scanned page, until results are reviewed', () => {
    const added = addPage(
      fromScan(),
      {
        url: 'http://127.0.0.1:4174/account',
        title: 'Your account',
      },
      { id: 'p-account' },
    );
    if (!added.ok) throw new Error('not added');
    let audit = linkPage(added.audit, 'p-account', 3);
    const account = audit.pages.find((p) => p.id === 'p-account')!;
    expect(account.scanPage).toBe(3);
    expect(auditPageIssues(audit, account).map((i) => i.ruleId)).toEqual(['page-title-duplicate']);
    audit = setReview(audit, {
      fingerprint: 'x',
      pageId: 'p-account',
      decision: 'rejected',
      reason: 'No.',
    });
    expect(canRelink(audit, 'p-account')).toBe(false);
    expect(() => linkPage(audit, 'p-account', undefined)).toThrow(/reviewed/);
  });

  it('unlinks a page', () => {
    const scanned = fromScan();
    const audit = linkPage(scanned, scanned.pages[0]!.id, undefined);
    expect(audit.pages[0]).not.toHaveProperty('scanPage');
    expect(auditPageIssues(audit, audit.pages[0]!)).toEqual([]);
  });

  it('starts a finding from a site-wide result on every linked page, with the scan’s screenshots', () => {
    const audit = {
      ...fromScan(),
      scan: { ...fromScan().scan!, evidence: { 'evidence/page-01-desktop-image-alt-1.png': 'e1' } },
    };
    const [home, signIn, account] = audit.pages;
    const siteWide = auditPageIssues(audit, signIn!)[0]!;
    expect(findingFromIssue(siteWide, signIn!, { audit }).pageIds).toEqual([
      signIn!.id,
      account!.id,
    ]);
    const imageAlt = auditPageIssues(audit, home!)[0]!;
    const finding = findingFromIssue(imageAlt, home!, { audit });
    expect(finding.pageIds).toEqual([home!.id]);
    expect(finding.elements[0]?.screenshot).toBe('e1');
  });
});
