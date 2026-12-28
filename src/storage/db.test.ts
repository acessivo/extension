import 'fake-indexeddb/auto';

import { describe, expect, it } from 'vitest';

import { emptyDetails, makeSelection, newAudit } from '../audit/audit.ts';
import type { Audit } from '../audit/types.ts';
import {
  deleteAudit,
  getAudit,
  getEvidence,
  listAudits,
  listEvidence,
  migrateAudit,
  openAuditDb,
  saveAudit,
  saveEvidence,
} from './db.ts';

let count = 0;
const fresh = () => openAuditDb(`test-${String((count += 1))}`);

const audit = (id: string, time: string): Audit =>
  newAudit({
    details: { ...emptyDetails(), baseUrls: ['https://example.com/'] },
    selection: makeSelection({ profiles: [] }),
    now: new Date(time),
    id,
  });

describe('audit storage', () => {
  it('saves, reads and lists audits, most recent first', async () => {
    const db = await fresh();
    await saveAudit(db, audit('old', '2026-12-01T00:00:00Z'));
    await saveAudit(db, audit('new', '2026-12-28T00:00:00Z'));
    expect((await listAudits(db)).map((a) => a.id)).toEqual(['new', 'old']);
    expect((await getAudit(db, 'old'))?.createdAt).toBe('2026-12-01T00:00:00.000Z');
    expect(await getAudit(db, 'missing')).toBeUndefined();
  });

  it('deletes an audit with its evidence only', async () => {
    const db = await fresh();
    await saveAudit(db, audit('a', '2026-12-01T00:00:00Z'));
    await saveAudit(db, audit('b', '2026-12-01T00:00:00Z'));
    const blob = new Blob(['png'], { type: 'image/png' });
    const item = (id: string, auditId: string) => ({
      id,
      auditId,
      type: 'image/png',
      data: blob,
      createdAt: '2026-12-01T00:00:00Z',
      redacted: true,
    });
    await saveEvidence(db, item('e1', 'a'));
    await saveEvidence(db, item('e2', 'a'));
    await saveEvidence(db, item('e3', 'b'));
    expect((await listEvidence(db, 'a')).map((e) => e.id).sort()).toEqual(['e1', 'e2']);
    await deleteAudit(db, 'a');
    expect(await getAudit(db, 'a')).toBeUndefined();
    expect(await getEvidence(db, 'e1')).toBeUndefined();
    expect(await getEvidence(db, 'e3')).toBeDefined();
    expect((await listAudits(db)).map((a) => a.id)).toEqual(['b']);
  });
});

describe('migrateAudit', () => {
  it('accepts the current format', () => {
    const a = audit('a', '2026-12-01T00:00:00Z');
    expect(migrateAudit(a)).toBe(a);
  });

  it('refuses what is not an audit, or is from a newer version', () => {
    expect(() => migrateAudit(null)).toThrow(/not an Acessivo Audit audit/);
    expect(() => migrateAudit({ formatVersion: 'one' })).toThrow(/no valid format version/);
    expect(() => migrateAudit({ formatVersion: 99 })).toThrow(/newer version.*format 99/);
  });
});
