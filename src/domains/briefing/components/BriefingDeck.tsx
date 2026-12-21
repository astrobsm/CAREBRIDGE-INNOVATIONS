/**
 * The live briefing slideshow: next/back (buttons, arrow keys, swipe), zoom in
 * and out with panning, an overview of every slide, presenter notes and full
 * screen. The slides rebuild as records change; the viewer stays on the same
 * slide (by id) and shows when it last updated.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Download, LayoutGrid, Loader2, Maximize2, Minimize2, MessageSquareText, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { Briefing } from '../types';
import { SECTION_LABEL } from '../types';
import { SlideView, STAGE_H, STAGE_W } from './SlideView';

export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

/**
 * onDownload: offered to signed-in staff only (the PowerPoint file); the team
 * links leave it out. note: a line under the title ("Published 10:42").
 */
export function BriefingDeck({ briefing, onClose, onDownload, note, actions, hideNotes }: {
  briefing: Briefing; onClose: () => void; onDownload?: () => Promise<void>; note?: string;
  /** More toolbar buttons (staff: "Share with family"). */
  actions?: ReactNode;
  /** The family's view: no presenter notes. */
  hideNotes?: boolean;
}) {
  const slides = briefing.slides;
  const [index, setIndex] = useState(0);
  const [zoomAt, setZoomAt] = useState(ZOOM_STEPS.indexOf(1));
  const [overview, setOverview] = useState(false);
  const [notes, setNotes] = useState(false);
  const [full, setFull] = useState(false);
  const [saving, setSaving] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [box, setBox] = useState({ w: 0, h: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const currentId = useRef<string | undefined>(slides[0]?.id);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const zoom = ZOOM_STEPS[zoomAt];

  // Stay on the same slide when the records change and the slides are rebuilt.
  useEffect(() => {
    const at = slides.findIndex(s => s.id === currentId.current);
    if (at >= 0) setIndex(at);
    else setIndex(i => Math.min(i, Math.max(0, slides.length - 1)));
  }, [slides]);
  useEffect(() => { currentId.current = slides[index]?.id; }, [index, slides]);

  useLayoutEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener('resize', measure);
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure); };
  }, [overview, notes]);

  const go = useCallback((to: number) => { setIndex(Math.max(0, Math.min(slides.length - 1, to))); setOverview(false); }, [slides.length]);
  const zoomBy = useCallback((d: number) => setZoomAt(z => Math.max(0, Math.min(ZOOM_STEPS.length - 1, z + d))), []);

  const toggleFull = useCallback(() => {
    const el = rootRef.current;
    if (!document.fullscreenElement) el?.requestFullscreen?.().catch(() => undefined);
    else document.exitFullscreen?.().catch(() => undefined);
  }, []);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); go(index + 1); }
      else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); go(index - 1); }
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(slides.length - 1);
      else if (e.key === '+' || e.key === '=') zoomBy(1);
      else if (e.key === '-' || e.key === '_') zoomBy(-1);
      else if (e.key === '0') setZoomAt(ZOOM_STEPS.indexOf(1));
      else if (e.key === 'g' || e.key === 'G') setOverview(o => !o);
      else if (e.key === 'n' || e.key === 'N') setNotes(o => !o);
      else if (e.key === 'f' || e.key === 'F') toggleFull();
      else if (e.key === 'Escape' && !document.fullscreenElement) { if (overview) setOverview(false); else onClose(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [go, index, slides.length, zoomBy, toggleFull, overview, onClose]);

  // Ctrl + wheel (and trackpad pinch) zooms.
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { if (e.ctrlKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1 : -1); } };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoomBy, overview]);

  const fit = box.w && box.h ? Math.min(box.w / STAGE_W, box.h / STAGE_H) : 0.5;
  const scale = fit * zoom;
  const slide = slides[index];
  const updated = useMemo(() => briefing.builtAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }), [briefing.builtAt]);

  const btn = 'inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-2 text-sm font-medium text-white/90 hover:bg-white/15 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-white';

  return (
    <div ref={rootRef} data-testid="briefing-deck" className="fixed inset-0 z-[60] flex flex-col bg-slate-900 text-white" role="dialog" aria-modal="true" aria-label="Patient briefing">
      <div className="flex items-center gap-1 px-2 py-1.5 bg-slate-950/80 flex-wrap">
        <div className="min-w-0 flex-1 px-2">
          <div className="truncate text-sm font-semibold">{briefing.patientName}: briefing</div>
          <div className="truncate text-xs text-white/60" data-testid="briefing-updated">{slide ? SECTION_LABEL[slide.section] : ''} · {note ?? `live, updated ${updated}`}</div>
        </div>
        <button type="button" className={btn} onClick={() => zoomBy(-1)} disabled={zoomAt === 0} aria-label="Zoom out" data-testid="zoom-out"><ZoomOut className="w-5 h-5" /></button>
        <button type="button" className={`${btn} w-14 tabular-nums`} onClick={() => setZoomAt(ZOOM_STEPS.indexOf(1))} aria-label="Reset zoom" data-testid="zoom-level">{Math.round(zoom * 100)}%</button>
        <button type="button" className={btn} onClick={() => zoomBy(1)} disabled={zoomAt === ZOOM_STEPS.length - 1} aria-label="Zoom in" data-testid="zoom-in"><ZoomIn className="w-5 h-5" /></button>
        <button type="button" className={btn} onClick={() => setOverview(o => !o)} aria-pressed={overview} aria-label="All slides" data-testid="overview-toggle"><LayoutGrid className="w-5 h-5" /></button>
        {!hideNotes && <button type="button" className={btn} onClick={() => setNotes(o => !o)} aria-pressed={notes} aria-label="Presenter notes" data-testid="notes-toggle"><MessageSquareText className="w-5 h-5" /></button>}
        {actions}
        {onDownload && (
          <button type="button" className={btn} disabled={saving === 'busy'} data-testid="deck-download" aria-label="Download PowerPoint"
            onClick={() => { setSaving('busy'); onDownload().then(() => setSaving('idle'), () => setSaving('failed')); }}>
            {saving === 'busy' ? <Loader2 className="w-5 h-5 animate-spin" /> : <Download className="w-5 h-5" />}
            <span className="hidden md:inline">{saving === 'failed' ? 'Try again' : 'PowerPoint'}</span>
          </button>
        )}
        <button type="button" className={btn} onClick={toggleFull} aria-label={full ? 'Leave full screen' : 'Full screen'} data-testid="fullscreen-toggle">{full ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}</button>
        <button type="button" className={btn} onClick={onClose} aria-label="Close briefing" data-testid="briefing-close"><X className="w-5 h-5" /></button>
      </div>

      <div className="h-1 bg-white/10"><div className="h-full bg-sky-400 transition-[width] duration-300" style={{ width: `${slides.length ? ((index + 1) / slides.length) * 100 : 0}%` }} /></div>

      {overview ? (
        <div className="flex-1 overflow-auto p-4" data-testid="briefing-overview">
          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, 240px)', justifyContent: 'center' }}>
            {slides.map((s, i) => (
              <button key={s.id} type="button" onClick={() => go(i)} data-testid="overview-slide"
                className={`text-left rounded-lg overflow-hidden ring-2 ${i === index ? 'ring-sky-400' : 'ring-transparent hover:ring-white/40'}`}>
                <div style={{ width: 240, height: 135, overflow: 'hidden' }}>
                  <div style={{ transform: `scale(${240 / STAGE_W})`, transformOrigin: 'top left' }}><SlideView slide={s} index={i} total={slides.length} briefing={briefing} /></div>
                </div>
                <div className="px-2 py-1 text-xs bg-slate-800 truncate">{i + 1}. {s.title}</div>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex min-h-0">
          <div ref={viewRef} className={`relative flex-1 min-w-0 ${zoom > 1 ? 'overflow-auto' : 'overflow-hidden'}`} data-testid="briefing-stage"
            onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
            onTouchEnd={e => {
              const t = touch.current; touch.current = null;
              if (!t || zoom > 1) return;
              const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y;
              if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(index + (dx < 0 ? 1 : -1));
            }}>
            {slide && (
              <div style={{ width: Math.max(STAGE_W * scale, box.w), height: Math.max(STAGE_H * scale, box.h), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <div style={{ width: STAGE_W * scale, height: STAGE_H * scale, flex: '0 0 auto', boxShadow: '0 10px 40px rgba(0,0,0,0.45)' }}>
                  <div key={slide.id} className="briefing-slide-enter" style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}>
                    <SlideView slide={slide} index={index} total={slides.length} briefing={briefing} />
                  </div>
                </div>
              </div>
            )}
          </div>
          {notes && (
            <aside className="w-80 max-w-[40%] shrink-0 overflow-auto bg-slate-800 p-4 text-sm" data-testid="briefing-notes">
              <div className="font-semibold mb-2">Presenter notes</div>
              {slide?.notes.length ? <ul className="list-disc pl-5 space-y-1.5">{slide.notes.map((n, i) => <li key={i}>{n}</li>)}</ul> : <p className="text-white/60">No notes for this slide.</p>}
              {slides[index + 1] && <div className="mt-4 text-xs text-white/60">Next: {slides[index + 1].title}</div>}
            </aside>
          )}
        </div>
      )}

      <div className="flex items-center justify-center gap-3 px-2 py-2 bg-slate-950/80">
        <button type="button" className={btn} onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous slide" data-testid="slide-prev"><ChevronLeft className="w-6 h-6" /><span className="hidden sm:inline">Back</span></button>
        <span className="text-sm tabular-nums" data-testid="slide-counter">{slides.length ? index + 1 : 0} / {slides.length}</span>
        <button type="button" className={btn} onClick={() => go(index + 1)} disabled={index >= slides.length - 1} aria-label="Next slide" data-testid="slide-next"><span className="hidden sm:inline">Next</span><ChevronRight className="w-6 h-6" /></button>
      </div>
      <style>{`
        .briefing-slide-enter { animation: briefing-in 260ms ease-out; }
        @keyframes briefing-in { from { opacity: 0; transform-origin: top left; } to { opacity: 1; } }
        @media (prefers-reduced-motion: reduce) { .briefing-slide-enter { animation: none; } }
      `}</style>
    </div>
  );
}
