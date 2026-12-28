import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import type { PageInventory, ScanResults } from '../scanner.ts';
import {
  focusOrderOf,
  inventoryName,
  inventoryOf,
  methodName,
  procedure,
  prompts,
} from './inventory.ts';
import { auditFromScan } from './scan.ts';
import type { PageRun } from './types.ts';

const results = JSON.parse(
  readFileSync(new URL('../../fixtures/scan/results.json', import.meta.url), 'utf8'),
) as ScanResults;
const audit = () => auditFromScan({ results }, { source: 'fixture', evidence: {} });

const empty: PageInventory = {
  pageLang: 'en',
  images: [],
  media: [],
  headings: [],
  landmarks: [],
  links: [],
  controls: [],
  forms: [],
  dynamic: [],
  pointer: [],
  timing: [],
  hover: [],
  documents: [],
  tables: [],
  language: [],
  counts: {
    images: 0,
    media: 0,
    headings: 0,
    landmarks: 0,
    links: 0,
    controls: 0,
    forms: 0,
    dynamic: 0,
    pointer: 0,
    timing: 0,
    hover: 0,
    documents: 0,
    tables: 0,
    language: 0,
  },
};

describe('manual check procedures', () => {
  it('come from the scanner’s data, with method and inventory names', () => {
    const p = procedure('1.1.1');
    expect(p?.inventory).toEqual(['images', 'controls']);
    expect(p?.how.map(methodName)).toEqual([
      'Code and accessibility tree inspection',
      'Screen reader',
      'Visual review',
    ]);
    expect(inventoryName('headings')).toBe('Heading outline');
  });
});

describe('the page inventory', () => {
  it('comes from the scan until the checks run in the browser', () => {
    const a = audit();
    const home = a.pages[0]!;
    expect(inventoryOf(a, home)?.from).toBe('scan');
    expect(inventoryOf(a, home)?.inventory.images[0]?.alt).toBeNull();
    const run = {
      ranAt: '2026-12-29T10:00:00.000Z',
      inventory: { ...empty, pageLang: 'en-GB' },
    } as unknown as PageRun;
    const withRun = { ...home, runs: [run] };
    expect(inventoryOf(a, withRun)).toMatchObject({ from: 'browser', at: run.ranAt });
  });

  it('marks what deserves a closer look', () => {
    const inv: PageInventory = {
      ...empty,
      pageLang: '',
      images: [
        {
          selector: 'img',
          tag: 'img',
          alt: null,
          name: '',
          decorative: false,
          width: 10,
          height: 20,
          inLink: true,
        },
      ],
      headings: [
        { selector: 'h1', level: 1, text: 'Shop' },
        { selector: 'h3', level: 3, text: 'Offers' },
      ],
      links: [
        { selector: 'a.one', name: 'More', href: '/a', newWindow: false },
        { selector: 'a.two', name: 'more', href: '/b', newWindow: true },
      ],
      controls: [{ selector: 'button', role: 'button', name: 'Close', visibleText: 'X' }],
      forms: [
        {
          selector: 'input',
          type: 'email',
          label: '',
          hasLabelElement: false,
          required: true,
          autocomplete: 'email',
        },
      ],
    };
    expect(prompts('images', inv)).toEqual([
      {
        text: 'img with no alt attribute, 10 by 20 pixels, in a link or button',
        selector: 'img',
        flag: 'no text alternative',
      },
    ]);
    expect(prompts('headings', inv).map((p) => p.flag)).toEqual([undefined, 'skips from level 1']);
    expect(prompts('links', inv).map((p) => [p.text, p.flag])).toEqual([
      ['"More" to /a', 'same name as links to other places'],
      ['"more" to /b, opens a new window', 'same name as links to other places'],
    ]);
    expect(prompts('controls', inv)[0]).toMatchObject({
      text: 'button "Close", shows "X"',
      flag: 'name does not include the visible text',
    });
    expect(prompts('forms', inv)[0]).toMatchObject({
      text: 'email with no label, required, autocomplete email',
      flag: 'no label',
    });
    expect(prompts('language', inv)[0]).toEqual({
      text: 'The page has no lang attribute',
      flag: 'no page language',
    });
    expect(prompts('colour', inv)).toEqual([]);
  });

  it('gives the scan’s focus order for a scanned page', () => {
    const a = audit();
    const order = focusOrderOf(a, a.pages[1]!);
    expect(order?.summary).toMatch(/^\d+ focus stops, /);
    expect(order?.sequence[0]?.text).toMatch(/^1\. /);
    expect(order?.screenshot).toBe('evidence/page-02-desktop-focus-order.png');
  });
});
