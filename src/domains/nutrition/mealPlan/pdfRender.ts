/**
 * Lays out the 7-day meal-plan PDF model (pdfModel.ts) on A4 with the app's
 * PDF helpers: createSafePDF (text made safe for the standard fonts), the
 * branded header and footer, jspdf-autotable tables. No content is decided
 * here; everything printed comes from the model.
 */

import type jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { createSafePDF } from '../../../utils/pdfTextSafe';
import { addBrandedFooter, addBrandedHeader } from '../../../utils/pdfUtils';
import type { MealPlanPdfModel } from './pdfModel';

const M = 12;
const GREEN: [number, number, number] = [22, 101, 52];
const LIGHT: [number, number, number] = [240, 247, 242];

type Doc = jsPDF & { lastAutoTable?: { finalY: number } };

const fmt = (n: number | null) => (n === null ? '–' : String(Math.round(n * 10) / 10));

function heading(doc: Doc, y: number, text: string): number {
  y = room(doc, y + 3, 14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...GREEN);
  doc.text(text, M, y);
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'normal');
  return y + 5;
}

function room(doc: Doc, y: number, need: number): number {
  const h = doc.internal.pageSize.getHeight();
  if (y + need > h - 24) { doc.addPage(); return 16; }
  return y;
}

function para(doc: Doc, y: number, text: string, size = 8.5, bullet = false): number {
  const w = doc.internal.pageSize.getWidth() - 2 * M - (bullet ? 4 : 0);
  doc.setFontSize(size);
  const lines = doc.splitTextToSize(text, w) as string[];
  y = room(doc, y, lines.length * size * 0.42 + 1);
  if (bullet) doc.text('•', M, y);
  doc.text(lines, M + (bullet ? 4 : 0), y);
  return y + lines.length * size * 0.42 + 1.2;
}

function keyValues(doc: Doc, y: number, rows: [string, string][]): number {
  autoTable(doc, {
    startY: y, margin: { left: M, right: M, bottom: 26, top: 14 }, theme: 'plain',
    body: rows.map(([k, v]) => [k, v]),
    styles: { fontSize: 8.5, cellPadding: 1 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 34 } },
  });
  return (doc.lastAutoTable?.finalY ?? y) + 3;
}

