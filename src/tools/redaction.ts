/**
 * The redaction step for screenshots (EXTENSION.md section 10): black boxes
 * drawn over a screenshot, with the mouse or the keyboard, before it is
 * stored. Boxes are kept in the image's own pixels, so the saved file is
 * redacted at full resolution whatever size it is shown at.
 */

export interface Size {
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The smallest box kept, in image pixels; smaller drags are taken as clicks. */
export const MIN_BOX = 4;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** A box from a drag between two points, kept inside the image. */
export function boxFromDrag(
  start: { x: number; y: number },
  end: { x: number; y: number },
  image: Size,
): Box | undefined {
  const x1 = clamp(Math.min(start.x, end.x), 0, image.width);
  const y1 = clamp(Math.min(start.y, end.y), 0, image.height);
  const x2 = clamp(Math.max(start.x, end.x), 0, image.width);
  const y2 = clamp(Math.max(start.y, end.y), 0, image.height);
  const box = {
    x: Math.round(x1),
    y: Math.round(y1),
    width: Math.round(x2 - x1),
    height: Math.round(y2 - y1),
  };
  return box.width >= MIN_BOX && box.height >= MIN_BOX ? box : undefined;
}

/** A new box for the keyboard: a quarter of the image's width, centred. */
export function defaultBox(image: Size): Box {
  const width = Math.max(MIN_BOX, Math.round(image.width / 4));
  const height = Math.max(MIN_BOX, Math.round(image.height / 10));
  return {
    x: Math.round((image.width - width) / 2),
    y: Math.round((image.height - height) / 2),
    width,
    height,
  };
}

/** One keyboard step: 2% of the image, or 10% with a larger step. */
export function step(image: Size, large: boolean): { x: number; y: number } {
  const share = large ? 0.1 : 0.02;
  return {
    x: Math.max(1, Math.round(image.width * share)),
    y: Math.max(1, Math.round(image.height * share)),
  };
}

/** The box moved, staying inside the image. */
export function moveBox(box: Box, dx: number, dy: number, image: Size): Box {
  return {
    ...box,
    x: clamp(box.x + dx, 0, image.width - box.width),
    y: clamp(box.y + dy, 0, image.height - box.height),
  };
}

/** The box made wider or narrower, taller or shorter, from its top left corner. */
export function resizeBox(box: Box, dw: number, dh: number, image: Size): Box {
  return {
    ...box,
    width: clamp(box.width + dw, MIN_BOX, image.width - box.x),
    height: clamp(box.height + dh, MIN_BOX, image.height - box.y),
  };
}

const percent = (part: number, whole: number) => `${String(Math.round((part / whole) * 100))}%`;

/** Where a box is, in words, for screen reader users. */
export function describeBox(box: Box, image: Size): string {
  return `${percent(box.x, image.width)} from the left, ${percent(box.y, image.height)} from the top, ${percent(box.width, image.width)} wide, ${percent(box.height, image.height)} tall`;
}

/** What an arrow key does to the selected box: move it, or with Shift, change its size. */
export function keyToChange(
  key: string,
  shift: boolean,
): { kind: 'move' | 'resize'; dx: number; dy: number } | undefined {
  const directions: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  const d = directions[key];
  if (!d) return undefined;
  return { kind: shift ? 'resize' : 'move', dx: d[0], dy: d[1] };
}

/** Decodes a data URL, as captureVisibleTab gives it, into a file, without a request. */
export function dataUrlToBlob(url: string): Blob {
  const match = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(url);
  if (!match) throw new Error('This is not a data URL.');
  const [, type = '', base64, data = ''] = match;
  if (!base64) return new Blob([decodeURIComponent(data)], { type });
  const text = atob(data);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** Image types the auditor can attach, the ones the archive knows. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
