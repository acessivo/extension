import { describe, expect, it } from 'vitest';

import { emptyDetails, makeSelection, newAudit } from './audit.ts';
import { checklist, progress, setResult } from './checklist.ts';
import { addPage } from './pages.ts';
import type { Audit } from './types.ts';

function audit(version: '2.1' | '2.2' = '2.2'): Audit {
  const a = newAudit({
    details: { ...emptyDetails(), baseUrls: ['https://shop.example/'] },
    selection: makeSelection({ wcagVersion: version, level: 'AA' }),
    id: 'a',
  });
  const added = addPage(a, { url: 'https://shop.example/', title: 'Home' }, { id: 'p1' });
  if (!added.ok) throw new Error('not added');
  return added.audit;
}

describe('the checklist', () => {
  it('lists every criterion in scope, by principle and guideline', () => {
    const a = audit();
    const groups = checklist(a, a.pages[0]!);
    expect(groups.map((g) => g.principle.name)).toEqual([
      'Perceivable',
      'Operable',
      'Understandable',
      'Robust',
    ]);
    const first = groups[0]!.guidelines[0]!;
    expect(first.name).toBe('Text Alternatives');
    expect(first.items[0]).toMatchObject({
      name: 'Non-text Content',
      result: 'not-tested',
      automated: { id: '1.1.1', status: 'not-tested' },
    });
    const ids = groups.flatMap((g) =>
      g.guidelines.flatMap((gl) => gl.items.map((i) => i.criterion.id)),
    );
    expect(ids).toContain('2.4.11');
    expect(ids).not.toContain('4.1.1');
    expect(ids).not.toContain('2.4.12');
    expect(progress(groups)).toEqual({
      pass: 0,
      fail: 0,
      'not-applicable': 0,
      'not-tested': ids.length,
      total: ids.length,
    });
  });

  it('keeps 4.1.1 for WCAG 2.1, satisfied by the errata', () => {
    const a = audit('2.1');
    const items = checklist(a, a.pages[0]!).flatMap((g) => g.guidelines.flatMap((gl) => gl.items));
    expect(items.find((i) => i.criterion.id === '4.1.1')?.automated.status).toBe(
      'satisfied-by-errata',
    );
  });

  it('records the auditor’s results', () => {
    let a = audit();
    a = setResult(
      a,
      'p1',
      '1.1.1',
      { result: 'fail', notes: ' logo has no alt ' },
      new Date('2026-12-28T00:00:00Z'),
    );
    a = setResult(a, 'p1', '1.2.1', { result: 'not-applicable', notes: '' });
    expect(a.pages[0]!.results['1.1.1']).toEqual({
      result: 'fail',
      notes: 'logo has no alt',
      updatedAt: '2026-12-28T00:00:00.000Z',
    });
    const counts = progress(checklist(a, a.pages[0]!));
    expect(counts.fail).toBe(1);
    expect(counts['not-applicable']).toBe(1);
  });
});
