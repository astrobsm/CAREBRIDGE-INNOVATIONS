/**
 * Sheet / Dialog: the shared modal surface.
 *
 *  - Phone (under 640 px): a sheet that rises from the bottom edge. With
 *    `dragToDismiss` it can be pulled down by its grabber to close; the default
 *    is OFF, so a form with unsaved data is never thrown away by a swipe.
 *  - Wider screens (or placement="center"): a centred dialog over a backdrop
 *    that fades in (blurred, except on low-end devices).
 *  - The zoom: when a tap or the focused button opened it (see morph.ts), the
 *    panel grows out of that button and shrinks back into it on close (a
 *    swipe-down still leaves downwards). Otherwise a sheet rises and a dialog
 *    scales up from 0.95.
 *  - Reduced motion: opacity fades only.
 *  - Focus moves in on open, Tab stays inside, Escape closes, focus returns.
 *    Sheets stack: only the top one answers Escape and Tab.
 *
 * Presence. A parent may pass `open`, or mount the Sheet only while it is shown
 * (`{show && <MyDialog onClose=... />}`). Either way the exit animation plays
 * when the Sheet itself starts the close (Escape, backdrop, swipe, or the
 * `close` function handed to a render-prop child / useSheetClose()): the panel
 * animates out first and `onClose` runs when the exit has finished (at once
 * under reduced motion). A parent that flips `open` to false gets the exit
 * animation too.
 *
 * Unsaved input. Typing into any field inside the panel marks it dirty (or
 * pass `hasUnsavedInput` to say so yourself). While dirty, Escape does nothing,
 * and a backdrop tap or swipe asks before discarding. The dialog's own Cancel
 * and Close buttons still close straight away, as they always did.
 *
 * Rendered into document.body, so a page transition's transform can never
 * misplace it.
 */
import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type ReactNode, type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls, useReducedMotion, type PanInfo } from 'framer-motion';
import { SPRING_SHEET, SPRING_SNAPPY, springTiming, springTransition } from './springs';
import { boxOf, liveBox, morphFrom, morphTransform, takeOrigin, type Box, type MorphOrigin } from './morph';
import { useFocusTrap } from './useFocusTrap';

const PHONE_QUERY = '(max-width: 639.98px)';

/** true while the viewport is phone-sized. */
export function useIsPhone(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(PHONE_QUERY);
    if (!mq) return;
    const on = () => setPhone(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return phone;
}

/** Pull-down distance (px) or flick speed (px/s) that closes a sheet. */
export const DISMISS_DISTANCE = 110;
export const DISMISS_VELOCITY = 600;
export const shouldDismiss = (offsetY: number, velocityY: number) =>
  offsetY > DISMISS_DISTANCE || (offsetY > 24 && velocityY > DISMISS_VELOCITY);

/** What asked the sheet to close. 'button' is the dialog's own Cancel / Close. */
export type DismissReason = 'escape' | 'backdrop' | 'drag' | 'button';

/**
 * Whether a close request goes ahead. Pure, so it is unit-tested.
 *  - 'close'   close now;
 *  - 'confirm' ask the user first (typed data would be lost);
 *  - 'ignore'  do nothing.
 */
export function dismissDecision(o: {
  reason: DismissReason;
  dismissible: boolean;
  closeOnBackdrop: boolean;
  dirty: boolean;
}): 'close' | 'confirm' | 'ignore' {
  if (o.reason === 'button') return 'close';
  if (!o.dismissible) return 'ignore';
  if (o.reason === 'backdrop' && !o.closeOnBackdrop) return 'ignore';
  if (!o.dirty) return 'close';
  return o.reason === 'escape' ? 'ignore' : 'confirm';
}

/** Longest the exit may take before onClose runs anyway (a hidden tab pauses animations). */
export const EXIT_FALLBACK_MS = 700;

/**
 * The close sequence, kept apart from React so it can be tested without a DOM.
 * request(): reduced motion closes at once; otherwise the sheet is marked as
 * closing (its content leaves the presence tree) and onClose waits for
 * exitComplete(). Repeated requests while closing are ignored.
 */
export function createCloseController(o: {
  onClose: () => void;
  reduce: () => boolean;
  onChange: (closing: boolean) => void;
}) {
  let closing = false;
  return {
    get closing() { return closing; },
    request() {
      if (closing) return;
      if (o.reduce()) { o.onClose(); return; }
      closing = true;
      o.onChange(true);
    },
    exitComplete() {
      if (!closing) return;
      closing = false;
      o.onChange(false);
      o.onClose();
    },
    reset() {
      if (!closing) return;
      closing = false;
      o.onChange(false);
    },
  };
}

/** Panel widths on wider screens (a phone sheet is always full width). */
export const SHEET_SIZES = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
  '4xl': 'max-w-4xl',
  '5xl': 'max-w-5xl',
  '6xl': 'max-w-6xl',
  '7xl': 'max-w-7xl',
} as const;
export type SheetSize = keyof typeof SHEET_SIZES;

