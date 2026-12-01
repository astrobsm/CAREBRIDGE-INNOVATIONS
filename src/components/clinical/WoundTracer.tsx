/**
 * Trace a wound margin on a calibrated photograph, and get its true area.
 *
 * The clinician draws the boundary; the app does the arithmetic. Nobody types a
 * length, a width or a percentage — this is digital planimetry, the same method
 * as tracing onto acetate, which has been the clinical reference standard for
 * irregular wound area for decades.
 *
 * A real wound surface is not one thing. A donor site at day seven is patches
 * of new epithelium, patches still raw, and patches under slough, scattered
 * across the harvest. So the outline is traced once, and then each patch is
 * traced and labelled — as many as there are, in any order, added one at a time
 * with a running total visible throughout.
 *
 * Two ways to draw, switchable at any moment: a continuous freehand line (each
 * lift of the finger closes the shape), or tapped points joined by straight
 * lines as they are placed, closed by tapping the first point again or with
 * "Close shape". Both give the same closed ring for planimetry.
 *
 * Optional stages, used by the wound assessment:
 *  - `calibration`: the scale is set on this same canvas by tapping the two
 *    ends of the reference marker and typing the line's length in cm. A
 *    detected green marker is offered as a shortcut, never imposed.
 *  - `guided`: the outline, then each tissue, one step at a time, each traced
 *    or marked absent, with its share of the wound shown as it is traced.
 *
 * Coordinates are kept in IMAGE pixel space, never display space. The canvas is
 * scaled by CSS to fit the screen, and a trace recorded in display pixels would
 * silently change area with the size of the window it was drawn in.
 *
 * The photograph is drawn from the decoded image (`source`) when the caller has
 * one. Re-loading a photo from an object URL can fail silently on Android —
 * the camera file may already be released — which left the canvas blank. A
 * photograph that genuinely cannot be shown says so instead.
 *
 * Phones: zoom in for precision, switch to Move to pan the zoomed photo, and
 * back to Draw to trace.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft, ArrowRight, Check, Circle, Hand, MousePointerClick, Pencil, Redo2, RotateCcw, Ruler,
  SkipForward, Trash2, Undo2, Wand2, ZoomIn, ZoomOut,
} from 'lucide-react';
import {
  computePlanimetry,
  measureTrace,
  simplify,
  tissueComposition,
  traceDimensionsCm,
  WOUND_TISSUES,
  type Point,
  type SurfaceKind,
  type Trace,
  type TraceRole,
  type TissueRemainder,
  type WoundTissue,
} from '../../services/planimetry';
import {
  guidedTissueSummary,
  isNearPoint,
  MIN_CALIBRATION_LINE_PX,
  parseLengthCm,
  pixelsPerCmFromPoints,
  polygonFromClicks,
  SCALE_QUICK_PICKS,
} from '../../services/guidedTrace';

/** The scale set on the canvas, as reported to the caller. */
export interface TracerCalibration {
  pixelsPerCm: number;
  /** 'two_point' for a tapped line; the detector's own method for a detected marker. */
  method: string;
  /** Shown beside the scale, e.g. "two-point line, 2 cm". */
  label: string;
  /** For a tapped line: its ends in image pixels, and its stated length. */
  line?: { a: Point; b: Point; cm: number };
}

export interface WoundTracerProps {
  /** The calibrated photograph, as a data URL or object URL. */
  imageSrc?: string | null;
  /**
   * The decoded photograph. Preferred over `imageSrc`: drawing from it cannot
   * fail the way re-loading an object URL can.
   */
  source?: ImageBitmap | HTMLCanvasElement | null;
  /** Scale from calibration. Without it, areas cannot be given in cm². */
  pixelsPerCm: number | null;
  /**
   * Which patch types to offer. Defaults suit a plain wound; a donor site
   * wants raw/slough/epithelialised, a graft wants necrotic/slough.
   * Pass an empty array for outline-only tracing.
   */
  surfaceKinds?: SurfaceKind[];
  /** Existing traces, so an assessment can be reopened and added to. */
  initialTraces?: Trace[];
  /**
   * What the outline represents, when it is not a wound.
   *
   * The scar module traces a scar boundary, a patch of reference skin and an
   * original wound margin through this same component; labelling them all
   * 'Wound outline' would be wrong on screen and wrong in the stored trace.
   */
  outlineLabel?: string;
  /** Instruction shown while the outline is being drawn. */
  outlineInstruction?: string;
  /**
   * An automatically detected outline, in image pixels, offered as a starting
   * point. It is never applied unasked: the clinician chooses to use it.
   */
  suggestedOutline?: Point[] | null;
  /**
   * Ask what the untraced part of the outline counts as, and show the tissue
   * percentages that follow. For wound beds, where the remainder is usually
   * more of the predominant tissue; donor sites infer healed skin instead.
   */
  assignRemainder?: boolean;
  initialRemainder?: TissueRemainder;
  /**
   * Set the scale on this canvas by tapping the two ends of a reference of
   * known length. Starts there when there is no scale yet; "Recalibrate"
   * returns there at any time.
   */
  calibration?: {
    /** A marker the detector found, offered as a one-tap shortcut. */
    detected?: { pixelsPerCm: number; method: string; label: string } | null;
    onCalibrated: (result: TracerCalibration) => void;
  };
  /** Trace the outline, then each surface kind, one step at a time. */
  guided?: boolean;
  /** Called whenever the traces or the remainder change, for live figures. */
  onProgress?: (state: { traces: Trace[]; remainder: TissueRemainder }) => void;
  onCancel: () => void;
  onComplete: (result: {
    traces: Trace[];
    annotatedDataUrl: string;
    remainder?: TissueRemainder;
    /** Guided tracing reached the end: every tissue was traced or marked absent. */
    tissuesReviewed?: boolean;
  }) => void;
}

const MAX_ZOOM = 6;
/** Grab / close radius, in DISPLAYED pixels — a fingertip, not an image pixel. */
const TOUCH_RADIUS_DISPLAY_PX = 18;
const DRAW_METHOD_KEY = 'woundTracer.drawMethod';

type DrawMethod = 'freehand' | 'points';

