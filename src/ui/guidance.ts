import {
  countOf,
  focusOrderOf,
  inventoryName,
  inventoryOf,
  methodName,
  procedure,
  prompts,
} from '../audit/inventory.ts';
import type { Prompt } from '../audit/inventory.ts';
import type { Audit, AuditPage } from '../audit/types.ts';
import type { Criterion, Issue } from '../scanner.ts';
import type { App } from './app.ts';
import { formatTime, h, hidden, record } from './dom.ts';
import { evidenceImage } from './evidence.ts';
import { showButton } from './show.ts';

/** The most items listed per kind; the rest are counted. */
const MAX_PROMPTS = 50;

/** The automated results for a criterion on this page, each linked to its review and its elements. */
function automatedResults(app: App, page: AuditPage, issues: Issue[]): Node[] {
  if (issues.length === 0) return [];
  return [
    h('h5', {}, 'What automation found on this page'),
    h(
      'ul',
      {},
      issues.map((issue) =>
        h(
          'li',
          {},
          `${issue.outcome === 'fail' ? 'Failure' : 'To review'}: ${issue.help}. `,
          h(
            'button',
            {
              type: 'button',
              class: 'link',
              onclick: () => {
                const target = document.getElementById(`issue-${issue.fingerprint}`);
                if (target) {
                  target.focus();
                  target.scrollIntoView({ block: 'start' });
                }
              },
            },
            'Go to the result to review it',
            hidden(` ${issue.ruleId}`),
          ),
          h(
            'ul',
            {},
            issue.nodes
              .slice(0, 5)
              .map((n) =>
                h('li', {}, h('code', {}, n.selector), ' ', showButton(app, page, n.selector)),
              ),
            issue.nodes.length > 5
              ? h('li', {}, `And ${String(issue.nodes.length - 5)} more elements, in the result.`)
              : null,
          ),
        ),
      ),
    ),
  ];
}

/** What to check and how, from the scanner's manual check procedures. */
function howToCheck(c: Criterion): Node[] {
  const p = procedure(c.id);
  return [
    h('h5', {}, 'How to check'),
    p ? h('p', {}, p.check) : null,
    h(
      'ul',
      {},
      p ? record('How', p.how.map(methodName).join(', ')) : null,
      p ? record('Passes when', p.pass) : null,
      p ? record('Fails when', p.fail) : null,
      record('Guidance', [
        h(
          'a',
          { href: c.understanding, target: '_blank', rel: 'noreferrer' },
          `Understanding ${c.id}`,
        ),
        ', ',
        h('a', { href: c.howToMeet, target: '_blank', rel: 'noreferrer' }, `How to Meet ${c.id}`),
      ]),
    ),
  ].filter((n) => n !== null);
}

function promptList(app: App, page: AuditPage, list: Prompt[], total?: number): Node[] {
  if (list.length === 0) return [h('p', {}, 'None found on this page.')];
  const shown = list.slice(0, MAX_PROMPTS);
  const more = (total ?? list.length) - shown.length;
  return [
    h(
      'ul',
      { class: 'prompts' },
      shown.map((item) =>
        h(
          'li',
          {},
          item.text,
          item.flag ? h('strong', {}, ` Look closer: ${item.flag}.`) : null,
          item.selector ? [' ', showButton(app, page, item.selector, item.text)] : null,
        ),
      ),
    ),
    more > 0 ? h('p', {}, `And ${String(more)} more not listed here.`) : null,
  ].filter((n) => n !== null);
}

/** What the page contains that the criterion is about, from its inventory. */
function onThisPage(app: App, audit: Audit, page: AuditPage, c: Criterion): Node[] {
  const kinds = procedure(c.id)?.inventory ?? [];
  if (kinds.length === 0) return [];
  const source = inventoryOf(audit, page);
  const nodes: Node[] = [h('h5', {}, 'On this page')];
  if (!source && !kinds.includes('focus-order')) {
    nodes.push(
      h(
        'p',
        {},
        `Run the automated checks on this page to list its ${kinds.map((k) => inventoryName(k).toLowerCase()).join('; ')}.`,
      ),
    );
    return nodes;
  }
  if (source)
    nodes.push(
      h(
        'p',
        { class: 'hint' },
        source.from === 'browser'
          ? `From the checks in the browser, ${formatTime(source.at)}. Names are worked out in a simplified way: check them with a screen reader.`
          : `From the scan, ${formatTime(source.at)}. Run the checks in the browser for the page as you audit it.`,
      ),
    );
  for (const kind of kinds) {
    nodes.push(h('h6', {}, inventoryName(kind)));
    if (kind === 'focus-order') {
      const order = focusOrderOf(audit, page);
      if (!order) {
        nodes.push(
          h(
            'p',
            {},
            'The scan’s keyboard walk is not available for this page: press Tab through it and note the order.',
          ),
        );
        continue;
      }
      nodes.push(h('p', {}, `From the scan’s keyboard walk: ${order.summary}.`));
      const shot = order.screenshot ? audit.scan?.evidence[order.screenshot] : undefined;
      if (shot)
        nodes.push(
          evidenceImage(app, shot, 'The page with the focus stops numbered, from the scan'),
        );
      nodes.push(...promptList(app, page, order.sequence));
    } else if (kind === 'colour') {
      nodes.push(
        h(
          'p',
          {},
          'Colour and contrast items are in what automation found, above, when there are any.',
        ),
      );
    } else if (source) {
      nodes.push(
        ...promptList(app, page, prompts(kind, source.inventory), countOf(kind, source.inventory)),
      );
    }
  }
  return nodes;
}

/**
 * The guidance for one criterion on one page: what automation found, how
 * to check it, and what the page contains that it is about.
 */
export function guidance(
  app: App,
  audit: Audit,
  page: AuditPage,
  c: Criterion,
  issues: Issue[],
): Node[] {
  return [
    ...automatedResults(app, page, issues),
    ...howToCheck(c),
    ...onThisPage(app, audit, page, c),
  ];
}
