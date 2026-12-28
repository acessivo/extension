import { browser } from 'wxt/browser';

import {
  auditName,
  emptyDetails,
  makeSelection,
  newAudit,
  normalizeBaseUrl,
  originPatterns,
} from '../audit/audit.ts';
import type { Audit } from '../audit/types.ts';
import { grantedPatterns, removePatterns, requestPatterns } from '../permissions.ts';
import { SEVERITY_LABELS } from '../audit/findings.ts';
import { SCANNER_VERSION, compareCriteria, profile } from '../scanner.ts';
import {
  deleteAudit,
  deleteCaptures,
  getAudit,
  listAudits,
  listCaptures,
  saveAudit,
} from '../storage/db.ts';
import type { App, Render, View } from './app.ts';
import { exportSection, importSection } from './archive.ts';
import { detailsForm } from './details-form.ts';
import type { DetailsValues } from './details-form.ts';
import { confirmDialog, formatTime, h, record } from './dom.ts';
import { findingView } from './finding-view.ts';
import { scanImportSection, scanSummary } from './scan-import.ts';
import { pageView } from './page-view.ts';
import { pagesSection, saveAndShow } from './pages.ts';

export const render: Render = async (app, view) => {
  switch (view.name) {
    case 'list':
      return listView(app);
    case 'new':
      return newView(app);
    case 'audit':
      return auditView(app, view);
    case 'page':
      return pageView(app, view);
    case 'finding':
      return findingView(app, view);
  }
};

/**
 * Screenshots taken from pages and not attached to any finding yet: they
 * may show personal data, so the auditor can see and delete them here too
 * (EXTENSION.md section 10).
 */
async function waitingSection(app: App): Promise<HTMLElement | null> {
  const waiting = await listCaptures(app.db);
  if (waiting.length === 0) return null;
  const count = waiting.length === 1 ? '1 screenshot' : `${String(waiting.length)} screenshots`;
  return h(
    'section',
    { 'aria-labelledby': 'waiting' },
    h('h2', { id: 'waiting' }, 'Screenshots waiting'),
    h(
      'p',
      {},
      `${count} taken from pages, not attached to a finding yet. Open a finding to black them out and attach them.`,
    ),
    h(
      'p',
      {},
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            void confirmDialog({
              title: `Delete ${count} waiting?`,
              text: 'They are deleted from this browser and cannot be attached any more.',
              confirm: 'Delete',
              cancel: 'Keep them',
            }).then(async (yes) => {
              if (!yes) return;
              await deleteCaptures(
                app.db,
                waiting.map((c) => c.id),
              );
              await app.show({ name: 'list' });
              app.announce('Waiting screenshots deleted.');
            });
          },
        },
        'Delete waiting screenshots',
      ),
    ),
  );
}

async function listView(app: App): Promise<Node[]> {
  const audits = await listAudits(app.db);
  const waiting = await waitingSection(app);
  return [
    h('h1', {}, 'Acessivo Audit'),
    h(
      'p',
      {},
      h('button', { type: 'button', onclick: () => void app.show({ name: 'new' }) }, 'New audit'),
    ),
    h('h2', {}, 'Audits'),
    audits.length === 0
      ? h('p', {}, 'No audits yet. Start one with "New audit".')
      : h(
          'ul',
          { class: 'audits' },
          audits.map((a) =>
            h(
              'li',
              {},
              h(
                'button',
                {
                  type: 'button',
                  class: 'link',
                  onclick: () => void app.show({ name: 'audit', id: a.id }),
                },
                auditName(a),
              ),
              h(
                'ul',
                {},
                record('Changed', formatTime(a.updatedAt)),
                record('Pages', String(a.pages.length)),
              ),
            ),
          ),
        ),
    ...(waiting ? [waiting] : []),
    scanImportSection(app),
    importSection(app),
    h(
      'p',
      { id: 'version', class: 'hint' },
      `Version: ${browser.runtime.getManifest().version}, with Acessivo Scanner ${SCANNER_VERSION}`,
    ),
  ];
}

/** The http or https address of the tab in front of the auditor, when the browser gives it. */
async function currentTabUrl(): Promise<string | undefined> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    return tab?.url ? normalizeBaseUrl(new URL(tab.url).origin) : undefined;
  } catch {
    return undefined;
  }
}

