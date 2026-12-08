/**
 * The staff ID card, front and back, as a list of simple drawing steps in
 * millimetres (origin top-left of the card, CR80: 54 x 85.6 mm, portrait).
 * The same steps are drawn into the PDF (pdf.ts, jsPDF) and on screen
 * (CardSvg.tsx), so the preview is the printed card.
 *
 * Pure apart from the text measure, which is passed in (measure.ts uses
 * jsPDF's Helvetica metrics) and the QR code matrix (the qrcode package).
 * Layout after the owner's design reference: royal blue and white with green
 * swooshes; logo, band, photo, name, role pill and Staff ID on the front;
 * the details, tagline, QR code and signature on the back.
 */

import { create as createQr } from 'qrcode';
import { cardDate, fitParagraph, fitText, pdfSafe, type StaffCardBand, type StaffCardKind } from './rules';
import type { IdCardSettings } from './settings';

export const CARD_W = 54;
export const CARD_H = 85.6;
export const CARD_R = 3.2;

export const BLUE = '#1F3FA6';
export const NAVY = '#13287A';
export const GREEN = '#62C030';
export const PALE = '#E7EFFC';
export const RULE = '#A7BDEA';
export const GREY = '#5B6477';
export const WHITE = '#FFFFFF';

export type FontStyle = 'normal' | 'bold' | 'italic' | 'bolditalic';
/** Width in mm of `text` at `size` points in Helvetica of `style`. */
export type TextMeasure = (text: string, size: number, style: FontStyle) => number;

