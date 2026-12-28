import { describe, expect, it } from 'vitest';

import {
  boxFromDrag,
  dataUrlToBlob,
  defaultBox,
  describeBox,
  keyToChange,
  moveBox,
  resizeBox,
  step,
} from './redaction.ts';

const image = { width: 1000, height: 500 };

describe('redaction boxes', () => {
  it('makes a box from a drag in any direction, inside the image', () => {
    expect(boxFromDrag({ x: 300, y: 200 }, { x: 100, y: 50 }, image)).toEqual({
      x: 100,
      y: 50,
      width: 200,
      height: 150,
    });
    expect(boxFromDrag({ x: 900, y: 400 }, { x: 1200, y: 700 }, image)).toEqual({
      x: 900,
      y: 400,
      width: 100,
      height: 100,
    });
  });

  it('takes a tiny drag as a click, not a box', () => {
    expect(boxFromDrag({ x: 10, y: 10 }, { x: 12, y: 40 }, image)).toBeUndefined();
  });

  it('starts keyboard boxes in the middle', () => {
    expect(defaultBox(image)).toEqual({ x: 375, y: 225, width: 250, height: 50 });
  });

  it('moves and resizes boxes without leaving the image', () => {
    const box = { x: 10, y: 10, width: 100, height: 50 };
    expect(moveBox(box, -50, 20, image)).toEqual({ ...box, x: 0, y: 30 });
    expect(moveBox(box, 2000, 0, image)).toEqual({ ...box, x: 900 });
    expect(resizeBox(box, 2000, -100, image)).toEqual({ ...box, width: 990, height: 4 });
  });

  it('uses steps of 2% or 10% of the image', () => {
    expect(step(image, false)).toEqual({ x: 20, y: 10 });
    expect(step(image, true)).toEqual({ x: 100, y: 50 });
  });

  it('describes a box in words', () => {
    expect(describeBox({ x: 100, y: 250, width: 500, height: 50 }, image)).toBe(
      '10% from the left, 50% from the top, 50% wide, 10% tall',
    );
  });

  it('moves with the arrow keys and resizes with Shift', () => {
    expect(keyToChange('ArrowLeft', false)).toEqual({ kind: 'move', dx: -1, dy: 0 });
    expect(keyToChange('ArrowDown', true)).toEqual({ kind: 'resize', dx: 0, dy: 1 });
    expect(keyToChange('a', false)).toBeUndefined();
  });
});

describe('data URLs', () => {
  it('decodes a base64 data URL into a file', async () => {
    const blob = dataUrlToBlob('data:image/png;base64,iVBORw==');
    expect(blob.type).toBe('image/png');
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([137, 80, 78, 71]);
  });

  it('refuses anything else', () => {
    expect(() => dataUrlToBlob('https://example.com/a.png')).toThrow('not a data URL');
  });
});
