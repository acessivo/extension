import { browser } from 'wxt/browser';

import type { Capture, Evidence } from '../audit/types.ts';
import { deleteCaptures, getEvidence, listCaptures } from '../storage/db.ts';
import { CAPTURE_COMMAND, CAPTURE_SHORTCUT } from '../tools/capture.ts';
import { IMAGE_TYPES } from '../tools/redaction.ts';
import type { App } from './app.ts';
import { formatTime, h, hidden, replace, uid } from './dom.ts';
import { redactDialog } from './redact-dialog.ts';

/** A screenshot on the finding: already stored, or added and not saved yet. */
interface Shot {
  id: string;
  data: Blob;
  caption: string;
  url?: string;
  createdAt: string;
  stored: boolean;
}

/** What to store when the finding is saved. */
export interface ScreenshotChanges {
  /** Evidence ids, in order, for the finding. */
  ids: string[];
  /** New evidence to store, without the audit id. */
  added: Omit<Evidence, 'auditId'>[];
  /** Stored evidence the auditor removed. */
  removed: string[];
  /** Waiting screenshots now attached, to delete from the waiting list. */
  usedCaptures: string[];
}

/** The keyboard shortcut as the auditor set it, or a note that there is none. */
async function shortcut(): Promise<string> {
  try {
    const commands = await browser.commands.getAll();
    const key = commands.find((c) => c.name === CAPTURE_COMMAND)?.shortcut;
    return key && key.length > 0
      ? key
      : 'no shortcut (set one in the browser’s extension shortcuts)';
  } catch {
    return CAPTURE_SHORTCUT;
  }
}

/**
 * The finding's screenshots (EXTENSION.md section 5, step 4): taken from
 * the page with the keyboard shortcut or the context menu, or attached as
 * image files or pasted; every one goes through the redaction step before
 * it is kept. Nothing is stored until the finding is saved.
 */
