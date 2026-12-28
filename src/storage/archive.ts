import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { auditName } from '../audit/audit.ts';
import { auditTool, migrateAudit } from '../audit/migrate.ts';
import type { Audit, Evidence, EvidenceFile } from '../audit/types.ts';
import { checkAudit as checkAuditFile } from '../scanner.ts';

/**
 * An audit as one zip file, to archive it, hand it to another auditor,
 * resume it on another computer (EXTENSION.md section 5, step 5), or write
 * its report with `acessivo-scanner report audit.json` once unzipped:
 *
 * - audit.json: the audit, in the scanner's audit schema, with the index of
 *   its evidence files.
 * - evidence/<id>.<extension>: screenshots and other files.
 * - README.txt: what the file is, and the personal data notice.
 *
 * Archives exported before the audit schema have the evidence index in
 * evidence.json instead; it is still read.
 */

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'text/plain': 'txt',
};

/** The largest archive imported, and the largest audit.json in it. */
export const IMPORT_MAX_BYTES = 500 * 1024 * 1024;
const AUDIT_MAX_BYTES = 50 * 1024 * 1024;

/** A file name for the archive: the audit's name and date, in lower case words. */
export function archiveName(audit: Audit): string {
  const words =
    auditName(audit)
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? [];
  const name = words.join('-').slice(0, 60) || 'audit';
  return `acessivo-audit-${name}-${audit.details.date || audit.createdAt.slice(0, 10)}.zip`;
}

function readme(audit: Audit, version: string): string {
  return [
    `Acessivo Audit ${version}: ${auditName(audit)}`,
    '',
    'This file is an accessibility audit exported from the Acessivo Audit browser extension.',
    'Open it with "Import an audit" in the extension to resume it.',
    '',
    audit.details.personalData
      ? 'This audit may include personal data: screenshots and notes of pages behind a sign-in. Keep this file safe, share it only with people who need it, and delete it when it is no longer needed.'
      : 'The auditor marked this audit as holding no personal data.',
    '',
    'https://acessivo.com',
    '',
  ].join('\n');
}

/** Where an evidence file goes next to audit.json. */
export function evidencePath(item: Pick<Evidence, 'id' | 'type'>): string {
  return `evidence/${item.id}.${EXTENSIONS[item.type] ?? 'bin'}`;
}

/**
 * The audit as written out, in an archive or for a report: its evidence
 * index made from the evidence stored with it, and the tool that writes it
 * now.
 */
export function auditForExport(audit: Audit, evidence: Evidence[]): Audit {
  const index = evidence.map((item): EvidenceFile => ({
    id: item.id,
    type: item.type,
    file: evidencePath(item),
    createdAt: item.createdAt,
    redacted: item.redacted,
    ...(item.caption !== undefined ? { caption: item.caption } : {}),
    ...(item.url !== undefined ? { url: item.url } : {}),
  }));
  return { ...audit, tool: auditTool(), evidence: index };
}

export async function exportArchive(
  audit: Audit,
  evidence: Evidence[],
  version: string,
): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  for (const item of evidence) {
    files[evidencePath(item)] = new Uint8Array(await item.data.arrayBuffer());
  }
  files['audit.json'] = strToU8(`${JSON.stringify(auditForExport(audit, evidence), null, 2)}\n`);
  files['README.txt'] = strToU8(readme(audit, version));
  return zipSync(files, { level: 6 });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * An imported audit brought up to the audit schema and checked with the
 * scanner's checkAudit, so a damaged or unrelated file is refused before it
 * is stored.
 */
export function checkAudit(value: unknown): Audit {
  return checkAuditFile(migrateAudit(value));
}

export interface ImportedArchive {
  audit: Audit;
  evidence: Omit<Evidence, 'auditId'>[];
}

