import type {
  EngineInfo,
  Impact,
  InBrowserStateName,
  PageInventory,
  PageIssue,
  ScanResults,
  StateInfo,
  WcagLevel,
  WcagVersion,
} from '@acessivo/scanner/core';

/**
 * The extension's audit file. It builds on the scanner's results model
 * (EXTENSION.md section 3) and is kept close to what will become the
 * scanner's audit schema (schema/audit.v1.json, scanner milestone 3b), so
 * moving to that schema is a migration rather than a rewrite. Increase
 * AUDIT_FORMAT_VERSION, and add a step to migrateAudit, for any change that
 * older stored audits do not already satisfy.
 */
export const AUDIT_FORMAT_VERSION = 1;

/** Why a page is in the sample, in WCAG-EM terms (EXTENSION.md section 5, step 3). */
export const SAMPLE_REASONS = [
  'common',
  'essential',
  'template',
  'process',
  'random',
  'other',
] as const;
export type SampleReason = (typeof SAMPLE_REASONS)[number];

/** What stands between a visitor and a page, so the report can say how it was reached. */
export const PAGE_GATES = ['sign-in', 'paywall', 'earlier-steps'] as const;
export type PageGate = (typeof PAGE_GATES)[number];

/** A person's result for a criterion on a page: never decided by automation. */
export const MANUAL_RESULTS = ['pass', 'fail', 'not-applicable', 'not-tested'] as const;
export type ManualResult = (typeof MANUAL_RESULTS)[number];

/** How the audit was started. */
export type AuditStart = 'browser' | 'scan' | 'retest';

export interface AuditDetails {
  siteName: string;
  /** Base URLs in scope; more than one for a public site and a signed-in app on another host. */
  baseUrls: string[];
  /** What is in scope, in the auditor's words. */
  inScope: string;
  /** What is out of scope, in the auditor's words. */
  outOfScope: string;
  auditor: string;
  /** The date of the audit, as YYYY-MM-DD. */
  date: string;
  /** Operating systems, browsers and assistive technologies, with versions. */
  environment: string;
  /** The audit may hold personal data: exports and the report say so. */
  personalData: boolean;
}

/** The WCAG version and level and the standards, as the scanner's profiles give them. */
export interface AuditSelection {
  /** Scanner profile ids; empty when only a WCAG version and level were chosen. */
  profiles: string[];
  wcagVersion: WcagVersion;
  level: WcagLevel;
  /** Also run axe-core's best-practice rules, reported apart from WCAG results. */
  bestPractices: boolean;
}

/** One run of the automated checks on a page, in one state the auditor set up. */
export interface PageRun {
  id: string;
  /** "in-browser", or "in-browser-" and lower case words from the label. */
  state: InBrowserStateName;
  /** How the browser was set up, in the scanner's model, with label, zoom and signedIn. */
  stateInfo: StateInfo;
  ranAt: string;
  /** The URL and title when the checks ran. */
  url: string;
  title: string;
  engine: EngineInfo;
  /** Rules that found something to test on the page (not inapplicable). */
  applied: string[];
  /** Issues as the scanner's core gives them, with element screenshots as evidence ids. */
  issues: PageIssue[];
  /** Frames that were not checked, with the reason. */
  framesNotChecked: { url: string; reason: string }[];
  inventory?: PageInventory;
}

/** A person's result for one criterion on one page. */
export interface CriterionRecord {
  result: ManualResult;
  notes: string;
  updatedAt: string;
}

export interface AuditPage {
  id: string;
  url: string;
  title: string;
  addedAt: string;
  /** How the page was reached, for example "signed in as test customer, two items in the basket". */
  reachedBy: string;
  gates: PageGate[];
  /** Pages outside the sample keep their results, marked as such. */
  inSample: boolean;
  reasons: SampleReason[];
  /** More about why the page is in the sample. */
  reasonNote: string;
  runs: PageRun[];
  /** By success criterion number. */
  results: Record<string, CriterionRecord>;
  /**
   * The number of the scanned page this page is, in the audit's scan. Its
   * URL may differ from the scanned one, for a signed-in user; automated
   * results are then fingerprinted with the scanned URL, so the scan's and
   * the browser's match.
   */
  scanPage?: number;
}

/**
 * A scan by @acessivo/scanner the audit started from (EXTENSION.md
 * section 5, step 1): its results.json as the scanner wrote it, which
 * holds the sample, the automated results and the page inventories, and its
 * screenshots, stored as evidence.
 */
export interface AuditScan {
  results: ScanResults;
  /** The folder or zip file it was read from. */
  source: string;
  importedAt: string;
  /** Evidence ids of the scan's screenshots, by their path in the output folder. */
  evidence: Record<string, string>;
}

/** An element a finding is about, as picked on the page. */
export interface PickedElement {
  selector: string;
  xpath?: string;
  /** Outer HTML, redacted. */
  html: string;
  name?: string;
  role?: string;
  /** Evidence id of a screenshot of the element. */
  screenshot?: string;
}

/** A failure recorded by the auditor (EXTENSION.md section 5, step 4). */
export interface Finding {
  id: string;
  /** Success criteria, one or more. */
  criteria: string[];
  /** The pages it is on; more than one for a site-wide finding. */
  pageIds: string[];
  elements: PickedElement[];
  title: string;
  description: string;
  /** Who is affected and how. */
  userImpact: string;
  severity: Impact;
  /** The assistive technology and browser it was found with. */
  foundWith: string;
  steps: string;
  recommendation: string;
  /** A short screen reader transcript, typed by the auditor. */
  transcript: string;
  /** Evidence ids of screenshots. */
  evidence: string[];
  /** Set when the finding confirms an automated result: that result's fingerprint. */
  fromIssue?: string;
  /**
   * A stable identity, built like the scanner's fingerprints, for matching
   * the finding in a retest; set when it is saved.
   */
  fingerprint?: string;
  createdAt: string;
  updatedAt: string;
}

/** What the auditor decided about one automated result. */
export interface Review {
  /** The issue's fingerprint, as the scanner's placeIssues gives it. */
  fingerprint: string;
  pageId: string;
  /** confirmed: a failure, recorded as a finding; rejected: a false positive; passed: a "needs review" item that passes. */
  decision: 'confirmed' | 'rejected' | 'passed';
  reason: string;
  findingId?: string;
  decidedAt: string;
}

export interface Audit {
  formatVersion: typeof AUDIT_FORMAT_VERSION;
  id: string;
  createdAt: string;
  updatedAt: string;
  start: AuditStart;
  details: AuditDetails;
  selection: AuditSelection;
  pages: AuditPage[];
  findings: Finding[];
  reviews: Review[];
  scan?: AuditScan;
}

/** A screenshot or other file kept with an audit, stored apart from it. */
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
