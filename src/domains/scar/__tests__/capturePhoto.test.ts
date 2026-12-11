/**
 * Scar photographs are stored at a clinical size (long edge <= 1600 px, JPEG
 * ~0.8, aiming under 400 KB) instead of full camera resolution, and every
 * measurement still comes out the same: the calibration marker is found on the
 * full frame, and its pixels-per-cm is rescaled with the image, so a trace on
 * the stored image measures the same centimetres as on the original.
 * Fake canvases; fictional geometry.
 */
import { describe, it, expect } from 'vitest';
import {
  prepareScarFrame, fitWithin, rescalePixelsPerCm, dataUrlBytes,
  SCAR_PHOTO_MAX_EDGE, SCAR_PHOTO_TARGET_BYTES, type CanvasLike,
} from '../services/capturePhoto';
import { measureScar } from '../services/scarMorphometry';
import { measureProfile } from '../services/profileElevation';
import type { Point } from '../../../services/planimetry';

/** A canvas whose JPEG size depends on its pixel count and the quality asked for. */
class FakeCanvas implements CanvasLike {
  drawnFrom: FakeCanvas | null = null;
  encodes: number[] = [];
  constructor(public width: number, public height: number, private bytesPerPixelAt = (q: number) => q * 0.25) {}
  getContext() {
    return {
      drawImage: (src: unknown, _x: number, _y: number, w: number, h: number) => {
        this.drawnFrom = src as FakeCanvas;
        expect([w, h]).toEqual([this.width, this.height]);
      },
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    };
  }
  toDataURL(_type: string, q = 0.92) {
    this.encodes.push(q);
    const bytes = Math.round(this.width * this.height * this.bytesPerPixelAt(q));
    return 'data:image/jpeg;base64,' + 'A'.repeat(Math.ceil((bytes * 4) / 3));
  }
}

const deps = (ppcAtFullSize: number | null, seen: { gate?: FakeCanvas; marker?: FakeCanvas } = {}) => ({
  assessQuality: (c: FakeCanvas) => { seen.gate = c; return { score: 90, verdict: 'ok' as const }; },
  detectPixelsPerCm: async (c: FakeCanvas) => { seen.marker = c; return ppcAtFullSize; },
  createCanvas: (w: number, h: number) => new FakeCanvas(w, h),
});

const rect = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
];
const scale = (pts: Point[], k: number): Point[] => pts.map(p => ({ x: p.x * k, y: p.y * k }));