const STYLE: Record<TraceRole, { stroke: string; fill: string; label: string }> = {
  // Cyan for the outline, matching the automatic contour overlay elsewhere in
  // the app, and safely distinct from the green calibration marker.
  total: { stroke: '#00E5FF', fill: 'rgba(0,229,255,0.10)', label: 'Wound outline' },
  raw: { stroke: '#FF5252', fill: 'rgba(255,82,82,0.24)', label: 'Raw' },
  slough: { stroke: '#FFD740', fill: 'rgba(255,215,64,0.24)', label: 'Slough' },
  epithelialised: { stroke: '#69F0AE', fill: 'rgba(105,240,174,0.22)', label: 'Epithelialised' },
  granulation: { stroke: '#FF80AB', fill: 'rgba(255,128,171,0.22)', label: 'Granulation' },
  necrotic: { stroke: '#B388FF', fill: 'rgba(179,136,255,0.24)', label: 'Necrotic' },
};

const CAL_COLOUR = '#0E9F6E';

const DEFAULT_KINDS: SurfaceKind[] = ['raw', 'slough', 'epithelialised'];

function readDrawMethod(): DrawMethod {
  try { return localStorage.getItem(DRAW_METHOD_KEY) === 'points' ? 'points' : 'freehand'; } catch { return 'freehand'; }
}

const isWoundTissue = (k: TraceRole | null): k is WoundTissue =>
  k !== null && (WOUND_TISSUES as readonly string[]).includes(k);

