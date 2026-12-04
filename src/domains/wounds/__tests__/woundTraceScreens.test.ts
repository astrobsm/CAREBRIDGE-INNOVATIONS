/**
 * The scale and tracing screens, and how the assessment uses them.
 *
 * The blank scale / trace canvas on Android came from re-loading the photo
 * from an object URL the camera had already released; the screens now draw
 * from the decoded frame. A photo with no marker no longer leaves the tracing
 * in pixels: the clinician sets the scale from a card, ruler or coin.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { REFERENCE_OBJECTS, scaleFromLine, MIN_LINE_DISPLAY_PX } from '../components/WoundCalibrationPicker';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('manual scale from a reference object', () => {
  it('converts a line drawn on the preview back to source pixels', () => {
    // A 85.6 mm card edge drawn as 214 px on a 640 px preview of a 3200 px frame
    // is 1070 source px: 125 px/cm.
    expect(scaleFromLine(214, 640, 3200, 8.56)).toBeCloseTo(125, 6);
    // The same line on a preview half the size gives the same scale.
    expect(scaleFromLine(107, 320, 3200, 8.56)).toBeCloseTo(125, 6);
  });

  it('gives no scale without a line, a size or a preview', () => {
    expect(scaleFromLine(0, 640, 3200, 8.56)).toBe(0);
    expect(scaleFromLine(200, 640, 3200, 0)).toBe(0);
    expect(scaleFromLine(200, 0, 3200, 8.56)).toBe(0);
  });

  it('offers card, ruler and a custom size, with the ISO card dimensions', () => {
    const byId = Object.fromEntries(REFERENCE_OBJECTS.map(r => [r.id, r.cm]));
    expect(byId.card).toBe(8.56);
    expect(byId.card_short).toBe(5.398);
    expect(byId.ruler10).toBe(10);
    expect(byId.custom).toBe(0);
    expect(MIN_LINE_DISPLAY_PX).toBeGreaterThan(0);
  });
});

describe('the screens draw from the decoded photograph', () => {
  const page = read('src/domains/wounds/pages/WoundProgressMonitorPage.tsx');
  const tracer = read('src/components/clinical/WoundTracer.tsx');
  const picker = read('src/domains/wounds/components/WoundCalibrationPicker.tsx');
  // Moved out of the page so the batch flow ("Measure several wounds") shares
  // them: the figures a tracing fills, and the assessment form.
  const form = read('src/domains/wounds/services/assessmentForm.ts');
  const fields = read('src/domains/wounds/components/AssessmentFieldsForm.tsx');

  it('the assessment passes the decoded frame to the tracer, where the scale is also set', () => {
    expect((page.match(/source=\{traceSource\.canvas\}/g) || []).length).toBe(1);
    expect(page).not.toMatch(/createObjectURL\(file\)/);
  });

  it('both screens say when a photograph cannot be shown', () => {
    expect(tracer).toContain('The photograph could not be displayed');
    expect(picker).toContain('The photograph could not be displayed');
  });

  it('the scale screen uses pointer events, not separate touch and mouse handlers', () => {
    expect(picker).toMatch(/onPointerDown=\{beginDrag\}/);
    expect(picker).not.toMatch(/onTouchStart|onMouseDown/);
  });

  it('the scale is set by two taps on the tracing canvas, with a detected marker only a shortcut', () => {
    expect(page).toMatch(/calibration=\{\{ detected: traceSource\.detected, onCalibrated: applyTracerScale \}\}/);
    expect(page).toMatch(/setCalibType\(c\.method\)/);
    expect(tracer).toMatch(/method: 'two_point'/);
    expect(tracer).toContain('Length of this line in cm');
    expect(tracer).toContain('Use detected marker');
    expect(tracer).toContain('Recalibrate');
    // A detected marker is not applied on its own when the photo comes to tracing.
    expect(page).toMatch(/pxPerCm: null,\s*detected: pxPerCm/);
  });

  it('the assessment traces in guided steps, filling the fields as it goes', () => {
    expect(page).toMatch(/^\s+guided$/m);
    expect(page).toMatch(/onProgress=\{onTraceProgress\}/);
    expect(fields).toMatch(/tissueTotalWarning\(tissuePercentTotal\(m\)\)/);
    expect(page).toMatch(/<AssessmentFieldsForm m=\{m\} onChange=\{editForm\} \/>/);
    expect(tracer).toContain('Retrace outline');
    // No forced per-tissue steps: patches in any order, labelled as each closes.
    expect(tracer).not.toContain('None — skip');
    expect(tracer).toContain('What is this?');
    expect(tracer).toContain('Trace the patches');
    expect(tracer).toContain('Leave unassigned');
    expect(tracer).toContain('Done — fill the form');
  });

  it('a patch is labelled after it closes, and can be relabelled or deleted', () => {
    expect(tracer).toMatch(/if \(drawingPatches\) \{ setPending\(points\); return; \}/);
    expect(tracer).toMatch(/relabelPatch\(traces, selectedId, kind/);
    expect(tracer).toMatch(/deletePatch\(traces, selectedId\)/);
    expect(tracer).toContain('Delete patch');
    expect(tracer).toContain('Discard');
  });

  it('the remainder must be chosen before the review, and the fields use the same figures', () => {
    expect(tracer).toMatch(/s !== 'review' \|\| !assignRemainder \|\| remainderChosen/);
    expect(form).toMatch(/patchComposition\(traces, tracingPixelsPerCm, remainder \?\? 'unassigned'\)/);
    expect(page).toMatch(/measurementFromTraces\(traces, remainder, tracingPixelsPerCm, tissuesReviewed\)/);
  });

  it('the labelled patches are kept with the photo, and reopen with the tracing', () => {
    const edit = read('src/domains/wounds/services/assessmentEdit.ts');
    expect(page).toMatch(/buildTracedPhoto\(\{/);
    expect(edit).toMatch(/tissueRemainder: input\.remainder/);
    expect(edit).toMatch(/sourceImageData: input\.sourceImageData/);
    expect(page).toMatch(/initialTraces=\{traceSource\.traced\?\.traces\}/);
    expect(page).toMatch(/initialScaleLine=\{traceSource\.scaleLine\}/);
  });

  it('the tracer draws freehand or by tapped points, switchable at any time', () => {
    expect(tracer).toContain('Click points');
    expect(tracer).toContain('Close shape');
    expect(tracer).toContain('Undo last point');
    expect(tracer).toMatch(/polygonFromClicks\(current\)/);
  });

  it('a traced wound records its tissues and caliper dimensions', () => {
    expect(page).toMatch(/surfaceKinds=\{WOUND_TRACE_KINDS\}/);
    expect(page).toMatch(/assignRemainder/);
    expect(form).toMatch(/traceDimensionsCm\(total\.points, tracingPixelsPerCm\)/);
    expect(form).toMatch(/granulationPct: composition\.percent\.granulation/);
  });

  it('an auto-measured photo can be traced, with the detected outline offered not imposed', () => {
    expect(page).toMatch(/suggestedOutline=\{traceSource\.suggestedOutline\}/);
    expect(tracer).toContain('Use detected outline');
  });

  it('the tracer zooms and pans for precision on phones', () => {
    expect(tracer).toMatch(/aria-label="Zoom in"/);
    expect(tracer).toMatch(/if \(mode !== 'draw'\) return;/);
  });
});
