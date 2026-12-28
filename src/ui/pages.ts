import { touched } from '../audit/audit.ts';
import {
  GATE_LABELS,
  SAMPLE_REASON_LABELS,
  addPage,
  canDeletePage,
  deletePage,
  updatePage,
} from '../audit/pages.ts';
import { PAGE_GATES, SAMPLE_REASONS } from '../audit/types.ts';
import type { Audit, AuditPage, PageGate, SampleReason } from '../audit/types.ts';
import { saveAudit } from '../storage/db.ts';
import { currentWebPage } from '../tabs.ts';
import type { App, View } from './app.ts';
import { confirmDialog, formatTime, h, hidden, record, uid } from './dom.ts';

/**
 * Saves the audit, shows a screen (the audit, with focus on the element
 * with the id, unless another view is given) and says what changed.
 */
export async function saveAndShow(
  app: App,
  audit: Audit,
  message: string,
  focus?: string | View,
): Promise<void> {
  await saveAudit(app.db, touched(audit));
  await app.show(
    typeof focus === 'object'
      ? focus
      : { name: 'audit', id: audit.id, ...(focus ? { focus } : {}) },
  );
  app.announce(message);
}

function checkboxes<T extends string>(
  legend: string,
  values: readonly T[],
  labels: Record<T, string>,
  checked: readonly T[],
): { fieldset: HTMLFieldSetElement; read: () => T[] } {
  const boxes = values.map((v) => {
    const id = uid('choice');
    const box = h('input', { type: 'checkbox', id, value: v, checked: checked.includes(v) });
    return { v, box, li: h('li', {}, box, ' ', h('label', { for: id }, labels[v])) };
  });
  return {
    fieldset: h(
      'fieldset',
      {},
      h('legend', {}, legend),
      h(
        'ul',
        { class: 'choices' },
        boxes.map((b) => b.li),
      ),
    ),
    read: () => boxes.filter((b) => b.box.checked).map((b) => b.v),
  };
}

function textArea(label: string, value: string, hint?: string) {
  const id = uid('area');
  const hintId = `${id}-hint`;
  const area = h('textarea', { id, rows: 2, ...(hint ? { 'aria-describedby': hintId } : {}) });
  area.value = value;
  return {
    p: h(
      'p',
      { class: 'field' },
      h('label', { for: id }, label),
      hint ? h('span', { id: hintId, class: 'hint' }, hint) : null,
      area,
    ),
    area,
  };
}

/** Step 2 and 3 of the audit: pages added from tabs, and the sample (EXTENSION.md section 5). */
export function pagesSection(app: App, audit: Audit): HTMLElement {
  const reached = textArea(
    'How you reached it (optional)',
    '',
    'For example: signed in as the test customer, with two items in the basket.',
  );
  const gates = checkboxes<PageGate>('What it needs', PAGE_GATES, GATE_LABELS, []);
  const add = async () => {
    const tab = await currentWebPage();
    if (!tab) {
      app.announce(
        'No page to add. Open a page of this audit’s sites in a tab, and make sure the audit has access to them.',
      );
      return;
    }
    const result = addPage(audit, tab, { reachedBy: reached.area.value, gates: gates.read() });
    if (!result.ok) {
      app.announce(
        result.reason === 'out-of-scope'
          ? `${tab.url} is outside this audit’s base URLs. Add its site in the details first.`
          : 'The page in front of you is not a web page.',
      );
      return;
    }
    await saveAndShow(app, result.audit, `Added ${result.page.title}.`, 'pages');
  };

  return h(
    'section',
    { 'aria-labelledby': 'pages' },
    h('h2', { id: 'pages' }, 'Pages'),
    audit.pages.length === 0
      ? h('p', {}, 'No pages yet.')
      : h(
          'ul',
          { class: 'pages' },
          audit.pages.map((p) => pageItem(app, audit, p)),
        ),
    h('h3', {}, 'Add a page'),
    h(
      'p',
      {},
      'Open the page in a tab of this window, set it up as you want to test it, then add it here. It joins the sample.',
    ),
    reached.p,
    gates.fieldset,
    h('p', {}, h('button', { type: 'button', onclick: () => void add() }, 'Add this page')),
  );
}