export default function WoundTracer({
  imageSrc,
  source,
  pixelsPerCm,
  surfaceKinds = DEFAULT_KINDS,
  initialTraces,
  outlineLabel,
  outlineInstruction,
  suggestedOutline,
  assignRemainder = false,
  initialRemainder = 'granulation',
  calibration,
  guided = false,
  onProgress,
  onCancel,
  onComplete,
}: WoundTracerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<CanvasImageSource | null>(null);
  const drawingRef = useRef(false);
  // The freehand stroke in progress, kept synchronously: a lift that arrives
  // before React has rendered the last moves must still see every point.
  const strokeRef = useRef<Point[]>([]);
  const [zoom, setZoom] = useState(1);
  const [mode, setMode] = useState<'draw' | 'move'>('draw');
  const [drawMethod, setDrawMethodState] = useState<DrawMethod>(readDrawMethod);
  const [remainder, setRemainder] = useState<TissueRemainder>(initialRemainder);
  const [loadError, setLoadError] = useState(false);

  const [traces, setTraces] = useState<Trace[]>(initialTraces ?? []);
  const [current, setCurrent] = useState<Point[]>([]);
  const [hover, setHover] = useState<Point | null>(null);
  const [role, setRole] = useState<TraceRole>(
    initialTraces?.some(t => t.role === 'total') ? (surfaceKinds[0] ?? 'total') : 'total',
  );
  const [redoStack, setRedoStack] = useState<Trace[]>([]);
  const [imageReady, setImageReady] = useState(false);

  // Calibration: two tapped ends of the reference, then its length.
  const [stage, setStage] = useState<'calibrate' | 'trace'>(
    calibration && !pixelsPerCm ? 'calibrate' : 'trace',
  );
  const [calA, setCalA] = useState<Point | null>(null);
  const [calB, setCalB] = useState<Point | null>(null);
  const [dragEnd, setDragEnd] = useState<'a' | 'b' | null>(null);
  const [lengthPromptOpen, setLengthPromptOpen] = useState(false);
  const [lengthInput, setLengthInput] = useState('');
  const [calLine, setCalLine] = useState<{ a: Point; b: Point; cm: number } | null>(null);

  // Guided steps: the outline, each surface kind, then a review.
  const steps = useMemo<TraceRole[]>(() => ['total', ...surfaceKinds], [surfaceKinds]);
  const reviewIndex = steps.length;
  const [stepIndex, setStepIndex] = useState(() =>
    guided && initialTraces?.some(t => t.role === 'total') ? 1 : 0);
  const [skipped, setSkipped] = useState<Set<TraceRole>>(() => new Set());
  const [reachedReview, setReachedReview] = useState(false);

  const activeRole: TraceRole | null = guided ? (steps[stepIndex] ?? null) : role;
  const hasTotal = traces.some(t => t.role === 'total');

  const setDrawMethod = (m: DrawMethod) => {
    setDrawMethodState(m);
    setCurrent([]);
    setHover(null);
    try { localStorage.setItem(DRAW_METHOD_KEY, m); } catch { /* private mode */ }
  };

  useEffect(() => {
    // The decoded photograph, when given, is drawn directly.
    if (source) { imgRef.current = source; setLoadError(false); setImageReady(true); return; }
    if (!imageSrc) { imgRef.current = null; setImageReady(false); setLoadError(true); return; }
    let cancelled = false;
    const img = new Image();
    img.onload = () => { if (cancelled) return; imgRef.current = img; setLoadError(false); setImageReady(true); };
    img.onerror = () => { if (cancelled) return; setImageReady(false); setLoadError(true); };
    img.src = imageSrc;
    return () => { cancelled = true; };
  }, [source, imageSrc]);

  // Live figures for the caller. The callback is read through a ref so a new
  // function identity on each parent render does not re-fire it.
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  // The scale is a dependency too: recalibrating changes every figure.
  useEffect(() => { onProgressRef.current?.({ traces, remainder }); }, [traces, remainder, pixelsPerCm]);

  /**
   * Pointer event to image pixel coordinates.
   *
   * The canvas backing store is the image's natural size while CSS scales it to
   * fit; without this conversion every trace would be recorded at whatever size
   * the element happened to be rendered at.
   */
  const toImagePoint = useCallback((e: React.PointerEvent<HTMLCanvasElement>): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }, []);

  /** A fingertip's reach, in image pixels, at the current zoom. */
  const touchRadius = useCallback((): number => {
    const canvas = canvasRef.current;
    if (!canvas) return TOUCH_RADIUS_DISPLAY_PX;
    const rect = canvas.getBoundingClientRect();
    return rect.width ? TOUCH_RADIUS_DISPLAY_PX * (canvas.width / rect.width) : TOUCH_RADIUS_DISPLAY_PX;
  }, []);

  /**
   * Paint the photograph and everything on it. `transient` adds what is only
   * an aid while working — the shape in progress, the rubber band to the
   * cursor — and is left out of the exported image.
   */
  const redraw = useCallback((transient = true) => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dims = img as { naturalWidth?: number; naturalHeight?: number; width: number; height: number };
    canvas.width = dims.naturalWidth || dims.width;
    canvas.height = dims.naturalHeight || dims.height;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    // Line weight scales with the image so a trace reads the same on a 1280px
    // frame and a 4000px one.
    const weight = Math.max(2, canvas.width / 400);

    const drawRing = (points: Point[], style: typeof STYLE[TraceRole], closed: boolean) => {
      if (points.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      if (closed) {
        ctx.closePath();
        ctx.fillStyle = style.fill;
        ctx.fill();
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      // Dark casing under the colour so the line reads on pale skin and on dark
      // eschar alike.
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = weight * 2;
      ctx.stroke();
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = weight;
      ctx.stroke();
    };

    const dot = (p: Point, r: number, fill: string) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(1.5, weight * 0.6);
      ctx.stroke();
    };

    const drawCalibration = (a: Point, b: Point, cm: number | null) => {
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = weight * 2.2;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = CAL_COLOUR;
      ctx.lineWidth = weight * 1.1;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      dot(a, weight * 2.2, CAL_COLOUR);
      dot(b, weight * 2.2, CAL_COLOUR);
      if (cm) {
        const fontPx = Math.max(12, Math.round(canvas.width / 60));
        ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
        const text = `${cm} cm`;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - fontPx * 0.8;
        const w = ctx.measureText(text).width;
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(mx - w / 2 - 4, my - fontPx + 2, w + 8, fontPx + 6);
        ctx.fillStyle = '#fff';
        ctx.fillText(text, mx - w / 2, my);
      }
    };

    // Outline first so patch fills sit above it.
    for (const t of traces.filter(t => t.role === 'total')) drawRing(t.points, STYLE.total, true);
    for (const t of traces.filter(t => t.role !== 'total')) drawRing(t.points, STYLE[t.role], true);

    // The scale line stays on the frame: it is part of the evidence.
    if (stage === 'calibrate') {
      if (calA && calB) drawCalibration(calA, calB, parseLengthCm(lengthInput));
      else if (calA) dot(calA, weight * 2.2, CAL_COLOUR);
    } else if (calLine) {
      drawCalibration(calLine.a, calLine.b, calLine.cm);
    }

    if (transient && current.length && activeRole) {
      const style = STYLE[activeRole];
      if (drawMethod === 'points') {
        drawRing(hover ? [...current, hover] : current, style, false);
        current.forEach((p, i) => dot(p, i === 0 ? weight * 2 : weight * 1.4, i === 0 ? '#fff' : style.stroke));
        if (current.length >= 3) {
          // The first point is where the shape closes: ring it.
          ctx.beginPath();
          ctx.arc(current[0].x, current[0].y, weight * 4, 0, Math.PI * 2);
          ctx.strokeStyle = style.stroke;
          ctx.lineWidth = Math.max(1.5, weight * 0.6);
          ctx.stroke();
        }
      } else {
        drawRing(current, style, false);
      }
    }
  }, [traces, current, hover, activeRole, drawMethod, stage, calA, calB, lengthInput, calLine]);

  useEffect(() => { if (imageReady) redraw(); }, [imageReady, redraw]);

  /** Store a closed ring under the active role. */
  const commitRing = useCallback((points: Point[]) => {
    const r = activeRole;
    if (!r) return;
    const trace: Trace = {
      id: crypto.randomUUID(), role: r, points,
      label: r === 'total' ? (outlineLabel ?? STYLE.total.label) : STYLE[r].label,
    };
    setTraces(prev => (
      // In guided mode a new outline replaces the old one: there is only ever
      // one denominator.
      guided && r === 'total' ? [...prev.filter(t => t.role !== 'total'), trace] : [...prev, trace]
    ));
    setRedoStack([]);
    if (r !== 'total') setSkipped(prev => { const n = new Set(prev); n.delete(r); return n; });

    // After the outline, patches are the likely next action. The chosen patch
    // type then STAYS selected, so several patches of the same surface can be
    // added one after another without reselecting each time.
    if (!guided) setRole(prev => (prev === 'total' ? (surfaceKinds[0] ?? 'total') : prev));
  }, [activeRole, guided, outlineLabel, surfaceKinds]);

  /** Close the tapped-points shape. */
  const closeShape = useCallback(() => {
    const ring = polygonFromClicks(current);
    setCurrent([]);
    setHover(null);
    if (ring) commitRing(ring);
  }, [current, commitRing]);

  const canDrawNow = (): boolean => {
    if (stage !== 'trace' || !activeRole) return false;
    // Patches need an outline to be a share of.
    if (activeRole !== 'total' && !hasTotal) return false;
    return true;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // In Move mode the finger pans the zoomed photograph instead of drawing.
    if (mode !== 'draw') return;
    const p = toImagePoint(e);
    if (!p) return;

    if (stage === 'calibrate') {
      const r = touchRadius();
      if (calA && isNearPoint(p, calA, r)) { e.currentTarget.setPointerCapture(e.pointerId); setDragEnd('a'); return; }
      if (calB && isNearPoint(p, calB, r)) { e.currentTarget.setPointerCapture(e.pointerId); setDragEnd('b'); return; }
      if (!calA) { setCalA(p); return; }
      if (!calB) { setCalB(p); setLengthPromptOpen(true); return; }
      return;
    }

    if (!canDrawNow()) return;

    if (drawMethod === 'points') {
      if (current.length >= 3 && isNearPoint(p, current[0], touchRadius())) { closeShape(); return; }
      setCurrent(prev => [...prev, p]);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    strokeRef.current = [p];
    setCurrent([p]);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (stage === 'calibrate') {
      if (!dragEnd) return;
      const p = toImagePoint(e);
      if (!p) return;
      if (dragEnd === 'a') setCalA(p); else setCalB(p);
      return;
    }
    if (drawMethod === 'points') {
      // The rubber band from the last point follows a mouse; a finger has no hover.
      if (e.pointerType !== 'mouse' || !current.length || mode !== 'draw') return;
      const p = toImagePoint(e);
      if (p) setHover(p);
      return;
    }
    if (!drawingRef.current) return;
    const p = toImagePoint(e);
    if (!p) return;
    const last = strokeRef.current[strokeRef.current.length - 1];
    // Drop sub-pixel moves: a finger produces many events in the same place
    // and they add nothing but storage.
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 1) return;
    strokeRef.current = [...strokeRef.current, p];
    setCurrent(strokeRef.current);
  };

  const finishStroke = useCallback(() => {
    if (dragEnd) { setDragEnd(null); return; }
    if (!drawingRef.current) return;
    drawingRef.current = false;

    // A closed ring needs three distinct points; a tap or a stray drag is
    // discarded rather than stored as a zero-area trace.
    const points = strokeRef.current;
    strokeRef.current = [];
    setCurrent([]);
    if (points.length < 3) return;
    const simplified = simplify(points);
    if (simplified.length < 3) return;
    commitRing(simplified);
  }, [dragEnd, commitRing]);

  const onPointerLeave = () => {
    setHover(null);
    if (drawMethod === 'freehand') finishStroke();
  };

  // ── Calibration ────────────────────────────────────────────────────────────

  const lineLengthPx = calA && calB ? Math.hypot(calB.x - calA.x, calB.y - calA.y) : 0;
  const typedCm = parseLengthCm(lengthInput);
  const previewScale = calA && calB && typedCm ? pixelsPerCmFromPoints(calA, calB, typedCm) : null;

  const acceptCalibration = () => {
    if (!calA || !calB || !typedCm || !calibration) return;
    const px = pixelsPerCmFromPoints(calA, calB, typedCm);
    if (!px) return;
    const line = { a: calA, b: calB, cm: typedCm };
    setCalLine(line);
    setLengthPromptOpen(false);
    setStage('trace');
    setCalA(null);
    setCalB(null);
    calibration.onCalibrated({ pixelsPerCm: px, method: 'two_point', label: `two-point line, ${typedCm} cm`, line });
  };

  const applyDetected = () => {
    const d = calibration?.detected;
    if (!d || !calibration) return;
    setCalLine(null);
    setCalA(null);
    setCalB(null);
    setLengthPromptOpen(false);
    setStage('trace');
    calibration.onCalibrated({ pixelsPerCm: d.pixelsPerCm, method: d.method, label: d.label });
  };

  const startRecalibration = () => {
    setCurrent([]);
    setHover(null);
    drawingRef.current = false;
    setCalA(null);
    setCalB(null);
    setLengthInput(calLine ? String(calLine.cm) : '');
    setStage('calibrate');
    setMode('draw');
  };

  // ── Figures ───────────────────────────────────────────────────────────────

  const result = useMemo(
    () => computePlanimetry(traces, pixelsPerCm),
    [traces, pixelsPerCm],
  );

  const totalGeometry = useMemo(() => {
    const total = traces.find(t => t.role === 'total');
    return total ? measureTrace(total.points, pixelsPerCm) : null;
  }, [traces, pixelsPerCm]);

  // Length and width by caliper over the outline: the longest axis and the
  // widest span across it, independent of how the photo happens to be rotated.
  const dimensions = useMemo(() => {
    const total = traces.find(t => t.role === 'total');
    return total ? traceDimensionsCm(total.points, pixelsPerCm) : null;
  }, [traces, pixelsPerCm]);

  const composition = useMemo(
    () => (assignRemainder && !guided ? tissueComposition(traces, pixelsPerCm, remainder) : null),
    [assignRemainder, guided, traces, pixelsPerCm, remainder],
  );

  const summary = useMemo(
    () => (guided ? guidedTissueSummary(traces, pixelsPerCm, assignRemainder ? remainder : 'unassigned') : null),
    [guided, traces, pixelsPerCm, assignRemainder, remainder],
  );

  const applySuggestedOutline = () => {
    if (!suggestedOutline || suggestedOutline.length < 3) return;
    setTraces(prev => [
      ...prev.filter(t => t.role !== 'total'),
      {
        id: crypto.randomUUID(), role: 'total', points: suggestedOutline,
        label: outlineLabel ?? STYLE.total.label,
      },
    ]);
    setRedoStack([]);
    if (!guided) setRole(surfaceKinds[0] ?? 'total');
  };

  // ── Undo / redo ───────────────────────────────────────────────────────────

  const undoPoint = () => setCurrent(prev => prev.slice(0, -1));

  /** In guided mode, undo takes back the last trace of THIS step only. */
  const undoableIndex = (list: Trace[]): number => {
    if (!guided) return list.length - 1;
    for (let i = list.length - 1; i >= 0; i--) if (list[i].role === activeRole) return i;
    return -1;
  };
  const canUndo = (drawMethod === 'points' && current.length > 0) || undoableIndex(traces) >= 0;

  const undo = () => {
    if (drawMethod === 'points' && current.length) { undoPoint(); return; }
    const i = undoableIndex(traces);
    if (i < 0) return;
    const removed = traces[i];
    setTraces(traces.filter((_, j) => j !== i));
    setRedoStack(r => [...r, removed]);
  };

  const redoable = guided ? redoStack.filter(t => t.role === activeRole) : redoStack;
  const redo = () => {
    const t = redoable[redoable.length - 1];
    if (!t) return;
    setRedoStack(prev => { const i = prev.lastIndexOf(t); return prev.filter((_, j) => j !== i); });
    setTraces(prev => (t.role === 'total' && guided ? [...prev.filter(x => x.role !== 'total'), t] : [...prev, t]));
  };

  /** Throw away this step's traces and draw it again. */
  const retraceStep = () => {
    if (!activeRole) return;
    setCurrent([]);
    setRedoStack(prev => [...prev, ...traces.filter(t => t.role === activeRole)]);
    setTraces(prev => prev.filter(t => t.role !== activeRole));
  };

  // ── Steps ─────────────────────────────────────────────────────────────────

  const goToStep = (i: number) => {
    setCurrent([]);
    setHover(null);
    const next = Math.max(0, Math.min(reviewIndex, i));
    setStepIndex(next);
    if (next === reviewIndex) setReachedReview(true);
  };

  const skipStep = () => {
    if (!activeRole || activeRole === 'total') return;
    setSkipped(prev => new Set(prev).add(activeRole));
    goToStep(stepIndex + 1);
  };

  const complete = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // The saved frame carries the traces and the scale line, not the
    // working aids.
    redraw(false);
    const annotatedDataUrl = canvas.toDataURL('image/jpeg', 0.8);
    redraw(true);
    onComplete({
      traces,
      annotatedDataUrl,
      ...(assignRemainder ? { remainder } : {}),
      ...(guided ? { tissuesReviewed: reachedReview || stepIndex === reviewIndex } : {}),
    });
  };

  const fmtArea = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)} cm²`);
  const tracedKinds = surfaceKinds.filter(k => result.surfaces[k].patches > 0);

  const stepStatus = (r: TraceRole): string => {
    if (r === 'total') return hasTotal ? '✓' : '';
    const n = traces.filter(t => t.role === r).length;
    if (n && summary && isWoundTissue(r)) return `${summary.tissues[r].percent}%`;
    if (n) return `×${n}`;
    return skipped.has(r) ? 'none' : '';
  };

  const instruction = (): string => {
    const how = drawMethod === 'points'
      ? 'Tap point by point along the edge; tap the first point (or Close shape) to finish.'
      : 'Draw along the edge in one continuous line; lift to close the shape.';
    if (!guided) {
      if (!hasTotal) return outlineInstruction ?? `Draw around the edge of the whole wound. ${how}`;
      return surfaceKinds.length
        ? `Now draw around each patch of ${STYLE[role as SurfaceKind]?.label.toLowerCase() ?? 'tissue'} — one at a time, as many as there are. A patch drawn inside another is treated as an island within it. ${how}`
        : 'Outline traced. Adjust it, or save.';
    }
    if (stepIndex === reviewIndex) return 'Check the figures, then use them. Any step can be reopened above.';
    if (activeRole === 'total') {
      return hasTotal
        ? 'Outline traced. Retrace it if it does not follow the edge, or go on to the tissues.'
        : (outlineInstruction ?? `Trace the whole wound margin. ${how}`);
    }
    const label = STYLE[activeRole as SurfaceKind].label.toLowerCase();
    return `Trace each area of ${label} — one or more patches. ${how} If there is none, choose "None — skip".`;
  };

  // ── Render ────────────────────────────────────────────────────────────────

  const toolBtn = 'p-2 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 disabled:opacity-40';
  const inCalibration = stage === 'calibrate';
  const activeHasTraces = !!activeRole && traces.some(t => t.role === activeRole);

  // The length prompt is portalled to the page body: the tracer sits inside a
  // modal whose transform would otherwise trap a fixed-position dialog.
  const lengthPrompt = lengthPromptOpen && calA && calB && typeof document !== 'undefined'
    ? createPortal(
      <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/40 p-3">
        <div role="dialog" aria-modal="true" aria-label="Length of this line in cm"
          className="w-full sm:max-w-sm rounded-2xl bg-white shadow-xl p-4 space-y-3">
          <div>
            <h3 className="font-semibold text-gray-900">Length of this line in cm</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              The line between the two ends measures {Math.round(lineLengthPx)} px on the photo.
            </p>
          </div>
          <form onSubmit={e => { e.preventDefault(); acceptCalibration(); }} className="space-y-3">
            <input
              autoFocus
              type="text"
              inputMode="decimal"
              aria-label="Length in cm"
              placeholder="e.g. 5"
              value={lengthInput}
              onChange={e => setLengthInput(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-lg tabular-nums"
            />
            <div className="flex flex-wrap gap-1.5">
              {SCALE_QUICK_PICKS.map(q => (
                <button key={q.id} type="button" onClick={() => setLengthInput(String(q.cm))}
                  className={`px-2 py-1 rounded-full border text-xs ${typedCm === q.cm ? 'bg-teal-600 border-teal-600 text-white' : 'border-gray-300 text-gray-700'}`}>
                  {q.label}
                </button>
              ))}
            </div>
            {previewScale ? (
              <p className="text-sm text-green-800">Scale: <span className="font-semibold">{previewScale.toFixed(1)} px per cm</span></p>
            ) : lengthInput ? (
              <p className="text-sm text-amber-700">Enter a length in centimetres, greater than 0.</p>
            ) : null}
            {lineLengthPx < MIN_CALIBRATION_LINE_PX && (
              <p className="text-xs text-amber-700">
                This line is very short, so a small slip at either end becomes a large error. Zoom in,
                or use a longer reference if there is one.
              </p>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => setLengthPromptOpen(false)}
                className="flex-1 py-2 rounded-lg border text-sm">
                Adjust the line
              </button>
              <button type="submit" disabled={!previewScale}
                className="flex-1 py-2 rounded-lg bg-teal-600 text-white text-sm font-medium disabled:opacity-50">
                Set scale
              </button>
            </div>
          </form>
        </div>
      </div>,
      document.body,
    )
    : null;

  const scaleSource = calLine
    ? ` (two-point line, ${calLine.cm} cm)`
    : calibration?.detected && pixelsPerCm && Math.abs(calibration.detected.pixelsPerCm - pixelsPerCm) < 0.05
      ? ` (${calibration.detected.label})`
      : '';

  return (
    <div className="space-y-3">
      {/* Scale: set here when the caller asks, and resettable at any time. */}
      {calibration && (
        inCalibration ? (
          <div className="rounded-xl border border-teal-300 bg-teal-50 p-3 space-y-2">
            <div className="flex items-start gap-2">
              <Ruler className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
              <div className="text-sm text-teal-900">
                <p className="font-semibold">Set the scale</p>
                <p className="text-xs mt-0.5">
                  {!calA ? 'Tap one end of the reference marker (green bar, ruler or card).'
                    : !calB ? 'Now tap the other end of the marker.'
                      : 'Line drawn. Drag either end to adjust (zoom in for precision), then enter its length.'}
                </p>
                <p className="text-[11px] text-teal-800/80 mt-1">
                  The marker must lie on the same surface as the wound, photographed square to it.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {calA && calB && (
                <button type="button" onClick={() => setLengthPromptOpen(true)}
                  className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium">
                  Enter length (cm)
                </button>
              )}
              {calA && (
                <button type="button" onClick={() => { setCalA(null); setCalB(null); }}
                  className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs flex items-center gap-1">
                  <RotateCcw className="w-3.5 h-3.5" /> Start again
                </button>
              )}
              {calibration.detected && (
                <button type="button" onClick={applyDetected}
                  className="px-3 py-1.5 rounded-lg border border-teal-600 bg-white text-teal-700 text-xs font-medium">
                  Use detected marker ({calibration.detected.pixelsPerCm.toFixed(1)} px/cm)
                </button>
              )}
              {pixelsPerCm ? (
                <button type="button" onClick={() => { setStage('trace'); setCalA(null); setCalB(null); }}
                  className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs">
                  Keep current scale
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm">
              <span className="font-semibold">Scale</span>{' '}
              {pixelsPerCm
                ? <span className="text-green-700" data-testid="tracer-scale">{pixelsPerCm.toFixed(1)} px/cm{scaleSource}</span>
                : <span className="text-amber-700">not set</span>}
            </div>
            <button type="button" onClick={startRecalibration}
              className="shrink-0 px-3 py-1.5 rounded-lg border border-teal-600 text-teal-700 text-xs font-medium flex items-center gap-1">
              <Ruler className="w-3.5 h-3.5" /> {pixelsPerCm ? 'Recalibrate' : 'Set scale'}
            </button>
          </div>
        )
      )}

      {/* Steps (guided) or palette (free). */}
      {!inCalibration && guided && (
        <div className="space-y-2">
          <ol className="flex flex-wrap gap-1.5" aria-label="Tracing steps">
            {steps.map((r, i) => {
              const status = stepStatus(r);
              const reachable = i === 0 || hasTotal;
              return (
                <li key={r}>
                  <button type="button" onClick={() => reachable && goToStep(i)} disabled={!reachable}
                    aria-current={i === stepIndex ? 'step' : undefined}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border flex items-center gap-1.5 disabled:opacity-40 ${
                      i === stepIndex ? 'border-transparent text-gray-900' : 'bg-white text-gray-700 border-gray-300'}`}
                    style={i === stepIndex ? { backgroundColor: STYLE[r].stroke } : undefined}>
                    <Circle className="w-2.5 h-2.5" fill={STYLE[r].stroke} strokeWidth={0} />
                    {i + 1}. {r === 'total' ? (outlineLabel ?? 'Whole wound') : STYLE[r].label}
                    {status && <span className="tabular-nums text-[11px] opacity-80">{status}</span>}
                  </button>
                </li>
              );
            })}
            <li>
              <button type="button" onClick={() => hasTotal && goToStep(reviewIndex)} disabled={!hasTotal}
                aria-current={stepIndex === reviewIndex ? 'step' : undefined}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border disabled:opacity-40 ${
                  stepIndex === reviewIndex ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-gray-700 border-gray-300'}`}>
                {reviewIndex + 1}. Review
              </button>
            </li>
          </ol>
          <div className="text-sm font-semibold text-gray-900">
            {stepIndex === reviewIndex
              ? `Step ${reviewIndex + 1} of ${reviewIndex + 1}: Review`
              : `Step ${stepIndex + 1} of ${reviewIndex + 1}: ${activeRole === 'total' ? `Trace the ${(outlineLabel ?? 'whole wound margin').toLowerCase()}` : STYLE[activeRole as SurfaceKind].label}`}
            {isWoundTissue(activeRole) && summary && (
              <span className="ml-2 font-normal text-gray-600 tabular-nums">
                {fmtArea(summary.tissues[activeRole].areaCm2)} · {summary.tissues[activeRole].percent}% of wound
              </span>
            )}
          </div>
        </div>
      )}

      {!inCalibration && !guided && (
        <div className="flex flex-wrap items-center gap-2">
          <PaletteButton
            active={role === 'total'} disabled={hasTotal}
            style={STYLE.total} onClick={() => setRole('total')}
            count={hasTotal ? 1 : 0}
          />
          {surfaceKinds.map(k => (
            <PaletteButton
              key={k}
              active={role === k}
              disabled={!hasTotal}
              style={STYLE[k]}
              onClick={() => setRole(k)}
              count={result.surfaces[k].patches}
            />
          ))}
        </div>
      )}

      {!inCalibration && <p className="text-xs text-gray-500">{instruction()}</p>}

      {/* Draw / move, drawing method, zoom, and undo. Zooming in switches to
          Move so the clinician can pan to the edge they want before drawing. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex rounded-lg border border-gray-300 overflow-hidden">
          <button type="button" onClick={() => setMode('draw')}
            className={`px-2.5 py-1.5 text-xs flex items-center gap-1 ${mode === 'draw' ? 'bg-teal-600 text-white' : 'text-gray-700'}`}>
            <Pencil className="w-3.5 h-3.5" /> {inCalibration ? 'Mark' : 'Draw'}
          </button>
          <button type="button" onClick={() => setMode('move')}
            className={`px-2.5 py-1.5 text-xs flex items-center gap-1 ${mode === 'move' ? 'bg-teal-600 text-white' : 'text-gray-700'}`}>
            <Hand className="w-3.5 h-3.5" /> Move
          </button>
        </span>
        <button type="button" onClick={() => setZoom(z => Math.max(1, z / 1.5))} disabled={zoom <= 1}
          className="p-1.5 rounded border border-gray-300 disabled:opacity-40" aria-label="Zoom out">
          <ZoomOut className="w-4 h-4" />
        </button>
        <span className="text-xs w-9 text-center tabular-nums">{zoom.toFixed(1)}×</span>
        <button type="button" onClick={() => { setZoom(z => Math.min(MAX_ZOOM, z * 1.5)); setMode('move'); }}
          disabled={zoom >= MAX_ZOOM}
          className="p-1.5 rounded border border-gray-300 disabled:opacity-40" aria-label="Zoom in">
          <ZoomIn className="w-4 h-4" />
        </button>

        {!inCalibration && (
          <span className="inline-flex rounded-lg border border-gray-300 overflow-hidden" role="group" aria-label="Drawing method">
            <button type="button" onClick={() => setDrawMethod('freehand')} aria-pressed={drawMethod === 'freehand'}
              className={`px-2.5 py-1.5 text-xs flex items-center gap-1 ${drawMethod === 'freehand' ? 'bg-gray-800 text-white' : 'text-gray-700'}`}>
              <Pencil className="w-3.5 h-3.5" /> Freehand
            </button>
            <button type="button" onClick={() => setDrawMethod('points')} aria-pressed={drawMethod === 'points'}
              className={`px-2.5 py-1.5 text-xs flex items-center gap-1 ${drawMethod === 'points' ? 'bg-gray-800 text-white' : 'text-gray-700'}`}>
              <MousePointerClick className="w-3.5 h-3.5" /> Click points
            </button>
          </span>
        )}

        {!inCalibration && suggestedOutline && suggestedOutline.length > 2 && (!guided || activeRole === 'total') && (
          <button type="button" onClick={applySuggestedOutline}
            className="px-2 py-1.5 rounded border border-gray-300 text-xs flex items-center gap-1 text-gray-700">
            <Wand2 className="w-3.5 h-3.5" /> Use detected outline
          </button>
        )}

        {!inCalibration && (
          <div className="ml-auto flex gap-1">
            <button onClick={undo} disabled={!canUndo} className={toolBtn}
              title={drawMethod === 'points' && current.length ? 'Undo last point' : guided ? 'Undo last trace in this step' : 'Undo last trace'}
              aria-label="Undo">
              <Undo2 className="w-4 h-4" />
            </button>
            <button onClick={redo} disabled={!redoable.length} className={toolBtn} title="Redo" aria-label="Redo">
              <Redo2 className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                setTraces([]); setRedoStack([]); setCurrent([]); setRole('total');
                setSkipped(new Set()); setStepIndex(0); setReachedReview(false);
              }}
              disabled={!traces.length}
              className={toolBtn}
              title="Clear all traces" aria-label="Clear all traces">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Tapped points: the shape in progress, closable from here as well as
          by tapping its first point. */}
      {!inCalibration && drawMethod === 'points' && current.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-gray-600 tabular-nums">{current.length} point{current.length === 1 ? '' : 's'}</span>
          <button type="button" onClick={undoPoint}
            className="px-2.5 py-1.5 rounded-lg border border-gray-300 flex items-center gap-1">
            <Undo2 className="w-3.5 h-3.5" /> Undo last point
          </button>
          <button type="button" onClick={closeShape} disabled={!polygonFromClicks(current)}
            className="px-2.5 py-1.5 rounded-lg bg-teal-600 text-white font-medium disabled:opacity-50 flex items-center gap-1">
            <Check className="w-3.5 h-3.5" /> Close shape
          </button>
          <button type="button" onClick={() => { setCurrent([]); setHover(null); }}
            className="px-2.5 py-1.5 rounded-lg border border-gray-300">
            Discard
          </button>
        </div>
      )}

      {loadError && (
        <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          The photograph could not be displayed. Close this and take or upload the photo again.
        </p>
      )}

      <div
        className={`rounded-xl border bg-gray-900 ${zoom > 1 ? 'overflow-auto max-h-[60vh]' : 'overflow-hidden'}`}
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        <canvas
          ref={canvasRef}
          data-testid="wound-tracer-canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onPointerLeave={onPointerLeave}
          // touch-none stops the browser scrolling the page while a finger is
          // drawing, which otherwise makes tracing on a phone impossible. In
          // Move mode scrolling is exactly what is wanted.
          className={`block max-w-none ${mode === 'draw' ? 'touch-none cursor-crosshair' : 'touch-auto cursor-grab'}`}
          style={{ width: `${zoom * 100}%` }}
        />
      </div>

      {/* Guided: back / skip / next under the photo, where the thumb is. */}
      {!inCalibration && guided && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => goToStep(stepIndex - 1)} disabled={stepIndex === 0}
            className="px-3 py-2 rounded-lg border text-sm flex items-center gap-1 disabled:opacity-40">
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          {activeHasTraces && (
            <button type="button" onClick={retraceStep}
              className="px-3 py-2 rounded-lg border text-sm flex items-center gap-1">
              <RotateCcw className="w-4 h-4" /> Retrace this step
            </button>
          )}
          <div className="ml-auto flex gap-2">
            {activeRole && activeRole !== 'total' && !activeHasTraces && (
              <button type="button" onClick={skipStep}
                className="px-3 py-2 rounded-lg border text-sm flex items-center gap-1">
                <SkipForward className="w-4 h-4" /> None — skip
              </button>
            )}
            {stepIndex < reviewIndex && (
              <button type="button" onClick={() => goToStep(stepIndex + 1)}
                disabled={!hasTotal || (activeRole !== 'total' && !activeHasTraces && !(activeRole && skipped.has(activeRole)))}
                className="px-3 py-2 rounded-lg bg-teal-600 text-white text-sm font-medium flex items-center gap-1 disabled:opacity-40">
                Next{stepIndex + 1 < steps.length ? `: ${STYLE[steps[stepIndex + 1]].label}` : ': Review'}
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Running totals — the numbers that will be recorded. */}
      {!inCalibration && (
        <div className="rounded-xl border bg-white p-3">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-sm">
            <Metric label="Total area" value={fmtArea(result.totalAreaCm2)} strong />
            <Metric
              label="Perimeter"
              value={totalGeometry?.perimeterCm != null ? `${totalGeometry.perimeterCm.toFixed(1)} cm` : '—'}
            />
            <Metric
              label="Length × width"
              value={dimensions ? `${dimensions.lengthCm.toFixed(1)} × ${dimensions.widthCm.toFixed(1)} cm` : '—'}
            />
            {summary ? (
              <>
                <Metric label="Tissue traced" value={`${summary.tracedPercent}%`} />
                <Metric label="Not traced" value={`${summary.untracedPercent}%`} />
              </>
            ) : (
              <>
                <Metric
                  label="Traced patches"
                  value={result.classifiedAreaCm2 === null ? '—' : fmtArea(result.classifiedAreaCm2)}
                />
                <Metric
                  label="Not traced"
                  value={result.unclassifiedPercent === null ? '—' : `${result.unclassifiedPercent}%`}
                />
              </>
            )}
          </div>

          {summary && (
            <div className="mt-3 pt-3 border-t space-y-1.5">
              {surfaceKinds.filter(isWoundTissue).map(k => {
                const s = summary.tissues[k];
                return (
                  <div key={k} className="flex items-center gap-2 text-xs" data-testid={`tissue-row-${k}`}>
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: STYLE[k].stroke }} />
                    <span className="text-gray-700">{STYLE[k].label}</span>
                    <span className="text-gray-400">
                      {s.patches ? `${s.patches} patch${s.patches === 1 ? '' : 'es'}` : skipped.has(k) ? 'none' : 'not yet traced'}
                    </span>
                    <span className="ml-auto tabular-nums text-gray-800">
                      {fmtArea(s.areaCm2)} · {s.percent}%
                    </span>
                  </div>
                );
              })}
              <div className="flex items-center gap-2 text-xs pt-1 border-t">
                <span className="text-gray-600 font-medium">Running total</span>
                <span className={`ml-auto tabular-nums font-medium ${summary.overHundred ? 'text-amber-700' : 'text-gray-900'}`}>
                  {summary.tracedPercent}% of the wound
                </span>
              </div>
              {summary.warnings.map((w, i) => (
                <p key={i} className="text-[11px] text-amber-700">{w}</p>
              ))}
            </div>
          )}

          {!summary && tracedKinds.length > 0 && (
            <div className="mt-3 pt-3 border-t space-y-1.5">
              {tracedKinds.map(k => {
                const s = result.surfaces[k];
                return (
                  <div key={k} className="flex items-center gap-2 text-xs">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: STYLE[k].stroke }} />
                    <span className="text-gray-700">{STYLE[k].label}</span>
                    <span className="text-gray-400">
                      {s.patches} patch{s.patches === 1 ? '' : 'es'}
                    </span>
                    <span className="ml-auto tabular-nums text-gray-800">
                      {fmtArea(s.areaCm2)}{s.percent !== null ? ` · ${s.percent}%` : ''}
                    </span>
                  </div>
                );
              })}
              {result.unclassifiedPercent !== null && result.unclassifiedPercent > 0 && (
                <div className="flex items-center gap-2 text-xs pt-1">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0 border border-gray-300" />
                  <span className="text-gray-500">Not traced</span>
                  <span className="ml-auto tabular-nums text-gray-500">
                    {fmtArea(result.unclassifiedAreaCm2)} · {result.unclassifiedPercent}%
                  </span>
                </div>
              )}
            </div>
          )}

          {assignRemainder && hasTotal && (!guided || stepIndex === reviewIndex) && (
            <div className="mt-3 pt-3 border-t space-y-2">
              <label className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-gray-600">Untraced part of the wound counts as</span>
                <select
                  value={remainder}
                  onChange={e => setRemainder(e.target.value as TissueRemainder)}
                  className="border border-gray-300 rounded px-1.5 py-1 text-xs"
                >
                  {WOUND_TISSUES.map(k => <option key={k} value={k}>{STYLE[k].label}</option>)}
                  <option value="unassigned">Leave unassigned</option>
                </select>
              </label>
              {composition && (
                <p className="text-xs text-gray-700 tabular-nums">
                  {WOUND_TISSUES.map(k => `${STYLE[k].label} ${composition.percent[k]}%`).join(' · ')}
                  {composition.unassignedPercent > 0 ? ` · Unassigned ${composition.unassignedPercent}%` : ''}
                </p>
              )}
              {composition?.tracedOutsideMargin && (
                <p className="text-[11px] text-amber-700">
                  Part of a tissue tracing lies outside the wound margin; only the part inside the margin is counted.
                </p>
              )}
            </div>
          )}

          {result.problems.length > 0 && (
            <ul className="mt-2 space-y-1">
              {result.problems
                // The guided summary already explains overlap and overshoot,
                // and clips them; the generic notes would repeat it.
                .filter(p => !summary || !/overlap|outside the wound outline|more than the wound outline/.test(p))
                .map((p, i) => (
                  <li key={i} className="text-xs text-amber-700">{p}</li>
                ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <button onClick={onCancel}
          className="flex-1 py-2 bg-gray-100 hover:bg-gray-200 rounded-lg text-sm font-medium">
          Cancel
        </button>
        {!inCalibration && (!guided || hasTotal) && (
          <button
            onClick={complete}
            disabled={!canComplete(result, guided, pixelsPerCm)}
            className="flex-1 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4" /> Use these measurements
          </button>
        )}
      </div>

      {lengthPrompt}
    </div>
  );
}

/**
 * Whether the figures can be used.
 *
 * Free tracing keeps its strict rule: any planimetry problem blocks. Guided
 * tracing clips tissue to the margin and gives overlaps to the smaller patch —
 * both explained on screen — so only problems with the outline or the scale
 * block there.
 */
function canComplete(
  result: ReturnType<typeof computePlanimetry>,
  guided: boolean,
  pixelsPerCm: number | null,
): boolean {
  if (!guided) return result.valid;
  if (!(pixelsPerCm && pixelsPerCm > 0) || result.totalAreaCm2 === null) return false;
  return !result.problems.some(p => /outline (crosses|does not)|More than one outline|No calibration/.test(p));
}

const PaletteButton: React.FC<{
  active: boolean;
  disabled?: boolean;
  style: { stroke: string; label: string };
  onClick: () => void;
  count: number;
}> = ({ active, disabled, style, onClick, count }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={`px-3 py-1.5 rounded-lg text-sm font-medium border flex items-center gap-1.5 disabled:opacity-40 ${
      active ? 'border-transparent text-gray-900' : 'bg-white text-gray-700 border-gray-300'
    }`}
    style={active ? { backgroundColor: style.stroke } : undefined}
  >
    <Circle className="w-3 h-3" fill={style.stroke} strokeWidth={0} />
    {style.label}
    {count > 0 && (
      <span className={`text-[11px] tabular-nums ${active ? 'text-gray-700' : 'text-gray-400'}`}>
        ×{count}
      </span>
    )}
  </button>
);

const Metric: React.FC<{ label: string; value: string; strong?: boolean }> = ({ label, value, strong }) => (
  <div>
    <div className="text-[11px] uppercase tracking-wide text-gray-400">{label}</div>
    <div className={`tabular-nums ${strong ? 'text-base font-semibold text-gray-900' : 'text-gray-700'}`}>
      {value}
    </div>
  </div>
);
