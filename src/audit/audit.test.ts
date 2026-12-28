import { describe, expect, it } from 'vitest';

import {
  auditName,
  emptyDetails,
  inScope,
  makeSelection,
  newAudit,
  newPage,
  normalizeBaseUrl,
  originPattern,
  originPatterns,
  today,
} from './audit.ts';

const details = (baseUrls: string[]) => ({ ...emptyDetails(), baseUrls });

describe('base URLs', () => {
  it('makes typed addresses absolute, https by default', () => {
    expect(normalizeBaseUrl('example.com')).toBe('https://example.com/');
    expect(normalizeBaseUrl(' http://localhost:4174/shop?x=1#top ')).toBe(
      'http://localhost:4174/shop',
    );
    expect(normalizeBaseUrl('https://app.example.com/account/')).toBe(
      'https://app.example.com/account/',
    );
  });

  it('refuses what is not an http or https address', () => {
    expect(normalizeBaseUrl('')).toBeUndefined();
    expect(normalizeBaseUrl('ftp://example.com')).toBeUndefined();
    expect(normalizeBaseUrl('chrome://extensions')).toBeUndefined();
    expect(normalizeBaseUrl('https://')).toBeUndefined();
  });

  it('gives a match pattern per origin, without ports', () => {
    expect(originPattern('http://127.0.0.1:4174/')).toBe('http://127.0.0.1/*');
    expect(
      originPatterns({
        details: details([
          'https://example.com/',
          'https://example.com/shop',
          'https://app.example.com/',
        ]),
      }),
    ).toEqual(['https://example.com/*', 'https://app.example.com/*']);
  });

  it('tells whether a page is in scope', () => {
    const audit = { details: details(['https://example.com/shop/', 'https://app.example.com/']) };
    expect(inScope(audit, 'https://example.com/shop/basket')).toBe(true);
    expect(inScope(audit, 'https://example.com/blog')).toBe(false);
    expect(inScope(audit, 'http://example.com/shop/')).toBe(false);
    expect(inScope(audit, 'https://app.example.com/orders?id=3')).toBe(true);
    expect(inScope(audit, 'not a url')).toBe(false);
  });
});

describe('selection', () => {
  it('takes the WCAG version and level from the profiles', () => {
    expect(makeSelection({ profiles: ['eu-public-sector'] })).toEqual({
      profiles: ['eu-public-sector'],
      wcagVersion: '2.1',
      level: 'AA',
      bestPractices: false,
    });
    expect(makeSelection({ profiles: ['eu-public-sector', 'uk-public-sector'] }).wcagVersion).toBe(
      '2.2',
    );
  });

  it('uses the scanner default profile when none is chosen', () => {
    expect(makeSelection({ profiles: [] }).profiles).toEqual(['wcag22-aa']);
  });

  it('takes a WCAG version and level without a profile', () => {
    expect(makeSelection({ wcagVersion: '2.1', level: 'AAA', bestPractices: true })).toEqual({
      profiles: [],
      wcagVersion: '2.1',
      level: 'AAA',
      bestPractices: true,
    });
  });

  it('throws on an unknown profile', () => {
    expect(() => makeSelection({ profiles: ['nowhere'] })).toThrow(/Unknown profile: nowhere/);
  });
});

describe('new audits and pages', () => {
  const now = new Date('2026-12-28T10:00:00Z');

  it('starts empty, with personal data assumed', () => {
    const audit = newAudit({
      details: details(['https://example.com/']),
      selection: makeSelection({ profiles: [] }),
      now,
      id: 'a1',
    });
    expect(audit).toMatchObject({
      schemaVersion: '1.0.0',
      tool: { name: 'Acessivo Audit' },
      id: 'a1',
      createdAt: '2026-12-28T10:00:00.000Z',
      start: 'browser',
      pages: [],
      processes: [],
      findings: [],
      reviews: [],
      requirements: [],
      evidence: [],
    });
    expect(audit.details.personalData).toBe(true);
  });

  it('names an audit by its site name, or its first host', () => {
    expect(
      auditName({ details: { ...details(['https://example.com/']), siteName: ' Shop ' } }),
    ).toBe('Shop');
    expect(auditName({ details: details(['http://127.0.0.1:4174/']) })).toBe('127.0.0.1:4174');
    expect(auditName({ details: details([]) })).toBe('Untitled audit');
  });

  it('adds pages to the sample', () => {
    const page = newPage({ url: 'https://example.com/', title: 'Home', now, id: 'p1' });
    expect(page).toMatchObject({ id: 'p1', inSample: true, reasons: [], runs: [], results: {} });
  });

  it('formats today as YYYY-MM-DD', () => {
    expect(today(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