function pageItem(app: App, audit: Audit, page: AuditPage): HTMLLIElement {
  const headingId = `page-${page.id}`;
  const li = h('li', {});
  const show = () => {
    li.replaceChildren(
      h('h3', { id: headingId, tabindex: -1 }, page.title),
      h(
        'ul',
        {},
        record('URL', page.url),
        record('Added', formatTime(page.addedAt)),
        page.reachedBy ? record('Reached by', page.reachedBy) : null,
        record(
          'Needs',
          page.gates.length > 0 ? page.gates.map((g) => GATE_LABELS[g]).join(', ') : 'nothing',
        ),
        record('In the sample', page.inSample ? 'yes' : 'no, results kept'),
        page.inSample
          ? record(
              'Why',
              [
                ...page.reasons.map((r) => SAMPLE_REASON_LABELS[r]),
                ...(page.reasonNote ? [page.reasonNote] : []),
              ].join(', ') || 'no reason given yet',
            )
          : null,
      ),
      h(
        'p',
        { class: 'actions' },
        h(
          'button',
          {
            type: 'button',
            onclick: () => void app.show({ name: 'page', id: audit.id, pageId: page.id }),
          },
          'Evaluate',
          hidden(` ${page.title}`),
        ),
        h('button', { type: 'button', onclick: edit }, 'Edit page', hidden(` ${page.title}`)),
      ),
    );
  };
  const edit = () => {
    const titleId = uid('title');
    const title = h('input', { id: titleId, type: 'text', value: page.title, autocomplete: 'off' });
    const reached = textArea('How you reached it', page.reachedBy);
    const gates = checkboxes<PageGate>('What it needs', PAGE_GATES, GATE_LABELS, page.gates);
    const sampleId = uid('sample');
    const inSample = h('input', { type: 'checkbox', id: sampleId, checked: page.inSample });
    const reasons = checkboxes<SampleReason>(
      'Why it is in the sample',
      SAMPLE_REASONS,
      SAMPLE_REASON_LABELS,
      page.reasons,
    );
    const note = textArea('More about why (optional)', page.reasonNote);
    const form = h(
      'form',
      {},
      h('p', { class: 'field' }, h('label', { for: titleId }, 'Title'), title),
      reached.p,
      gates.fieldset,
      h(
        'p',
        { class: 'field checkbox' },
        inSample,
        ' ',
        h('label', { for: sampleId }, 'In the sample'),
        h(
          'span',
          { class: 'hint' },
          'A page taken out of the sample keeps its results, marked as outside the sample.',
        ),
      ),
      reasons.fieldset,
      note.p,
      h(
        'p',
        { class: 'actions' },
        h('button', { type: 'submit' }, 'Save page'),
        h(
          'button',
          {
            type: 'button',
            onclick: () => {
              show();
              focusHeading();
            },
          },
          'Cancel',
        ),
        canDeletePage(audit, page.id)
          ? h(
              'button',
              {
                type: 'button',
                onclick: () => {
                  void confirmDialog({
                    title: `Delete ${page.title}?`,
                    text: 'Nothing has been recorded on this page yet.',
                    confirm: 'Delete page',
                    cancel: 'Keep it',
                  }).then(async (yes) => {
                    if (yes)
                      await saveAndShow(
                        app,
                        deletePage(audit, page.id),
                        `Deleted ${page.title}.`,
                        'pages',
                      );
                  });
                },
              },
              'Delete page',
            )
          : null,
      ),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const changed = updatePage(audit, page.id, {
        title: title.value.trim() || page.title,
        reachedBy: reached.area.value.trim(),
        gates: gates.read(),
        inSample: inSample.checked,
        reasons: reasons.read(),
        reasonNote: note.area.value.trim(),
      });
      void saveAndShow(app, changed, 'Page saved.', headingId);
    });
    li.replaceChildren(h('h3', { id: headingId, tabindex: -1 }, `Edit ${page.title}`), form);
    focusHeading();
  };
  const focusHeading = () => {
    li.querySelector<HTMLElement>(`#${CSS.escape(headingId)}`)?.focus();
  };
  show();
  return li;
}