export const DEFAULT_DISCARD_MESSAGE = 'Discard what you have typed in this form?';

const SheetCloseContext = createContext<(() => void) | null>(null);

/** Inside a Sheet: close it with the exit animation (then the Sheet's onClose runs). */
export function useSheetClose(): () => void {
  const close = useContext(SheetCloseContext);
  return close ?? (() => {});
}

/** How a morphing sheet leaves. */
export type SheetExit =
  | { kind: 'plain' }
  | { kind: 'down' }
  | { kind: 'morph'; x: number; y: number; scale: number };

/**
 * The close of a sheet that zoomed open. Pure, so it is unit-tested.
 *  - a swipe on a bottom sheet carries on downwards;
 *  - otherwise it shrinks back into its button, if that is still on screen;
 *  - if the button has gone (a menu that closed), it just fades and settles.
 */
export function exitFor(reason: DismissReason, bottom: boolean, origin: MorphOrigin | null, panel: Box | null): SheetExit {
  if (reason === 'drag' && bottom) return { kind: 'down' };
  const to = liveBox(origin);
  if (!to || !panel) return { kind: 'plain' };
  return { kind: 'morph', ...morphFrom(to, panel) };
}

const MORPH_EASE = [0.32, 0.72, 0, 1] as const;
const SHEET_EXIT_VARIANTS = {
  exit: (c: SheetExit | undefined) => {
    if (c?.kind === 'down') return { y: '100%', transition: springTransition(SPRING_SHEET) };
    if (c?.kind === 'morph') {
      return {
        x: c.x, y: c.y, scale: c.scale, opacity: 0,
        transition: { default: { duration: 0.34, ease: MORPH_EASE }, opacity: { duration: 0.2, delay: 0.14 } },
      };
    }
    return { opacity: 0, scale: 0.94, transition: { duration: 0.2, ease: MORPH_EASE } };
  },
};

export interface SheetProps {
  /** Shown or not. Leave out (true) when the parent mounts the sheet only while shown. */
  open?: boolean;
  onClose: () => void;
  /** Content, or a function given `close` (animated close, then onClose). */
  children: ReactNode | ((close: () => void) => ReactNode);
  /** Accessible name: give one of these. */
  label?: string;
  labelledBy?: string;
  /** 'auto': sheet on phones, dialog on wider screens. */
  placement?: 'auto' | 'center' | 'bottom';
  /** Allow pulling the phone sheet down to close. Off by default (forms). */
  dragToDismiss?: boolean;
  /** Close when the backdrop is tapped (default true). */
  closeOnBackdrop?: boolean;
  /** false: only the dialog's own buttons close it (no Escape, backdrop or swipe). */
  dismissible?: boolean;
  /** Typed data would be lost. Leave out to detect typing inside the panel. */
  hasUnsavedInput?: boolean;
  /** Asked before a backdrop tap or swipe discards typed data. */
  discardMessage?: string;
  /** Panel width on wider screens. */
  size?: SheetSize;
  /** 'content': the panel is a flex column that does not scroll; the content scrolls itself. */
  scroll?: 'panel' | 'content';
  initialFocusRef?: RefObject<HTMLElement>;
  /** Classes for the panel (width, padding, max-height...). */
  className?: string;
  /** Tailwind z-index class for the layer (default z-[60]). */
  zClassName?: string;
}

