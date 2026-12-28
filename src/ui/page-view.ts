import {
  SEVERITY_LABELS,
  clearReview,
  findFinding,
  pageFindings,
  reviewFor,
  setReview,
} from '../audit/findings.ts';
import { GATE_LABELS, findPage, isSignedIn } from '../audit/pages.ts';
import { addRun, deleteRun, pageIssues, stateTitle } from '../audit/runs.ts';
import type { Audit, AuditPage, PageRun } from '../audit/types.ts';
import { highlight } from '../checks/picker.ts';
import { runChecks } from '../checks/run.ts';
import { axeRulesData, criterion, criterionName, isInBrowserState } from '../scanner.ts';
import type { Issue, WcagVersion } from '../scanner.ts';
import { getAudit } from '../storage/db.ts';
import { currentWebPage, samePage } from '../tabs.ts';
import type { App, View } from './app.ts';
import { confirmDialog, formatTime, h, hidden, record, replace, uid } from './dom.ts';
import { showErrors } from './details-form.ts';
import { checklistSection } from './checklist.ts';
import { evidenceImage } from './evidence.ts';
import { saveAndShow } from './pages.ts';
import { scanLinkSection } from './scan-link.ts';

type PageViewState = Extract<View, { name: 'page' }>;

/** Step 4 for one page: the automated checks and their results (EXTENSION.md section 5). */
export async function pageView(app: App, view: PageViewState): Promise<Node[]> {
  const audit = await getAudit(app.db, view.id);
  const page = audit ? findPage(audit, view.pageId) : undefined;
  if (!audit || !page) {
    return [
      h('h1', {}, 'Page not found'),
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
  const issues = pageIssues(audit, page);
  const ctx: ResultContext = { app, audit, page, version: audit.selection.wcagVersion };
  return [
    h(
      'p',
      {},
      h(
        'button',
        {
          type: 'button',
          onclick: () => void app.show({ name: 'audit', id: audit.id, focus: `page-${page.id}` }),
        },
        'Back to the audit',
      ),
    ),
    h('h1', {}, page.title),
    h(
      'ul',
      {},
      record('URL', page.url),
      record(
        'Needs',
        page.gates.length > 0 ? page.gates.map((g) => GATE_LABELS[g]).join(', ') : 'nothing',
      ),
      record('In the sample', page.inSample ? 'yes' : 'no, results kept'),
    ),
    ...[scanLinkSection(app, audit, page)].filter((n) => n !== null),
    checksSection(app, audit, page),
    resultsSection(ctx, issues),
    findingsSection(ctx),
    checklistSection(app, audit, page, view.focus),
  ];
}

function checksSection(app: App, audit: Audit, page: AuditPage): HTMLElement {
  const labelId = uid('label');
  const hintId = `${labelId}-hint`;
  const label = h('input', {
    id: labelId,
    type: 'text',
    autocomplete: 'off',
    'aria-describedby': hintId,
  });
  const button = h('button', { type: 'submit' }, 'Run automated checks on this page');
  const form = h(
    'form',
    {},
    h(
      'p',
      { class: 'field' },
      h('label', { for: labelId }, 'What you set up (optional)'),
      h(
        'span',
        { id: hintId, class: 'hint' },
        'For example: menu expanded, or error messages showing. Leave it empty for the page as it loaded. Each set-up is kept as its own run; running the same set-up again replaces it.',
      ),
      label,
    ),
    h('p', {}, button),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const tab = await currentWebPage();
      if (!tab || !samePage(tab.url, page.url)) {
        app.announce(
          tab
            ? `The tab in front of you shows ${tab.url}. Open ${page.url} first, or add that page to the audit.`
            : `Open ${page.url} in a tab first. If it is open, check that the audit has access to its site.`,
        );
        return;
      }
      button.disabled = true;
      app.announce('Running the automated checks. This can take a few seconds.');
      try {
        const run = await runChecks({
          tabId: tab.tabId,
          label: label.value,
          signedIn: isSignedIn(page),
          selection: audit.selection,
        });
        // Read again: the audit may have changed while the checks ran.
        const latest = (await getAudit(app.db, audit.id)) ?? audit;
        const { audit: changed, replaced } = addRun(latest, page.id, run);
        const counts = runCounts(run);
        await saveAndShow(
          app,
          changed,
          `${replaced ? 'Checks run again' : 'Checks done'}: ${counts}.`,
          { name: 'page', id: audit.id, pageId: page.id, focus: 'results' },
        );
      } catch (error: unknown) {
        button.disabled = false;
        app.announce(
          `The checks could not run: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    })();
  });

  return h(
    'section',
    { 'aria-labelledby': 'checks' },
    h('h2', { id: 'checks' }, 'Automated checks'),
    h(
      'p',
      {},
      `Runs axe-core ${axeRulesData().engineVersion} in the page in front of you, in your own session, with the scanner’s rules for WCAG ${audit.selection.wcagVersion} ${audit.selection.level}. It only reads the page. Automated checks find some problems; most criteria still need you.`,
    ),
    form,
    page.runs.length === 0
      ? h('p', {}, 'No checks run on this page yet.')
      : h(
          'ul',
          { class: 'runs' },
          page.runs.map((r) => runItem(app, audit, page, r)),
        ),
  );
}

function runCounts(run: PageRun): string {
  const wcag = run.issues.filter((i) => !i.bestPractice);
  const fails = wcag.filter((i) => i.outcome === 'fail').length;
  const review = wcag.filter((i) => i.outcome === 'needs-review').length;
  const plural = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;
  return `${plural(fails, 'failure', 'failures')} and ${plural(review, 'item', 'items')} to review`;
}

function runItem(app: App, audit: Audit, page: AuditPage, run: PageRun): HTMLLIElement {
  const s = run.stateInfo;
  const title = stateTitle(run);
  return h(
    'li',
    {},
    h('h3', {}, title),
    h(
      'ul',
      {},
      record('Ran', formatTime(run.ranAt)),
      record('Found', runCounts(run)),
      run.url !== page.url ? record('Address', run.url) : null,
      record('Window', `${String(s.viewport.width)} by ${String(s.viewport.height)} CSS pixels`),
      record('Zoom', `${String(s.zoom ?? 100)}%`),
      record('Colour scheme', s.colorScheme),
      s.reducedMotion === 'reduce' ? record('Reduced motion', 'on') : null,
      s.forcedColors === 'active' ? record('Forced colours', 'on') : null,
      record('Signed in', s.signedIn ? 'yes, in your own session' : 'no'),
      record(
        'Engine',
        `${run.engine.name} ${run.engine.version}, ${String(run.engine.rulesRun)} rules, ${String(run.applied.length)} applied`,
      ),
      run.framesNotChecked.length > 0
        ? record(
            'Frames not checked',
            h(
              'ul',
              {},
              run.framesNotChecked.map((f) => h('li', {}, f.reason, ' ', f.url)),
            ),
          )
        : null,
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
              title: `Delete the run ${title}?`,
              text: 'Its automated results are removed from this page. Findings and reviews you recorded are kept.',
              confirm: 'Delete run',
              cancel: 'Keep it',
            }).then(async (yes) => {
              if (!yes) return;
              await saveAndShow(app, deleteRun(audit, page.id, run.id), 'Run deleted.', {
                name: 'page',
                id: audit.id,
                pageId: page.id,
                focus: 'checks',
              });
            });
          },
        },
        'Delete run',
        hidden(` ${title}`),
      ),
    ),
  );
}

function criteriaText(ids: string[], version: WcagVersion): string {
  return ids
    .map((id) => {
      const c = criterion(id);
      return c ? `${id} ${criterionName(c, version)}` : id;
    })
    .join(', ');
}

/**
 * Where an issue was found: in the scan, by the scanner's states, and in
 * the browser, by the auditor's names for the set-ups.
 */
function statesText(issue: Issue): string {
  const scanned = issue.states.filter((st) => !isInBrowserState(st));
  const browser = issue.states.filter((st) => isInBrowserState(st));
  return [
    scanned.length > 0 ? `the scan (${scanned.join(', ')})` : '',
    ...browser.map((st) =>
      st === 'in-browser'
        ? 'the page as it loaded'
        : st.replace(/^in-browser-/, '').replace(/-/g, ' '),
    ),
  ]
    .filter(Boolean)
    .join(', ');
}

/** A screenshot from the scan, by its path in the output folder, when it was imported. */
function scanScreenshot(
  ctx: ResultContext,
  path: string | undefined,
  alt: string,
): HTMLImageElement | null {
  const id = path ? ctx.audit.scan?.evidence[path] : undefined;
  return id ? evidenceImage(ctx.app, id, alt) : null;
}

interface ResultContext {
  app: App;
  audit: Audit;
  page: AuditPage;
  version: WcagVersion;
}

const pageViewOf = (ctx: ResultContext, focus?: string): View => ({
  name: 'page',
  id: ctx.audit.id,
  pageId: ctx.page.id,
  ...(focus ? { focus } : {}),
});

/** The review of one automated result (EXTENSION.md section 5, step 4). */
function reviewBlock(ctx: ResultContext, issue: Issue, anchor: string): HTMLElement {
  const { app, audit, page } = ctx;
  const block = h('div', { class: 'review' });
  const review = reviewFor(audit, page.id, issue.fingerprint);
  const save = async (changed: Audit, message: string) => {
    await saveAndShow(app, changed, message, pageViewOf(ctx, anchor));
  };
  if (review) {
    const finding = review.findingId ? findFinding(audit, review.findingId) : undefined;
    const text =
      review.decision === 'confirmed'
        ? `confirmed as the finding "${finding?.title ?? 'deleted'}"`
        : review.decision === 'rejected'
          ? `rejected as a false positive: ${review.reason}`
          : `passes${review.reason ? `: ${review.reason}` : ''}`;
    block.append(
      h('p', {}, `Your review: ${text}.`),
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
                await save(
                  clearReview(latest, page.id, issue.fingerprint),
                  finding ? 'Review undone. The finding is kept.' : 'Review undone.',
                );
              })();
            },
          },
          'Undo review',
          hidden(` of ${issue.ruleId}`),
        ),
      ),
    );
    return block;
  }
  const decide = (decision: 'rejected' | 'passed') => () => {
    const id = uid('reason');
    const reason = h('textarea', { id, rows: 2 });
    const errorSummary = h('div', { class: 'error-summary', tabindex: -1, hidden: true });
    const form = h(
      'form',
      { novalidate: true },
      errorSummary,
      h(
        'p',
        { class: 'field' },
        h(
          'label',
          { for: id },
          decision === 'rejected'
            ? 'Why it is a false positive (required)'
            : 'Why it passes (optional)',
        ),
        reason,
      ),
      h(
        'p',
        { class: 'actions' },
        h('button', { type: 'submit' }, decision === 'rejected' ? 'Reject' : 'Record a pass'),
        h(
          'button',
          {
            type: 'button',
            onclick: () => {
              block.replaceWith(reviewBlock(ctx, issue, anchor));
            },
          },
          'Cancel',
        ),
      ),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (decision === 'rejected' && !reason.value.trim()) {
        showErrors(form, errorSummary, [{ id, message: 'Say why it is a false positive.' }]);
        return;
      }
      void (async () => {
        const latest = (await getAudit(app.db, audit.id)) ?? audit;
        await save(
          setReview(latest, {
            fingerprint: issue.fingerprint,
            pageId: page.id,
            decision,
            reason: reason.value,
          }),
          decision === 'rejected' ? 'Rejected as a false positive.' : 'Recorded as passing.',
        );
      })();
    });
    replace(block, form);
    reason.focus();
  };
  const confirm = () =>
    void app.show({ name: 'finding', id: audit.id, pageId: page.id, fromIssue: issue.fingerprint });
  const about = hidden(` ${issue.ruleId}`);
  block.append(
    h('p', {}, 'Your review: not reviewed yet.'),
    h(
      'p',
      { class: 'actions' },
      issue.outcome === 'fail'
        ? [
            h(
              'button',
              { type: 'button', onclick: confirm },
              'Confirm as a finding',
              about.cloneNode(true),
            ),
            h(
              'button',
              { type: 'button', onclick: decide('rejected') },
              'Reject',
              about.cloneNode(true),
            ),
          ]
        : [
            h(
              'button',
              { type: 'button', onclick: confirm },
              'Fails: record a finding',
              about.cloneNode(true),
            ),
            h(
              'button',
              { type: 'button', onclick: decide('passed') },
              'Passes',
              about.cloneNode(true),
            ),
          ],
    ),
  );
  return block;
}

function issueItem(ctx: ResultContext, issue: Issue): HTMLLIElement {
  const anchor = `issue-${issue.fingerprint}`;
  return h(
    'li',
    {},
    h('h4', { id: anchor, tabindex: -1 }, issue.help),
    h(
      'ul',
      {},
      record(
        'Rule',
        h('a', { href: issue.helpUrl, target: '_blank', rel: 'noreferrer' }, issue.ruleId),
      ),
      issue.criteria.length > 0
        ? record('Criteria', criteriaText(issue.criteria, ctx.version))
        : null,
      record('Impact', issue.impact ?? 'not given'),
      record('Found in', statesText(issue)),
      issue.pages
        ? record(
            'Site-wide',
            `the scan found the same elements on ${String(issue.pages.length)} pages, such as a header or footer`,
          )
        : null,
    ),
    h(
      'details',
      {},
      h(
        'summary',
        {},
        `${String(issue.nodes.length)} ${issue.nodes.length === 1 ? 'element' : 'elements'}`,
      ),
      h(
        'ol',
        {},
        issue.nodes.map((n) =>
          h(
            'li',
            {},
            h(
              'ul',
              {},
              record('Selector', h('code', {}, n.selector)),
              record('What to fix', n.summary),
            ),
            h('pre', {}, h('code', {}, n.html)),
            scanScreenshot(ctx, n.screenshot, `The element in the scan: ${n.selector}`),
            h(
              'p',
              {},
              h(
                'button',
                {
                  type: 'button',
                  onclick: () => {
                    void (async () => {
                      const tab = await currentWebPage();
                      if (!tab || !samePage(tab.url, ctx.page.url)) {
                        ctx.app.announce(`Open ${ctx.page.url} in a tab first.`);
                        return;
                      }
                      const result = await highlight(tab.tabId, n.selector).catch(
                        (error: unknown) => ({
                          error: error instanceof Error ? error.message : String(error),
                        }),
                      );
                      ctx.app.announce('error' in result ? result.error : 'Outlined on the page.');
                    })();
                  },
                },
                'Show on the page',
                hidden(` ${n.selector}`),
              ),
            ),
          ),
        ),
      ),
    ),
    issue.bestPractice ? null : reviewBlock(ctx, issue, anchor),
  );
}

function resultsSection(ctx: ResultContext, issues: Issue[]): HTMLElement {
  const groups: [string, Issue[]][] = [
    ['Failures', issues.filter((i) => !i.bestPractice && i.outcome === 'fail')],
    ['Needs review', issues.filter((i) => !i.bestPractice && i.outcome === 'needs-review')],
    ['Best practices', issues.filter((i) => i.bestPractice)],
  ];
  const wcag = issues.filter((i) => !i.bestPractice);
  const reviewed = wcag.filter((i) => reviewFor(ctx.audit, ctx.page.id, i.fingerprint)).length;
  return h(
    'section',
    { 'aria-labelledby': 'results' },
    h('h2', { id: 'results' }, 'Automated results'),
    issues.length === 0
      ? h(
          'p',
          {},
          'No automated results yet. Run the checks above. No results never means the page passes.',
        )
      : [
          h(
            'p',
            {},
            `Reviewed: ${String(reviewed)} of ${String(wcag.length)}. Confirm each failure as a finding or reject it, and decide each item to review. Best practices are outside WCAG and are not reviewed.`,
          ),
          ...groups
            .filter(([, list]) => list.length > 0)
            .flatMap(([name, list]) => [
              h('h3', {}, `${name} (${String(list.length)})`),
              h(
                'ul',
                { class: 'issues' },
                list.map((i) => issueItem(ctx, i)),
              ),
            ]),
        ],
  );
}

function findingsSection(ctx: ResultContext): HTMLElement {
  const { app, audit, page } = ctx;
  const findings = pageFindings(audit, page.id);
  return h(
    'section',
    { 'aria-labelledby': 'findings' },
    h('h2', { id: 'findings' }, 'Findings'),
    findings.length === 0
      ? h('p', {}, 'No findings on this page yet.')
      : h(
          'ul',
          { class: 'findings' },
          findings.map((f) =>
            h(
              'li',
              {},
              h(
                'button',
                {
                  type: 'button',
                  class: 'link',
                  onclick: () =>
                    void app.show({
                      name: 'finding',
                      id: audit.id,
                      pageId: page.id,
                      findingId: f.id,
                    }),
                },
                f.title,
              ),
              h(
                'ul',
                {},
                record('Criteria', f.criteria.join(', ')),
                record('Severity', SEVERITY_LABELS[f.severity]),
                f.pageIds.length > 1 ? record('Pages', String(f.pageIds.length)) : null,
                record('Elements', String(f.elements.length)),
                record('Screenshots', String(f.evidence.length)),
              ),
            ),
          ),
        ),
    h(
      'p',
      {},
      h(
        'button',
        {
          type: 'button',
          onclick: () => void app.show({ name: 'finding', id: audit.id, pageId: page.id }),
        },
        'Record a finding',
      ),
    ),
  );
}
