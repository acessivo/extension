import { RESULTS_SCHEMA_VERSION } from '../scanner.ts';
import type { Issue, PageResult, ScanResults } from '../scanner.ts';
import { emptyDetails, inScope, newAudit, newPage, normalizeBaseUrl } from './audit.ts';
import type {
  Audit,
  AuditPage,
  AuditScan,
  AuditSelection,
  PageGate,
  SampleReason,
} from './types.ts';

/**
 * Starting an audit from a scan (EXTENSION.md section 5, step 1, and
 * milestone 2): the output folder of an @acessivo/scanner scan, or its
 * zipped copy, read in the browser. The audit takes its scope, WCAG version
 * and level, profiles and sample from the scan's results.json, keeps the
 * results whole for the checklist, the page inventory and the report, and
 * stores the screenshots the results point to as evidence.
 */

/** The largest results.json read, well above what a 500 page scan writes. */
export const RESULTS_MAX_BYTES = 200 * 1024 * 1024;

/** A file of the output folder, by its path inside the folder. */
export interface ScanFile {
  path: string;
  data: Blob;
}

export interface ReadScan {
  results: ScanResults;
  /** The scan's screenshots the results point to, by path. */
  evidence: ScanFile[];
  /** Screenshots the results point to that were not found. */
  missing: string[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Paths as the browser gives them for a folder ("scan-folder/results.json")
 * or a zip file, made relative to the folder that holds results.json.
 */
export function scanRoot(paths: string[]): string | undefined {
  const results = paths
    .map((p) => p.replace(/\\/g, '/'))
    .filter((p) => p === 'results.json' || p.endsWith('/results.json'))
    .sort((a, b) => a.split('/').length - b.split('/').length);
  const first = results[0];
  return first === undefined ? undefined : first.slice(0, -'results.json'.length);
}

/**
 * Checks that a parsed results.json is a scan in the scanner's results
 * model version 1, the one this extension reads, and explains what is wrong
 * when it is not.
 */
export function checkScan(value: unknown): ScanResults {
  if (!isObject(value)) throw new Error('Its results.json is not a scan’s results.');
  const version = value.schemaVersion;
  if (typeof version !== 'string')
    throw new Error('Its results.json has no schema version: it is not a scan’s results.');
  const major = version.split('.')[0];
  const ours = RESULTS_SCHEMA_VERSION.split('.')[0];
  if (major !== ours)
    throw new Error(
      `Its results.json is in version ${version} of the results model; this extension reads version ${ours ?? '1'}. ${Number(major) > Number(ours) ? 'Update the extension to open it.' : 'Scan again with a newer scanner.'}`,
    );
  const problems: string[] = [];
  if (!Array.isArray(value.pages)) problems.push('it has no pages');
  if (!Array.isArray(value.issues)) problems.push('it has no issues list');
  if (!isObject(value.settings)) problems.push('it has no settings');
  if (problems.length > 0)
    throw new Error(`Its results.json cannot be used: ${problems.join(', ')}.`);
  const results = value as unknown as ScanResults;
  selectionOf(results);
  return results;
}

/** The scan's WCAG version, level, profiles and best practices, as the audit's. */
export function selectionOf(results: ScanResults): AuditSelection {
  const { profiles, wcagVersion, level, bestPractices } = results.settings;
  if (!['2.0', '2.1', '2.2'].includes(wcagVersion) || !['A', 'AA', 'AAA'].includes(level))
    throw new Error('Its results.json has no valid WCAG version and level.');
  return {
    profiles: Array.isArray(profiles) ? profiles.filter((p) => typeof p === 'string') : [],
    wcagVersion,
    level,
    bestPractices,
  };
}

/** Every screenshot path the results point to: pages, states, pop-ups and elements. */
export function screenshotPaths(results: ScanResults): string[] {
  const paths = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const v of value) walk(v);
    } else if (isObject(value)) {
      for (const [key, v] of Object.entries(value)) {
        if (key === 'screenshot' && typeof v === 'string') paths.add(v);
        else walk(v);
      }
    }
  };
  walk(results.pages);
  walk(results.issues);
  return [...paths].filter((p) => !p.startsWith('/') && !p.split('/').includes('..'));
}

