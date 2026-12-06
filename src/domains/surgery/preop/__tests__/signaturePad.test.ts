import { describe, it, expect } from 'vitest';
import { bufferSize, fitRect, toBufferPoint } from '../components/SignaturePad';

describe('signature pad geometry', () => {
  it('the ink lands under the finger when the buffer and the screen size differ', () => {
    // Buffer 600×320 shown at 300×160 (2× screen): the centre maps to the centre.
    expect(toBufferPoint(150 + 10, 80 + 20, { left: 10, top: 20, width: 300, height: 160 }, 600, 320)).toEqual({ x: 300, y: 160 });
    // The bug: a sheet still scaling open (rect half size) — the ratio still maps the corner to the corner.
    expect(toBufferPoint(160, 100, { left: 10, top: 20, width: 150, height: 80 }, 600, 320)).toEqual({ x: 600, y: 320 });
  });
  it('points outside the pad are clamped to its edge', () => {
    expect(toBufferPoint(-50, 999, { left: 0, top: 0, width: 300, height: 160 }, 300, 160)).toEqual({ x: 0, y: 160 });
  });
  it('the buffer follows the layout size, sharp but capped at 2×', () => {
    expect(bufferSize(320, 176, 1)).toEqual({ w: 320, h: 176, ratio: 1 });
    expect(bufferSize(320, 176, 3)).toEqual({ w: 640, h: 352, ratio: 2 });
    expect(bufferSize(0, 0, 2)).toEqual({ w: 1, h: 1, ratio: 2 });
  });
  it('a saved signature is redrawn whole and centred after a resize', () => {
    expect(fitRect(600, 300, 300, 300)).toEqual({ x: 0, y: 75, w: 300, h: 150 });
    expect(fitRect(400, 200, 800, 400)).toEqual({ x: 0, y: 0, w: 800, h: 400 });
  });
});
