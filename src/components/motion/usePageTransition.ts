/**
 * Page transitions for the layout's <Outlet>.
 *
 *  - A forward push that follows a tap MORPHS: the new page grows out of the
 *    card, row or menu item that was tapped (a clip-path reveal from that
 *    rectangle outwards).
 *  - A forward push with no tap behind it slides in from the right.
 *  - Back settles the page into place from a touch larger, as if the page in
 *    front had shrunk away.
 *  - A redirect (replace) just fades.
 *
 * Only the ENTERING page animates: the old page unmounts at once, as it did
 * before, so
 *   - no page is ever mounted twice (heavy pages, live queries, autosave);
 *   - an unsaved-changes guard on the old page is torn down exactly as before;
 *   - nothing waits for an exit animation before the new route renders.
 *
 * The animations use the Web Animations API and leave no style behind when
 * they end. While a transform or clip is applied, `position: fixed` children
 * would be placed against (or cut by) the page instead of the screen, so a
 * page that shows a dialog, a FAB or any fixed bar (the clerking dialog opened
 * by ?clerk=initial, for one) gets a fade only, and if one appears mid-way the
 * movement is dropped at once. The morph is a clip with no transform, so it
 * runs on pages with fixed bars too. Low-end devices skip the clip reveal.
 *
 * The layout's scroll container is not touched beyond hiding horizontal
 * overflow while the page moves, so scroll position behaves as before.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useLocation, useNavigationType, type NavigationType } from 'react-router-dom';
import { springTiming } from './springs';
import { prefersReducedMotion } from './environment';
import { boxOf, PAGE_TAP_WINDOW_MS, takeOrigin, type Box } from './morph';

export type PageDirection = 'forward' | 'back' | 'fade';

/** react-router's BrowserRouter keeps a history index in history.state.idx. */
export function historyIndex(state: unknown): number | null {
  const idx = (state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' ? idx : null;
}

/** Which way a navigation goes, from the navigation type and history indices. */
export function directionFor(type: NavigationType, prevIdx: number | null, idx: number | null): PageDirection {
  if (type === 'PUSH') return 'forward';
  if (type === 'REPLACE') return 'fade';
  // POP: browser Back / Forward, or navigate(-1).
  if (prevIdx !== null && idx !== null && idx > prevIdx) return 'forward';
  return 'back';
}

/** Elements that must not sit inside a transformed ancestor (it would move them with the page). */
const FIXED_SELECTOR = '.fixed, .fab, [role="dialog"], [aria-modal="true"]';
/** In-page dialogs: no movement at all while one is open. */
const DIALOG_SELECTOR = '[role="dialog"], [aria-modal="true"]';

/** Whether `el` contains a SHOWN match: a phone-only bar hidden on desktop does not count. */
function hasShown(el: HTMLElement, selector: string): boolean {
  for (const n of Array.from(el.querySelectorAll(selector))) {
    if ((n as HTMLElement).getClientRects().length > 0) return true;
  }
  return false;
}

/**
 * The first frame of a page morph: the clip that shows only the tapped
 * rectangle of the page. The bottom edge is measured from the page's top
 * (calc(100% - ...)), so the shape stays right when a lazily loaded page grows
 * taller after the animation has started. Pure, so it is unit-tested.
 */
export function pageMorphStartClip(origin: Box, page: Box, radius = 16): string {
  const r = (n: number) => Math.max(0, Math.round(n));
  const top = r(origin.top - page.top);
  const left = r(origin.left - page.left);
  const right = r(page.left + page.width - (origin.left + origin.width));
  const bottomFromTop = r(origin.top + origin.height - page.top);
  return `inset(${top}px ${right}px calc(100% - ${bottomFromTop}px) ${left}px round ${radius}px)`;
}

/**
 * Keeps a running page animation honest: horizontal overflow hidden while it
 * runs, the movement dropped at once if a fixed element (dialog, FAB) appears
 * inside, and `cleanup` run when it ends either way. Returns its cancel.
 */
function guardFixed(el: HTMLElement, anim: Animation, scroller: HTMLElement | null, cleanup: () => void = () => {}, selector = FIXED_SELECTOR): () => void {
  const prevOverflowX = scroller?.style.overflowX ?? '';
  if (scroller) scroller.style.overflowX = 'hidden';
  let observer: MutationObserver | null = null;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    observer?.disconnect();
    if (scroller) scroller.style.overflowX = prevOverflowX;
    cleanup();
  };
  anim.onfinish = finish;
  anim.oncancel = finish;
  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(() => {
      if (hasShown(el, selector)) anim.cancel();
    });
    observer.observe(el, { childList: true, subtree: true });
  }
  return () => {
    anim.cancel();
    finish();
  };
}

