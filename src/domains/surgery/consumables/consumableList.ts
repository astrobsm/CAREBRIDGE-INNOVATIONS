/**
 * Step 3's consumables list: sizes per line and the printable list.
 *
 * Sizes come from the catalogue's `variants` (surgical gloves 6.0–8.5, crepe
 * bandage 2–6 inch, cannula gauges...). Any line may also carry a size typed
 * by hand. The same item can be on the list more than once in different
 * sizes (gloves 7.5 × 4 and 8.0 × 2), so lines are told apart by id + size.
 *
 * The PDF can be printed with or without prices: the nurses and the store
 * need the list, not the money.
 */
import autoTable from 'jspdf-autotable';
import { format } from 'date-fns';
import { createSafePDF } from '../../../utils/pdfTextSafe';
import { getConsumableById } from '../../../data/surgicalConsumables';

export interface ConsumableLine { id: string; name: string; quantity: number; unitPrice: number; size?: string }

/** The catalogue's sizes for an item (empty when it has none). */
export const sizesFor = (id: string): string[] => getConsumableById(id)?.variants ?? [];

/** "Sterile Surgical Gloves (Pair) — Size 7.5" */
export const lineLabel = (l: Pick<ConsumableLine, 'name' | 'size'>): string => (l.size?.trim() ? `${l.name} — ${l.size.trim()}` : l.name);

/** A stable key for a line: the same item in two sizes is two lines. */
export const lineKey = (l: Pick<ConsumableLine, 'id' | 'size'>): string => `${l.id}|${(l.size ?? '').trim().toLowerCase()}`;

/**
 * Add an item. An item without sizes is added once; adding it again does
 * nothing. An item with sizes is added as a new line with no size chosen yet
 * unless such a line is already waiting for its size.
 */
export function addLine(lines: ConsumableLine[], item: { id: string; name: string; unitPrice: number }, quantity = 1): ConsumableLine[] {
  const sized = sizesFor(item.id).length > 0;
  if (!sized) return lines.some(l => l.id === item.id) ? lines : [...lines, { id: item.id, name: item.name, quantity, unitPrice: item.unitPrice }];
  if (lines.some(l => l.id === item.id && !l.size?.trim())) return lines;
  return [...lines, { id: item.id, name: item.name, quantity, unitPrice: item.unitPrice, size: '' }];
}

/** Change one line's size; a line that now repeats another (same item and size) is merged into it. */
export function setLineSize(lines: ConsumableLine[], index: number, size: string): ConsumableLine[] {
  const next = lines.map((l, i) => (i === index ? { ...l, size } : l));
  const target = next[index];
  if (!size.trim()) return next;
  const dup = next.findIndex((l, i) => i !== index && lineKey(l) === lineKey(target));
  if (dup < 0) return next;
  return next
    .map((l, i) => (i === dup ? { ...l, quantity: l.quantity + target.quantity } : l))
    .filter((_, i) => i !== index);
}

/** Lines whose item has sizes but none was chosen. */
export const linesMissingSize = (lines: ConsumableLine[]): ConsumableLine[] => lines.filter(l => sizesFor(l.id).length > 0 && !l.size?.trim());

export const linesTotal = (lines: ConsumableLine[]): number => lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);

/** Naira for the PDF ("N" — the built-in PDF fonts have no ₦ glyph). */
const money = (n: number) => `N${Math.round(n).toLocaleString('en-NG')}`;

export interface ConsumablesPdfInput {
  hospital: { name: string; address?: string; phone?: string };
  patient: { name: string; hospitalNumber?: string };
  procedure: string;
  operationDate?: string | null;
  lines: ConsumableLine[];
  includeCost: boolean;
  preparedBy?: string;
  now?: Date;
}

/** The table rows as printed (also what the tests check). */
export function pdfRows(lines: ConsumableLine[], includeCost: boolean): { head: string[]; body: string[][]; foot?: string[] } {
  const head = includeCost ? ['#', 'Item', 'Size', 'Qty', 'Unit price', 'Total'] : ['#', 'Item', 'Size', 'Qty', 'Prepared'];
  const body = lines.map((l, i) => includeCost
    ? [String(i + 1), l.name, l.size?.trim() || '—', String(l.quantity), money(l.unitPrice), money(l.quantity * l.unitPrice)]
    : [String(i + 1), l.name, l.size?.trim() || '—', String(l.quantity), '']);
  return includeCost ? { head, body, foot: ['', 'Total', '', String(lines.reduce((s, l) => s + l.quantity, 0)), '', money(linesTotal(lines))] } : { head, body };
}

