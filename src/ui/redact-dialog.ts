import {
  boxFromDrag,
  defaultBox,
  describeBox,
  keyToChange,
  moveBox,
  resizeBox,
  step,
} from '../tools/redaction.ts';
import type { Box, Size } from '../tools/redaction.ts';
import { h, hidden, replace, uid } from './dom.ts';

export interface RedactedScreenshot {
  data: Blob;
  caption: string;
}

/** The colour of the selected box's outline, seen against black and most pages. */
const SELECTED = '#ff00ff';

function draw(
  canvas: HTMLCanvasElement,
  image: ImageBitmap,
  boxes: Box[],
  selected: number | undefined,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(image, 0, 0);
  ctx.fillStyle = '#000000';
  for (const b of boxes) ctx.fillRect(b.x, b.y, b.width, b.height);
  const s = selected === undefined ? undefined : boxes[selected];
  if (s) {
    const line = Math.max(2, Math.round(image.width / 300));
    ctx.lineWidth = line;
    ctx.strokeStyle = SELECTED;
    ctx.strokeRect(s.x - line / 2, s.y - line / 2, s.width + line, s.height + line);
  }
}

/** The screenshot with its boxes burnt in, at full resolution, as a PNG file. */
async function flatten(image: ImageBitmap, boxes: Box[]): Promise<Blob> {
  const canvas = h('canvas', { width: image.width, height: image.height });
  draw(canvas, image, boxes, undefined);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('The screenshot could not be saved.'));
    }, 'image/png');
  });
}

/**
 * The redaction step every screenshot goes through before it is stored
 * (EXTENSION.md section 10): black boxes drawn with the mouse, or added and
 * moved with the keyboard, and a description that becomes the screenshot's
 * text alternative. Resolves with the redacted file, or nothing when the
 * auditor cancels.
 */