/** Reads the files of an output folder or zip: results.json and the screenshots it uses. */
export async function readScan(files: ScanFile[]): Promise<ReadScan> {
  const root = scanRoot(files.map((f) => f.path));
  if (root === undefined)
    throw new Error(
      'There is no results.json in it. Choose the output folder of a scan, the one that holds results.json and report.html.',
    );
  const byPath = new Map(
    files
      .map((f) => ({ ...f, path: f.path.replace(/\\/g, '/') }))
      .filter((f) => f.path.startsWith(root))
      .map((f) => [f.path.slice(root.length), f.data]),
  );
  const json = byPath.get('results.json');
  if (!json) throw new Error('Its results.json could not be read.');
  if (json.size > RESULTS_MAX_BYTES) throw new Error('Its results.json is too large to open.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(await json.text());
  } catch {
    throw new Error('Its results.json is not valid JSON.');
  }
  const results = checkScan(parsed);
  const evidence: ScanFile[] = [];
  const missing: string[] = [];
  for (const path of screenshotPaths(results)) {
    const data = byPath.get(path);
    if (data)
      evidence.push({ path, data: data.type ? data : new Blob([data], { type: imageType(path) }) });
    else missing.push(path);
  }
  return { results, evidence, missing };
}

function imageType(path: string): string {
  if (/\.jpe?g$/i.test(path)) return 'image/jpeg';
  if (/\.webp$/i.test(path)) return 'image/webp';
  return 'image/png';
}

/**
 * The scanner's reasons for choosing a page, in WCAG-EM terms
 * (EXTENSION.md section 5, step 3). The scanner's own words are kept in the
 * page's reason note.
 */
export function sampleReasons(reasons: string[]): SampleReason[] {
  const found = new Set<SampleReason>();
  for (const r of reasons) {
    if (r === 'random sample') found.add('random');
    else if (r.startsWith('one page of the')) found.add('template');
    else if (
      [
        'accessibility statement',
        'contact page',
        'legal page',
        'search page',
        'sign-in page',
      ].includes(r)
    )
      found.add('essential');
    else if (r === 'home page' || r.startsWith('linked from the')) found.add('common');
    else if (r !== 'listed in the sitemap') found.add('other');
  }
  return [...found];
}

/** What stood between the scanner and a page, as the audit's gates. */
function gatesOf(page: PageResult): PageGate[] {
  const gates = new Set<PageGate>();
  for (const s of page.states) {
    if (s.status !== 'gated') continue;
    if (s.gate === 'sign-in') gates.add('sign-in');
    else if (s.gate === 'paywall') gates.add('paywall');
  }
  return [...gates];
}

const STATUS_NOTES: Record<PageResult['status'], string> = {
  scanned: '',
  failed: 'The scanner could not load it.',
  blocked: 'The site refused the scanner.',
  gated: 'The scanner could not get past a gate (a sign-in, a paywall or an age check).',
};

/** An audit page for each scanned page, in the scan's order, linked to it. */
function pagesFromScan(results: ScanResults, now: Date): AuditPage[] {
  return results.pages.map((p) => {
    const note = [
      p.reasons.length > 0 ? `Chosen by the scanner: ${p.reasons.join('; ')}.` : '',
      STATUS_NOTES[p.status],
      p.error ?? '',
    ]
      .filter(Boolean)
      .join(' ');
    return {
      ...newPage({
        url: p.finalUrl ?? p.url,
        title: p.title?.trim() ? p.title.trim() : new URL(p.finalUrl ?? p.url).pathname,
        now,
      }),
      gates: gatesOf(p),
      reasons: sampleReasons(p.reasons),
      reasonNote: note,
      scanPage: p.number,
    };
  });
}

