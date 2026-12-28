import { browser } from 'wxt/browser';

import { auditName } from '../audit/audit.ts';
import type { Audit } from '../audit/types.ts';
import { archiveName, asCopy, exportArchive, importArchive } from '../storage/archive.ts';
import { getAudit, listEvidence, saveAudit, saveEvidence } from '../storage/db.ts';
import type { App } from './app.ts';
import { h, uid } from './dom.ts';

/**
 * Saves bytes as a file through the browser's own download, as for a link
 * with a download attribute, so the extension needs no downloads
 * permission.
 */
function download(bytes: Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
  const link = h('a', { href: url, download: name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

export function exportSection(app: App, audit: Audit): HTMLElement {
  return h(
    'section',
    { 'aria-labelledby': 'export' },
    h('h2', { id: 'export' }, 'Export'),
    h(
      'p',
      {},
      'Save the whole audit, with its screenshots, as one zip file, to archive it, hand it to another auditor or resume it in another browser. The file is yours to keep safe: once exported, the extension cannot delete it.',
    ),
    audit.details.personalData
      ? h(
          'p',
          {},
          'This audit is marked as including personal data. The file says so. Share it only with people who need it.',
        )
      : null,
    h(
      'p',
      {},
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            void (async () => {
              const latest = (await getAudit(app.db, audit.id)) ?? audit;
              const evidence = await listEvidence(app.db, audit.id);
              const bytes = await exportArchive(
                latest,
                evidence,
                browser.runtime.getManifest().version,
              );
              const name = archiveName(latest);
              download(bytes, name, 'application/zip');
              app.announce(`Exported as ${name}.`);
            })();
          },
        },
        'Export as a zip file',
      ),
    ),
  );
}

export function importSection(app: App): HTMLElement {
  const id = uid('import');
  const hintId = `${id}-hint`;
  const input = h('input', {
    id,
    type: 'file',
    accept: '.zip,application/zip',
    'aria-describedby': hintId,
  });
  const form = h(
    'form',
    {},
    h(
      'p',
      { class: 'field' },
      h('label', { for: id }, 'Audit file'),
      h('span', { id: hintId, class: 'hint' }, 'A zip file exported from Acessivo Audit.'),
      input,
    ),
    h('p', {}, h('button', { type: 'submit' }, 'Import')),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const file = input.files?.[0];
    if (!file) {
      app.announce('Choose an audit file first.');
      input.focus();
      return;
    }
    void (async () => {
      try {
        let imported = importArchive(new Uint8Array(await file.arrayBuffer()));
        const copy = (await getAudit(app.db, imported.audit.id)) !== undefined;
        if (copy) imported = asCopy(imported);
        for (const e of imported.evidence)
          await saveEvidence(app.db, { ...e, auditId: imported.audit.id });
        await saveAudit(app.db, imported.audit);
        await app.show({ name: 'audit', id: imported.audit.id });
        app.announce(
          copy
            ? `Imported as a copy, since this audit is already here: ${auditName(imported.audit)}.`
            : `Imported ${auditName(imported.audit)}. Grant access to its sites before checking pages.`,
        );
      } catch (error: unknown) {
        app.announce(
          `The file could not be imported. ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    })();
  });
  return h(
    'section',
    { 'aria-labelledby': 'import' },
    h('h2', { id: 'import' }, 'Import an audit'),
    form,
  );
}
