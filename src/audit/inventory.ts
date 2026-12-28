import { manualCheck, manualData } from '../scanner.ts';
import type { ManualCheck, ManualInventory, PageInventory } from '../scanner.ts';
import { scannedPage } from './scan.ts';
import type { Audit, AuditPage } from './types.ts';

/**
 * The manual check procedures and the page inventory prompts for each
 * criterion (EXTENSION.md section 5, step 4, and milestone 2), from the
 * scanner's data (data/manual.json) and the page inventory, taken in the
 * browser or by the scan.
 */

/** A page's inventory, and where it came from. */
export interface InventorySource {
  inventory: PageInventory;
  /** For example "the checks in the browser, 28 Dec 2026" or "the scan". */
  from: 'browser' | 'scan';
  at: string;
}

/**
 * The inventory to prompt with: from the latest run in the browser that
 * took one, since it is the page as audited, or else from the scan's
 * desktop state.
 */
export function inventoryOf(audit: Audit, page: AuditPage): InventorySource | undefined {
  const runs = page.runs.filter((r) => r.inventory).sort((a, b) => b.ranAt.localeCompare(a.ranAt));
  const latest = runs[0];
  if (latest?.inventory) return { inventory: latest.inventory, from: 'browser', at: latest.ranAt };
  const scanned = scannedPage(audit, page);
  const state = scanned?.states.find((s) => s.inventory);
  if (state?.inventory) return { inventory: state.inventory, from: 'scan', at: state.scannedAt };
  return undefined;
}

/** One thing on the page to look at for a criterion. */
export interface Prompt {
  text: string;
  /** The element, to show on the page; missing for the page as a whole. */
  selector?: string;
  /** Why it deserves a closer look, when the inventory marks it. */
  flag?: string;
}

const yes = (b: boolean, text: string) => (b ? [text] : []);
const quoted = (text: string) => (text.trim() ? `"${text.trim()}"` : 'no name');

