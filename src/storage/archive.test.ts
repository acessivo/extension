import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { emptyDetails, makeSelection, newAudit } from '../audit/audit.ts';
import { emptyFinding, saveFinding } from '../audit/findings.ts';
import type { Audit, Evidence } from '../audit/types.ts';
import { archiveName, asCopy, exportArchive, importArchive } from './archive.ts';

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

  it('refuses files that are not exported audits', () => {
    expect(() => importArchive(strToU8('not a zip'))).toThrow(/not a zip file/);
    expect(() => importArchive(zipSync({ 'other.txt': strToU8('x') }))).toThrow(/no audit.json/);
    expect(() => importArchive(zipSync({ 'audit.json': strToU8('{') }))).toThrow(/not valid JSON/);
    expect(() => importArchive(zipSync({ 'audit.json': strToU8('{"formatVersion": 1}') }))).toThrow(
      /cannot be opened: it has no id, its details are missing/,
    );
    expect(() => importArchive(zipSync({ 'audit.json': strToU8('{"formatVersion": 7}') }))).toThrow(
      /newer version/,
    );
  });
});
