import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { emptyDetails, makeSelection, newAudit } from '../audit/audit.ts';
import { setResult } from '../audit/checklist.ts';
import { emptyFinding, findingFromIssue, saveFinding, setReview } from '../audit/findings.ts';
import { auditFromScan } from '../audit/scan.ts';
import type { Audit, Evidence } from '../audit/types.ts';
import { auditPageIssues, auditView, renderAuditMarkdown } from '../scanner.ts';
import type { ScanResults } from '../scanner.ts';
import { archiveName, asCopy, exportArchive, importArchive } from './archive.ts';

const require = createRequire(import.meta.url);
const schema = (name: string): object =>
  JSON.parse(readFileSync(require.resolve(`@acessivo/scanner/schema/${name}`), 'utf8')) as object;

/** The scanner's audit schema, with the results schema it refers to. */
function auditSchema() {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  ajv.addSchema(schema('results.v1.json'));
  return ajv.compile(schema('audit.v1.json'));
}

/**
 * An audit started from the fixture scan, with a result of the scan
 * confirmed as a finding with a screenshot, and a criterion result.
 */
function fromScan(): Audit {
  const results = JSON.parse(
    readFileSync(new URL('../../fixtures/scan/results.json', import.meta.url), 'utf8'),
  ) as ScanResults;
  let a = auditFromScan(
    { results },
    { source: 'fixture-scan', evidence: {}, now: new Date('2026-12-28T12:00:00Z'), id: 'a1' },
  );
  const home = a.pages[0]!;
  const issue = auditPageIssues(a, home)[0]!;
  const finding = { ...findingFromIssue(issue, home, { audit: a }), id: 'f1', evidence: ['e1'] };
  a = saveFinding(a, finding);
  a = setReview(a, {
    fingerprint: issue.fingerprint,
    pageId: home.id,
    decision: 'confirmed',
    reason: '',
    findingId: 'f1',
  });
  return setResult(a, home.id, '1.1.1', { result: 'fail', notes: 'The logo has no text.' });
}

function audit(): Audit {
  let a = newAudit({
    details: {
      ...emptyDetails(),
      siteName: 'Fixture Shop: Café',
      baseUrls: ['https://shop.example/'],
      date: '2026-12-28',
    },
    selection: makeSelection({ profiles: [] }),
    id: 'a1',
  });
  a = saveFinding(a, {
    ...emptyFinding({ pageIds: [], id: 'f1' }),
    evidence: ['e1'],
    elements: [{ selector: 'img', html: '<img>', screenshot: 'e1' }],
  });
  return a;
}

const evidence: Evidence[] = [
  {
    id: 'e1',
    auditId: 'a1',
    type: 'image/png',
    data: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
    createdAt: '2026-12-28T00:00:00.000Z',
    redacted: true,
    caption: 'The account page, with the address blacked out.',
    url: 'http://127.0.0.1:4174/account',
  },
];