describe('scar photo capture size', () => {
  it('a 12 MP photo is stored at 1600 px on the long edge, the gate and the marker read the full frame', async () => {
    const full = new FakeCanvas(4000, 3000);
    const seen: { gate?: FakeCanvas; marker?: FakeCanvas } = {};
    const out = await prepareScarFrame(full, deps(80, seen));
    expect(seen.gate).toBe(full);
    expect(seen.marker).toBe(full);
    expect([out.width, out.height]).toEqual([1600, 1200]);
    expect(out.scale).toBeCloseTo(0.4, 6);
    // 80 px/cm on the full frame is 32 px/cm on the stored image.
    expect(out.pixelsPerCm).toBeCloseTo(32, 6);
    expect(out.pixels.length).toBe(1600 * 1200 * 4);
    expect(out.bytes).toBeLessThanOrEqual(SCAR_PHOTO_TARGET_BYTES);
    expect(dataUrlBytes(out.dataUrl)).toBe(out.bytes);
  });

  it('steps the JPEG quality down only as far as needed to reach the target, never the size', async () => {
    // 0.8 -> ~0.3 bytes/px: 1600x1200 at 0.8 is ~576 KB, at 0.65 ~468 KB, at 0.6 ~432 KB (kept: the last step).
    const heavy = (q: number) => q * 0.375;
    const full = new FakeCanvas(4000, 3000);
    const out = await prepareScarFrame(full, { ...deps(80), createCanvas: (w, h) => new FakeCanvas(w, h, heavy) });
    expect([out.width, out.height]).toEqual([1600, 1200]);
    expect(out.pixelsPerCm).toBeCloseTo(32, 6);
    expect(out.bytes).toBeGreaterThan(SCAR_PHOTO_TARGET_BYTES);
  });

  it('a photo already within 1600 px is not resized and keeps its scale', async () => {
    const small = new FakeCanvas(1200, 900);
    const out = await prepareScarFrame(small, deps(50));
    expect(out.scale).toBe(1);
    expect(out.pixelsPerCm).toBe(50);
    expect(small.drawnFrom).toBeNull();
    expect(small.encodes[0]).toBe(0.8);
  });

  it('no marker: no scale, before or after resizing', async () => {
    const out = await prepareScarFrame(new FakeCanvas(4032, 3024), deps(null));
    expect(out.pixelsPerCm).toBeNull();
    expect(rescalePixelsPerCm(null, 0.4)).toBeNull();
  });

  it('portrait photos fit on their long edge too', () => {
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600, scale: 1600 / 4032 });
    expect(fitWithin(1600, 10)).toEqual({ width: 1600, height: 10, scale: 1 });
    expect(Math.max(...Object.values(fitWithin(5000, 5000)).slice(0, 2))).toBe(SCAR_PHOTO_MAX_EDGE);
  });

  it('a scar traced on the stored image measures the same as on the full-size frame', async () => {
    const ppcFull = 80;
    const full = new FakeCanvas(4000, 3000);
    const out = await prepareScarFrame(full, deps(ppcFull));
    // A 3 cm x 1.5 cm scar: 240 x 120 px at full size.
    const traceFull = rect(1000, 1000, 3 * ppcFull, 1.5 * ppcFull);
    const a = measureScar({ scarPolygon: traceFull, pixelsPerCm: ppcFull, qualityGateVersion: 'test' } as never);
    const b = measureScar({ scarPolygon: scale(traceFull, out.scale), pixelsPerCm: out.pixelsPerCm, qualityGateVersion: 'test' } as never);
    expect(a.areaCm2).toBeCloseTo(4.5, 1);
    expect(b.areaCm2).toBeCloseTo(a.areaCm2!, 1);
    expect(b.maxLengthCm).toBeCloseTo(a.maxLengthCm!, 1);
    expect(b.perimeterCm).toBeCloseTo(a.perimeterCm!, 1);
  });

  it('profile elevation measured on the stored image matches the full-size frame', async () => {
    const ppcFull = 100;
    const out = await prepareScarFrame(new FakeCanvas(4000, 3000), deps(ppcFull));
    // A 4 mm high ridge on a horizontal skin line.
    const base = 2000;
    const h = 0.4 * ppcFull;
    const ridge: Point[] = [
      { x: 1000, y: base }, { x: 1200, y: base - h }, { x: 1400, y: base }, { x: 1400, y: base + 1 }, { x: 1000, y: base + 1 }, { x: 1000, y: base },
    ];
    const baseline: [Point, Point] = [{ x: 800, y: base }, { x: 1600, y: base }];
    const a = measureProfile({ baseline, profile: ridge, pixelsPerCm: ppcFull } as never);
    const b = measureProfile({
      baseline: scale(baseline, out.scale) as [Point, Point],
      profile: scale(ridge, out.scale),
      pixelsPerCm: out.pixelsPerCm,
    } as never);
    expect(a.maxElevationMm).toBeCloseTo(4, 1);
    expect(b.maxElevationMm).toBeCloseTo(a.maxElevationMm!, 1);
  });

  it('the wizard stores the prepared frame, not a full-size re-encode', async () => {
    const { readFileSync } = await import('fs');
    const { join } = await import('path');
    const src = readFileSync(join(process.cwd(), 'src/domains/scar/components/AssessmentWizard.tsx'), 'utf8');
    expect(src).toMatch(/await prepareScarFrame\(canvas,/);
    expect(src).not.toMatch(/toDataURL\('image\/jpeg', 0\.85\)/);
  });
});
