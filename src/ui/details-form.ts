import { makeSelection, normalizeBaseUrl } from '../audit/audit.ts';
import type { AuditDetails, AuditSelection } from '../audit/types.ts';
import {
  WCAG_LEVELS,
  WCAG_VERSIONS,
  isWcagLevel,
  isWcagVersion,
  profilesData,
} from '../scanner.ts';
import { found, h, replace, uid } from './dom.ts';

export interface DetailsValues {
  details: AuditDetails;
  selection: AuditSelection;
}

interface FieldError {
  id: string;
  message: string;
}

/**
 * The audit details and what to audit against (EXTENSION.md section 5,
 * step 1), for a new audit and for editing one. onSubmit runs straight from
 * the submit event, so it can ask for host access before awaiting anything.
 */
export function detailsForm(options: {
  initial: DetailsValues;
  submitLabel: string;
  onSubmit: (values: DetailsValues) => void;
  onCancel?: () => void;
}): HTMLFormElement {
  const { initial } = options;
  const id = (name: string): string => uid(`details-${name}`);
  const ids = {
    siteName: id('site'),
    baseUrls: id('urls'),
    baseUrlsHint: id('urls-hint'),
    wcagVersion: id('version'),
    level: id('level'),
    bestPractices: id('bp'),
    auditor: id('auditor'),
    date: id('date'),
    environment: id('env'),
    environmentHint: id('env-hint'),
    inScope: id('in'),
    outOfScope: id('out'),
    personalData: id('personal'),
    personalDataHint: id('personal-hint'),
  };

  const summary = h('div', { class: 'error-summary', tabindex: -1, hidden: true });

  const text = (
    fieldId: string,
    label: string,
    value: string,
    attrs: Record<string, string> = {},
  ) =>
    h(
      'p',
      { class: 'field' },
      h('label', { for: fieldId }, label),
      h('input', { id: fieldId, type: 'text', value, autocomplete: 'off', ...attrs }),
    );
  const area = (fieldId: string, label: string, value: string, hint?: [string, string]) => {
    const textarea = h('textarea', {
      id: fieldId,
      rows: 3,
      ...(hint ? { 'aria-describedby': hint[0] } : {}),
    });
    textarea.value = value;
    return h(
      'p',
      { class: 'field' },
      h('label', { for: fieldId }, label),
      hint ? h('span', { id: hint[0], class: 'hint' }, hint[1]) : null,
      textarea,
    );
  };

  const profiles = profilesData().profiles.map((p) => {
    const boxId = uid('profile');
    const hintId = `${boxId}-hint`;
    return h(
      'li',
      {},
      h('input', {
        type: 'checkbox',
        id: boxId,
        name: 'profile',
        value: p.id,
        checked: initial.selection.profiles.includes(p.id),
        'aria-describedby': hintId,
      }),
      ' ',
      h('label', { for: boxId }, p.name),
      h('span', { id: hintId, class: 'hint' }, p.description),
    );
  });

  const select = (fieldId: string, label: string, values: readonly string[], current: string) =>
    h(
      'p',
      { class: 'field' },
      h('label', { for: fieldId }, label),
      h(
        'select',
        { id: fieldId },
        values.map((v) => h('option', { value: v, selected: v === current }, v)),
      ),
    );

  const checkbox = (fieldId: string, label: string, checked: boolean, hint?: [string, string]) =>
    h(
      'p',
      { class: 'field checkbox' },
      h('input', {
        type: 'checkbox',
        id: fieldId,
        checked,
        ...(hint ? { 'aria-describedby': hint[0] } : {}),
      }),
      ' ',
      h('label', { for: fieldId }, label),
      hint ? h('span', { id: hint[0], class: 'hint' }, hint[1]) : null,
    );

  const d = initial.details;
  const form = h(
    'form',
    { novalidate: true },
    summary,
    text(ids.siteName, 'Site name', d.siteName),
    area(ids.baseUrls, 'Base URLs (required)', d.baseUrls.join('\n'), [
      ids.baseUrlsHint,
      'One per line, for example the public site and a signed-in app on another address. The extension asks for access to these sites only.',
    ]),
    h(
      'fieldset',
      {},
      h('legend', {}, 'Profiles'),
      h(
        'p',
        { class: 'hint' },
        'Each profile sets the WCAG version and level and the standards and laws to report on. With several, the audit uses the highest version and level among them.',
      ),
      h('ul', { class: 'choices' }, profiles),
    ),
    h(
      'fieldset',
      {},
      h('legend', {}, 'WCAG version and level, when no profile is chosen'),
      select(ids.wcagVersion, 'WCAG version', WCAG_VERSIONS, initial.selection.wcagVersion),
      select(ids.level, 'Level', WCAG_LEVELS, initial.selection.level),
    ),
    checkbox(ids.bestPractices, 'Also run best-practice rules', initial.selection.bestPractices),
    text(ids.auditor, 'Auditor', d.auditor, { autocomplete: 'name' }),
    h(
      'p',
      { class: 'field' },
      h('label', { for: ids.date }, 'Date of the audit'),
      h('input', { id: ids.date, type: 'date', value: d.date }),
    ),
    area(ids.environment, 'Test environment', d.environment, [
      ids.environmentHint,
      'Operating systems, browsers and assistive technologies, with versions. For example: Windows 11, Firefox 146, NVDA 2026.1.',
    ]),
    area(ids.inScope, 'In scope', d.inScope),
    area(ids.outOfScope, 'Out of scope', d.outOfScope),
    checkbox(ids.personalData, 'This audit includes personal data', d.personalData, [
      ids.personalDataHint,
      'Pages behind a sign-in often show personal data. Exports and the report say so. Use test accounts where you can.',
    ]),
    h(
      'p',
      { class: 'actions' },
      h('button', { type: 'submit' }, options.submitLabel),
      options.onCancel
        ? h('button', { type: 'button', onclick: options.onCancel }, 'Cancel')
        : null,
    ),
  );

  const input = (fieldId: string): HTMLInputElement =>
    found(form.querySelector<HTMLInputElement>(`#${fieldId}`), fieldId);
  const value = (fieldId: string): string =>
    found(
      form.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`#${fieldId}`),
      fieldId,
    ).value;

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const errors: FieldError[] = [];
    const lines = value(ids.baseUrls)
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const baseUrls: string[] = [];
    for (const line of lines) {
      const url = normalizeBaseUrl(line);
      if (url) {
        if (!baseUrls.includes(url)) baseUrls.push(url);
      } else {
        errors.push({
          id: ids.baseUrls,
          message: `"${line}" is not a web address starting with http or https.`,
        });
      }
    }
    if (lines.length === 0) {
      errors.push({
        id: ids.baseUrls,
        message: 'Enter at least one base URL, for example https://example.com/.',
      });
    }
    showErrors(form, summary, errors);
    if (errors.length > 0) return;

    const chosen = [
      ...form.querySelectorAll<HTMLInputElement>('input[name="profile"]:checked'),
    ].map((b) => b.value);
    const version = value(ids.wcagVersion);
    const level = value(ids.level);
    const bestPractices = input(ids.bestPractices).checked;
    const selection =
      chosen.length > 0
        ? makeSelection({ profiles: chosen, bestPractices })
        : makeSelection({
            wcagVersion: isWcagVersion(version) ? version : '2.2',
            level: isWcagLevel(level) ? level : 'AA',
            bestPractices,
          });
    options.onSubmit({
      selection,
      details: {
        siteName: value(ids.siteName).trim(),
        baseUrls,
        inScope: value(ids.inScope).trim(),
        outOfScope: value(ids.outOfScope).trim(),
        auditor: value(ids.auditor).trim(),
        date: value(ids.date),
        environment: value(ids.environment).trim(),
        personalData: input(ids.personalData).checked,
      },
    });
  });
  return form;
}