export function buildConsumablesPdf(i: ConsumablesPdfInput) {
  const now = i.now ?? new Date();
  const doc = createSafePDF('p', 'mm', 'a4');
  const pageW = doc.internal.pageSize.getWidth();
  let y = 18;
  doc.setFont('times', 'bold'); doc.setFontSize(14);
  doc.text(i.hospital.name.toUpperCase(), pageW / 2, y, { align: 'center' }); y += 6;
  doc.setFont('times', 'normal'); doc.setFontSize(10);
  if (i.hospital.address) { doc.text(i.hospital.address, pageW / 2, y, { align: 'center' }); y += 5; }
  if (i.hospital.phone) { doc.text(`Tel: ${i.hospital.phone}`, pageW / 2, y, { align: 'center' }); y += 5; }
  doc.setLineWidth(0.4); doc.line(20, y, pageW - 20, y); y += 8;
  doc.setFont('times', 'bold'); doc.setFontSize(13);
  doc.text(i.includeCost ? 'SURGICAL CONSUMABLES — BILL OF MATERIALS' : 'SURGICAL CONSUMABLES — LIST TO PREPARE', pageW / 2, y, { align: 'center' }); y += 8;
  doc.setFont('times', 'normal'); doc.setFontSize(11);
  doc.text(`Patient: ${i.patient.name}`, 20, y);
  doc.text(`Hospital No: ${i.patient.hospitalNumber || 'N/A'}`, pageW / 2 + 10, y); y += 6;
  const opDate = i.operationDate ? new Date(i.operationDate) : null;
  doc.text(`Procedure: ${i.procedure || 'Not set'}`, 20, y);
  doc.text(`Operation date: ${opDate && !Number.isNaN(opDate.getTime()) ? format(opDate, 'dd/MM/yyyy') : 'Not set'}`, pageW / 2 + 10, y); y += 4;

  const t = pdfRows(i.lines, i.includeCost);
  autoTable(doc, {
    startY: y + 3,
    head: [t.head],
    body: t.body,
    foot: t.foot ? [t.foot] : undefined,
    theme: 'grid',
    styles: { font: 'times', fontSize: 11, cellPadding: 2, textColor: 20, lineColor: 120, lineWidth: 0.2 },
    headStyles: { fillColor: [235, 235, 235], textColor: 20, fontStyle: 'bold' },
    footStyles: { fillColor: [245, 245, 245], textColor: 20, fontStyle: 'bold' },
    columnStyles: i.includeCost
      ? { 0: { cellWidth: 9 }, 2: { cellWidth: 30 }, 3: { cellWidth: 13, halign: 'center' }, 4: { cellWidth: 26, halign: 'right' }, 5: { cellWidth: 28, halign: 'right' } }
      : { 0: { cellWidth: 9 }, 2: { cellWidth: 35 }, 3: { cellWidth: 14, halign: 'center' }, 4: { cellWidth: 24 } },
    margin: { left: 20, right: 20 },
  });
  const endY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 20;
  let fy = Math.min(endY + 10, 270);
  doc.setFont('times', 'normal'); doc.setFontSize(10);
  if (!i.includeCost) { doc.text('Prepared by: ______________________   Checked by: ______________________', 20, fy); fy += 7; }
  doc.setFont('times', 'italic');
  doc.text(`Generated ${format(now, 'dd/MM/yyyy HH:mm')}${i.preparedBy ? ` by ${i.preparedBy}` : ''}`, pageW / 2, fy, { align: 'center' });
  return doc;
}

export const consumablesPdfFileName = (hospitalNumber: string | undefined, includeCost: boolean, now = new Date()) =>
  `Consumables_${includeCost ? 'BOM' : 'List'}_${(hospitalNumber || 'patient').replace(/[^A-Za-z0-9_-]/g, '')}_${format(now, 'yyyyMMdd')}.pdf`;
