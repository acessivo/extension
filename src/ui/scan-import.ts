import { unzipSync } from 'fflate';

import { auditName } from '../audit/audit.ts';
import { auditFromScan, readScan } from '../audit/scan.ts';
import type { ScanFile } from '../audit/scan.ts';
import type { Audit } from '../audit/types.ts';
import { IMPORT_MAX_BYTES } from '../storage/archive.ts';
import { saveAudit, saveEvidence } from '../storage/db.ts';
import type { App } from './app.ts';
import { formatTime, h, record, uid } from './dom.ts';

/** The files of a zipped output folder. */
async function zipFiles(file: File): Promise<ScanFile[]> {
  if (file.size > IMPORT_MAX_BYTES) throw new Error('This zip file is too large to open.');
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      // Only what an audit can use: the results and the screenshots.
      filter: (f) => f.name.endsWith('results.json') || /\.(png|jpe?g|webp)$/i.test(f.name),
    });
  } catch {
    throw new Error('This file is not a zip file.');
  }
  return Object.entries(files).map(([path, data]) => ({
    path,
    data: new Blob([new Uint8Array(data)]),
  }));
}

/** The files of a folder chosen with a folder input, by their path inside it. */
function folderFiles(list: FileList): ScanFile[] {
  return [...list].map((f) => ({ path: f.webkitRelativePath || f.name, data: f }));
}

/**
 * Starting an audit from a scan (EXTENSION.md section 5, step 1): the
 * scanner's output folder, or a zip file of it, read here in the browser.
 * Nothing is sent anywhere.
 */
export function scanImportSection(app: App): HTMLElement {
  const folderId = uid('scan-folder');
  const zipId = uid('scan-zip');
  const folder = h('input', {
    id: folderId,
    type: 'file',
    webkitdirectory: true,
    'aria-describedby': `${folderId}-hint`,
  });
  const zip = h('input', {
    id: zipId,
    type: 'file',
    accept: '.zip,application/zip',
    'aria-describedby': `${zipId}-hint`,
  });
  const form = h(
    'form',
    {},
    h(
      'p',
      { class: 'field' },
      h('label', { for: folderId }, 'Scan output folder'),
      h(
        'span',
        { id: `${folderId}-hint`, class: 'hint' },
        'The folder an Acessivo Scanner scan wrote, with results.json and report.html in it. The browser may ask you to confirm reading its files; they stay on your computer.',
      ),
      folder,
    ),
    h(
      'p',
      { class: 'field' },
      h('label', { for: zipId }, 'Or a zip file of the folder'),
      h('span', { id: `${zipId}-hint`, class: 'hint' }, 'Used when no folder is chosen.'),
      zip,
    ),
    h('p', {}, h('button', { type: 'submit' }, 'Start audit from scan')),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const fromFolder = folder.files && folder.files.length > 0 ? folder.files : undefined;
    const zipFile = zip.files?.[0];
    if (!fromFolder && zipFile === undefined) {
      app.announce('Choose a scan output folder or a zip file first.');
      folder.focus();
      return;
    }
    void (async () => {
      try {
        app.announce('Reading the scan.');
        let files: ScanFile[];
        let source: string;
        if (fromFolder) {
          files = folderFiles(fromFolder);
          source = files[0]?.path.split('/')[0] ?? 'folder';
        } else if (zipFile) {
          files = await zipFiles(zipFile);
          source = zipFile.name;
        } else return;
        const read = await readScan(files);
        const ids: Record<string, string> = {};
        for (const e of read.evidence) ids[e.path] = crypto.randomUUID();
        const audit = auditFromScan(read, { source, evidence: ids });
        const now = new Date().toISOString();
        for (const e of read.evidence)
          await saveEvidence(app.db, {
            id: ids[e.path] ?? crypto.randomUUID(),
            auditId: audit.id,
            type: e.data.type || 'image/png',
            data: e.data,
            createdAt: now,
            redacted: false,
            caption: `Screenshot from the scan: ${e.path}`,
          });
        await saveAudit(app.db, audit);
        await app.show({ name: 'audit', id: audit.id });
        const missing =
          read.missing.length > 0
            ? ` ${String(read.missing.length)} screenshots the results name were not in it.`
            : '';
        app.announce(
          `Started ${auditName(audit)} from the scan, with ${String(audit.pages.length)} pages.${missing} Grant access to its sites before checking pages.`,
        );
      } catch (error: unknown) {
        app.announce(
          `The scan could not be opened. ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    })();
  });
  return h(
    'section',
    { 'aria-labelledby': 'from-scan' },
    h('h2', { id: 'from-scan' }, 'Start from a scan'),
    form,
  );
}

/** What the audit's scan was, on the audit screen. */
export function scanSummary(audit: Audit): HTMLElement | null {
  const scan = audit.scan;
  if (!scan) return null;
  const r = scan.results;
  const scanned = r.pages.filter((p) => p.status === 'scanned').length;
  const notScanned = r.pages.length - scanned;
  return h(
    'section',
    { 'aria-labelledby': 'scan' },
    h('h2', { id: 'scan' }, 'Scan'),
    h(
      'ul',
      {},
      record('From', scan.source),
      record('Tool', `${r.tool.name} ${r.tool.version}`),
      record('Scanned', formatTime(r.startedAt)),
      record(
        'Pages',
        `${String(r.pages.length)}${notScanned > 0 ? `, ${String(notScanned)} not scanned (blocked, behind a gate or failed)` : ''}`,
      ),
      record(
        'Failures',
        `${String(r.summary.failures.total)} issues on ${String(r.summary.failures.elements)} elements`,
      ),
      record(
        'Items to review',
        `${String(r.summary.needsReview.total)} issues on ${String(r.summary.needsReview.elements)} elements`,
      ),
    ),
    h(
      'p',
      {},
      'Each scanned page is a page of this audit, with the scan’s results on it. Pages the scanner could not reach are kept so you can audit them here, signed in if needed: open each one and link it to the address you actually audit.',
    ),
  );
}