async function newView(app: App): Promise<Node[]> {
  const url = await currentTabUrl();
  const details = { ...emptyDetails(), baseUrls: url ? [url] : [] };
  const form = detailsForm({
    initial: { details, selection: makeSelection({ profiles: [] }) },
    submitLabel: 'Start audit',
    onCancel: () => void app.show({ name: 'list' }),
    onSubmit: (values) => {
      const audit = newAudit(values);
      // Asked for first, while the browser still counts this as the
      // auditor's own action.
      const asked = requestPatterns(originPatterns(audit));
      void (async () => {
        await saveAudit(app.db, audit);
        const granted = await asked.catch(() => false);
        await app.show({ name: 'audit', id: audit.id });
        app.announce(
          granted
            ? 'Audit started.'
            : 'Audit started without access to its sites. Grant access before checking pages.',
        );
      })();
    },
  });
  return [
    h('h1', {}, 'New audit'),
    h(
      'p',
      {},
      'The audit starts from the sites you name here. You can change these details at any time.',
    ),
    form,
  ];
}

function selectionText(audit: Audit): string {
  const { profiles, wcagVersion, level, bestPractices } = audit.selection;
  const names = profiles.map((id) => profile(id)?.name ?? id);
  const wcag = `WCAG ${wcagVersion} ${level}`;
  const base =
    names.length === 0 || (names.length === 1 && names[0] === wcag)
      ? wcag
      : `${names.join(', ')} (${wcag})`;
  return bestPractices ? `${base}, with best practices` : base;
}

async function auditView(app: App, view: Extract<View, { name: 'audit' }>): Promise<Node[]> {
  const audit = await getAudit(app.db, view.id);
  if (!audit) {
    return [
      h('h1', {}, 'Audit not found'),
      h('p', {}, 'It may have been deleted.'),
      h(
        'p',
        {},
        h(
          'button',
          { type: 'button', onclick: () => void app.show({ name: 'list' }) },
          'All audits',
        ),
      ),
    ];
  }
  const save = (changed: Audit, message: string, focus?: string) =>
    saveAndShow(app, changed, message, focus);
  return [
    h(
      'p',
      {},
      h('button', { type: 'button', onclick: () => void app.show({ name: 'list' }) }, 'All audits'),
    ),
    h('h1', {}, auditName(audit)),
    await accessSection(app, audit),
    detailsSection(audit, save),
    ...[scanSummary(audit)].filter((n) => n !== null),
    pagesSection(app, audit),
    findingsSection(app, audit),
    exportSection(app, audit),
    deleteSection(app, audit),
  ];
}

async function accessSection(app: App, audit: Audit): Promise<HTMLElement> {
  const patterns = originPatterns(audit);
  const granted = await grantedPatterns(patterns);
  const missing = patterns.filter((p) => !granted.has(p));
  const refresh = (message: string) => async () => {
    await app.show({ name: 'audit', id: audit.id, focus: 'access' });
    app.announce(message);
  };
  return h(
    'section',
    { 'aria-labelledby': 'access' },
    h('h2', { id: 'access' }, 'Access to the sites'),
    h(
      'p',
      {},
      'The extension reads pages only on the sites of this audit, and only after you grant access.',
    ),
    h(
      'ul',
      {},
      patterns.map((p) => record(p, granted.has(p) ? 'access granted' : 'no access')),
    ),
    h(
      'p',
      { class: 'actions' },
      missing.length > 0
        ? h(
            'button',
            {
              type: 'button',
              onclick: () => {
                void requestPatterns(missing)
                  .catch(() => false)
                  .then((ok) => refresh(ok ? 'Access granted.' : 'Access was not granted.')());
              },
            },
            'Grant access',
          )
        : null,
      granted.size > 0
        ? h(
            'button',
            {
              type: 'button',
              onclick: () => {
                void removePatterns([...granted])
                  .catch(() => false)
                  .then((ok) => refresh(ok ? 'Access removed.' : 'Access could not be removed.')());
              },
            },
            'Remove access',
          )
        : null,
    ),
  );
}