/** Reads an exported archive. Throws with a message for the auditor when it is not one. */
export function importArchive(bytes: Uint8Array): ImportedArchive {
  if (bytes.byteLength > IMPORT_MAX_BYTES)
    throw new Error('This file is too large to be an audit.');
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) =>
        f.name === 'audit.json' || f.name === 'evidence.json' || f.name.startsWith('evidence/'),
    });
  } catch {
    throw new Error('This file is not a zip file.');
  }
  const auditFile = files['audit.json'];
  if (!auditFile)
    throw new Error('This zip file has no audit.json, so it is not an exported audit.');
  if (auditFile.byteLength > AUDIT_MAX_BYTES) throw new Error('Its audit.json is too large.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(strFromU8(auditFile));
  } catch {
    throw new Error('Its audit.json is not valid JSON.');
  }
  const audit = checkAudit(parsed);
  // Older archives keep the evidence index in evidence.json.
  const index = files['evidence.json'];
  let entries: unknown = audit.evidence;
  if (index) {
    try {
      entries = JSON.parse(strFromU8(index));
    } catch {
      throw new Error('Its evidence.json is not valid JSON.');
    }
  }
  const evidence: Omit<Evidence, 'auditId'>[] = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!isObject(entry) || typeof entry.id !== 'string' || typeof entry.file !== 'string')
      continue;
    const data = files[entry.file];
    if (!data || !entry.file.startsWith('evidence/')) continue;
    const type = typeof entry.type === 'string' ? entry.type : 'application/octet-stream';
    evidence.push({
      id: entry.id,
      type,
      data: new Blob([new Uint8Array(data)], { type }),
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString(),
      redacted: entry.redacted === true,
      ...(typeof entry.caption === 'string' ? { caption: entry.caption } : {}),
      ...(typeof entry.url === 'string' ? { url: entry.url } : {}),
    });
  }
  // The index is written again from the evidence store on export.
  return { audit: { ...audit, evidence: [] }, evidence };
}

/**
 * The imported audit and evidence with new ids, so an audit imported twice,
 * or into the browser it came from, is kept as a copy rather than
 * overwriting the one already there.
 */
export function asCopy(
  imported: ImportedArchive,
  newId: () => string = () => crypto.randomUUID(),
): ImportedArchive {
  const ids = new Map(imported.evidence.map((e) => [e.id, newId()]));
  const swap = (id: string): string => ids.get(id) ?? id;
  const original = imported.audit;
  const audit: Audit = {
    ...original,
    id: newId(),
    details: { ...original.details, siteName: `${auditName(original)} (copy)` },
    pages: original.pages.map((p) => ({
      ...p,
      runs: p.runs.map((r) => ({
        ...r,
        issues: r.issues.map((i) => ({
          ...i,
          nodes: i.nodes.map((n) => (n.screenshot ? { ...n, screenshot: swap(n.screenshot) } : n)),
        })),
      })),
    })),
    processes: original.processes.map((p) => ({
      ...p,
      steps: p.steps.map((s) => (s.screenshot ? { ...s, screenshot: swap(s.screenshot) } : s)),
    })),
    findings: original.findings.map((f) => ({
      ...f,
      evidence: f.evidence.map(swap),
      elements: f.elements.map((el) =>
        el.screenshot ? { ...el, screenshot: swap(el.screenshot) } : el,
      ),
    })),
    evidence: original.evidence.map((e) => {
      const id = swap(e.id);
      return { ...e, id, file: evidencePath({ id, type: e.type }) };
    }),
    ...(original.retest
      ? {
          retest: {
            ...original.retest,
            findings: original.retest.findings.map((f) => ({
              ...f,
              evidence: f.evidence.map(swap),
            })),
          },
        }
      : {}),
    ...(original.scan
      ? {
          scan: {
            ...original.scan,
            evidence: Object.fromEntries(
              Object.entries(original.scan.evidence).map(([path, id]) => [path, swap(id)]),
            ),
          },
        }
      : {}),
  };
  return { audit, evidence: imported.evidence.map((e) => ({ ...e, id: swap(e.id) })) };
}
