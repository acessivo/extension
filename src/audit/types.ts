import type { AuditFile } from '@acessivo/scanner/core';

/**
 * The extension's audit is the scanner's audit file (schema/audit.v1.json,
 * EXTENSION.md section 11), so `acessivo-scanner report audit.json` reads
 * what the extension exports, and the scanner's core works out the
 * automated results and the report from it. Older audits are brought up to
 * it by migrateAudit (src/audit/migrate.ts).
 *
 * Evidence files are kept apart from the audit in the browser (see
 * Evidence); the audit's `evidence` index is written from them when the
 * audit is exported or reported.
 */
export type Audit = AuditFile;

export {
  AUDIT_SCHEMA_VERSION,
  MANUAL_RESULTS,
  PAGE_GATES,
  SAMPLE_REASONS,
} from '@acessivo/scanner/core';
export type {
  AuditDetails,
  AuditPage,
  AuditProcess,
  AuditScan,
  AuditSelection,
  AuditStart,
  CriterionRecord,
  EvidenceFile,
  Finding,
  ManualResult,
  PageGate,
  PageRun,
  PickedElement,
  RequirementRecord,
  Review,
  SampleReason,
} from '@acessivo/scanner/core';

/**
 * A screenshot or other file kept with an audit, stored in the browser apart
 * from it, so listing audits stays fast. On export it becomes
 * `evidence/<id>.<extension>` and an entry of the audit's evidence index.
 */
export interface Evidence {
  id: string;
  auditId: string;
  /** For example "image/png". */
  type: string;
  data: Blob;
  createdAt: string;
  /** The screenshot passed through the redaction step. */
  redacted: boolean;
  /** What the screenshot shows, written by the auditor: its text alternative in the report. */
  caption?: string;
  /** The page it was taken from, when it was taken in the browser. */
  url?: string;
}

/**
 * A screenshot of the visible tab, taken with the keyboard shortcut or the
 * page's context menu (EXTENSION.md section 8), waiting in the browser until
 * the auditor attaches it to a finding, through the redaction step, or
 * discards it. It belongs to no audit yet.
 */
export interface Capture {
  id: string;
  type: string;
  data: Blob;
  url: string;
  title: string;
  takenAt: string;
}