/**
 * The morph itself: the page is revealed from the tapped rectangle outwards.
 * Clip and opacity only, no transform, so a page's fixed bars (the patient
 * page's phone action bar) stay where they belong. Only an in-page dialog
 * stops it. null when the page cannot be measured (the slide runs instead).
 */
function runPageMorph(el: HTMLElement, origin: Box, scroller: HTMLElement | null): (() => void) | null {
  const page = boxOf(el);
  if (!page || page.width < 1) return null;
  const { easing, duration } = springTiming('morph');
  const anim = el.animate(
    [
      { clipPath: pageMorphStartClip(origin, page), opacity: 0.35 },
      { opacity: 1, offset: 0.3 },
      { clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 },
    ],
    { duration, easing },
  );
  return guardFixed(el, anim, scroller, undefined, DIALOG_SELECTOR);
}

/** Starts the entrance animation; returns a function that cancels it. */
export function runPageEnter(el: HTMLElement, dir: PageDirection, scroller: HTMLElement | null, origin: Box | null = null): () => void {
  if (typeof el.animate !== 'function') return () => {};
  const reduce = prefersReducedMotion();
  const hasFixed = hasShown(el, FIXED_SELECTOR);
  const hasDialog = hasShown(el, DIALOG_SELECTOR);
  const low = typeof document !== 'undefined' && document.documentElement.classList.contains('fx-low');

  if (!reduce && !hasDialog && !low && dir === 'forward' && origin) {
    const stop = runPageMorph(el, origin, scroller);
    if (stop) return stop;
  }

  const fade = el.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: reduce ? 120 : 200,
    easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
  });
  if (reduce || dir === 'fade' || hasFixed) {
    return () => fade.cancel();
  }

  if (dir === 'back') {
    const { easing, duration } = springTiming('morph');
    const settle = el.animate([{ transform: 'scale(1.035)' }, { transform: 'none' }], { duration, easing });
    const stop = guardFixed(el, settle, scroller);
    return () => { fade.cancel(); stop(); };
  }

  const width = el.clientWidth || window.innerWidth;
  const offset = Math.round(Math.min(48, Math.max(24, width * 0.08)));
  const { easing, duration } = springTiming('gentle');
  const slide = el.animate(
    [{ transform: `translate3d(${offset}px, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
    { duration, easing },
  );
  const stop = guardFixed(el, slide, scroller);
  return () => { fade.cancel(); stop(); };
}

/**
 * Animates `ref` each time the route's pathname changes. A change to the
 * search string or hash only (tabs, filters) does not animate.
 */
export function usePageTransition(ref: RefObject<HTMLElement>, scrollerRef?: RefObject<HTMLElement>): void {
  const location = useLocation();
  const navType = useNavigationType();
  const prev = useRef<{ path: string; idx: number | null } | null>(null);
  const cancel = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const idx = historyIndex(typeof window !== 'undefined' ? window.history.state : null);
    const last = prev.current;
    prev.current = { path: location.pathname, idx };
    if (!last || last.path === location.pathname) return;
    const el = ref.current;
    if (!el) return;
    cancel.current?.();
    const dir = directionFor(navType, last.idx, idx);
    const origin = dir === 'forward' ? takeOrigin(PAGE_TAP_WINDOW_MS)?.box ?? null : null;
    cancel.current = runPageEnter(el, dir, scrollerRef?.current ?? null, origin);
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => () => cancel.current?.(), []);
}
