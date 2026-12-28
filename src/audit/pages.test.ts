import { describe, expect, it } from 'vitest';

import { emptyDetails, makeSelection, newAudit } from './audit.ts';
import {
  addPage,
  canDeletePage,
  deletePage,
  isSignedIn,
  samplePages,
  updatePage,
} from './pages.ts';
import type { Audit } from './types.ts';

const audit = (): Audit =>
  newAudit({
    details: { ...emptyDetails(), baseUrls: ['https://shop.example/', 'https://app.example/'] },
    selection: makeSelection({ profiles: [] }),
    id: 'a',
  });

describe('adding pages', () => {
  it('adds a page in scope to the sample, without its fragment', () => {
    const result = addPage(
      audit(),
      { url: 'https://app.example/orders#latest', title: ' Orders ' },
      { reachedBy: ' signed in as test customer ', gates: ['sign-in'], id: 'p1' },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.page).toMatchObject({
      id: 'p1',
      url: 'https://app.example/orders',
      title: 'Orders',
      reachedBy: 'signed in as test customer',
      gates: ['sign-in'],
      inSample: true,
    });
    expect(result.audit.pages).toHaveLength(1);
    expect(isSignedIn(result.page)).toBe(true);
  });

  it('names an untitled page by its path', () => {
    const result = addPage(audit(), { url: 'https://shop.example/basket', title: '' });
    expect(result.ok && result.page.title).toBe('/basket');
  });

  it('refuses pages outside the scope and browser pages', () => {
    expect(addPage(audit(), { url: 'https://other.example/', title: 'x' })).toEqual({
      ok: false,
      reason: 'out-of-scope',
    });
    expect(addPage(audit(), { url: 'chrome://extensions/', title: 'x' })).toEqual({
      ok: false,
      reason: 'not-web',
    });
    expect(addPage(audit(), { url: '', title: 'x' })).toEqual({ ok: false, reason: 'not-web' });
  });

  it('allows the same URL twice, for steps of a process', () => {
    let a = audit();
    for (const id of ['s1', 's2']) {
      const r = addPage(a, { url: 'https://shop.example/checkout', title: 'Checkout' }, { id });
      if (r.ok) a = r.audit;
    }
    expect(a.pages.map((p) => p.id)).toEqual(['s1', 's2']);
  });
});

describe('the sample', () => {
  const withPages = (): Audit => {
    let a = audit();
    for (const id of ['p1', 'p2']) {
      const r = addPage(a, { url: `https://shop.example/${id}`, title: id }, { id });
      if (r.ok) a = r.audit;
    }
    return a;
  };

  it('records reasons and takes pages out of the sample', () => {
    const a = updatePage(withPages(), 'p1', {
      reasons: ['common', 'template'],
      reasonNote: 'product page template',
    });
    const b = updatePage(a, 'p2', { inSample: false });
    expect(b.pages[0]).toMatchObject({ reasons: ['common', 'template'], inSample: true });
    expect(samplePages(b).map((p) => p.id)).toEqual(['p1']);
  });

  it('deletes only pages with nothing recorded on them', () => {
    const a = withPages();
    expect(canDeletePage(a, 'p1')).toBe(true);
    expect(deletePage(a, 'p1').pages.map((p) => p.id)).toEqual(['p2']);
    const withResult: Audit = {
      ...a,
      pages: a.pages.map((p) =>
        p.id === 'p2'
          ? { ...p, results: { '1.1.1': { result: 'pass', notes: '', updatedAt: '' } } }
          : p,
      ),
    };
    expect(canDeletePage(withResult, 'p2')).toBe(false);
    expect(() => deletePage(withResult, 'p2')).toThrow(/cannot be deleted/);
    expect(canDeletePage(a, 'missing')).toBe(false);
  });
});