export async function redactDialog(
  source: Blob,
  options: { from: string; caption?: string },
): Promise<RedactedScreenshot | undefined> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(source);
  } catch {
    throw new Error('This file is not an image the browser can open.');
  }
  const size: Size = { width: image.width, height: image.height };
  const boxes: Box[] = [];
  let selected: number | undefined;

  const titleId = uid('redact-title');
  const helpId = uid('redact-help');
  const captionId = uid('caption');
  const captionHintId = `${captionId}-hint`;
  const captionErrorId = `${captionId}-error`;
  const status = h('div', { role: 'status', class: 'dialog-status' });
  const say = (text: string) => {
    replace(status);
    window.setTimeout(() => {
      replace(status, h('p', {}, text));
    }, 50);
  };
  const canvas = h('canvas', {
    width: size.width,
    height: size.height,
    class: 'redact-canvas',
    tabindex: 0,
    role: 'img',
    'aria-label': `Screenshot from ${options.from}`,
    'aria-describedby': helpId,
  });
  const list = h('div', {});
  const caption = h('textarea', {
    id: captionId,
    rows: 2,
    required: true,
    'aria-describedby': captionHintId,
  });
  caption.value = options.caption ?? '';
  const captionError = h('span', { id: captionErrorId, class: 'error-message', hidden: true });

  const redraw = () => {
    draw(canvas, image, boxes, selected);
  };
  const where = (index: number) => {
    const b = boxes[index];
    return b ? `Box ${String(index + 1)}: ${describeBox(b, size)}` : '';
  };
  const showList = () => {
    replace(
      list,
      boxes.length === 0
        ? h('p', {}, 'No boxes yet: nothing is blacked out.')
        : h(
            'ol',
            {},
            boxes.map((_, index) =>
              h(
                'li',
                {},
                `${where(index)}${index === selected ? ' (selected)' : ''}`,
                ' ',
                h(
                  'button',
                  {
                    type: 'button',
                    onclick: () => {
                      selected = index;
                      redraw();
                      showList();
                      canvas.focus();
                      say(`Selected. ${where(index)}.`);
                    },
                  },
                  'Select',
                  hidden(` box ${String(index + 1)}`),
                ),
                ' ',
                h(
                  'button',
                  {
                    type: 'button',
                    onclick: () => {
                      remove(index);
                      addButton.focus();
                    },
                  },
                  'Remove',
                  hidden(` box ${String(index + 1)}`),
                ),
              ),
            ),
          ),
    );
  };
  const remove = (index: number) => {
    boxes.splice(index, 1);
    selected = boxes.length > 0 ? Math.min(index, boxes.length - 1) : undefined;
    redraw();
    showList();
    say(`Box ${String(index + 1)} removed. ${String(boxes.length)} left.`);
  };
  const add = (box: Box) => {
    boxes.push(box);
    selected = boxes.length - 1;
    redraw();
    showList();
    say(`Added. ${where(selected)}.`);
  };

  // Mouse: drag to draw a box; a click selects the box under the pointer.
  const toImage = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * size.width,
      y: ((event.clientY - rect.top) / rect.height) * size.height,
    };
  };
  let start: { x: number; y: number } | undefined;
  canvas.addEventListener('pointerdown', (event) => {
    start = toImage(event);
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!start) return;
    const end = toImage(event);
    const box = boxFromDrag(start, end, size);
    if (box) add(box);
    else {
      const p = end;
      const hit = boxes.findLastIndex(
        (b) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height,
      );
      if (hit >= 0) {
        selected = hit;
        redraw();
        showList();
        say(`Selected. ${where(hit)}.`);
      }
    }
    start = undefined;
  });

  // Keyboard: arrows move the selected box, Shift and arrows resize it,
  // Control or Command make the steps larger, Delete removes it.
  canvas.addEventListener('keydown', (event) => {
    if (selected === undefined) return;
    const box = boxes[selected];
    if (!box) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(selected);
      return;
    }
    const change = keyToChange(event.key, event.shiftKey);
    if (!change) return;
    event.preventDefault();
    const s = step(size, event.ctrlKey || event.metaKey);
    boxes[selected] =
      change.kind === 'move'
        ? moveBox(box, change.dx * s.x, change.dy * s.y, size)
        : resizeBox(box, change.dx * s.x, change.dy * s.y, size);
    redraw();
    showList();
    say(where(selected));
  });

  const addButton = h(
    'button',
    {
      type: 'button',
      onclick: () => {
        add(defaultBox(size));
        canvas.focus();
      },
    },
    'Add a box',
  );

  const dialog = h(
    'dialog',
    { 'aria-labelledby': titleId, class: 'redact' },
    h('h2', { id: titleId }, 'Black out personal data'),
    h(
      'p',
      { id: helpId },
      'Cover names, addresses, account numbers and anything else private before the screenshot is saved. With the mouse, drag over the screenshot to draw a box. With the keyboard, choose "Add a box", then on the screenshot use the arrow keys to move the selected box, Shift with the arrow keys to change its size, Control with either for larger steps, and Delete to remove it.',
    ),
    canvas,
    h('p', { class: 'actions' }, addButton),
    h('h3', {}, 'Boxes'),
    list,
    status,
    h(
      'form',
      { method: 'dialog', novalidate: true },
      h(
        'p',
        { class: 'field' },
        h('label', { for: captionId }, 'What the screenshot shows (required)'),
        h(
          'span',
          { id: captionHintId, class: 'hint' },
          'Its text alternative in the report, for example: The error message after submitting the form without an email address.',
        ),
        captionError,
        caption,
      ),
      h(
        'p',
        { class: 'actions' },
        h('button', { value: 'save' }, 'Save screenshot'),
        h('button', { value: 'cancel', formnovalidate: true }, 'Cancel'),
      ),
    ),
  );
  redraw();
  showList();
  document.body.append(dialog);

  return new Promise((resolve, reject) => {
    // The description is required: keep the dialog open until there is one.
    dialog.addEventListener('submit', (event) => {
      const submitter = event.submitter;
      if (
        submitter instanceof HTMLButtonElement &&
        submitter.value === 'save' &&
        !caption.value.trim()
      ) {
        event.preventDefault();
        captionError.textContent = 'Error: describe what the screenshot shows.';
        captionError.hidden = false;
        caption.setAttribute('aria-invalid', 'true');
        caption.setAttribute('aria-describedby', `${captionErrorId} ${captionHintId}`);
        caption.focus();
      }
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (dialog.returnValue !== 'save') {
        image.close();
        resolve(undefined);
        return;
      }
      flatten(image, boxes)
        .then((data) => {
          image.close();
          resolve({ data, caption: caption.value.trim() });
        })
        .catch(reject);
    });
    dialog.showModal();
    addButton.focus();
  });
}