export function renderMealPlanPdf(model: MealPlanPdfModel): jsPDF {
  const doc = createSafePDF('p', 'mm', 'a4') as Doc;
  let y = addBrandedHeader(doc, { title: model.title, subtitle: model.subtitle, hospitalName: model.practice.name, hospitalPhone: model.practice.phone, hospitalEmail: model.practice.email }, { includeDate: false });

  // Notice band: amber "draft" until approved, then green "approved by".
  if (model.approvedLine) { doc.setFillColor(232, 245, 233); doc.setDrawColor(46, 125, 50); }
  else { doc.setFillColor(255, 248, 225); doc.setDrawColor(217, 119, 6); }
  doc.setFontSize(8);
  const noticeLines = doc.splitTextToSize(model.approvedLine ?? `${model.draftNotice} ${model.decisionSupport}`, doc.internal.pageSize.getWidth() - 2 * M - 4) as string[];
  doc.roundedRect(M, y - 3, doc.internal.pageSize.getWidth() - 2 * M, noticeLines.length * 3.5 + 3, 1.5, 1.5, 'FD');
  doc.text(noticeLines, M + 2, y + 1);
  y += noticeLines.length * 3.5 + 7;

  for (const a of model.adjustments) {
    doc.setFont('helvetica', 'bold'); doc.setTextColor(180, 40, 20);
    y = para(doc, y, a, 9);
    doc.setFont('helvetica', 'normal'); doc.setTextColor(0, 0, 0);
  }
  y = heading(doc, y, 'Patient');
  y = keyValues(doc, y, [...model.patientLines, ['Date', model.dateLine]]);
  y = heading(doc, y, 'Daily targets');
  y = keyValues(doc, y, model.targets);
  y = heading(doc, y, 'Week at a glance');
  y = keyValues(doc, y, model.weekly);
  autoTable(doc, {
    startY: y, margin: { left: M, right: M, bottom: 26, top: 14 }, theme: 'grid',
    head: [['Day', 'kcal', 'Target', '% energy', 'Protein g', 'Target g', '% protein', 'Checks']],
    body: model.days.map(d => [d.label, d.totals.kcal, d.targets.kcal, `${d.percent.kcal}%`, fmt(d.totals.proteinG), fmt(d.targets.proteinG), `${d.percent.protein}%`, d.checksPassed ? 'passed' : 'see day']),
    styles: { fontSize: 8, cellPadding: 1.2 }, headStyles: { fillColor: GREEN, textColor: 255 },
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 4;

  // One page (or more) per day
  for (const d of model.days) {
    doc.addPage();
    y = 16;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...GREEN);
    doc.text(d.label, M, y);
    doc.setFontSize(9); doc.setTextColor(0, 0, 0); doc.setFont('helvetica', 'normal');
    doc.text(`Target ${d.targets.kcal} kcal · protein at least ${fmt(d.targets.proteinG)} g`, doc.internal.pageSize.getWidth() - M, y, { align: 'right' });
    y += 4;
    const body: (string | number | { content: string; colSpan?: number; styles?: Record<string, unknown> })[][] = [];
    for (const m of d.meals) {
      body.push([{ content: `${m.label}  (${m.time})`, colSpan: 9, styles: { fontStyle: 'bold', fillColor: LIGHT } }]);
      for (const r of m.rows) {
        body.push([r.item, r.quantity, r.grams, r.household, r.kcal, fmt(r.proteinG), fmt(r.carbohydrateG), fmt(r.fatG), fmt(r.fibreG)]);
        if (r.preparation) body.push([{ content: `Ingredients (raw): ${r.preparation}`, colSpan: 9, styles: { fontSize: 6.8, textColor: 80, fontStyle: 'italic' } }]);
      }
      body.push([{ content: `${m.label} total`, colSpan: 4, styles: { fontStyle: 'bold', halign: 'right' } },
        { content: String(m.totals.kcal), styles: { fontStyle: 'bold' } }, { content: fmt(m.totals.proteinG), styles: { fontStyle: 'bold' } },
        { content: fmt(m.totals.carbohydrateG), styles: { fontStyle: 'bold' } }, { content: fmt(m.totals.fatG), styles: { fontStyle: 'bold' } },
        { content: fmt(m.totals.fibreG), styles: { fontStyle: 'bold' } }]);
    }
    body.push([{ content: 'DAY TOTAL', colSpan: 4, styles: { fontStyle: 'bold', halign: 'right', fillColor: [220, 237, 225] } },
      ...[String(d.totals.kcal), fmt(d.totals.proteinG), fmt(d.totals.carbohydrateG), fmt(d.totals.fatG), fmt(d.totals.fibreG)].map(c => ({ content: c, styles: { fontStyle: 'bold', fillColor: [220, 237, 225] } }))]);
    body.push([{ content: 'Target / % achieved', colSpan: 4, styles: { halign: 'right' } },
      `${d.targets.kcal} / ${d.percent.kcal}%`, `${fmt(d.targets.proteinG)} / ${d.percent.protein}%`, '', '', '']);
    autoTable(doc, {
      startY: y, margin: { left: M, right: M, bottom: 26, top: 14 }, theme: 'grid',
      head: [['Food', 'Amount', 'Weight', 'Household measure', 'kcal', 'Protein g', 'Carbs g', 'Fat g', 'Fibre g']],
      body: body as never,
      styles: { fontSize: 7.4, cellPadding: 1.1, valign: 'middle' },
      headStyles: { fillColor: GREEN, textColor: 255, fontSize: 7.6 },
      columnStyles: { 0: { cellWidth: 38 }, 1: { cellWidth: 20 }, 2: { cellWidth: 24 }, 3: { cellWidth: 40 }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' } },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 3;
    if (d.water) y = para(doc, y, d.water, 8.5);
    if (d.tube) {
      y = heading(doc, y, 'Tube feeds');
      if (d.tube.foods.length) {
        autoTable(doc, {
          startY: y, margin: { left: M, right: M, bottom: 26, top: 14 }, theme: 'grid',
          head: [["The day's food (cook and blend)", 'For the day', "One feed's share", 'First']],
          body: d.tube.foods,
          styles: { fontSize: 7.6, cellPadding: 1.1 }, headStyles: { fillColor: GREEN, textColor: 255 },
        });
        y = (doc.lastAutoTable?.finalY ?? y) + 3;
      }
      for (const l of d.tube.lines) y = para(doc, y, l, 8.5, true);
      y = para(doc, y, d.tube.feeds, 8.5);
    }
    if (!d.checksPassed) for (const f of d.failures) y = para(doc, y, `Check: ${f}`, 8, true);
  }

  // Feeding instructions (tube, or swallowing)
  if (model.feedingSections.length) {
    doc.addPage();
    y = 16;
    if (model.feedingDraftNote) { doc.setTextColor(180, 40, 20); y = para(doc, y, model.feedingDraftNote, 8.5); doc.setTextColor(0, 0, 0); }
    for (const s of model.feedingSections) {
      y = heading(doc, y, s.draft ? `${s.heading} (draft)` : s.heading);
      for (const l of s.lines) y = para(doc, y, l, 8.5, true);
    }
  }

  // Shopping list
  doc.addPage();
  y = 16;
  if (model.shopping.length) {
  y = heading(doc, 16, 'Shopping list for the week');
  y = para(doc, y, 'Edible weights for all 7 days. Buy a little extra for peel, bones, shells and waste. Market measures are approximate.', 8);
  autoTable(doc, {
    startY: y, margin: { left: M, right: M, bottom: 26, top: 14 }, theme: 'grid',
    head: [['Item', 'Quantity', 'Pieces / market measure', 'Used in']],
    body: model.shopping.map(s => [s.standIn ? `${s.name} (or ${s.standIn})` : s.name, s.basis === 'cooked' ? `${s.quantity} (cooked)` : s.quantity, [s.pieces, s.marketUnit].filter(Boolean).join('; '), s.usedIn.join(', ')]),
    styles: { fontSize: 7.4, cellPadding: 1.1 }, headStyles: { fillColor: GREEN, textColor: 255 },
    columnStyles: { 0: { cellWidth: 58 }, 1: { cellWidth: 22 }, 2: { cellWidth: 45 } },
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 4;
  }

  // Recipes
  if (model.recipes.length) {
    y = heading(doc, y, 'Recipes used this week: raw ingredients for ONE portion');
    autoTable(doc, {
      startY: y, margin: { left: M, right: M, bottom: 26, top: 14 }, theme: 'grid',
      head: [['Dish', 'Portion', 'Portions this week', 'Ingredients per portion (raw, edible)']],
      body: model.recipes.map(r => [r.igboName && r.igboName !== r.name ? `${r.name} (${r.igboName})` : r.name, r.portionLabel, String(r.portionsInWeek),
        r.perPortion.map(i => `${i.name} ${i.grams} g`).join('; ')]),
      styles: { fontSize: 7.2, cellPadding: 1.1 }, headStyles: { fillColor: GREEN, textColor: 255 },
      columnStyles: { 0: { cellWidth: 34 }, 1: { cellWidth: 22 }, 2: { cellWidth: 18 } },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 4;
  }

  if (model.preparationNotes.length) {
    y = heading(doc, y, 'Preparation notes');
    for (const n of model.preparationNotes) y = para(doc, y, n, 8.5, true);
  }
  if (model.tips.length) { y = heading(doc, y + 1, 'Tips'); for (const n of model.tips) y = para(doc, y, n, 8.5, true); }
  y = heading(doc, y + 1, 'Contact the clinic if');
  for (const n of model.warningSigns) y = para(doc, y, n, 8.5, true);
  y = para(doc, y + 1, model.reviewLine, 9);
  if (model.planWarnings.length) { y = heading(doc, y + 1, 'Notes for the clinician'); for (const n of model.planWarnings) y = para(doc, y, n, 7.5, true); }
  if (model.derivation.length) { y = heading(doc, y + 1, 'How the targets were set'); for (const n of model.derivation) y = para(doc, y, n, 7.5, true); }

  y = heading(doc, y + 2, 'Sign-off');
  for (const s of model.signOff) y = para(doc, y + 1, s, 9);
  if (model.decisionSupport) y = para(doc, y + 2, model.decisionSupport, 7.5);
  y = para(doc, y, model.acknowledgement, 7.5);
  para(doc, y, model.versions, 6.5);

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    addBrandedFooter(doc, i, n, model.acknowledgement);
  }
  return doc;
}

/** Download in the browser. */
export function downloadMealPlanPdf(model: MealPlanPdfModel): void {
  renderMealPlanPdf(model).save(model.fileName);
}

/** Share through the app's WhatsApp / share-sheet pattern. */
export async function shareMealPlanPdf(model: MealPlanPdfModel, phone?: string): Promise<void> {
  const { sharePDFOnWhatsApp } = await import('../../../utils/whatsappShareUtils');
  const blob = renderMealPlanPdf(model).output('blob');
  await sharePDFOnWhatsApp(blob, model.fileName, phone);
}
