/**
 * The briefing as a PowerPoint file (pptxgenjs, loaded only when asked for).
 * The same slides as the live slideshow, laid out on a 16:9 page, with the
 * presenter points in each slide's speaker notes.
 */
import type PptxGenJS from 'pptxgenjs';
import type { Briefing, Slide, SlideBlock } from './types';
import { SECTION_LABEL, briefingKind } from './types';
import { SECTION_COLOUR, SERIES_COLOURS, TONE } from './theme';

const W = 13.333;
const H = 7.5;
const MARGIN = 0.6;
const BODY_TOP = 1.5;
const BODY_BOTTOM = 6.85;
const FONT = 'Calibri';
const hex = (c: string) => c.replace('#', '').toUpperCase();

/** Roughly how many lines a text needs at a size in a width (inches). */
function lines(text: string, pt: number, widthIn: number): number {
  const perLine = Math.max(10, Math.floor((widthIn * 72) / (pt * 0.5)));
  return Math.max(1, Math.ceil(text.length / perLine));
}

function blockHeight(b: SlideBlock, pt: number, width: number): number {
  const lh = (pt * 1.3) / 72;
  const head = 'heading' in b && b.heading ? lh : 0;
  switch (b.kind) {
    case 'bullets': case 'steps': return head + b.items.reduce((n, x) => n + lines(x, pt, width - 0.5), 0) * lh + b.items.length * 0.06;
    case 'kv': return head + b.rows.reduce((n, r) => n + Math.max(lines(r[0], pt, width * 0.3), lines(r[1], pt, width * 0.7)), 0) * lh + b.rows.length * 0.1;
    case 'table': {
      const colW = width / Math.max(1, b.head.length);
      return head + (1 + b.rows.reduce((n, r) => n + Math.max(...r.map(c => lines(c, pt * 0.9, colW))), 0)) * lh + (b.rows.length + 1) * 0.12;
    }
    case 'callout': return lines(b.text, pt, width - 0.6) * lh + 0.35;
    case 'chart': return CHART_H;
    case 'photos': return PHOTOS_H;
  }
}

const CHART_H = 2.4;
const PHOTOS_H = 4.6;
const shortDay = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/**
 * A native PowerPoint line chart (editable in PowerPoint). Series share one
 * axis of reading times; a series with no reading at a time leaves a gap.
 */
function addChart(pptx: PptxGenJS, s: PptxGenJS.Slide, b: Extract<SlideBlock, { kind: 'chart' }>, x: number, y: number, w: number, h: number, colour: string) {
  const times = [...new Set(b.series.flatMap(x2 => x2.points.map(p => p.t)))].sort((a, c) => a - c);
  const labels = times.map(shortDay);
  const data = b.series.map(sr => {
    const at = new Map(sr.points.map(p => [p.t, p.v]));
    return { name: sr.name, labels, values: times.map(t => (at.has(t) ? at.get(t) as number : null)) as number[] };
  });
  const band = b.band && (b.band.low != null || b.band.high != null) ? ` · normal ${b.band.low ?? ''}–${b.band.high ?? ''}` : '';
  s.addText(`${(b.heading ?? '').toUpperCase()}${b.unit ? ` (${b.unit})` : ''}${band}`, { x, y, w, h: 0.3, fontFace: FONT, fontSize: 11, bold: true, color: hex(colour), margin: 0 });
  // Transfusions: named under the chart (a native line chart has no event lines).
  const marks = b.markers ?? [];
  const markH = marks.length ? 0.28 : 0;
  if (marks.length) {
    s.addText(`Transfusions: ${marks.map(m => `${m.label.replace(/^Transfusion: /, '')} (${shortDay(m.t)})`).join('; ')}`,
      { x, y: y + h - markH, w, h: markH, fontFace: FONT, fontSize: 8, color: '5B21B6', margin: 0 });
  }
  s.addChart(pptx.ChartType.line, data, {
    x, y: y + 0.3, w, h: h - 0.3 - markH,
    chartColors: SERIES_COLOURS.slice(0, data.length).map(hex), lineSize: 2, lineDataSymbolSize: 5,
    showLegend: data.length > 1, legendPos: 't', legendFontSize: 9,
    catAxisLabelFontSize: 8, valAxisLabelFontSize: 8, catAxisLabelFrequency: String(Math.max(1, Math.ceil(labels.length / 6))),
    valGridLine: { color: 'EAECF0', size: 0.5 }, displayBlanksAs: 'gap',
  });
}