/**
 * An error summary at the top of the form, with a link to each field, and
 * the message next to the field itself. Focus moves to the summary.
 */
export function showErrors(
  form: HTMLFormElement,
  summary: HTMLElement,
  errors: FieldError[],
): void {
  for (const old of form.querySelectorAll('.error-message')) old.remove();
  for (const el of form.querySelectorAll('[aria-invalid]')) {
    el.removeAttribute('aria-invalid');
    const describedBy = (el.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .filter((t) => t && !t.endsWith('-error'));
    if (describedBy.length > 0) el.setAttribute('aria-describedby', describedBy.join(' '));
    else el.removeAttribute('aria-describedby');
  }
  if (errors.length === 0) {
    summary.hidden = true;
    replace(summary);
    return;
  }
  const byField = new Map<string, string[]>();
  for (const e of errors) byField.set(e.id, [...(byField.get(e.id) ?? []), e.message]);
  for (const [fieldId, messages] of byField) {
    const input = form.querySelector(`#${fieldId}`);
    if (!input) continue;
    const errorId = `${fieldId}-error`;
    input.setAttribute('aria-invalid', 'true');
    const describedBy = input.getAttribute('aria-describedby');
    input.setAttribute('aria-describedby', describedBy ? `${describedBy} ${errorId}` : errorId);
    input.before(
      h('span', { id: errorId, class: 'error-message' }, `Error: ${messages.join(' ')}`),
    );
  }
  replace(
    summary,
    h(
      'h2',
      {},
      errors.length === 1 ? 'There is a problem' : `There are ${String(errors.length)} problems`,
    ),
    h(
      'ul',
      {},
      errors.map((e) =>
        h(
          'li',
          {},
          h(
            'a',
            {
              href: `#${e.id}`,
              onclick: (event: Event) => {
                event.preventDefault();
                form.querySelector<HTMLElement>(`#${e.id}`)?.focus();
              },
            },
            e.message,
          ),
        ),
      ),
    ),
  );
  summary.hidden = false;
  summary.focus();
}