export async function screenshotsSection(
  app: App,
  options: { evidence: string[] },
): Promise<{ nodes: Node[]; changes: () => ScreenshotChanges }> {
  const shots: Shot[] = [];
  for (const id of options.evidence) {
    const e = await getEvidence(app.db, id);
    if (e)
      shots.push({
        id: e.id,
        data: e.data,
        caption: e.caption ?? '',
        ...(e.url !== undefined ? { url: e.url } : {}),
        createdAt: e.createdAt,
        stored: true,
      });
  }
  const removed: string[] = [];
  const usedCaptures: string[] = [];
  let waiting: Capture[] = [];

  // Object URLs for the images, freed when the screen changes.
  const urls: string[] = [];
  app.onLeave(() => {
    for (const u of urls) URL.revokeObjectURL(u);
  });
  const image = (data: Blob, alt: string) => {
    const src = URL.createObjectURL(data);
    urls.push(src);
    return h('img', { src, alt });
  };

  const heading = h('h2', { id: 'screenshots', tabindex: -1 }, 'Screenshots');
  const attachedList = h('div', {});
  const waitingList = h('div', {});
  const key = await shortcut();

  const showAttached = () => {
    replace(
      attachedList,
      shots.length === 0
        ? h('p', {}, 'No screenshots on this finding yet.')
        : h(
            'ol',
            { class: 'screenshots' },
            shots.map((shot, index) =>
              h(
                'li',
                {},
                image(shot.data, shot.caption),
                h('p', {}, shot.caption),
                shot.url ? h('p', { class: 'hint' }, `From ${shot.url}`) : null,
                h(
                  'p',
                  {},
                  h(
                    'button',
                    {
                      type: 'button',
                      onclick: () => {
                        const [gone] = shots.splice(index, 1);
                        if (gone?.stored) removed.push(gone.id);
                        showAttached();
                        app.announce(
                          `Screenshot ${String(index + 1)} removed. It is deleted when you save the finding.`,
                        );
                        heading.focus();
                      },
                    },
                    'Remove',
                    hidden(` screenshot ${String(index + 1)}`),
                  ),
                ),
              ),
            ),
          ),
    );
  };

  /** Puts a screenshot through the redaction step, then onto the finding. */
  const attach = async (data: Blob, from: string, url?: string): Promise<boolean> => {
    let result;
    try {
      result = await redactDialog(data, { from });
    } catch (error: unknown) {
      app.announce(error instanceof Error ? error.message : String(error));
      return false;
    }
    if (!result) {
      app.announce('Screenshot not attached.');
      return false;
    }
    shots.push({
      id: crypto.randomUUID(),
      data: result.data,
      caption: result.caption,
      ...(url ? { url } : {}),
      createdAt: new Date().toISOString(),
      stored: false,
    });
    showAttached();
    app.announce(
      `Screenshot attached, ${String(shots.length)} in all. It is kept when you save the finding.`,
    );
    return true;
  };

  const showWaiting = () => {
    const pending = waiting.filter((c) => !usedCaptures.includes(c.id));
    replace(
      waitingList,
      pending.length === 0
        ? h('p', {}, 'No screenshots waiting.')
        : h(
            'ol',
            { class: 'screenshots' },
            pending.map((c, index) => {
              const label = `${c.title || c.url}, ${formatTime(c.takenAt)}`;
              return h(
                'li',
                {},
                image(c.data, `Screenshot of ${label}, not redacted yet`),
                h('p', {}, label),
                h('p', { class: 'hint' }, c.url),
                h(
                  'p',
                  { class: 'actions' },
                  h(
                    'button',
                    {
                      type: 'button',
                      onclick: () => {
                        void attach(c.data, c.title || c.url, c.url).then((ok) => {
                          if (ok) {
                            usedCaptures.push(c.id);
                            showWaiting();
                          }
                          heading.focus();
                        });
                      },
                    },
                    'Black out and attach',
                    hidden(` waiting screenshot ${String(index + 1)}`),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      onclick: () => {
                        void deleteCaptures(app.db, [c.id]).then(async () => {
                          waiting = await listCaptures(app.db);
                          showWaiting();
                          app.announce('Waiting screenshot deleted.');
                          heading.focus();
                        });
                      },
                    },
                    'Delete',
                    hidden(` waiting screenshot ${String(index + 1)}`),
                  ),
                ),
              );
            }),
          ),
    );
  };

  const refreshWaiting = async () => {
    waiting = await listCaptures(app.db);
    showWaiting();
  };
  await refreshWaiting();
  app.onCapture = (message) => {
    if (message.type === 'capture-failed') {
      app.announce(message.message);
      return;
    }
    void refreshWaiting().then(() => {
      app.announce('Screenshot taken. It is waiting under Screenshots in this finding.');
    });
  };

  // Image files, chosen or pasted.
  const fileId = uid('files');
  const files = h('input', {
    type: 'file',
    id: fileId,
    accept: IMAGE_TYPES.join(','),
    multiple: true,
    'aria-describedby': `${fileId}-hint`,
  });
  const attachFiles = async (list: File[]) => {
    const images = list.filter((f) => IMAGE_TYPES.includes(f.type));
    if (images.length < list.length)
      app.announce('Only PNG, JPEG and WebP images can be attached; other files were left out.');
    for (const file of images) await attach(file, file.name || 'a pasted image');
  };
  files.addEventListener('change', () => {
    const chosen = [...(files.files ?? [])];
    files.value = '';
    void attachFiles(chosen).then(() => {
      files.focus();
    });
  });
  const onPaste = (event: ClipboardEvent) => {
    const pasted = [...(event.clipboardData?.files ?? [])].filter((f) =>
      f.type.startsWith('image/'),
    );
    if (pasted.length === 0) return;
    event.preventDefault();
    void attachFiles(pasted);
  };
  document.addEventListener('paste', onPaste);
  app.onLeave(() => {
    document.removeEventListener('paste', onPaste);
  });

  showAttached();
  return {
    nodes: [
      heading,
      attachedList,
      h('h3', {}, 'Take a screenshot of the page'),
      h(
        'p',
        {},
        `Set the page up as you want it, then, on the page, press ${key}, or right-click and choose "Take a screenshot for the audit". The visible part of the tab is kept below, then blacked out where needed and attached.`,
      ),
      h('h3', {}, 'Screenshots waiting'),
      waitingList,
      h('h3', {}, 'Attach image files'),
      h(
        'p',
        { class: 'field' },
        h('label', { for: fileId }, 'Image files'),
        h(
          'span',
          { id: `${fileId}-hint`, class: 'hint' },
          'PNG, JPEG or WebP, such as screenshots taken with another tool. You can also paste an image anywhere on this screen.',
        ),
        files,
      ),
    ],
    changes: () => ({
      ids: shots.map((s) => s.id),
      added: shots
        .filter((s) => !s.stored)
        .map((s) => ({
          id: s.id,
          type: s.data.type || 'image/png',
          data: s.data,
          createdAt: s.createdAt,
          redacted: true,
          caption: s.caption,
          ...(s.url ? { url: s.url } : {}),
        })),
      removed,
      usedCaptures,
    }),
  };
}
