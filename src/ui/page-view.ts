import { GATE_LABELS, findPage, isSignedIn } from '../audit/pages.ts';
import { addRun, deleteRun, pageIssues, stateTitle } from '../audit/runs.ts';
import type { Audit, AuditPage, PageRun } from '../audit/types.ts';
import { runChecks } from '../checks/run.ts';
import { axeRulesData, criterion, criterionName } from '../scanner.ts';
import type { Issue, WcagVersion } from '../scanner.ts';
import { getAudit } from '../storage/db.ts';
import { currentWebPage } from '../tabs.ts';
import type { App, View } from './app.ts';
import { confirmDialog, formatTime, h, hidden, record, uid } from './dom.ts';
import { checklistSection } from './checklist.ts';
import { saveAndShow } from './pages.ts';

type PageViewState = Extract<View, { name: 'page' }>;

/** Whether a tab shows the page: same origin and path, whatever the fragment. */
export function samePage(tabUrl: string, pageUrl: string): boolean {
  try {
    const a = new URL(tabUrl);
    const b = new URL(pageUrl);
    return a.origin === b.origin && a.pathname === b.pathname;
  } catch {
    return false;
  }
}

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
    checksSection(app, audit, page),
    resultsSection(issues, audit.selection.wcagVersion),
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

/** Where an issue was found, by the auditor's names for the set-ups. */
function statesText(issue: Issue): string {
  return issue.states
    .map((st) =>
      st === 'in-browser'
        ? 'the page as it loaded'
        : st.replace(/^in-browser-/, '').replace(/-/g, ' '),
    )
    .join(', ');
}

function issueItem(issue: Issue, version: WcagVersion): HTMLLIElement {
  return h(
    'li',
    {},
    h('h4', {}, issue.help),
    h(
      'ul',
      {},
      record(
        'Rule',
        h('a', { href: issue.helpUrl, target: '_blank', rel: 'noreferrer' }, issue.ruleId),
      ),
      issue.criteria.length > 0 ? record('Criteria', criteriaText(issue.criteria, version)) : null,
      record('Impact', issue.impact ?? 'not given'),
      record('Found in', statesText(issue)),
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
          ),
        ),
      ),
    ),
  );
}

function resultsSection(issues: Issue[], version: WcagVersion): HTMLElement {
  const groups: [string, Issue[]][] = [
    ['Failures', issues.filter((i) => !i.bestPractice && i.outcome === 'fail')],
    ['Needs review', issues.filter((i) => !i.bestPractice && i.outcome === 'needs-review')],
    ['Best practices', issues.filter((i) => i.bestPractice)],
  ];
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
      : groups
          .filter(([, list]) => list.length > 0)
          .map(([name, list]) => [
            h('h3', {}, `${name} (${String(list.length)})`),
            h(
              'ul',
              { class: 'issues' },
              list.map((i) => issueItem(i, version)),
            ),
          ])
          .flat(),
  );
}
