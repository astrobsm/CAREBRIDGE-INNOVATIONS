import { describe, it, expect } from 'vitest';
import { fitWithin, inkBounds, paperToTransparent } from '../signatureInk';

/** A white w x h image with dark ink on the given pixels. */
function page(w: number, h: number, ink: [number, number][]) {
  const d = new Uint8ClampedArray(w * h * 4).fill(255);
  for (const [x, y] of ink) { const i = (y * w + x) * 4; d[i] = 17; d[i + 1] = 24; d[i + 2] = 39; }
  return d;
}

describe('a signature drawn on the pad, made ready for the card', () => {
  it('finds the ink and crops to it, with padding kept inside the image', () => {
    const d = page(20, 10, [[5, 3], [12, 6]]);
    expect(inkBounds(d, 20, 10)).toEqual({ x: 5, y: 3, w: 8, h: 4 });
    expect(inkBounds(d, 20, 10, 2)).toEqual({ x: 3, y: 1, w: 12, h: 8 });
    expect(inkBounds(d, 20, 10, 50)).toEqual({ x: 0, y: 0, w: 20, h: 10 });
  });

  it('nothing drawn means no signature', () => {
    expect(inkBounds(page(10, 10, []), 10, 10)).toBeNull();
  });

  it('the paper becomes transparent and the ink stays solid', () => {
    const d = paperToTransparent(page(2, 1, [[1, 0]]));
    expect(d[3]).toBe(0);            // white paper
    expect(d[7]).toBe(255);          // dark ink
    expect([d[4], d[5], d[6]]).toEqual([17, 24, 39]);
  });

  it('a grey edge pixel is kept half see-through', () => {
    const d = new Uint8ClampedArray([150, 150, 150, 255]);
    paperToTransparent(d);
    expect(d[3]).toBeGreaterThan(60);
    expect(d[3]).toBeLessThan(200);
  });

  it('scales down to the signature box, never up', () => {
    expect(fitWithin(1200, 300, 600, 200)).toEqual({ w: 600, h: 150 });
    expect(fitWithin(300, 400, 600, 200)).toEqual({ w: 150, h: 200 });
    expect(fitWithin(100, 40, 600, 200)).toEqual({ w: 100, h: 40 });
  });
});
