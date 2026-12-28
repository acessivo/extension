import 'fake-indexeddb/auto';

import { describe, expect, it } from 'vitest';

import { getAudit, openAuditDb } from '../storage/db.ts';
import { SCANNER_VERSION } from '../scanner.ts';
import { emptyDetails, makeSelection, newAudit } from './audit.ts';
import { emptyFinding, findingFingerprint } from './findings.ts';
import { auditTool, migrateAudit } from './migrate.ts';
import { addPage } from './pages.ts';
import type { Audit } from './types.ts';

function current(): Audit {
  const a = newAudit({
    details: { ...emptyDetails(), baseUrls: ['https://shop.example/'] },
    selection: makeSelection({ profiles: [] }),
    id: 'a1',
    now: new Date('2026-12-28T10:00:00Z'),
  });
  const added = addPage(a, { url: 'https://shop.example/basket', title: 'Basket' }, { id: 'p1' });
  if (!added.ok) throw new Error('The page was not added.');
  return added.audit;
}

/** An audit as the extension stored it before the audit schema (format 1). */
function format1(): Record<string, unknown> {
  const a = current();
  const finding = { ...emptyFinding({ pageIds: ['p1'], criteria: ['1.1.1'], id: 'f1' }) };
  const old: Record<string, unknown> = {
    ...a,
    formatVersion: 1,
    findings: [
      { ...finding, fingerprint: undefined },
      { ...finding, id: 'f2', fingerprint: 'kept' },
    ],
  };
  for (const key of ['schemaVersion', 'tool', 'processes', 'requirements', 'evidence']) {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete old[key];
  }
  return JSON.parse(JSON.stringify(old)) as Record<string, unknown>;
}

describe('migrateAudit', () => {
  it('names the extension and the scanner version as the tool', () => {
    expect(auditTool()).toMatchObject({ name: 'Acessivo Audit', scannerVersion: SCANNER_VERSION });
  });

  it('accepts audits in version 1 of the audit schema as they are', () => {
    const a = current();
    expect(migrateAudit(a)).toBe(a);
    const later = { ...a, schemaVersion: '1.4.0' };
    expect(migrateAudit(later)).toBe(later);
  });

  it('brings audits saved before the audit schema up to it', () => {
    const migrated = migrateAudit(format1());
    expect(migrated).not.toHaveProperty('formatVersion');
    expect(migrated).toMatchObject({
      schemaVersion: '1.0.0',
      tool: auditTool(),
      id: 'a1',
      processes: [],
      requirements: [],
      evidence: [],
    });
    expect(migrated.pages.map((p) => p.id)).toEqual(['p1']);
    const [first, second] = migrated.findings;
    expect(first?.fingerprint).toBe(findingFingerprint(migrated, first!));
    expect(first?.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(second?.fingerprint).toBe('kept');
  });

  it('migrates stored audits when they are read', async () => {
    const db = await openAuditDb('test-migrate');
    await db.put('audits', format1() as unknown as Audit);
    expect((await getAudit(db, 'a1'))?.schemaVersion).toBe('1.0.0');
  });

  it('refuses what is not an audit, or is from a newer version', () => {
    expect(() => migrateAudit(null)).toThrow(/not an Acessivo Audit audit/);
    expect(() => migrateAudit({ id: 'x' })).toThrow(/not an Acessivo Audit audit/);
    expect(() => migrateAudit({ formatVersion: 'one' })).toThrow(/no valid format version/);
    expect(() => migrateAudit({ formatVersion: 99 })).toThrow(/newer version.*format 99/);
    expect(() => migrateAudit({ schemaVersion: 'x' })).toThrow(/no valid schema version/);
    expect(() => migrateAudit({ schemaVersion: '2.0.0' })).toThrow(/version 2.0.0.*Update/);
  });
});