describe('audit archives', () => {
  it('names the file after the audit and its date', () => {
    expect(archiveName(audit())).toBe('acessivo-audit-fixture-shop-cafe-2026-12-28.zip');
  });

  it('round-trips an audit with its evidence', async () => {
    const original = audit();
    const bytes = await exportArchive(original, evidence, '0.1.0');
    const back = importArchive(bytes);
    expect(back.audit).toEqual(original);
    expect(back.evidence).toHaveLength(1);
    expect(back.evidence[0]).toMatchObject({
      id: 'e1',
      type: 'image/png',
      redacted: true,
      caption: 'The account page, with the address blacked out.',
      url: 'http://127.0.0.1:4174/account',
    });
    expect([...new Uint8Array(await back.evidence[0]!.data.arrayBuffer())]).toEqual([
      137, 80, 78, 71,
    ]);
  });

  it('writes audit.json in the scanner’s audit schema, with the evidence index', async () => {
    const files = unzipSync(await exportArchive(fromScan(), evidence, '0.1.0'));
    expect(Object.keys(files).sort()).toEqual(['README.txt', 'audit.json', 'evidence/e1.png']);
    const written = JSON.parse(strFromU8(files['audit.json']!)) as Audit;
    const validate = auditSchema();
    expect(validate(written), JSON.stringify(validate.errors, null, 2)).toBe(true);
    expect(written.evidence).toEqual([
      {
        id: 'e1',
        type: 'image/png',
        file: 'evidence/e1.png',
        createdAt: '2026-12-28T00:00:00.000Z',
        redacted: true,
        caption: 'The account page, with the address blacked out.',
        url: 'http://127.0.0.1:4174/account',
      },
    ]);
    // The scanner reads it as the extension does: the finding, its
    // confirmed result and its screenshot are in the report.
    const view = auditView(written);
    expect(view.findings.map((f) => f.finding.id)).toEqual(['f1']);
    const report = renderAuditMarkdown(written);
    expect(report).toContain(written.findings[0]!.title);
    expect(report).toContain('The account page, with the address blacked out.');
  });

  it('reads archives exported before the audit schema', () => {
    const old = { ...audit(), formatVersion: 1 } as Record<string, unknown>;
    for (const key of ['schemaVersion', 'tool', 'processes', 'requirements', 'evidence']) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete old[key];
    }
    const index = [{ id: 'e1', file: 'evidence/e1.png', type: 'image/png', redacted: true }];
    const back = importArchive(
      zipSync({
        'audit.json': strToU8(JSON.stringify(old)),
        'evidence.json': strToU8(JSON.stringify(index)),
        'evidence/e1.png': new Uint8Array([137, 80, 78, 71]),
      }),
    );
    expect(back.audit.schemaVersion).toBe('1.0.0');
    expect(back.audit.findings[0]?.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(back.evidence.map((e) => [e.id, e.redacted])).toEqual([['e1', true]]);
  });

  it('makes a copy with new ids, keeping evidence links', async () => {
    let n = 0;
    const copy = asCopy(
      importArchive(await exportArchive(audit(), evidence, '0.1.0')),
      () => `new-${String((n += 1))}`,
    );
    expect(copy.audit.id).not.toBe('a1');
    expect(copy.audit.details.siteName).toBe('Fixture Shop: Café (copy)');
    const newEvidenceId = copy.evidence[0]!.id;
    expect(newEvidenceId).not.toBe('e1');
    expect(copy.audit.findings[0]!.evidence).toEqual([newEvidenceId]);
    expect(copy.audit.findings[0]!.elements[0]!.screenshot).toBe(newEvidenceId);
  });

  it('swaps evidence ids everywhere an audit points to evidence', () => {
    const original = audit();
    const withRefs = {
      ...original,
      processes: [
        {
          id: 'pr1',
          name: 'Buy',
          description: '',
          steps: [{ pageId: 'p1', name: 'Basket', screenshot: 'e1' }],
        },
      ],
      evidence: [
        { id: 'e1', type: 'image/png', file: 'evidence/e1.png', createdAt: '', redacted: true },
      ],
      retest: {
        earlier: { id: 'old', date: '2026-01-01', siteName: 'Shop', auditor: '' },
        findings: [
          {
            fingerprint: 'x',
            title: 'T',
            criteria: ['1.1.1'],
            severity: 'serious' as const,
            pageUrls: [],
            status: 'fixed' as const,
            notes: '',
            evidence: ['e1'],
          },
        ],
      },
    } as Audit;
    const copy = asCopy({ audit: withRefs, evidence: [{ ...evidence[0]! }] }, () => 'new');
    expect(copy.audit.processes[0]?.steps[0]?.screenshot).toBe('new');
    expect(copy.audit.evidence[0]).toMatchObject({ id: 'new', file: 'evidence/new.png' });
    expect(copy.audit.retest?.findings[0]?.evidence).toEqual(['new']);
  });

  it('refuses files that are not exported audits', () => {
    expect(() => importArchive(strToU8('not a zip'))).toThrow(/not a zip file/);
    expect(() => importArchive(zipSync({ 'other.txt': strToU8('x') }))).toThrow(/no audit.json/);
    expect(() => importArchive(zipSync({ 'audit.json': strToU8('{') }))).toThrow(/not valid JSON/);
    expect(() => importArchive(zipSync({ 'audit.json': strToU8('{"formatVersion": 1}') }))).toThrow(
      /cannot be read: it has no id, its details are missing/,
    );
    expect(() => importArchive(zipSync({ 'audit.json': strToU8('{"formatVersion": 7}') }))).toThrow(
      /newer version/,
    );
  });
});
