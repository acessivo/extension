import { setResult } from '../audit/checklist.ts';
import {
  SEVERITY_LABELS,
  deleteFinding,
  emptyFinding,
  findFinding,
  findingFromIssue,
  parseCriteria,
  sameIssueOn,
  saveFinding,
  setReview,
} from '../audit/findings.ts';
import { findPage } from '../audit/pages.ts';
import type { Audit, AuditPage, Finding, PickedElement } from '../audit/types.ts';
import {
  highlight,
  moveFrom,
  pickBySelector,
  pickFocused,
  pickWithMouse,
} from '../checks/picker.ts';
import type { PickOutcome } from '../checks/picker.ts';
import { IMPACTS, auditPageIssues } from '../scanner.ts';
import { deleteCaptures, deleteEvidenceList, getAudit, saveEvidence } from '../storage/db.ts';
import { currentWebPage, samePage } from '../tabs.ts';
import type { App, View } from './app.ts';
import { showErrors } from './details-form.ts';
import { confirmDialog, h, hidden, record, replace, uid } from './dom.ts';
import { saveAndShow } from './pages.ts';
import { evidenceImage } from './evidence.ts';
import { screenshotsSection } from './screenshots.ts';

type FindingViewState = Extract<View, { name: 'finding' }>;

/** The finding to edit: a saved one, one from an automated result, or a new one. */
function startingFinding(
  audit: Audit,
  page: AuditPage,
  view: FindingViewState,
): Finding | undefined {
  if (view.findingId) return findFinding(audit, view.findingId);
  if (view.fromIssue) {
    const issue = auditPageIssues(audit, page).find((i) => i.fingerprint === view.fromIssue);
    return issue ? findingFromIssue(issue, page, { audit }) : undefined;
  }
  return emptyFinding({
    pageIds: [page.id],
    ...(view.criterion ? { criteria: [view.criterion] } : {}),
    foundWith: audit.details.environment,
  });
}

