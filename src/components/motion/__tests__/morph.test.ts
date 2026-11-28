/**
 * The morph geometry: pop-ups that zoom out of their button and pages that
 * grow out of the card that was tapped. Pure functions, tested in node.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { clipTo, morphFrom, morphTransform, usableBox, MIN_MORPH_SCALE, MAX_MORPH_SCALE, type Box } from '../morph';
import { exitFor } from '../Sheet';
import { pageMorphStartClip } from '../usePageTransition';
import { sampleSpring, SPRING_MORPH, springTiming } from '../springs';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const centre = (b: Box) => [b.left + b.width / 2, b.top + b.height / 2];

describe('morphFrom: a panel placed over its button', () => {
  const panel: Box = { left: 100, top: 100, width: 400, height: 300 };

  it('moves the panel centre onto the button centre', () => {
    const button: Box = { left: 20, top: 600, width: 80, height: 40 };
    const m = morphFrom(button, panel);
    const [bx, by] = centre(button);
    const [px, py] = centre(panel);
    expect(px + m.x).toBe(bx);
    expect(py + m.y).toBe(by);
  });

  it('scales uniformly to about the button size, within the clamps', () => {
    expect(morphFrom({ left: 0, top: 0, width: 200, height: 60 }, panel).scale).toBe(0.5);
    // A tiny icon button: never smaller than the minimum, so the zoom is visible.
    expect(morphFrom({ left: 0, top: 0, width: 16, height: 16 }, panel).scale).toBe(MIN_MORPH_SCALE);
    // A big card: never so large that the zoom is lost.
    expect(morphFrom({ left: 0, top: 0, width: 390, height: 290 }, panel).scale).toBe(MAX_MORPH_SCALE);
  });

  it('writes a compositor-only transform', () => {
    expect(morphTransform({ x: -10, y: 20, scale: 0.3 })).toBe('translate3d(-10px, 20px, 0) scale(0.3)');
  });
});

describe('usableBox: what counts as a morph origin', () => {
  it('accepts a button on screen', () => {
    expect(usableBox({ left: 10, top: 10, width: 80, height: 40 }, 400, 800)).toBe(true);
  });
  it('rejects empty, off-screen and near-full-screen boxes', () => {
    expect(usableBox(null, 400, 800)).toBe(false);
    expect(usableBox({ left: 10, top: 10, width: 0, height: 40 }, 400, 800)).toBe(false);
    expect(usableBox({ left: 10, top: 900, width: 80, height: 40 }, 400, 800)).toBe(false);
    expect(usableBox({ left: 0, top: 0, width: 400, height: 700 }, 400, 800)).toBe(false);
  });
});

describe('exitFor: how a zoomed sheet closes', () => {
  const panel: Box = { left: 0, top: 400, width: 400, height: 400 };
  it('a swipe-down on a bottom sheet keeps going down', () => {
    expect(exitFor('drag', true, null, panel)).toEqual({ kind: 'down' });
  });
  it('without a live button it fades and settles in place', () => {
    expect(exitFor('button', false, null, panel)).toEqual({ kind: 'plain' });
    expect(exitFor('escape', false, { el: null, box: { left: 0, top: 0, width: 50, height: 50 } }, panel)).toEqual({ kind: 'plain' });
  });
});

describe('page morph clip', () => {
  it('starts as exactly the tapped rectangle, whatever the page height', () => {
    const card: Box = { left: 16, top: 200, width: 368, height: 90 };
    // top 144, right 16, bottom edge 290 - 56 = 234 px below the page top, left 16
    const expected = 'inset(144px 16px calc(100% - 234px) 16px round 16px)';
    expect(pageMorphStartClip(card, { left: 0, top: 56, width: 400, height: 700 })).toBe(expected);
    // A lazily loaded page that is still short, or one far taller than the screen: same shape.
    expect(pageMorphStartClip(card, { left: 0, top: 56, width: 400, height: 40 })).toBe(expected);
    expect(pageMorphStartClip(card, { left: 0, top: 56, width: 400, height: 3000 })).toBe(expected);
    expect(clipTo(card, { left: 0, top: 56, width: 400, height: 700 }, 16)).toBe('inset(144px 16px 466px 16px round 16px)');
  });
  it('the page morph moves nothing: no transform, so fixed bars stay put', () => {
    const src = read('src/components/motion/usePageTransition.ts');
    const fn = src.slice(src.indexOf('function runPageMorph'), src.indexOf('/** Starts the entrance animation'));
    expect(fn).not.toMatch(/transform/);
    expect(fn).toMatch(/DIALOG_SELECTOR/);
  });
});

describe('the morph spring', () => {
  it('is smooth: settles without a visible bounce in under 700 ms', () => {
    const s = sampleSpring(SPRING_MORPH);
    expect(s.duration).toBeLessThan(700);
    const values = [...s.linear.matchAll(/(-?\d+(?:\.\d+)?) \d/g)].map(m => Number(m[1]));
    expect(Math.max(...values)).toBeLessThan(1.01);
    expect(springTiming('morph').duration).toBeGreaterThan(0);
  });
});

describe('wiring', () => {
  it('the Sheet zooms from its opener and hands the exit target to AnimatePresence', () => {
    const src = read('src/components/motion/Sheet.tsx');
    expect(src).toMatch(/takeOrigin\(\)/);
    expect(src).toMatch(/AnimatePresence custom=\{exitCustom\}/);
    expect(src).toMatch(/springTiming\('morph'\)/);
  });
  it('tap tracking starts at boot', () => {
    expect(read('src/components/motion/environment.ts')).toMatch(/installMorphTracking\(\)/);
  });
});
