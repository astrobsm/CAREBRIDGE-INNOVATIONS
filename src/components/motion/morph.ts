/**
 * Morph origins: pop-ups and pages that grow out of what was tapped.
 *
 * A capturing pointerdown listener remembers the last thing pressed (the
 * nearest button, link, row or card) and where it was on screen. A Sheet that
 * opens shortly afterwards zooms out of that rectangle and shrinks back into it
 * when it closes; a page pushed shortly afterwards is revealed from it. With no
 * recent tap (a keyboard open, a dialog opened by a timer or a sync) the
 * focused element is used, and failing that the plain animations run.
 *
 * The geometry is pure and unit-tested; nothing here touches React.
 */

export interface Box { left: number; top: number; width: number; height: number }

/** How recent a tap must be to count as the opener (async opens after a save are a little late). */
export const TAP_WINDOW_MS = 1500;
/** A page push must follow the tap more closely: a later push is a redirect, not the tap. */
export const PAGE_TAP_WINDOW_MS = 900;

const ORIGIN_SELECTOR = '[data-morph-origin], button, a[href], [role="button"], [role="menuitem"], [role="tab"], [role="option"], summary, label, tr, li';

interface Tap { el: Element; box: Box; at: number }
let lastTap: Tap | null = null;
let installed = false;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function boxOf(el: Element | null | undefined): Box | null {
  if (!el || typeof (el as HTMLElement).getBoundingClientRect !== 'function') return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** A rectangle worth morphing from: has size, is on screen, and is not most of the screen itself. */
export function usableBox(b: Box | null, vw: number, vh: number): b is Box {
  if (!b || !(b.width > 2 && b.height > 2)) return false;
  if (b.left + b.width < 0 || b.top + b.height < 0 || b.left > vw || b.top > vh) return false;
  return b.width * b.height < vw * vh * 0.6;
}

function onPointerDown(e: Event) {
  const t = e.target as Element | null;
  if (!t || typeof t.closest !== 'function') return;
  const el = t.closest(ORIGIN_SELECTOR) ?? t;
  const box = boxOf(el);
  if (box) lastTap = { el, box, at: now() };
}

/** Starts listening (once, in the browser). Safe to call many times. */
export function installMorphTracking(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
}

export interface MorphOrigin {
  /** Live while still in the page, so the close can shrink back to where it is now. */
  el: Element | null;
  /** Where it was when pressed (a menu that closed on click is gone by the time we measure). */
  box: Box;
}

/** The thing that opened what is appearing now, or null. */
export function takeOrigin(windowMs = TAP_WINDOW_MS): MorphOrigin | null {
  installMorphTracking();
  if (typeof window === 'undefined') return null;
  const vw = window.innerWidth, vh = window.innerHeight;
  if (lastTap && now() - lastTap.at <= windowMs) {
    const live = lastTap.el.isConnected ? boxOf(lastTap.el) : null;
    const box = usableBox(live, vw, vh) ? live : lastTap.box;
    if (usableBox(box, vw, vh)) return { el: lastTap.el.isConnected ? lastTap.el : null, box };
  }
  if (windowMs !== TAP_WINDOW_MS) return null; // pages: only a real tap counts
  const a = typeof document !== 'undefined' ? document.activeElement : null;
  if (a && a !== document.body) {
    const box = boxOf(a);
    if (usableBox(box, vw, vh)) return { el: a, box };
  }
  return null;
}

/** Where the origin is now, for the close: its live position if it is still shown, else null. */
export function liveBox(o: MorphOrigin | null): Box | null {
  if (!o?.el || !o.el.isConnected || typeof window === 'undefined') return null;
  const b = boxOf(o.el);
  return usableBox(b, window.innerWidth, window.innerHeight) ? b : null;
}

export interface MorphTransform { x: number; y: number; scale: number }

/** Smallest a pop-up starts at: smaller than this and the zoom reads as a jump. */
export const MIN_MORPH_SCALE = 0.12;
export const MAX_MORPH_SCALE = 0.6;

/**
 * The transform that puts a panel (its settled box) over the origin: centres
 * aligned, uniformly scaled to roughly the origin's size, clamped so text is
 * never squashed and the zoom is always visible. Transform origin is the
 * panel's centre.
 */
export function morphFrom(origin: Box, panel: Box): MorphTransform {
  const s = Math.max(origin.width / Math.max(1, panel.width), origin.height / Math.max(1, panel.height));
  const scale = Math.min(MAX_MORPH_SCALE, Math.max(MIN_MORPH_SCALE, s));
  return {
    x: Math.round(origin.left + origin.width / 2 - (panel.left + panel.width / 2)),
    y: Math.round(origin.top + origin.height / 2 - (panel.top + panel.height / 2)),
    scale: Math.round(scale * 1000) / 1000,
  };
}

/** CSS transform for a MorphTransform. */
export const morphTransform = (m: MorphTransform) => `translate3d(${m.x}px, ${m.y}px, 0) scale(${m.scale})`;

/**
 * clip-path that shows only the origin's rectangle of an element (both in
 * viewport coordinates), with rounded corners: the first frame of a page that
 * grows out of the card that was tapped.
 */
export function clipTo(origin: Box, el: Box, radius = 14): string {
  const top = Math.max(0, origin.top - el.top);
  const left = Math.max(0, origin.left - el.left);
  const right = Math.max(0, el.left + el.width - (origin.left + origin.width));
  const bottom = Math.max(0, el.top + el.height - (origin.top + origin.height));
  const r = (n: number) => Math.round(n);
  return `inset(${r(top)}px ${r(right)}px ${r(bottom)}px ${r(left)}px round ${radius}px)`;
}

/** Test hook: forget the last tap. */
export function __resetMorphForTests(): void { lastTap = null; }