export type Seg = ['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];

export type Op =
  | { t: 'rect'; x: number; y: number; w: number; h: number; r?: number; fill?: string; stroke?: string; lw?: number }
  | { t: 'path'; d: Seg[]; fill?: string; stroke?: string; lw?: number; round?: boolean }
  | { t: 'circle'; x: number; y: number; r: number; fill?: string; stroke?: string; lw?: number }
  | { t: 'text'; x: number; y: number; s: string; size: number; style: FontStyle; color: string; align: 'left' | 'center' | 'right'; w: number }
  | { t: 'image'; src: string; x: number; y: number; w: number; h: number; r?: number; fit: 'cover' | 'contain'; focusY?: number }
  | { t: 'qr'; x: number; y: number; size: number; n: number; dark: boolean[] }
  | { t: 'clip'; x: number; y: number; w: number; h: number; r: number }
  | { t: 'unclip' };

/** What a card shows. */
export interface CardModel {
  kind: StaffCardKind;
  band: StaffCardBand;
  name: string;
  roleLabel: string;
  staffId: string;
  phone: string | null;
  /** The headshot (data URL). */
  photo: string | null;
  validUntil: string;
  /** What the QR code holds; null while it is not known (drawn as a placeholder). */
  verifyUrl: string | null;
  settings: IdCardSettings;
}

const PT = 0.3528; // mm per point
/** Height of a capital letter (mm) at `size` points. */
const cap = (size: number) => 0.718 * PT * size;
/** The baseline that centres capitals on `cy`. */
const mid = (cy: number, size: number) => cy + cap(size) / 2;

function text(m: TextMeasure, s: string, x: number, y: number, size: number, style: FontStyle, color: string, align: 'left' | 'center' | 'right' = 'left'): Op {
  const safe = pdfSafe(s);
  return { t: 'text', x, y, s: safe, size, style, color, align, w: m(safe, size, style) };
}

const fit1 = (m: TextMeasure, s: string, style: FontStyle, maxWidth: number, maxSize: number, minSize: number) =>
  fitText(pdfSafe(s), { maxWidth, maxSize, minSize }, (t, z) => m(t, z, style));

// ── Shapes ───────────────────────────────────────────────────────────────────

/** A heart, its bottom tip at (cx, cy + s/2), lobes at the top. */
function heart(cx: number, cy: number, s: number): Seg[] {
  const X = (u: number) => cx + u * s;
  const Y = (v: number) => cy + v * s;
  return [['M', X(0), Y(0.48)], ['C', X(-0.58), Y(0.08), X(-0.5), Y(-0.5), X(0), Y(-0.2)], ['C', X(0.5), Y(-0.5), X(0.58), Y(0.08), X(0), Y(0.48)], ['Z']];
}

function plus(cx: number, cy: number, arm: number, half: number, fill: string): Op[] {
  return [
    { t: 'rect', x: cx - half, y: cy - arm, w: half * 2, h: arm * 2, fill },
    { t: 'rect', x: cx - arm, y: cy - half, w: arm * 2, h: half * 2, fill },
  ];
}

/** The drawn logo: a house roof with a chimney, a medical cross, green leaves. Width w, centred on cx. */
export function logoMark(cx: number, top: number, w: number): Op[] {
  const k = 0.82; // vertical squeeze of the unit drawing
  const X = (u: number) => cx + (u - 0.5) * w;
  const Y = (v: number) => top + v * w * k;
  const P = (pts: [number, number][]): Seg[] => [['M', X(pts[0][0]), Y(pts[0][1])], ...pts.slice(1).map(([u, v]) => ['L', X(u), Y(v)] as Seg), ['Z']];
  return [
    // chimney (its foot hides in the roof)
    { t: 'path', d: P([[0.715, 0.045], [0.795, 0.045], [0.795, 0.215], [0.715, 0.215]]), fill: BLUE },
    // roof: a thick chevron
    { t: 'path', d: P([[0.0, 0.335], [0.5, 0.0], [1.0, 0.335], [0.925, 0.37], [0.5, 0.088], [0.075, 0.37]]), fill: BLUE },
    // medical cross under the apex
    ...plus(X(0.5), Y(0.205), w * 0.072, w * 0.03, BLUE),
    // green leaves (a smile under the cross)
    { t: 'path', d: [['M', X(0.16), Y(0.41)], ['C', X(0.28), Y(0.27), X(0.42), Y(0.26), X(0.5), Y(0.315)], ['C', X(0.4), Y(0.33), X(0.3), Y(0.36), X(0.16), Y(0.41)], ['Z']], fill: GREEN },
    { t: 'path', d: [['M', X(0.84), Y(0.41)], ['C', X(0.72), Y(0.27), X(0.58), Y(0.26), X(0.5), Y(0.315)], ['C', X(0.6), Y(0.33), X(0.7), Y(0.36), X(0.84), Y(0.41)], ['Z']], fill: GREEN },
    { t: 'path', d: [['M', X(0.12), Y(0.435)], ['C', X(0.34), Y(0.355), X(0.66), Y(0.355), X(0.88), Y(0.435)]], stroke: BLUE, lw: w * 0.014, round: true },
  ];
}
/** Height of logoMark(…, w). */
export const logoMarkHeight = (w: number) => 0.44 * w * 0.82;

/** The logo block: the practice's uploaded logo in the box, or the drawn mark and lettering. */
function logoBlock(m: TextMeasure, s: IdCardSettings, cx: number, top: number, markW: number, size1: number, size2: number, gap: number): { ops: Op[]; bottom: number } {
  const markH = logoMarkHeight(markW);
  const b1 = top + markH + gap + cap(size1);
  const b2 = b1 + cap(size2) + 1.0;
  if (s.logo) {
    const h = b2 + 0.4 - top;
    const w = Math.min(CARD_W - 16, h * 2.4);
    return { ops: [{ t: 'image', src: s.logo, x: cx - w / 2, y: top, w, h, fit: 'contain' }], bottom: b2 + 0.4 };
  }
  const f1 = fit1(m, 'AstroHealth', 'bolditalic', CARD_W - 16, size1, size1 * 0.7);
  const f2 = fit1(m, 'Services', 'bolditalic', CARD_W - 16, size2, size2 * 0.7);
  return {
    ops: [
      ...logoMark(cx, top, markW),
      text(m, f1.lines[0], cx, b1, f1.size, 'bolditalic', BLUE, 'center'),
      text(m, f2.lines[0], cx, b2, f2.size, 'bolditalic', NAVY, 'center'),
    ],
    bottom: b2 + 0.4,
  };
}

/** A filled pill with centred text (the text shrinks to fit). */
function pill(m: TextMeasure, label: string, cx: number, y: number, h: number, o: { size: number; minSize?: number; style?: FontStyle; w?: number; minW?: number; maxW?: number; pad?: number }): Op[] {
  const style = o.style ?? 'bolditalic';
  const maxW = o.maxW ?? o.w ?? CARD_W - 8;
  const pad = o.pad ?? 4;
  const f = fit1(m, label, style, maxW - pad * 2, o.size, o.minSize ?? o.size * 0.6);
  const tw = m(f.lines[0], f.size, style);
  const w = o.w ?? Math.min(maxW, Math.max(o.minW ?? 0, tw + pad * 2));
  return [
    { t: 'rect', x: cx - w / 2, y, w, h, r: h / 2, fill: BLUE },
    text(m, f.lines[0], cx, mid(y + h / 2, f.size), f.size, style, WHITE, 'center'),
  ];
}

/** The QR code of the verify address (error correction M), or a placeholder. */
export function qrOps(url: string | null, x: number, y: number, size: number): Op[] {
  if (!url) {
    return [{ t: 'rect', x, y, w: size, h: size, r: 0.8, fill: '#EEF1F6', stroke: '#C5CCDA', lw: 0.2 }];
  }
  const qr = createQr(url, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const dark = Array.from({ length: n * n }, (_, i) => !!qr.modules.data[i]);
  return [{ t: 'qr', x, y, size, n, dark }];
}

// ── Front ────────────────────────────────────────────────────────────────────

export function cardFront(c: CardModel, m: TextMeasure): Op[] {
  const cx = CARD_W / 2;
  const ops: Op[] = [
    { t: 'clip', x: 0, y: 0, w: CARD_W, h: CARD_H, r: CARD_R },
    { t: 'rect', x: 0, y: 0, w: CARD_W, h: CARD_H, fill: WHITE },
    // top-left swoosh: green crescent behind a blue corner
    { t: 'path', d: [['M', 0, 0], ['L', 18.2, 0], ['C', 10.8, 2.7, 3.8, 8.4, 0, 17.8], ['Z']], fill: GREEN },
    { t: 'path', d: [['M', 0, 0], ['L', 15.2, 0], ['C', 8.8, 2.5, 2.9, 7.8, 0, 15.6], ['Z']], fill: BLUE },
  ];

  const logo = logoBlock(m, c.settings, cx, 1.5, 24, 15.5, 14, 0.9);
  ops.push(...logo.ops);
  const bandY = Math.max(20.0, logo.bottom + 0.4);
  ops.push(...pill(m, c.band, cx, bandY, 4.4, { size: 11, w: 29 }));

  // photo in a rounded frame
  const fx = 12, fy = 26.0, fw = 30, fh = 33.6;
  ops.push({ t: 'rect', x: fx, y: fy, w: fw, h: fh, r: 3, fill: WHITE, stroke: BLUE, lw: 0.35 });
  if (c.photo) ops.push({ t: 'image', src: c.photo, x: fx + 1, y: fy + 1, w: fw - 2, h: fh - 2, r: 2.2, fit: 'cover', focusY: 0.3 });
  else ops.push({ t: 'rect', x: fx + 1, y: fy + 1, w: fw - 2, h: fh - 2, r: 2.2, fill: '#EEF1F6' });

  // name: one line (13 -> 9 pt), else two lines (9 -> 6.5 pt)
  const nameTop = fy + fh + 0.75;
  const one = fit1(m, c.name, 'bold', 48, 13, 9);
  if (!one.truncated) {
    ops.push(text(m, one.lines[0], cx, nameTop + cap(13) + 0.9, one.size, 'bold', NAVY, 'center'));
  } else {
    const two = fitText(pdfSafe(c.name), { maxWidth: 48, maxSize: 9, minSize: 6.5, maxLines: 2 }, (t, z) => m(t, z, 'bold'));
    const lh = two.size * PT * 1.12;
    two.lines.forEach((l, i) => ops.push(text(m, l, cx, nameTop + cap(two.size) + 0.3 + i * lh, two.size, 'bold', NAVY, 'center')));
  }

  // role pill
  ops.push(...pill(m, c.roleLabel, cx, 66.7, 4.4, { size: 10.5, minSize: 6, minW: 30, maxW: 46 }));

  // Staff ID between two thin rules
  ops.push({ t: 'rect', x: 10.5, y: 71.9, w: 33, h: 0.28, fill: RULE }, { t: 'rect', x: 10.5, y: 76.3, w: 33, h: 0.28, fill: RULE });
  const label = 'Staff ID: ';
  const ls = 8.8;
  const lw = m(label, ls, 'bold');
  const vw = m(pdfSafe(c.staffId), ls, 'normal');
  const sx = cx - (lw + vw) / 2;
  ops.push(text(m, label, sx, mid(74.2, ls), ls, 'bold', BLUE), text(m, c.staffId, sx + lw, mid(74.2, ls), ls, 'normal', NAVY));

  // heartbeat into a heart with a cross
  ops.push({ t: 'path', d: [['M', 3.2, 80.6], ['L', 7.6, 80.6], ['L', 8.4, 79.4], ['L', 9.3, 82.2], ['L', 10.5, 78.0], ['L', 11.5, 81.4], ['L', 12.1, 80.6], ['L', 13.9, 80.6]], stroke: NAVY, lw: 0.38, round: true });
  ops.push({ t: 'path', d: heart(17.0, 80.4, 5.4), stroke: NAVY, lw: 0.42, round: true });
  ops.push(...plus(17.0, 80.1, 1.05, 0.38, BLUE));

  // bottom swoosh: green rising to the right, a white gap, blue below
  ops.push(
    { t: 'path', d: [['M', 0, 84.0], ['C', 16, 87.0, 37, 81.6, CARD_W, 71.0], ['L', CARD_W, CARD_H], ['L', 0, CARD_H], ['Z']], fill: GREEN },
    { t: 'path', d: [['M', 0, 85.2], ['C', 17, 87.6, 37, 83.6, CARD_W, 73.8], ['L', CARD_W, CARD_H], ['L', 0, CARD_H], ['Z']], fill: WHITE },
    { t: 'path', d: [['M', 0, 85.5], ['C', 17, 88.0, 37, 84.2, CARD_W, 74.6], ['L', CARD_W, CARD_H], ['L', 0, CARD_H], ['Z']], fill: BLUE },
    { t: 'unclip' },
  );
  return ops;
}

// ── Back ─────────────────────────────────────────────────────────────────────

type Icon = 'person' | 'role' | 'id' | 'phone';

function rowIcon(kind: Icon, x: number, cy: number, s: number): Op[] {
  const cx = x + s / 2;
  const ops: Op[] = [{ t: 'rect', x, y: cy - s / 2, w: s, h: s, r: s * 0.22, fill: BLUE }];
  const u = s / 4.2;
  if (kind === 'person') {
    ops.push({ t: 'circle', x: cx, y: cy - 0.55 * u, r: 0.62 * u, fill: WHITE },
      { t: 'path', d: [['M', cx - 1.25 * u, cy + 1.45 * u], ['C', cx - 1.25 * u, cy + 0.1 * u, cx + 1.25 * u, cy + 0.1 * u, cx + 1.25 * u, cy + 1.45 * u], ['Z']], fill: WHITE });
  } else if (kind === 'role') {
    ops.push({ t: 'rect', x: cx - 0.55 * u, y: cy - 1.2 * u, w: 1.1 * u, h: 0.75 * u, r: 0.15 * u, stroke: WHITE, lw: 0.28 * u },
      { t: 'rect', x: cx - 1.4 * u, y: cy - 0.6 * u, w: 2.8 * u, h: 1.9 * u, r: 0.3 * u, fill: WHITE },
      { t: 'rect', x: cx - 1.4 * u, y: cy + 0.15 * u, w: 2.8 * u, h: 0.22 * u, fill: BLUE });
  } else if (kind === 'id') {
    ops.push({ t: 'rect', x: cx - 1.5 * u, y: cy - 1.05 * u, w: 3.0 * u, h: 2.1 * u, r: 0.25 * u, fill: WHITE },
      { t: 'circle', x: cx - 0.75 * u, y: cy - 0.25 * u, r: 0.35 * u, fill: BLUE },
      { t: 'path', d: [['M', cx - 1.2 * u, cy + 0.65 * u], ['C', cx - 1.2 * u, cy + 0.05 * u, cx - 0.3 * u, cy + 0.05 * u, cx - 0.3 * u, cy + 0.65 * u], ['Z']], fill: BLUE },
      { t: 'rect', x: cx + 0.05 * u, y: cy - 0.45 * u, w: 1.1 * u, h: 0.22 * u, fill: BLUE },
      { t: 'rect', x: cx + 0.05 * u, y: cy + 0.0 * u, w: 1.1 * u, h: 0.22 * u, fill: BLUE },
      { t: 'rect', x: cx + 0.05 * u, y: cy + 0.45 * u, w: 0.8 * u, h: 0.22 * u, fill: BLUE });
  } else {
    // a telephone handset
    ops.push({ t: 'path', d: [['M', cx - 1.05 * u, cy - 1.25 * u], ['C', cx - 1.45 * u, cy + 0.1 * u, cx - 0.2 * u, cy + 1.4 * u, cx + 1.2 * u, cy + 1.05 * u]], stroke: WHITE, lw: 0.75 * u, round: true },
      { t: 'path', d: [['M', cx - 1.45 * u, cy - 1.15 * u], ['L', cx - 0.55 * u, cy - 1.45 * u], ['L', cx - 0.3 * u, cy - 0.55 * u], ['L', cx - 0.95 * u, cy - 0.3 * u], ['Z']], fill: WHITE },
      { t: 'path', d: [['M', cx + 1.4 * u, cy + 1.35 * u], ['L', cx + 1.55 * u, cy + 0.45 * u], ['L', cx + 0.6 * u, cy + 0.3 * u], ['L', cx + 0.4 * u, cy + 0.95 * u], ['Z']], fill: WHITE });
  }
  return ops;
}

/** A house with a heart inside (the tagline icon), centred on (cx, cy), about s wide. */
function houseHeart(cx: number, cy: number, s: number): Op[] {
  const X = (u: number) => cx + u * s;
  const Y = (v: number) => cy + v * s;
  return [
    { t: 'path', d: [['M', X(-0.5), Y(-0.02)], ['L', X(0), Y(-0.45)], ['L', X(0.5), Y(-0.02)]], stroke: BLUE, lw: s * 0.075, round: true },
    { t: 'path', d: [['M', X(-0.36), Y(-0.1)], ['L', X(-0.36), Y(0.42)], ['L', X(0.36), Y(0.42)], ['L', X(0.36), Y(-0.1)]], stroke: BLUE, lw: s * 0.075, round: true },
    { t: 'path', d: heart(cx, cy + 0.12 * s, s * 0.38), fill: BLUE },
  ];
}

export function cardBack(c: CardModel, m: TextMeasure): Op[] {
  const s = c.settings;
  const ops: Op[] = [
    { t: 'clip', x: 0, y: 0, w: CARD_W, h: CARD_H, r: CARD_R },
    { t: 'rect', x: 0, y: 0, w: CARD_W, h: CARD_H, fill: WHITE },
    // top-right swoosh (the front's, mirrored)
    { t: 'path', d: [['M', CARD_W, 0], ['L', CARD_W - 18.2, 0], ['C', CARD_W - 10.8, 2.7, CARD_W - 3.8, 8.4, CARD_W, 17.8], ['Z']], fill: GREEN },
    { t: 'path', d: [['M', CARD_W, 0], ['L', CARD_W - 15.2, 0], ['C', CARD_W - 8.8, 2.5, CARD_W - 2.9, 7.8, CARD_W, 15.6], ['Z']], fill: BLUE },
  ];
  const lcx = 25.5;
  const logo = logoBlock(m, s, lcx, 1.2, 19, 12.5, 11.5, 0.7);
  ops.push(...logo.ops);
  const bandY = Math.max(16.4, logo.bottom + 0.3);
  ops.push(...pill(m, c.band, lcx, bandY, 3.9, { size: 9.5, w: 24 }));

  ops.push(...pill(m, 'Staff Identification', CARD_W / 2, 21.9, 4.4, { size: 10, style: 'bold', w: 44 }));

  // the details
  const rows: [Icon, string, string][] = [
    ['person', 'Name:', c.name],
    ['role', 'Role:', c.roleLabel],
    ['id', 'Staff ID:', c.staffId],
    ['phone', 'Contact:', c.phone || '-'],
  ];
  const ls = 7.2;
  rows.forEach(([icon, label, value], i) => {
    const cy = 30.0 + i * 4.75;
    ops.push(...rowIcon(icon, 4.0, cy, 4.1));
    ops.push(text(m, label, 10.2, mid(cy, ls), ls, 'bold', BLUE));
    const f = fit1(m, value, 'normal', 50.6 - 22.4, ls, 4.6);
    ops.push(text(m, f.lines[0], 22.4, mid(cy, f.size), f.size, 'normal', '#1A1F36'));
    ops.push({ t: 'rect', x: 10.2, y: cy + 2.05, w: 40.4, h: 0.25, fill: RULE });
  });

  // the tagline
  const tb = { x: 3.4, y: 48.4, w: 47.2, h: 10.2 };
  ops.push({ t: 'rect', ...tb, r: 2.2, fill: PALE });
  ops.push(...houseHeart(9.4, tb.y + tb.h / 2, 6.2));
  const para = fitParagraph(pdfSafe(s.tagline), { maxWidth: 33.2, maxSize: 6.9, minSize: 4.6, maxLines: 3 }, (t, z) => m(t, z, 'bolditalic'));
  const lh = para.size * PT * 1.17;
  const firstBase = tb.y + tb.h / 2 - ((para.lines.length - 1) * lh) / 2 + cap(para.size) / 2;
  para.lines.forEach((l, i) => ops.push(text(m, l, 15.6, firstBase + i * lh, para.size, 'bolditalic', NAVY)));

  // QR code and its label; valid-until under it
  ops.push(...qrOps(c.verifyUrl, 3.4, 60.0, 13.2));
  ops.push({ t: 'rect', x: 18.3, y: 60.7, w: 0.32, h: 6.4, fill: BLUE });
  ops.push(text(m, 'Scan to Verify', 19.4, 62.9, 6.2, 'normal', NAVY), text(m, 'Staff ID', 19.4, 65.5, 6.2, 'normal', NAVY));
  ops.push(text(m, 'Valid until', 19.4, 69.7, 4.9, 'normal', GREY), text(m, cardDate(c.validUntil), 19.4, 71.9, 5.4, 'bold', NAVY));

  // signature
  const sig = { x: 32.4, y: 60.6, w: 18.6, h: 6.8 };
  if (s.signature) ops.push({ t: 'image', src: s.signature, ...sig, fit: 'contain' });
  ops.push({ t: 'rect', x: sig.x, y: 67.9, w: sig.w, h: 0.25, fill: NAVY });
  const sn = fit1(m, s.signatoryName, 'bold', 20.4, 5.8, 4.2);
  const st = fit1(m, s.signatoryTitle, 'bold', 20.4, 5.8, 4.2);
  ops.push(text(m, sn.lines[0], sig.x + sig.w / 2, 70.3, sn.size, 'bold', '#1A1F36', 'center'));
  ops.push(text(m, st.lines[0], sig.x + sig.w / 2, 72.5, st.size, 'bold', '#1A1F36', 'center'));

  // footer: green swoosh, then the blue bar with the website
  ops.push(
    { t: 'path', d: [['M', 0, 75.4], ['C', 16, 77.6, 38, 77.0, CARD_W, 73.8], ['L', CARD_W, CARD_H], ['L', 0, CARD_H], ['Z']], fill: GREEN },
    { t: 'path', d: [['M', 0, 76.9], ['C', 16, 78.9, 38, 78.5, CARD_W, 75.4], ['L', CARD_W, CARD_H], ['L', 0, CARD_H], ['Z']], fill: WHITE },
    { t: 'path', d: [['M', 0, 77.5], ['C', 16, 79.5, 38, 79.1, CARD_W, 76.1], ['L', CARD_W, CARD_H], ['L', 0, CARD_H], ['Z']], fill: BLUE },
  );
  const ft = fit1(m, s.footer, 'bold', 46, 7.6, 5);
  ops.push(text(m, ft.lines[0], CARD_W / 2, mid(82.3, ft.size), ft.size, 'bold', WHITE, 'center'));
  ops.push({ t: 'unclip' });
  return ops;
}

/** Every text box on a side stays inside the card (used by the tests). */
export function textOverflows(ops: Op[]): string[] {
  const out: string[] = [];
  for (const o of ops) {
    if (o.t !== 'text') continue;
    const left = o.align === 'left' ? o.x : o.align === 'center' ? o.x - o.w / 2 : o.x - o.w;
    if (left < 1.5 - 1e-6 || left + o.w > CARD_W - 1.5 + 1e-6) out.push(o.s);
  }
  return out;
}