export function Sheet({
  open = true, onClose, children, label, labelledBy, placement = 'auto', dragToDismiss = false,
  closeOnBackdrop = true, dismissible = true, hasUnsavedInput, discardMessage = DEFAULT_DISCARD_MESSAGE,
  size, scroll = 'panel', initialFocusRef, className = '', zClassName = 'z-[60]',
}: SheetProps) {
  const phone = useIsPhone();
  const reduce = useReducedMotion();
  const bottom = placement === 'bottom' || (placement === 'auto' && phone);
  const panelRef = useRef<HTMLDivElement>(null);
  const drag = useDragControls();
  const canDrag = bottom && dragToDismiss && !reduce;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const reduceRef = useRef(reduce);
  reduceRef.current = reduce;

  const [closing, setClosing] = useState(false);
  const controller = useMemo(() => createCloseController({
    onClose: () => onCloseRef.current(),
    reduce: () => !!reduceRef.current,
    onChange: setClosing,
  }), []);

  // Typing inside the panel since it opened.
  const typedRef = useRef(false);
  useEffect(() => {
    if (open) typedRef.current = false;
    else controller.reset();
  }, [open, controller]);

  // A hidden tab can pause the exit animation: never leave onClose waiting.
  useEffect(() => {
    if (!closing) return;
    const t = window.setTimeout(() => controller.exitComplete(), EXIT_FALLBACK_MS);
    return () => window.clearTimeout(t);
  }, [closing, controller]);

  const settingsRef = useRef({ dismissible, closeOnBackdrop, hasUnsavedInput, discardMessage });
  settingsRef.current = { dismissible, closeOnBackdrop, hasUnsavedInput, discardMessage };

  // Why the sheet is closing: a swipe-down leaves downwards; anything else shrinks back into its button.
  const reasonRef = useRef<DismissReason>('button');
  const requestDismiss = useCallback((reason: DismissReason) => {
    const s = settingsRef.current;
    const dirty = s.hasUnsavedInput ?? typedRef.current;
    const d = dismissDecision({ reason, dismissible: s.dismissible, closeOnBackdrop: s.closeOnBackdrop, dirty });
    if (d === 'ignore') return;
    if (d === 'confirm' && !window.confirm(s.discardMessage)) return;
    reasonRef.current = reason;
    controller.request();
  }, [controller]);

  const close = useCallback(() => requestDismiss('button'), [requestDismiss]);
  const shown = open && !closing;

  // The opener, read while rendering the opening frame: before an autoFocus field inside takes focus.
  const openerRef = useRef<HTMLElement | null>(null);
  const originRef = useRef<MorphOrigin | null>(null);
  const panelBoxRef = useRef<Box | null>(null);
  const wasShownRef = useRef(false);
  if (shown && !wasShownRef.current && typeof document !== 'undefined') {
    const a = document.activeElement as HTMLElement | null;
    openerRef.current = a && a !== document.body ? a : null;
    originRef.current = reduce ? null : takeOrigin();
    reasonRef.current = 'button';
  }
  wasShownRef.current = shown;

  useFocusTrap(shown, panelRef, { onEscape: () => requestDismiss('escape'), initialFocusRef, returnFocusRef: openerRef });

  // The zoom: the panel grows out of the button that opened it (Web Animations, before the first paint).
  const morphing = !reduce && !!originRef.current;
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const origin = originRef.current;
    if (!shown || reduce || !origin || !panel || typeof panel.animate !== 'function') return;
    const box = boxOf(panel);
    if (!box) return;
    panelBoxRef.current = box;
    const { easing, duration } = springTiming('morph');
    const anim = panel.animate(
      [
        { transform: morphTransform(morphFrom(origin.box, box)), opacity: 0 },
        { opacity: 1, offset: 0.28 },
        { transform: 'none', opacity: 1 },
      ],
      { duration, easing },
    );
    return () => anim.cancel();
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  // Read by the exiting panel (AnimatePresence hands it over after the panel has left the tree).
  const exitCustom: SheetExit = shown ? { kind: 'plain' } : exitFor(reasonRef.current, bottom, originRef.current, panelBoxRef.current);

  const panelMotion = reduce
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.15 } }
    : bottom
      ? { initial: { y: '100%' }, animate: { y: 0 }, exit: { y: '100%' }, transition: springTransition(SPRING_SHEET) }
      : { initial: { opacity: 0, scale: 0.95 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.97 }, transition: springTransition(SPRING_SNAPPY) };
  const motionProps = morphing
    ? { initial: false as const, animate: { opacity: 1, x: 0, y: 0, scale: 1 }, exit: 'exit', variants: SHEET_EXIT_VARIANTS, transition: springTransition(SPRING_SNAPPY) }
    : panelMotion;

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (shouldDismiss(info.offset.y, info.velocity.y)) requestDismiss('drag');
  };

  const width = !bottom && size ? SHEET_SIZES[size] : '';
  const layout = scroll === 'content' ? 'flex flex-col overflow-hidden' : 'overflow-y-auto';
  // A caller's own max-height (e.g. "max-h-[95vh] sm:max-h-[85vh]") replaces the default.
  const maxH = /(^|\s)(\w+:)*!?max-h-/.test(className) ? '' : 'max-h-[90vh]';

  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence custom={exitCustom} onExitComplete={() => controller.exitComplete()}>
      {shown && (
        <div className={`fixed inset-0 ${zClassName} flex ${bottom ? 'items-end' : 'items-center p-4'} justify-center`} data-motion="sheet">
          <motion.div
            className="absolute inset-0 bg-black/40 cb-backdrop-blur"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0.12 : 0.2 }}
            onClick={() => requestDismiss('backdrop')}
            aria-hidden="true"
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            aria-labelledby={labelledBy}
            tabIndex={-1}
            // React events bubble out of a nested sheet's portal: count only this panel's own fields.
            onInput={e => { if (panelRef.current?.contains(e.target as Node)) typedRef.current = true; }}
            className={`relative bg-white shadow-2xl focus:outline-none w-full ${maxH} ${layout} ${bottom ? 'rounded-t-2xl pb-[env(safe-area-inset-bottom)]' : 'rounded-2xl'} ${width} ${className}`}
            custom={exitCustom}
            {...motionProps}
            drag={canDrag ? 'y' : false}
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.7 }}
            dragMomentum={false}
            onDragEnd={canDrag ? onDragEnd : undefined}
          >
            {bottom && (
              <div
                className={`flex justify-center pt-2 pb-1 shrink-0 ${canDrag ? 'cursor-grab touch-none' : ''}`}
                onPointerDown={canDrag ? e => { e.preventDefault(); drag.start(e); } : undefined}
                aria-hidden="true"
              >
                <span className="block h-1.5 w-10 rounded-full bg-gray-300" />
              </div>
            )}
            <SheetCloseContext.Provider value={close}>
              {typeof children === 'function' ? children(close) : children}
            </SheetCloseContext.Provider>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** A centred dialog on every screen size. */
export function Dialog(props: Omit<SheetProps, 'placement'>) {
  return <Sheet {...props} placement="center" />;
}

export default Sheet;