/** The base URLs of a scan: its start URLs, and the origin of any page outside them. */
export function scanBaseUrls(results: ScanResults): string[] {
  const bases: string[] = [];
  const add = (url: string | undefined) => {
    const b = url ? normalizeBaseUrl(url) : undefined;
    if (b && !bases.includes(b)) bases.push(b);
  };
  for (const u of results.discovery.startUrls) add(new URL(u).origin + '/');
  for (const p of results.pages) {
    const url = p.finalUrl ?? p.url;
    if (!inScope({ details: { ...emptyDetails(), baseUrls: bases } }, url))
      add(new URL(url).origin + '/');
  }
  return bases;
}

/** A new audit from a scan, its pages linked to the scanned ones. */
export function auditFromScan(
  read: Pick<ReadScan, 'results'>,
  options: { source: string; evidence: Record<string, string>; now?: Date; id?: string },
): Audit {
  const now = options.now ?? new Date();
  const { results } = read;
  const bases = scanBaseUrls(results);
  const first = bases[0];
  const audit = newAudit({
    details: {
      ...emptyDetails(now),
      siteName: first ? new URL(first).host : '',
      baseUrls: bases,
    },
    selection: selectionOf(results),
    start: 'scan',
    now,
    ...(options.id ? { id: options.id } : {}),
  });
  const scan: AuditScan = {
    results,
    source: options.source,
    importedAt: now.toISOString(),
    evidence: options.evidence,
  };
  return { ...audit, pages: pagesFromScan(results, now), scan };
}

/** The scanned page an audit page is linked to. */
export function scannedPage(audit: Audit, page: AuditPage): PageResult | undefined {
  if (page.scanPage === undefined) return undefined;
  return audit.scan?.results.pages.find((p) => p.number === page.scanPage);
}

/**
 * The scan's issues on one scanned page: its own, and the site-wide ones
 * found on it, with only the elements reported there.
 */
export function scanIssuesOn(results: ScanResults, number: number): Omit<Issue, 'id'>[] {
  const issues: Omit<Issue, 'id'>[] = [];
  for (const issue of results.issues) {
    const rest: Partial<Issue> = { ...issue };
    delete rest.id;
    if (issue.pages === undefined) {
      if (issue.page === number) issues.push(rest as Omit<Issue, 'id'>);
    } else if (issue.pages.includes(number)) {
      const nodes = issue.nodes.filter((n) => n.pages === undefined || n.pages.includes(number));
      if (nodes.length > 0) issues.push({ ...(rest as Omit<Issue, 'id'>), nodes });
    }
  }
  return issues;
}

/**
 * Whether a page can be linked to another scanned page, or unlinked: only
 * while no automated result on it was reviewed, since linking changes the
 * URL its results are fingerprinted with.
 */
export function canRelink(audit: Audit, pageId: string): boolean {
  return !audit.reviews.some((r) => r.pageId === pageId);
}

/** The audit with a page linked to a scanned page, or unlinked. */
export function linkPage(audit: Audit, pageId: string, scanPage: number | undefined): Audit {
  if (!canRelink(audit, pageId))
    throw new Error('Results on this page were reviewed, so it cannot be linked to another page.');
  return {
    ...audit,
    pages: audit.pages.map((p) => {
      if (p.id !== pageId) return p;
      const next = { ...p };
      delete next.scanPage;
      return scanPage === undefined ? next : { ...next, scanPage };
    }),
  };
}

/**
 * The audit with a linked page's address changed to the one actually
 * audited, such as the signed-in page the scanner was sent away from. Its
 * automated results keep the scanned page's fingerprints.
 */
export function setPageUrl(audit: Audit, pageId: string, url: string): Audit {
  const target = new URL(url);
  target.hash = '';
  return {
    ...audit,
    pages: audit.pages.map((p) => (p.id === pageId ? { ...p, url: target.href } : p)),
  };
}
