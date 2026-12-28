import {
  AUTOMATED_STATUS_LABELS,
  MANUAL_RESULT_LABELS,
  checklist,
  progress,
  setResult,
} from '../audit/checklist.ts';
import type { ChecklistItem } from '../audit/checklist.ts';
import { MANUAL_RESULTS } from '../audit/types.ts';
import type { Audit, AuditPage } from '../audit/types.ts';
import { getAudit } from '../storage/db.ts';
import type { App } from './app.ts';
import { auditPageIssues } from '../scanner.ts';
import type { Issue } from '../scanner.ts';
import { h, hidden, record, replace, uid } from './dom.ts';
import { guidance } from './guidance.ts';
import { saveAndShow } from './pages.ts';

/** The id of a criterion's summary, to return focus to it after saving. */
export const criterionAnchor = (id: string): string => `criterion-${id.replace(/\./g, '-')}`;

function automatedText(item: ChecklistItem): string {
  const a = item.automated;
  const counts: string[] = [];
  if (a.failures > 0)
    counts.push(`${String(a.failures)} ${a.failures === 1 ? 'failure' : 'failures'}`);
  if (a.needsReview > 0) counts.push(`${String(a.needsReview)} to review`);
  return counts.length > 0 ? counts.join(', ') : AUTOMATED_STATUS_LABELS[a.status];
}

/**
 * Every criterion in scope for the page, each in a disclosure whose summary
 * reads as one line: number, name, level, what automation found and the
 * auditor's result.
 */
export function checklistSection(
  app: App,
  audit: Audit,
  page: AuditPage,
  openId?: string,
): HTMLElement {
  const groups = checklist(audit, page);
  const issues = auditPageIssues(audit, page).filter((i) => !i.bestPractice);
  const counts = progress(groups);
  const done = counts.total - counts['not-tested'];
  return h(
    'section',
    { 'aria-labelledby': 'checklist' },
    h('h2', { id: 'checklist' }, 'Checklist'),
    h(
      'p',
      {},
      `Record a result for every criterion: pass, fail, not applicable or not tested. Only you can record a pass. Recorded: ${String(done)} of ${String(counts.total)}.`,
    ),
    h(
      'ul',
      {},
      record('Pass', String(counts.pass)),
      record('Fail', String(counts.fail)),
      record('Not applicable', String(counts['not-applicable'])),
      record('Not tested', String(counts['not-tested'])),
    ),
    groups.flatMap((g) => [
      h('h3', {}, `${g.principle.id}. ${g.principle.name}`),
      ...g.guidelines.flatMap((gl) => [
        h('h4', {}, `${gl.id} ${gl.name}`),
        h(
          'ul',
          { class: 'checklist' },
          gl.items.map((item) =>
            criterionItem(
              app,
              audit,
              page,
              item,
              issues.filter((i) => i.criteria.includes(item.criterion.id)),
              openId === criterionAnchor(item.criterion.id),
            ),
          ),
        ),
      ]),
    ]),
  );
}

function criterionItem(
  app: App,
  audit: Audit,
  page: AuditPage,
  item: ChecklistItem,
  issues: Issue[],
  open: boolean,
): HTMLLIElement {
  const c = item.criterion;
  const anchor = criterionAnchor(c.id);
  const radios = MANUAL_RESULTS.map((r) => {
    const id = uid('result');
    return {
      r,
      input: h('input', {
        type: 'radio',
        id,
        name: `result-${c.id}`,
        value: r,
        checked: item.result === r,
      }),
      label: h('label', { for: id }, MANUAL_RESULT_LABELS[r]),
    };
  });
  const notesId = uid('notes');
  const notes = h('textarea', { id: notesId, rows: 2 });
  notes.value = item.notes;
  const form = h(
    'form',
    {},
    h(
      'fieldset',
      {},
      h('legend', {}, `Your result for ${c.id}`),
      item.automated.status === 'fail'
        ? h(
            'p',
            { class: 'hint' },
            'Automation found failures for this criterion on this page. Review them before you record a pass.',
          )
        : null,
      h(
        'ul',
        { class: 'choices inline' },
        radios.map((x) => h('li', {}, x.input, ' ', x.label)),
      ),
    ),
    h('p', { class: 'field' }, h('label', { for: notesId }, 'Notes'), notes),
    h(
      'p',
      { class: 'actions' },
      h('button', { type: 'submit' }, 'Save result', hidden(` for ${c.id}`)),
      h(
        'button',
        {
          type: 'button',
          onclick: () =>
            void app.show({ name: 'finding', id: audit.id, pageId: page.id, criterion: c.id }),
        },
        'Record a finding',
        hidden(` for ${c.id}`),
      ),
    ),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const chosen = radios.find((x) => x.input.checked)?.r ?? 'not-tested';
    void (async () => {
      const latest = (await getAudit(app.db, audit.id)) ?? audit;
      await saveAndShow(
        app,
        setResult(latest, page.id, c.id, { result: chosen, notes: notes.value }),
        `${c.id}: ${MANUAL_RESULT_LABELS[chosen]} saved.`,
        { name: 'page', id: audit.id, pageId: page.id, focus: anchor },
      );
    })();
  });
  // The guidance is built when the criterion is first opened: the
  // checklist has dozens of criteria, each with up to hundreds of prompts.
  const help = h('div', {});
  const fill = () => {
    if (help.childElementCount === 0) replace(help, guidance(app, audit, page, c, issues));
  };
  if (open) fill();
  return h(
    'li',
    {},
    h(
      'details',
      {
        open,
        ontoggle: (event: Event) => {
          if ((event.currentTarget as HTMLDetailsElement).open) fill();
        },
      },
      h(
        'summary',
        { id: anchor },
        `${c.id} ${item.name} (${c.level}). Automated: ${automatedText(item)}. Your result: ${MANUAL_RESULT_LABELS[item.result].toLowerCase()}.`,
      ),
      h(
        'ul',
        {},
        record('Automated', AUTOMATED_STATUS_LABELS[item.automated.status]),
        item.automated.rules.length > 0
          ? record('Rules that applied', item.automated.rules.join(', '))
          : null,
        item.automated.note ? record('Note', item.automated.note) : null,
      ),
      help,
      form,
    ),
  );
}