function addPhotos(s: PptxGenJS.Slide, b: Extract<SlideBlock, { kind: 'photos' }>, x: number, y: number, w: number, h: number) {
  const n = b.photos.length;
  const cols = n <= 2 ? n : 3;
  const rows = Math.ceil(n / cols);
  const gap = 0.2;
  const cw = (w - gap * (cols - 1)) / cols;
  const ch = (h - gap * (rows - 1)) / rows;
  b.photos.forEach((p, i) => {
    const cx = x + (i % cols) * (cw + gap);
    const cy = y + Math.floor(i / cols) * (ch + gap);
    const ih = ch - 0.3;
    if (p.src.startsWith('data:image/')) {
      s.addImage({ data: p.src.slice(5), x: cx, y: cy, w: cw, h: ih, sizing: { type: 'contain', w: cw, h: ih } });
    } else {
      s.addText('Photo could not be added (open the briefing in the app to see it)', { x: cx, y: cy, w: cw, h: ih, fontFace: FONT, fontSize: 10, color: '667085', align: 'center', valign: 'middle', fill: { color: 'F2F4F7' } });
    }
    s.addText(p.caption, { x: cx, y: cy + ih, w: cw, h: 0.3, fontFace: FONT, fontSize: 10, color: '475467', margin: 0 });
  });
}

/** The largest type (20 pt down to 11 pt) at which the slide's blocks fit. */
export function fitSize(blocks: SlideBlock[], width = W - 2 * MARGIN, room = BODY_BOTTOM - BODY_TOP): number {
  for (let pt = 20; pt > 11; pt--) {
    const total = blocks.reduce((n, b) => n + blockHeight(b, pt, width), 0) + Math.max(0, blocks.length - 1) * 0.2;
    if (total <= room) return pt;
  }
  return 11;
}

function addBlock(pptx: PptxGenJS, s: PptxGenJS.Slide, b: SlideBlock, y: number, pt: number, colour: string, w = W - 2 * MARGIN): number {
  const x = MARGIN;
  const h = blockHeight(b, pt, w);
  if (b.kind === 'chart') { addChart(pptx, s, b, x, y, w, Math.min(h, Math.max(1.4, BODY_BOTTOM - y)), colour); return y + h + 0.2; }
  if (b.kind === 'photos') { addPhotos(s, b, x, y, w, Math.min(h, Math.max(1.5, BODY_BOTTOM - y))); return y + h + 0.2; }
  const headRun = (heading?: string): PptxGenJS.TextProps[] => (heading
    ? [{ text: heading.toUpperCase(), options: { bold: true, color: hex(colour), fontSize: pt * 0.8, breakLine: true, paraSpaceAfter: 4 } }] : []);
  switch (b.kind) {
    case 'bullets':
    case 'steps':
      s.addText([
        ...headRun(b.heading),
        ...b.items.map(text => ({ text, options: { bullet: b.kind === 'steps' ? { type: 'number' as const } : { code: '25CF' }, breakLine: true, paraSpaceAfter: 6 } })),
      ], { x, y, w, h, fontFace: FONT, fontSize: pt, color: '101828', valign: 'top', margin: 0 });
      break;
    case 'kv': {
      const lh = 'heading' in b && b.heading ? (pt * 1.3) / 72 : 0;
      if (b.heading) s.addText(headRun(b.heading), { x, y, w, h: lh, fontFace: FONT, margin: 0, valign: 'top' });
      s.addTable(b.rows.map(([k, v]) => [
        { text: k, options: { bold: true, color: '475467' } },
        { text: v, options: { color: '101828' } },
      ]), { x, y: y + lh, w, colW: [w * 0.3, w * 0.7], fontFace: FONT, fontSize: pt, border: { type: 'solid', pt: 0.5, color: 'E4E7EC' }, margin: 0.06, valign: 'top' });
      break;
    }
    case 'table': {
      const lh = b.heading ? (pt * 1.3) / 72 : 0;
      if (b.heading) s.addText(headRun(b.heading), { x, y, w, h: lh, fontFace: FONT, margin: 0, valign: 'top' });
      const head = b.head.map(text => ({ text, options: { bold: true, color: 'FFFFFF', fill: { color: hex(colour) } } }));
      const rows = b.rows.map((r, i) => r.map((text, j) => ({
        text, options: { bold: j === 0, color: text === 'ON HOLD' ? 'B42318' : '101828', fill: { color: i % 2 ? 'F9FAFB' : 'FFFFFF' } },
      })));
      s.addTable([head, ...rows], { x, y: y + lh, w, fontFace: FONT, fontSize: pt * 0.9, border: { type: 'solid', pt: 0.5, color: 'E4E7EC' }, margin: 0.08, valign: 'top' });
      break;
    }
    case 'callout': {
      const t = TONE[b.tone];
      s.addShape(pptx.ShapeType.rect, { x, y, w, h, fill: { color: hex(t.bg) }, line: { color: hex(t.bg) } });
      s.addShape(pptx.ShapeType.rect, { x, y, w: 0.12, h, fill: { color: hex(t.border) }, line: { color: hex(t.border) } });
      s.addText(b.text, { x: x + 0.3, y, w: w - 0.4, h, fontFace: FONT, fontSize: pt, bold: true, color: hex(t.text), valign: 'middle', margin: 0 });
      break;
    }
  }
  return y + h + 0.2;
}