/** Recording or editing a finding (EXTENSION.md section 5, step 4). */
export async function findingView(app: App, view: FindingViewState): Promise<Node[]> {
  const audit = await getAudit(app.db, view.id);
  const page = audit ? findPage(audit, view.pageId) : undefined;
  const finding = audit && page ? startingFinding(audit, page, view) : undefined;
  const back: View = { name: 'page', id: view.id, pageId: view.pageId, focus: 'findings' };
  if (!audit || !page || !finding) {
    return [
      h('h1', {}, 'Finding not found'),
      h('p', {}, 'It may have been deleted, or its automated result is no longer on the page.'),
      h(
        'p',
        {},
        h('button', { type: 'button', onclick: () => void app.show(back) }, 'Back to the page'),
      ),
    ];
  }
  const isNew = !audit.findings.some((f) => f.id === finding.id);
  const elements: PickedElement[] = [...finding.elements];
  const screenshots = await screenshotsSection(app, { evidence: finding.evidence });

  const field = (label: string, value: string, options: { hint?: string; area?: boolean } = {}) => {
    const id = uid('finding');
    const hintId = `${id}-hint`;
    const control = options.area
      ? h('textarea', { id, rows: 3, ...(options.hint ? { 'aria-describedby': hintId } : {}) })
      : h('input', {
          id,
          type: 'text',
          autocomplete: 'off',
          ...(options.hint ? { 'aria-describedby': hintId } : {}),
        });
    control.value = value;
    return {
      id,
      control,
      p: h(
        'p',
        { class: 'field' },
        h('label', { for: id }, label),
        options.hint ? h('span', { id: hintId, class: 'hint' }, options.hint) : null,
        control,
      ),
    };
  };

  const title = field('Title (required)', finding.title, {
    hint: 'A short description of the problem, for example: The logo has no text alternative.',
  });
  const criteria = field('Success criteria (required)', finding.criteria.join(', '), {
    hint: `Numbers separated by commas, for example 1.1.1, 4.1.2. In scope: WCAG ${audit.selection.wcagVersion} ${audit.selection.level}.`,
  });
  const severityId = uid('severity');
  const severity = h(
    'select',
    { id: severityId },
    IMPACTS.map((i) =>
      h('option', { value: i, selected: finding.severity === i }, SEVERITY_LABELS[i]),
    ),
  );
  const pagesId = uid('pages');
  const pageBoxes = audit.pages.map((p) => {
    const id = uid('on-page');
    const box = h('input', {
      type: 'checkbox',
      id,
      value: p.id,
      checked: finding.pageIds.includes(p.id),
    });
    return {
      box,
      li: h(
        'li',
        {},
        box,
        ' ',
        h('label', { for: id }, p.title),
        h('span', { class: 'hint' }, p.url),
      ),
    };
  });
  const description = field('Description', finding.description, { area: true });
  const userImpact = field('Who is affected and how', finding.userImpact, { area: true });
  const foundWith = field('Found with', finding.foundWith, {
    area: true,
    hint: 'The assistive technology and browser, with versions.',
  });
  const steps = field('Steps to reproduce', finding.steps, { area: true });
  const recommendation = field('Recommendation', finding.recommendation, { area: true });
  const transcript = field('Screen reader transcript (optional)', finding.transcript, {
    area: true,
    hint: 'What the screen reader said, as you heard it.',
  });

  // Elements: picked on the page with the mouse, the keyboard or a selector.
  const elementsList = h('div', {});
  const selectorField = field('CSS selector', '');
  const showElements = () => {
    replace(
      elementsList,
      elements.length === 0
        ? h('p', {}, 'No elements yet.')
        : h(
            'ol',
            { class: 'elements' },
            elements.map((el, index) =>
              h(
                'li',
                {},
                h(
                  'ul',
                  {},
                  record('Selector', h('code', {}, el.selector)),
                  el.role ? record('Role', el.role) : null,
                  record('Name', el.name ?? 'none found'),
                ),
                h('pre', {}, h('code', {}, el.html)),
                el.screenshot
                  ? evidenceImage(
                      app,
                      el.screenshot,
                      `Element ${String(index + 1)}: ${el.selector}`,
                    )
                  : null,
                h(
                  'p',
                  { class: 'actions' },
                  h(
                    'button',
                    {
                      type: 'button',
                      onclick: () => {
                        show(el.selector);
                      },
                    },
                    'Show on the page',
                    hidden(` element ${String(index + 1)}`),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      onclick: () => {
                        elements.splice(index, 1);
                        showElements();
                        app.announce(`Element ${String(index + 1)} removed.`);
                        elementsHeading.focus();
                      },
                    },
                    'Remove',
                    hidden(` element ${String(index + 1)}`),
                  ),
                ),
              ),
            ),
          ),
    );
  };
  const elementsHeading = h('h2', { id: 'elements', tabindex: -1 }, 'Elements');

  /** The tab showing this page, or a message saying why there is none. */
  const pageTab = async (): Promise<number | undefined> => {
    const tab = await currentWebPage();
    if (!tab || !samePage(tab.url, page.url)) {
      app.announce(`Open ${page.url} in a tab first.`);
      return undefined;
    }
    return tab.tabId;
  };
  const describe = (el: PickedElement): string =>
    [el.role, el.name ? `"${el.name}"` : '', el.selector].filter(Boolean).join(', ');
  const take = (result: PickOutcome, replaceLast = false) => {
    if ('error' in result) {
      app.announce(result.error);
      return;
    }
    if (replaceLast && elements.length > 0) elements[elements.length - 1] = result.element;
    else elements.push(result.element);
    showElements();
    app.announce(`${replaceLast ? 'Now' : 'Added'}: ${describe(result.element)}.`);
  };
  const withTab = (action: (tabId: number) => Promise<void>) => (): void => {
    void (async () => {
      const tabId = await pageTab();
      if (tabId === undefined) return;
      try {
        await action(tabId);
      } catch (error: unknown) {
        app.announce(
          `That did not work: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    })();
  };
  const show = (selector: string) => {
    withTab(async (tabId) => {
      const result = await highlight(tabId, selector);
      app.announce(
        'error' in result ? result.error : `Outlined on the page: ${describe(result.element)}.`,
      );
    })();
  };
  const move = (direction: 'parent' | 'first-child' | 'next' | 'previous') =>
    withTab(async (tabId) => {
      const last = elements.at(-1);
      if (!last) {
        app.announce('Pick an element first.');
        return;
      }
      take(await moveFrom(tabId, last.selector, direction), true);
    });

  const errorSummary = h('div', { class: 'error-summary', tabindex: -1, hidden: true });
  const form = h(
    'form',
    { novalidate: true },
    errorSummary,
    title.p,
    criteria.p,
    h('p', { class: 'field' }, h('label', { for: severityId }, 'Severity'), severity),
    h(
      'fieldset',
      { id: pagesId },
      h('legend', {}, 'Pages'),
      h(
        'p',
        { class: 'hint' },
        'Choose more than one for a problem on several pages, such as in a header.',
      ),
      h(
        'ul',
        { class: 'choices' },
        pageBoxes.map((b) => b.li),
      ),
    ),
    elementsHeading,
    h(
      'p',
      {},
      'Pick the elements on the page: click one with the mouse, or move focus to it on the page with the keyboard, then come back here and choose "Pick the focused element". Snippets are saved with form field values and secrets removed.',
    ),
    elementsList,
    h(
      'p',
      { class: 'actions' },
      h(
        'button',
        {
          type: 'button',
          onclick: withTab(async (tabId) => {
            app.announce('Click the element on the page, or press Escape on the page to stop.');
            take(await pickWithMouse(tabId));
          }),
        },
        'Pick with the mouse',
      ),
      h(
        'button',
        {
          type: 'button',
          onclick: withTab(async (tabId) => {
            take(await pickFocused(tabId));
          }),
        },
        'Pick the focused element',
      ),
    ),
    selectorField.p,
    h(
      'p',
      {},
      h(
        'button',
        {
          type: 'button',
          onclick: withTab(async (tabId) => {
            const sel = selectorField.control.value.trim();
            if (!sel) {
              app.announce('Type a CSS selector first.');
              return;
            }
            take(await pickBySelector(tabId, sel));
          }),
        },
        'Add by selector',
      ),
    ),
    h(
      'fieldset',
      {},
      h('legend', {}, 'Choose another element instead of the last one'),
      h(
        'p',
        { class: 'actions' },
        h('button', { type: 'button', onclick: move('parent') }, 'Parent'),
        h('button', { type: 'button', onclick: move('first-child') }, 'First child'),
        h('button', { type: 'button', onclick: move('previous') }, 'Previous'),
        h('button', { type: 'button', onclick: move('next') }, 'Next'),
      ),
    ),
    screenshots.nodes,
    h('h2', {}, 'Details'),
    description.p,
    userImpact.p,
    foundWith.p,
    steps.p,
    recommendation.p,
    transcript.p,
    h(
      'p',
      { class: 'actions' },
      h('button', { type: 'submit' }, 'Save finding'),
      h('button', { type: 'button', onclick: () => void app.show(back) }, 'Cancel'),
      isNew
        ? null
        : h(
            'button',
            {
              type: 'button',
              onclick: () => {
                void confirmDialog({
                  title: `Delete the finding ${finding.title}?`,
                  text: 'If it confirmed an automated result, that result goes back to not reviewed.',
                  confirm: 'Delete finding',
                  cancel: 'Keep it',
                }).then(async (yes) => {
                  if (!yes) return;
                  const latest = (await getAudit(app.db, audit.id)) ?? audit;
                  await deleteEvidenceList(app.db, findFinding(latest, finding.id)?.evidence ?? []);
                  await saveAndShow(
                    app,
                    deleteFinding(latest, finding.id),
                    'Finding deleted.',
                    back,
                  );
                });
              },
            },
            'Delete finding',
          ),
    ),
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const errors: { id: string; message: string }[] = [];
    if (!title.control.value.trim()) errors.push({ id: title.id, message: 'Enter a title.' });
    const parsed = parseCriteria(criteria.control.value, audit);
    if (parsed.unknown.length > 0)
      errors.push({
        id: criteria.id,
        message: `Not a success criterion in scope: ${parsed.unknown.join(', ')}.`,
      });
    else if (parsed.ids.length === 0)
      errors.push({
        id: criteria.id,
        message: 'Enter at least one success criterion, such as 1.1.1.',
      });
    const pageIds = pageBoxes.filter((b) => b.box.checked).map((b) => b.box.value);
    if (pageIds.length === 0) {
      const first = pageBoxes[0]?.box;
      errors.push({ id: first?.id ?? pagesId, message: 'Choose at least one page.' });
    }
    showErrors(form, errorSummary, errors);
    if (errors.length > 0) return;
    const chosen = IMPACTS.find((i) => i === severity.value) ?? 'serious';
    const shots = screenshots.changes();
    const changed: Finding = {
      ...finding,
      title: title.control.value.trim(),
      criteria: parsed.ids,
      severity: chosen,
      pageIds,
      elements,
      description: description.control.value.trim(),
      userImpact: userImpact.control.value.trim(),
      foundWith: foundWith.control.value.trim(),
      steps: steps.control.value.trim(),
      recommendation: recommendation.control.value.trim(),
      transcript: transcript.control.value.trim(),
      evidence: shots.ids,
    };
    void (async () => {
      for (const e of shots.added) await saveEvidence(app.db, { ...e, auditId: audit.id });
      await deleteEvidenceList(app.db, shots.removed);
      await deleteCaptures(app.db, shots.usedCaptures);
      let latest = saveFinding((await getAudit(app.db, audit.id)) ?? audit, changed);
      if (changed.fromIssue && isNew) {
        // A result found on several pages is confirmed on every chosen
        // page it is on, under each page's own fingerprint.
        const source = auditPageIssues(latest, page).find(
          (i) => i.fingerprint === changed.fromIssue,
        );
        for (const pageId of pageIds) {
          const p = findPage(latest, pageId);
          const same = p && source ? sameIssueOn(latest, p, source) : undefined;
          const fingerprint = pageId === page.id ? changed.fromIssue : same?.fingerprint;
          if (fingerprint === undefined) continue;
          latest = setReview(latest, {
            fingerprint,
            pageId,
            decision: 'confirmed',
            reason: '',
            findingId: changed.id,
          });
        }
      }
      // A finding on a page fails its criteria there, unless the auditor
      // already recorded a result.
      const failed: string[] = [];
      for (const pageId of pageIds) {
        const p = findPage(latest, pageId);
        for (const c of parsed.ids) {
          const current = p?.results[c]?.result;
          if (p && (current === undefined || current === 'not-tested')) {
            latest = setResult(latest, pageId, c, {
              result: 'fail',
              notes: p.results[c]?.notes ?? '',
            });
            if (pageId === page.id) failed.push(c);
          }
        }
      }
      await saveAndShow(
        app,
        latest,
        `Finding saved.${failed.length > 0 ? ` Recorded as fail on this page: ${failed.join(', ')}.` : ''}`,
        back,
      );
    })();
  });

  showElements();
  return [
    h(
      'p',
      {},
      h('button', { type: 'button', onclick: () => void app.show(back) }, 'Back to the page'),
    ),
    h('h1', {}, isNew ? 'New finding' : `Finding: ${finding.title}`),
    h('p', {}, `On ${page.title}.`),
    form,
  ];
}
