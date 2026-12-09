/**
 * The staff ID card as a PDF (jsPDF, built-in Helvetica):
 *   card  true CR80 size (54 x 85.6 mm, portrait): page 1 the front, page 2 the back;
 *   a4    an A4 sheet with the front and the back side by side, thin crop
 *         marks at the corners, to print at actual size, cut, put back to
 *         back and laminate.
 * The drawing itself is draw.ts (the same steps the on-screen preview draws).
 */

import jsPDF from 'jspdf';
import { CARD_H, CARD_W, cardBack, cardFront, type CardModel, type FontStyle, type Op, type Seg, type TextMeasure } from './draw';

let measurer: jsPDF | null = null;
/** Helvetica widths in mm, from jsPDF's own font metrics. */
export const pdfMeasure: TextMeasure = (text: string, size: number, style: FontStyle) => {
  measurer ??= new jsPDF({ unit: 'mm', format: 'a4' });
  measurer.setFont('helvetica', style);
  measurer.setFontSize(size);
  return measurer.getTextWidth(text);
};

const imageFormat = (src: string) => (/^data:image\/png/i.test(src) ? 'PNG' : 'JPEG');

function style(fill?: string, stroke?: string): string | null {
  if (fill && stroke) return 'FD';
  if (fill) return 'F';
  if (stroke) return 'S';
  return null;
}

function colours(doc: jsPDF, o: { fill?: string; stroke?: string; lw?: number }) {
  if (o.fill) doc.setFillColor(o.fill);
  if (o.stroke) { doc.setDrawColor(o.stroke); doc.setLineWidth(o.lw ?? 0.2); }
}

function pathOf(d: Seg[], ox: number, oy: number) {
  return d.map(s => {
    if (s[0] === 'M') return { op: 'm', c: [s[1] + ox, s[2] + oy] };
    if (s[0] === 'L') return { op: 'l', c: [s[1] + ox, s[2] + oy] };
    if (s[0] === 'C') return { op: 'c', c: [s[1] + ox, s[2] + oy, s[3] + ox, s[4] + oy, s[5] + ox, s[6] + oy] };
    return { op: 'h', c: [] };
  });
}

/** Where an image goes so that it covers (or fits inside) the box. */
export function placeImage(iw: number, ih: number, box: { x: number; y: number; w: number; h: number }, fit: 'cover' | 'contain', focusY = 0.5) {
  if (!(iw > 0) || !(ih > 0)) return { ...box };
  const scale = fit === 'cover' ? Math.max(box.w / iw, box.h / ih) : Math.min(box.w / iw, box.h / ih);
  const w = iw * scale;
  const h = ih * scale;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) * (fit === 'cover' ? focusY : 0.5), w, h };
}

