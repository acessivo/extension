import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';

import { AUDIT_FORMAT_VERSION } from '../audit/types.ts';
import type { Audit, Capture, Evidence } from '../audit/types.ts';

/**
 * Audits and their evidence, kept in the extension's IndexedDB on the
 * auditor's computer only (EXTENSION.md section 10). Audits are stored
 * whole; screenshots are stored apart, so listing audits stays fast.
 *
 * The database version changes only when stores or indexes change. Changes
 * to the audit itself are handled by migrateAudit, when an audit is read.
 */
export const DB_NAME = 'acessivo-audit';
const DB_VERSION = 2;

interface AuditDb extends DBSchema {
  audits: { key: string; value: Audit; indexes: { updatedAt: string } };
  evidence: { key: string; value: Evidence; indexes: { auditId: string } };
  /** Screenshots taken from a page and not yet attached to a finding (version 2). */
  captures: { key: string; value: Capture; indexes: { takenAt: string } };
}

export type Db = IDBPDatabase<AuditDb>;

export function openAuditDb(name: string = DB_NAME): Promise<Db> {
  return openDB<AuditDb>(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const audits = db.createObjectStore('audits', { keyPath: 'id' });
        audits.createIndex('updatedAt', 'updatedAt');
        const evidence = db.createObjectStore('evidence', { keyPath: 'id' });
        evidence.createIndex('auditId', 'auditId');
      }
      if (oldVersion < 2) {
        const captures = db.createObjectStore('captures', { keyPath: 'id' });
        captures.createIndex('takenAt', 'takenAt');
      }
    },
  });
}

/**
 * An audit as stored or imported, brought up to the current format. Throws
 * for an audit written by a newer version of the extension, which this one
 * cannot read without losing data.
 */
export function migrateAudit(stored: unknown): Audit {
  if (typeof stored !== 'object' || stored === null || !('formatVersion' in stored)) {
    throw new Error('This is not an Acessivo Audit audit.');
  }
  const version = stored.formatVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('This audit has no valid format version.');
  }
  if (version > AUDIT_FORMAT_VERSION) {
    throw new Error(
      `This audit was saved by a newer version of Acessivo Audit (format ${String(version)}). Update the extension to open it.`,
    );
  }
  // Format 1 is the first: nothing to migrate yet.
  return stored as Audit;
}

/** Every audit, most recently changed first. */
export async function listAudits(db: Db): Promise<Audit[]> {
  const all = await db.getAllFromIndex('audits', 'updatedAt');
  return all.map(migrateAudit).reverse();
}

export async function getAudit(db: Db, id: string): Promise<Audit | undefined> {
  const stored = await db.get('audits', id);
  return stored === undefined ? undefined : migrateAudit(stored);
}

export async function saveAudit(db: Db, audit: Audit): Promise<void> {
  await db.put('audits', audit);
}

/** Deletes an audit and all its evidence. */
export async function deleteAudit(db: Db, id: string): Promise<void> {
  const tx = db.transaction(['audits', 'evidence'], 'readwrite');
  const evidence = tx.objectStore('evidence');
  const keys = await evidence.index('auditId').getAllKeys(id);
  await Promise.all([...keys.map((k) => evidence.delete(k)), tx.objectStore('audits').delete(id)]);
  await tx.done;
}

export async function saveEvidence(db: Db, item: Evidence): Promise<void> {
  await db.put('evidence', item);
}

export async function getEvidence(db: Db, id: string): Promise<Evidence | undefined> {
  return db.get('evidence', id);
}

export async function listEvidence(db: Db, auditId: string): Promise<Evidence[]> {
  return db.getAllFromIndex('evidence', 'auditId', auditId);
}

export async function deleteEvidence(db: Db, id: string): Promise<void> {
  await db.delete('evidence', id);
}

/** Deletes several evidence files, for example a finding's when it is deleted. */
export async function deleteEvidenceList(db: Db, ids: string[]): Promise<void> {
  const tx = db.transaction('evidence', 'readwrite');
  await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
}

export async function saveCapture(db: Db, capture: Capture): Promise<void> {
  await db.put('captures', capture);
}

/** Screenshots waiting to be attached, oldest first. */
export async function listCaptures(db: Db): Promise<Capture[]> {
  return db.getAllFromIndex('captures', 'takenAt');
}

export async function deleteCaptures(db: Db, ids: string[]): Promise<void> {
  const tx = db.transaction('captures', 'readwrite');
  await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
}
