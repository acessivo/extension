import { DEFAULT_PROFILE, selectProfiles } from '../scanner.ts';
import type { WcagLevel, WcagVersion } from '../scanner.ts';
import { auditTool } from './migrate.ts';
import { AUDIT_SCHEMA_VERSION } from './types.ts';
import type { Audit, AuditDetails, AuditPage, AuditSelection, AuditStart } from './types.ts';

/** The date part of an ISO time, YYYY-MM-DD, in the auditor's time zone. */
export function today(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * A base URL as the auditor typed it, made absolute: "example.com" becomes
 * "https://example.com/". Only http and https are accepted. Returns
 * undefined when it is not a URL.
 */
export function normalizeBaseUrl(input: string): string | undefined {
  const text = input.trim();
  if (!text) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  if (!url.hostname) return undefined;
  url.hash = '';
  url.search = '';
  return url.href;
}

/**
 * The match pattern for a base URL's origin, for the permissions API:
 * "https://example.com/*". Ports are left out, since match patterns do not
 * take them; the pattern covers every port of the host.
 */
export function originPattern(baseUrl: string): string {
  const url = new URL(baseUrl);
  return `${url.protocol}//${url.hostname}/*`;
}

/** The match patterns for every base URL of an audit, once each. */
export function originPatterns(audit: Pick<Audit, 'details'>): string[] {
  return [...new Set(audit.details.baseUrls.map(originPattern))];
}

/** Whether a URL is within one of the audit's base URLs: same origin, and under its path. */
export function inScope(audit: Pick<Audit, 'details'>, url: string): boolean {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return false;
  }
  return audit.details.baseUrls.some((base) => {
    const b = new URL(base);
    return b.origin === target.origin && target.pathname.startsWith(b.pathname);
  });
}

/**
 * The WCAG version and level for a set of profiles, or for a version and
 * level chosen without a profile, in the scanner's terms.
 */
export function makeSelection(
  choice:
    | { profiles: string[]; bestPractices?: boolean }
    | { wcagVersion: WcagVersion; level: WcagLevel; bestPractices?: boolean },
): AuditSelection {
  const bestPractices = choice.bestPractices ?? false;
  if ('profiles' in choice) {
    const ids = choice.profiles.length > 0 ? choice.profiles : [DEFAULT_PROFILE];
    const selected = selectProfiles(ids);
    return {
      profiles: selected.profiles,
      wcagVersion: selected.wcagVersion,
      level: selected.level,
      bestPractices,
    };
  }
  return { profiles: [], wcagVersion: choice.wcagVersion, level: choice.level, bestPractices };
}

export function newAudit(options: {
  details: AuditDetails;
  selection: AuditSelection;
  start?: AuditStart;
  now?: Date;
  id?: string;
}): Audit {
  const time = (options.now ?? new Date()).toISOString();
  return {
    schemaVersion: AUDIT_SCHEMA_VERSION,
    tool: auditTool(),
    id: options.id ?? crypto.randomUUID(),
    createdAt: time,
    updatedAt: time,
    start: options.start ?? 'browser',
    details: options.details,
    selection: options.selection,
    pages: [],
    processes: [],
    findings: [],
    reviews: [],
    requirements: [],
    evidence: [],
  };
}

/** Audit details with every field empty, for a new audit. */
export function emptyDetails(now: Date = new Date()): AuditDetails {
  return {
    siteName: '',
    baseUrls: [],
    inScope: '',
    outOfScope: '',
    auditor: '',
    date: today(now),
    environment: '',
    // On by default for audits started from the browser (EXTENSION.md section 10).
    personalData: true,
  };
}

/** A short name for an audit, for lists and headings. */
export function auditName(audit: Pick<Audit, 'details'>): string {
  const { siteName, baseUrls } = audit.details;
  if (siteName.trim()) return siteName.trim();
  const first = baseUrls[0];
  return first ? new URL(first).host : 'Untitled audit';
}

/** A page added from a tab, in the sample with no reasons yet. */
export function newPage(options: {
  url: string;
  title: string;
  reachedBy?: string;
  now?: Date;
  id?: string;
}): AuditPage {
  return {
    id: options.id ?? crypto.randomUUID(),
    url: options.url,
    title: options.title,
    addedAt: (options.now ?? new Date()).toISOString(),
    reachedBy: options.reachedBy ?? '',
    gates: [],
    inSample: true,
    reasons: [],
    reasonNote: '',
    runs: [],
    results: {},
  };
}

/** The audit with its updatedAt time set to now. */
export function touched(audit: Audit, now: Date = new Date()): Audit {
  return { ...audit, updatedAt: now.toISOString() };
}