/** The items of one kind of inventory, as prompts, in document order. */
export function prompts(kind: ManualInventory, inv: PageInventory): Prompt[] {
  switch (kind) {
    case 'images':
      return inv.images.map((i) => ({
        text: [
          `${i.tag} ${i.alt === null ? 'with no alt attribute' : i.decorative ? 'marked as decorative' : `with alt ${quoted(i.alt)}`}`,
          `${String(i.width)} by ${String(i.height)} pixels`,
          ...yes(i.inLink, 'in a link or button'),
          ...(i.src ? [i.src] : []),
        ].join(', '),
        selector: i.selector,
        ...(i.alt === null && !i.decorative ? { flag: 'no text alternative' } : {}),
      }));
    case 'media':
      return inv.media.map((m) => ({
        text: [
          `${m.kind} ${quoted(m.name)}`,
          m.tracks.length > 0
            ? `tracks: ${m.tracks.map((t) => [t.kind, t.lang, t.label].filter(Boolean).join(' ')).join('; ')}`
            : 'no tracks',
          ...yes(m.autoplay, 'plays on its own'),
          ...yes(!m.controls, 'no controls'),
          ...yes(m.muted, 'muted'),
        ].join(', '),
        selector: m.selector,
        ...(m.autoplay && !m.muted ? { flag: 'plays sound on its own' } : {}),
      }));
    case 'headings':
      return inv.headings.map((hd, index) => {
        const before = inv.headings[index - 1];
        const skipped = before !== undefined && hd.level > before.level + 1;
        return {
          text: `Level ${String(hd.level)}: ${quoted(hd.text)}`,
          selector: hd.selector,
          ...(skipped ? { flag: `skips from level ${String(before.level)}` } : {}),
        };
      });
    case 'landmarks':
      return inv.landmarks.map((l) => ({
        text: `${l.role}${l.name ? ` ${quoted(l.name)}` : ''}`,
        selector: l.selector,
      }));
    case 'links': {
      const targets = new Map<string, Set<string>>();
      for (const l of inv.links) {
        const key = l.name.trim().toLowerCase();
        targets.set(key, (targets.get(key) ?? new Set()).add(l.href));
      }
      return inv.links.map((l) => ({
        text: [`${quoted(l.name)} to ${l.href}`, ...yes(l.newWindow, 'opens a new window')].join(
          ', ',
        ),
        selector: l.selector,
        ...(!l.name.trim()
          ? { flag: 'no name' }
          : (targets.get(l.name.trim().toLowerCase())?.size ?? 0) > 1
            ? { flag: 'same name as links to other places' }
            : {}),
      }));
    }
    case 'controls':
      return inv.controls.map((c) => {
        const visible = c.visibleText.trim().toLowerCase();
        const mismatch = visible !== '' && !c.name.toLowerCase().includes(visible);
        return {
          text: `${c.role} ${quoted(c.name)}${visible && mismatch ? `, shows "${c.visibleText.trim()}"` : ''}`,
          selector: c.selector,
          ...(!c.name.trim()
            ? { flag: 'no name' }
            : mismatch
              ? { flag: 'name does not include the visible text' }
              : {}),
        };
      });
    case 'forms':
      return inv.forms.map((f) => ({
        text: [
          `${f.type} ${f.label.trim() ? `labelled ${quoted(f.label)}` : 'with no label'}`,
          ...yes(f.required, 'required'),
          ...(f.autocomplete ? [`autocomplete ${f.autocomplete}`] : []),
          ...(f.instructions ? [`instructions ${quoted(f.instructions)}`] : []),
          ...(f.placeholder ? [`placeholder ${quoted(f.placeholder)}`] : []),
        ].join(', '),
        selector: f.selector,
        ...(!f.label.trim() ? { flag: 'no label' } : {}),
      }));
    case 'dynamic':
      return inv.dynamic.map((d) => ({
        text: `${d.kind} ${quoted(d.name)}, ${d.shown ? 'showing' : 'hidden'}`,
        selector: d.selector,
      }));
    case 'pointer':
      return inv.pointer.map((p) => ({
        text: `${p.kind} ${quoted(p.name)}`,
        selector: p.selector,
      }));
    case 'timing':
      return inv.timing.map((t) => ({
        text: `${t.kind}: ${quoted(t.text)}`,
        selector: t.selector,
      }));
    case 'hover':
      return inv.hover.map((t) => ({ text: `${t.kind}: ${quoted(t.text)}`, selector: t.selector }));
    case 'documents':
      return inv.documents.map((d) => ({
        text: `${d.type} ${quoted(d.name)}, ${d.href}`,
        selector: d.selector,
      }));
    case 'tables':
      return inv.tables.map((t) => ({
        text: [
          t.caption.trim() ? `table ${quoted(t.caption)}` : 'table with no caption',
          `${String(t.rows)} rows`,
          `${String(t.headers)} header cells`,
          ...yes(t.layout, 'looks like a layout table'),
        ].join(', '),
        selector: t.selector,
        ...(t.headers === 0 && !t.layout ? { flag: 'no header cells' } : {}),
      }));
    case 'language':
      return [
        {
          text: inv.pageLang
            ? `The page is in "${inv.pageLang}"`
            : 'The page has no lang attribute',
          ...(inv.pageLang ? {} : { flag: 'no page language' }),
        },
        ...inv.language.map((l) => ({
          text: `Passage in "${l.lang}": ${quoted(l.text)}`,
          selector: l.selector,
        })),
      ];
    case 'focus-order':
    case 'colour':
      // Not in the inventory: the focus order comes from the scan's
      // keyboard walk, and colour items from the automated results.
      return [];
  }
}

/** How many of a kind the page has, beyond the ones listed. */
export function countOf(kind: ManualInventory, inv: PageInventory): number | undefined {
  if (kind === 'focus-order' || kind === 'colour') return undefined;
  return inv.counts[kind];
}

/** What to check for a criterion, from the scanner's manual check procedures. */
export function procedure(id: string): ManualCheck | undefined {
  return manualCheck(id);
}

export function methodName(method: ManualCheck['how'][number]): string {
  return manualData().methods[method];
}

export function inventoryName(kind: ManualInventory): string {
  return manualData().inventory[kind];
}

/** The scan's focus order for the page, from its keyboard walk, when it has one. */
export function focusOrderOf(
  audit: Audit,
  page: AuditPage,
): { summary: string; sequence: Prompt[]; screenshot?: string } | undefined {
  const order = scannedPage(audit, page)?.states.find((s) => s.focusOrder)?.focusOrder;
  if (!order) return undefined;
  return {
    summary: [
      `${String(order.stops)} focus stops`,
      order.trapped
        ? 'focus was trapped'
        : order.complete
          ? 'went through the whole page'
          : 'stopped before the end of the page',
      ...(order.note ? [order.note] : []),
    ].join(', '),
    sequence: order.sequence.map((s, index) => ({
      text: `${String(index + 1)}. ${s.label}${s.excluded ? ' (left out of the checks)' : ''}`,
      selector: s.selector,
    })),
    ...(order.screenshot ? { screenshot: order.screenshot } : {}),
  };
}
