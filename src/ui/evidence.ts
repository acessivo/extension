import { getEvidence } from '../storage/db.ts';
import type { App } from './app.ts';
import { h } from './dom.ts';

/**
 * A stored screenshot, shown once it is read from storage, and freed when
 * the screen changes.
 */
export function evidenceImage(app: App, id: string, alt: string): HTMLImageElement {
  const img = h('img', { alt, class: 'evidence' });
  void getEvidence(app.db, id).then((e) => {
    if (!e) {
      img.alt = `${alt} (the screenshot is missing)`;
      return;
    }
    const src = URL.createObjectURL(e.data);
    img.src = src;
    app.onLeave(() => {
      URL.revokeObjectURL(src);
    });
  });
  return img;
}
