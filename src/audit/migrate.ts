import { SCANNER_VERSION } from '../scanner.ts';
import { findingFingerprint } from './findings.ts';
import { AUDIT_SCHEMA_VERSION } from './types.ts';
import type { Audit } from './types.ts';

interface Runtime {
  runtime?: { getManifest?: () => { version: string } };
}

/**
 * The extension's version, from its manifest; "0.0.0" outside the
 * extension, as in unit tests.
 */
function extensionVersion(): string {
  const scope = globalThis as { browser?: Runtime; chrome?: Runtime };
  const runtime = scope.browser?.runtime ?? scope.chrome?.runtime;
  return runtime?.getManifest?.().version ?? '0.0.0';
}

/** The extension, as the audit file names the tool that wrote it. */
export function auditTool(): Audit['tool'] {
  return {
    name: 'Acessivo Audit',
    version: extensionVersion(),
    homepage: 'https://acessivo.com',
    repository: 'https://github.com/acessivo/extension',
    scannerVersion: SCANNER_VERSION,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The extension's own format before the scanner's audit schema
 * (`formatVersion: 1`, extension milestones 1 and 2), brought up to audit
 * schema 1.0.0: the tool that wrote it, empty processes, requirements and
 * evidence index, and a fingerprint for findings saved before they had one.
 */
function fromFormat1(stored: Record<string, unknown>): Audit {
  const rest = { ...stored };
  delete rest.formatVersion;
  const audit = {
    schemaVersion: AUDIT_SCHEMA_VERSION,
    tool: auditTool(),
    ...rest,
    processes: [],
    requirements: [],
    evidence: [],
  } as unknown as Audit;
  // A damaged file is left for checkAudit to explain.
  if (!Array.isArray(audit.findings) || !Array.isArray(audit.pages)) return audit;
  return {
    ...audit,
    findings: audit.findings.map((f) =>
      f.fingerprint ? f : { ...f, fingerprint: findingFingerprint(audit, f) },
    ),
  };
}

/**
 * An audit as stored or imported, brought up to the scanner's audit schema
 * version 1. Throws for anything else, and for an audit in a later major
 * version, which this extension cannot read without losing data. Later
 * minor versions only add to the schema, so they are read as they are.
 */
export function migrateAudit(stored: unknown): Audit {
  if (!isObject(stored)) throw new Error('This is not an Acessivo Audit audit.');
  if ('formatVersion' in stored) {
    if (stored.formatVersion !== 1) {
      throw new Error(
        typeof stored.formatVersion === 'number' && stored.formatVersion > 1
          ? `This audit was saved by a newer version of Acessivo Audit (format ${String(stored.formatVersion)}). Update the extension to open it.`
          : 'This audit has no valid format version.',
      );
    }
    return fromFormat1(stored);
  }
  const version = stored.schemaVersion;
  if (typeof version !== 'string') throw new Error('This is not an Acessivo Audit audit.');
  const major = Number(version.split('.')[0]);
  if (!Number.isInteger(major) || major < 1)
    throw new Error('This audit has no valid schema version.');
  if (major > 1) {
    throw new Error(
      `This audit is in version ${version} of the audit schema; this extension reads version 1. Update the extension to open it.`,
    );
  }
  return stored as unknown as Audit;
}