function addSlide(pptx: PptxGenJS, b: Briefing, slide: Slide, index: number) {
  const s = pptx.addSlide();
  s.background = { color: 'FFFFFF' };
  const colour = SECTION_COLOUR[slide.section];
  if (slide.section === 'title') {
    s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: W, h: 2.9, fill: { color: hex(colour) }, line: { color: hex(colour) } });
    s.addText(briefingKind(b).toUpperCase(), { x: 0.8, y: 0.55, w: W - 1.6, h: 0.4, fontFace: FONT, fontSize: 16, color: 'D0E3F5', charSpacing: 2, margin: 0 });
    s.addText(b.patientName, { x: 0.8, y: 1.0, w: W - 1.6, h: 1.0, fontFace: FONT, fontSize: 44, bold: true, color: 'FFFFFF', margin: 0 });
    if (slide.subtitle) s.addText(slide.subtitle, { x: 0.8, y: 2.05, w: W - 1.6, h: 0.5, fontFace: FONT, fontSize: 20, color: 'FFFFFF', margin: 0 });
    let y = 3.3;
    const pt = fitSize(slide.blocks, W - 1.6, BODY_BOTTOM - 3.3);
    for (const blk of slide.blocks) y = addBlock(pptx, s, blk, y, pt, colour);
  } else {
    s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: W, h: 1.25, fill: { color: hex(colour) }, line: { color: hex(colour) } });
    s.addText(SECTION_LABEL[slide.section].toUpperCase(), { x: MARGIN, y: 0.18, w: W - 2 * MARGIN, h: 0.3, fontFace: FONT, fontSize: 12, color: 'FFFFFF', charSpacing: 2, margin: 0 });
    s.addText(slide.title, { x: MARGIN, y: 0.45, w: slide.draft ? W - 2 * MARGIN - 3.2 : W - 2 * MARGIN, h: 0.55, fontFace: FONT, fontSize: 28, bold: true, color: 'FFFFFF', margin: 0, fit: 'shrink' });
    if (slide.subtitle) s.addText(slide.subtitle, { x: MARGIN, y: 0.95, w: W - 2 * MARGIN, h: 0.28, fontFace: FONT, fontSize: 13, color: 'FFFFFF', margin: 0 });
    if (slide.draft) {
      s.addText('Draft wording: awaiting sign-off', { x: W - MARGIN - 3.0, y: 0.45, w: 3.0, h: 0.45, fontFace: FONT, fontSize: 12, bold: true, color: '93370D', fill: { color: 'FFFAEB' }, align: 'center', valign: 'middle', margin: 0.05 });
    }
    const charts = slide.blocks.filter((x): x is Extract<SlideBlock, { kind: 'chart' }> => x.kind === 'chart');
    if (slide.blocks.length === 2 && slide.blocks[1].kind === 'chart') {
      // Figures on the left, their graph on the right (as in the slideshow).
      const half = (W - 2 * MARGIN - 0.4) / 2;
      const first = slide.blocks[0];
      const pt = fitSize([first], half);
      addBlock(pptx, s, first, BODY_TOP, pt, colour, half);
      addChart(pptx, s, slide.blocks[1], MARGIN + half + 0.4, BODY_TOP, half, Math.min(4.2, BODY_BOTTOM - BODY_TOP), colour);
    } else if (charts.length > 1 && charts.length === slide.blocks.length) {
      // Graphs side by side, two to a row.
      const cw = (W - 2 * MARGIN - 0.4) / 2;
      const rows = Math.ceil(charts.length / 2);
      const ch = (BODY_BOTTOM - BODY_TOP - 0.2 * (rows - 1)) / rows;
      charts.forEach((c, i) => addChart(pptx, s, c, MARGIN + (i % 2) * (cw + 0.4), BODY_TOP + Math.floor(i / 2) * (ch + 0.2), cw, ch, colour));
    } else {
      let y = BODY_TOP;
      const pt = fitSize(slide.blocks.filter(x => x.kind !== 'chart' && x.kind !== 'photos'), W - 2 * MARGIN,
        BODY_BOTTOM - BODY_TOP - slide.blocks.filter(x => x.kind === 'chart' || x.kind === 'photos').reduce((n, x) => n + blockHeight(x, 12, W) + 0.2, 0));
      for (const blk of slide.blocks) y = addBlock(pptx, s, blk, y, pt, colour);
    }
  }
  s.addShape(pptx.ShapeType.line, { x: MARGIN, y: 7.0, w: W - 2 * MARGIN, h: 0, line: { color: 'E4E7EC', width: 0.75 } });
  s.addText(`${b.patientName} · ${b.where} · Confidential`, { x: MARGIN, y: 7.05, w: 9, h: 0.3, fontFace: FONT, fontSize: 10, color: '667085', margin: 0 });
  s.addText(`${index + 1} / ${b.slides.length}`, { x: W - MARGIN - 2, y: 7.05, w: 2, h: 0.3, fontFace: FONT, fontSize: 10, color: '667085', align: 'right', margin: 0 });
  if (slide.notes.length) s.addNotes(slide.notes.join('\n'));
}