function detailsSection(
  audit: Audit,
  save: (changed: Audit, message: string, focus?: string) => Promise<void>,
): HTMLElement {
  const d = audit.details;
  const section = h('section', { 'aria-labelledby': 'details' });
  const show = () => {
    section.replaceChildren(
      h('h2', { id: 'details' }, 'Details'),
      h(
        'ul',
        {},
        record('Site name', d.siteName || 'not given'),
        record('Base URLs', d.baseUrls.join(', ')),
        record('Audited against', selectionText(audit)),
        record('Auditor', d.auditor || 'not given'),
        record('Date', d.date || 'not given'),
        record('Test environment', d.environment || 'not given'),
        record('In scope', d.inScope || 'not given'),
        record('Out of scope', d.outOfScope || 'not given'),
        record('Includes personal data', d.personalData ? 'yes' : 'no'),
      ),
      h('p', {}, h('button', { type: 'button', onclick: edit }, 'Edit details')),
    );
  };
  const edit = () => {
    const form = detailsForm({
      initial: { details: d, selection: audit.selection },
      submitLabel: 'Save details',
      onCancel: () => {
        show();
        (section.querySelector('h2') as HTMLElement).focus();
      },
      onSubmit: (values: DetailsValues) => {
        const changed = { ...audit, ...values };
        // New sites need access too; asked for while this is still the
        // auditor's own action.
        const added = originPatterns(changed).filter((p) => !originPatterns(audit).includes(p));
        const asked = requestPatterns(added).catch(() => false);
        void asked.then(() => save(changed, 'Details saved.', 'details'));
      },
    });
    section.replaceChildren(h('h2', { id: 'details', tabindex: -1 }, 'Edit details'), form);
    (section.querySelector('h2') as HTMLElement).focus();
  };
  show();
  return section;
}

function deleteSection(app: App, audit: Audit): HTMLElement {
  const dialog = h(
    'dialog',
    { 'aria-labelledby': 'delete-title' },
    h('h2', { id: 'delete-title' }, `Delete ${auditName(audit)}?`),
    h(
      'p',
      {},
      'The audit and all its screenshots are deleted from this browser. Files you exported are not.',
    ),
    h(
      'form',
      { method: 'dialog', class: 'actions' },
      h('button', { value: 'delete' }, 'Delete audit'),
      h('button', { value: 'cancel', autofocus: true }, 'Keep it'),
    ),
  );
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'delete') return;
    void (async () => {
      await deleteAudit(app.db, audit.id);
      await app.show({ name: 'list' });
      app.announce('Audit deleted.');
    })();
  });
  return h(
    'section',
    { 'aria-labelledby': 'delete' },
    h('h2', { id: 'delete' }, 'Delete'),
    h(
      'p',
      {},
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            dialog.returnValue = '';
            dialog.showModal();
          },
        },
        'Delete audit',
      ),
    ),
    dialog,
  );
}

/** Every finding of the audit, with the pages it is on. */
function findingsSection(app: App, audit: Audit): HTMLElement {
  const sorted = [...audit.findings].sort(
    (a, b) =>
      compareCriteria(a.criteria[0] ?? '9', b.criteria[0] ?? '9') ||
      a.createdAt.localeCompare(b.createdAt),
  );
  return h(
    'section',
    { 'aria-labelledby': 'all-findings' },
    h('h2', { id: 'all-findings' }, 'Findings'),
    sorted.length === 0
      ? h('p', {}, 'No findings yet. Record them from each page.')
      : h(
          'ul',
          { class: 'findings' },
          sorted.map((f) => {
            const pages = f.pageIds
              .map((id) => audit.pages.find((p) => p.id === id))
              .filter((p) => p !== undefined);
            const first = pages[0];
            return h(
              'li',
              {},
              first
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'link',
                      onclick: () =>
                        void app.show({
                          name: 'finding',
                          id: audit.id,
                          pageId: first.id,
                          findingId: f.id,
                        }),
                    },
                    f.title,
                  )
                : h('span', {}, f.title),
              h(
                'ul',
                {},
                record('Criteria', f.criteria.join(', ')),
                record('Severity', SEVERITY_LABELS[f.severity]),
                record('Pages', pages.map((p) => p.title).join(', ')),
              ),
            );
          }),
        ),
  );
}