/** Draw the steps of one side with its top-left corner at (ox, oy). */
export function drawOps(doc: jsPDF, ops: Op[], ox = 0, oy = 0) {
  for (const o of ops) {
    switch (o.t) {
      case 'clip':
        doc.saveGraphicsState();
        doc.roundedRect(o.x + ox, o.y + oy, o.w, o.h, o.r, o.r, null);
        doc.clip();
        doc.discardPath();
        break;
      case 'unclip':
        doc.restoreGraphicsState();
        break;
      case 'rect': {
        colours(doc, o);
        const st = style(o.fill, o.stroke);
        if (o.r) doc.roundedRect(o.x + ox, o.y + oy, o.w, o.h, o.r, o.r, st);
        else doc.rect(o.x + ox, o.y + oy, o.w, o.h, st);
        break;
      }
      case 'circle':
        colours(doc, o);
        doc.circle(o.x + ox, o.y + oy, o.r, style(o.fill, o.stroke));
        break;
      case 'path':
        colours(doc, o);
        doc.setLineCap(o.round ? 'round' : 'butt');
        doc.setLineJoin(o.round ? 'round' : 'miter');
        // path() only builds the path; it is painted by fill() / stroke().
        doc.path(pathOf(o.d, ox, oy));
        if (o.fill && o.stroke) doc.fillStroke();
        else if (o.fill) doc.fill();
        else doc.stroke();
        break;
      case 'text':
        doc.setFont('helvetica', o.style);
        doc.setFontSize(o.size);
        doc.setTextColor(o.color);
        doc.text(o.s, o.x + ox, o.y + oy, { align: o.align, baseline: 'alphabetic' });
        break;
      case 'image': {
        let p = { x: o.x, y: o.y, w: o.w, h: o.h };
        try { const ip = doc.getImageProperties(o.src); p = placeImage(ip.width, ip.height, p, o.fit, o.focusY); } catch { /* draw into the box */ }
        doc.saveGraphicsState();
        if (o.r) doc.roundedRect(o.x + ox, o.y + oy, o.w, o.h, o.r, o.r, null);
        else doc.rect(o.x + ox, o.y + oy, o.w, o.h, null);
        doc.clip();
        doc.discardPath();
        try { doc.addImage(o.src, imageFormat(o.src), p.x + ox, p.y + oy, p.w, p.h, undefined, 'FAST'); } catch { /* a broken picture leaves the box empty */ }
        doc.restoreGraphicsState();
        break;
      }
      case 'qr': {
        const m = o.size / o.n;
        doc.setFillColor('#000000');
        for (let r = 0; r < o.n; r++) {
          let c = 0;
          while (c < o.n) {
            if (!o.dark[r * o.n + c]) { c++; continue; }
            let e = c;
            while (e < o.n && o.dark[r * o.n + e]) e++;
            // a hair wider than the module so neighbouring runs leave no seam
            doc.rect(o.x + ox + c * m, o.y + oy + r * m, (e - c) * m + 0.01, m + 0.01, 'F');
            c = e;
          }
        }
        break;
      }
    }
  }
}

export type CardLayout = 'card' | 'a4';

export function renderCardPdf(model: CardModel, layout: CardLayout = 'card', measure: TextMeasure = pdfMeasure): jsPDF {
  const front = cardFront(model, measure);
  const back = cardBack(model, measure);
  if (layout === 'card') {
    const doc = new jsPDF({ unit: 'mm', format: [CARD_W, CARD_H], orientation: 'portrait', compress: true });
    doc.setProperties({ title: `Staff ID card ${model.staffId}`, creator: 'AstroHEALTH' });
    drawOps(doc, front);
    doc.addPage([CARD_W, CARD_H], 'portrait');
    drawOps(doc, back);
    return doc;
  }
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  doc.setProperties({ title: `Staff ID card ${model.staffId} (A4 print sheet)`, creator: 'AstroHEALTH' });
  const gap = 12;
  const x1 = (210 - CARD_W * 2 - gap) / 2;
  const x2 = x1 + CARD_W + gap;
  const y = 40;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor('#13287A');
  doc.text(`Staff ID card - ${model.staffId}`, 105, 18, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor('#5B6477');
  doc.text('Print at 100% ("actual size", not "fit to page"). Cut along the corner marks, put the two sides back to back and laminate.', 105, 24, { align: 'center', maxWidth: 180 });
  for (const [ops, x, label] of [[front, x1, 'FRONT'], [back, x2, 'BACK']] as const) {
    drawOps(doc, ops, x, y);
    // a faint outline of the rounded card, and crop marks just outside the corners
    doc.setDrawColor('#C8CDD8');
    doc.setLineWidth(0.1);
    doc.roundedRect(x, y, CARD_W, CARD_H, 3.2, 3.2, 'S');
    doc.setDrawColor('#000000');
    doc.setLineWidth(0.15);
    const L = 4, o = 1.5;
    for (const [cx, sx] of [[x, -1], [x + CARD_W, 1]] as const) {
      for (const [cy, sy] of [[y, -1], [y + CARD_H, 1]] as const) {
        doc.line(cx + sx * o, cy, cx + sx * (o + L), cy);
        doc.line(cx, cy + sy * o, cx, cy + sy * (o + L));
      }
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor('#5B6477');
    doc.text(label, x + CARD_W / 2, y + CARD_H + 9, { align: 'center' });
  }
  return doc;
}