/** Uploaded photos (a URL, not a data URL) are fetched first; one that cannot be fetched gets a placeholder. */
async function inlinePhotos(slides: Slide[]): Promise<Slide[]> {
  const toData = async (src: string): Promise<string> => {
    if (src.startsWith('data:') || typeof fetch === 'undefined') return src;
    try {
      const blob = await (await fetch(src)).blob();
      return await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
    } catch { return src; }
  };
  return Promise.all(slides.map(async s => (s.blocks.some(x => x.kind === 'photos') ? {
    ...s,
    blocks: await Promise.all(s.blocks.map(async x => (x.kind === 'photos' ? { ...x, photos: await Promise.all(x.photos.map(async p => ({ ...p, src: await toData(p.src) }))) } : x))),
  } : s)));
}

/** The presentation, ready to write. */
export async function buildPptx(b: Briefing): Promise<PptxGenJS> {
  const { default: Pptx } = await import('pptxgenjs');
  const pptx = new Pptx();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = `${b.patientName}: team briefing`;
  pptx.subject = 'Patient team briefing';
  pptx.company = 'AstroHEALTH';
  const slides = await inlinePhotos(b.slides);
  slides.forEach((s, i) => addSlide(pptx, { ...b, slides }, s, i));
  return pptx;
}

export const pptxFileName = (b: Briefing) =>
  `Briefing - ${b.patientName.replace(/[^\p{L}\p{N} .'-]/gu, '').trim() || 'patient'} - ${b.builtAt.toISOString().slice(0, 10)}.pptx`;

/** Saves the .pptx of the slides as they are now. */
export async function downloadPptx(b: Briefing): Promise<void> {
  const pptx = await buildPptx(b);
  await pptx.writeFile({ fileName: pptxFileName(b) });
}

export const PAGE = { W, H };
