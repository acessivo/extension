import { inScope } from '../audit/audit.ts';
import { canRelink, linkPage, setPageUrl } from '../audit/scan.ts';
import type { Audit, AuditPage } from '../audit/types.ts';
import { scannedPageOf } from '../scanner.ts';
import { currentWebPage, samePage } from '../tabs.ts';
import type { App, View } from './app.ts';
import { h, record, uid } from './dom.ts';
import { saveAndShow } from './pages.ts';

const STATUS: Record<string, string> = {
  scanned: 'scanned',
  failed: 'could not be loaded',
  blocked: 'the site refused the scanner',
  gated: 'behind a gate the scanner could not pass',
};

/**
 * The scanned page an audit page is, and the address it is actually
 * audited at (EXTENSION.md section 5, step 2, and milestone 2): a signed-in
 * page often has another address than the one the scanner was given or
 * sent to. Shown only for audits with a scan.
 */
export function scanLinkSection(app: App, audit: Audit, page: AuditPage): HTMLElement | null {
  const scan = audit.scan;
  if (!scan) return null;
  const scanned = scannedPageOf(audit, page);
  const here: View = { name: 'page', id: audit.id, pageId: page.id, focus: 'scan-link' };
  const relink = canRelink(audit, page.id);

  const selectId = uid('scan-page');
  const select = h(
    'select',
    { id: selectId, 'aria-describedby': `${selectId}-hint`, disabled: !relink },
    h('option', { value: '', selected: page.scanPage === undefined }, 'Not linked'),
    scan.results.pages.map((p) =>
      h(
        'option',
        { value: String(p.number), selected: p.number === page.scanPage },
        `${String(p.number)}: ${p.title ?? p.url} (${p.url})`,
      ),
    ),
  );
  const linkForm = h(
    'form',
    {},
    h(
      'p',
      { class: 'field' },
      h('label', { for: selectId }, 'Scanned page'),
      h(
        'span',
        { id: `${selectId}-hint`, class: 'hint' },
        relink
          ? 'Its automated results are shown here, and results from the browser are matched with them.'
          : 'Results on this page were reviewed, so the link cannot change any more.',
      ),
      select,
    ),
    relink ? h('p', {}, h('button', { type: 'submit' }, 'Link')) : null,
  );
  linkForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const number = select.value ? Number(select.value) : undefined;
    void saveAndShow(
      app,
      linkPage(audit, page.id, number),
      number === undefined
        ? 'Not linked to a scanned page.'
        : `Linked to scanned page ${String(number)}.`,
      here,
    );
  });

  const useTab = async () => {
    const tab = await currentWebPage();
    if (!tab) {
      app.announce('Open the page you audit in a tab first, with access granted to its site.');
      return;
    }
    if (!inScope(audit, tab.url)) {
      app.announce(`${tab.url} is outside the audit’s base URLs. Add its site to the audit first.`);
      return;
    }
    if (samePage(tab.url, page.url) && new URL(tab.url).search === new URL(page.url).search) {
      app.announce('This page is already at the address in the tab.');
      return;
    }
    await saveAndShow(app, setPageUrl(audit, page.id, tab.url), `Now audited at ${tab.url}.`, here);
  };

  return h(
    'section',
    { 'aria-labelledby': 'scan-link' },
    h('h2', { id: 'scan-link', tabindex: -1 }, 'In the scan'),
    scanned
      ? h(
          'ul',
          {},
          record('Scanned page', `${String(scanned.number)}: ${scanned.url}`),
          record('Status', STATUS[scanned.status] ?? scanned.status),
          scanned.error ? record('Why', scanned.error) : null,
          scanned.reasons.length > 0 ? record('Chosen because', scanned.reasons.join('; ')) : null,
        )
      : h('p', {}, 'This page is not linked to a page of the scan.'),
    scanned && (scanned.finalUrl ?? scanned.url) !== page.url
      ? h(
          'p',
          {},
          `You audit it at ${page.url}. Its automated results are matched with the scan’s by the scanned address.`,
        )
      : null,
    scanned
      ? h(
          'p',
          {},
          'If you audit this page at another address, for example signed in, open it in a tab, then use its address here.',
        )
      : null,
    scanned
      ? h(
          'p',
          {},
          h(
            'button',
            { type: 'button', onclick: () => void useTab() },
            'Use the address of the page in the current tab',
          ),
        )
      : null,
    linkForm,
  );
}
