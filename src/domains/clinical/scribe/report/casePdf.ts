/**
 * The Clinical Case Summary PDF: the case analysis on the practice's branded
 * paper (pdfUtils house style), for the notes, a colleague or a handover.
 *
 * Built with createBrandedPDF (createSafePDF underneath, so every string is
 * made WinAnsi-safe: trends are written as words, never arrows). Vital-sign
 * trend charts are drawn with jsPDF lines. Works in node for tests.
 */
import type jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format } from 'date-fns';
import { addBrandedFooter, createBrandedPDF, PDF_COLORS } from '../../../../utils/pdfUtils';
import { PDF_FONTS, PDF_MARGINS } from '../../../../utils/pdfConfig';
import { SEVERITY_LABEL } from '../../../clinician-assistant/services/engine/types';
import { REC_GROUPS, type CaseAnalysis, type Severity, type VitalRow } from './types';
import { fmtVal, normalRange, VITAL_META } from './vitalsTrend';
import { fileSafe } from './letter';

type Doc = jsPDF & { lastAutoTable?: { finalY: number } };
type RGB = [number, number, number];

export interface Letterhead { name: string; address?: string; city?: string; state?: string; phone?: string; email?: string; website?: string; logo?: string }
export interface PdfAuthor { name: string; qualifications?: string; mdcn?: string; specialty?: string; phone?: string; email?: string; signatureDataUrl?: string; footer?: string }
export interface PdfPatient { name: string; hospitalNumber: string; ageYears: number | null; ageText: string; sex: string }

export interface CaseSummaryPdfInput {
  analysis: CaseAnalysis;
  patient: PdfPatient;
  letterhead: Letterhead;
  author: PdfAuthor;
  comment?: string;
  now: Date;
}

export const SEV_COLOUR: Record<Severity, RGB> = {
  normal: [22, 128, 61], minor: [37, 99, 235], moderate: [180, 120, 0], significant: [217, 95, 2], critical: [200, 30, 30], 'life-threatening': [150, 0, 60],
};

export const engineLabel = (a: CaseAnalysis) => (a.engine === 'claude' ? 'Assisted' : 'App rules');

export function caseSummaryFileName(hospitalNumber: string, now: Date): string {
  return `Case_Summary_${fileSafe(hospitalNumber || 'patient')}_${format(now, 'yyyy-MM-dd')}.pdf`;
}

const trendWord = (r: VitalRow) => {
  if (r.direction === 'insufficient') return 'single reading';
  const ch = r.change72h ?? r.changeAll;
  const d = VITAL_META[r.key].decimals;
  return ch ? `${r.direction} (${ch.abs > 0 ? '+' : ''}${ch.abs.toFixed(d)} since ${format(new Date(ch.fromAt), 'd MMM HH:mm')})` : r.direction;
};

const FLAG_WORD: Record<string, string> = { normal: 'normal', low: 'LOW', high: 'HIGH', critical_low: 'CRITICAL LOW', critical_high: 'CRITICAL HIGH' };

export function buildCaseSummaryPdf(input: CaseSummaryPdfInput): jsPDF {
  const { analysis: a, patient, letterhead, author, now } = input;
  const { doc: d0, yPos } = createBrandedPDF(
    { title: 'Clinical Case Summary', subtitle: `Prepared ${format(now, 'd MMMM yyyy, HH:mm')} by ${author.name || 'the clinician'} · Medical Scribe (${engineLabel(a)})`, hospitalName: letterhead.name, hospitalPhone: letterhead.phone, hospitalEmail: letterhead.email },
    { name: patient.name, hospitalNumber: patient.hospitalNumber || 'Not recorded', age: patient.ageYears ?? undefined, gender: patient.sex },
  );
  const doc = d0 as Doc;
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const L = PDF_MARGINS.left, R = W - PDF_MARGINS.right, CW = R - L;
  const BOTTOM = H - 25;
  let y = yPos - 10;

  const ensure = (h: number) => { if (y + h > BOTTOM) { doc.addPage(); y = PDF_MARGINS.top + 4; } };
  const font = (size: number, style: 'normal' | 'bold' | 'italic' = 'normal', colour: RGB = [0, 0, 0]) => { doc.setFont(PDF_FONTS.primary, style); doc.setFontSize(size); doc.setTextColor(...colour); };
  const para = (text: string, opts: { size?: number; style?: 'normal' | 'bold' | 'italic'; colour?: RGB; indent?: number; gap?: number } = {}) => {
    const size = opts.size ?? 10; const indent = opts.indent ?? 0;
    font(size, opts.style ?? 'normal', opts.colour ?? [0, 0, 0]);
    const lines = doc.splitTextToSize(text, CW - indent - 2) as string[];
    const lh = size * 0.42;
    for (const l of lines) { ensure(lh); doc.text(l, L + indent, y + lh * 0.8); y += lh; }
    y += opts.gap ?? 1;
  };
  const bullet = (text: string, opts: { size?: number; colour?: RGB; indent?: number } = {}) => {
    const size = opts.size ?? 10; const ind = (opts.indent ?? 0) + 4;
    font(size, 'normal', opts.colour ?? [0, 0, 0]);
    const lines = doc.splitTextToSize(text, CW - ind - 2) as string[];
    const lh = size * 0.42;
    lines.forEach((l, i) => { ensure(lh); if (i === 0) doc.text('-', L + ind - 3.5, y + lh * 0.8); doc.text(l, L + ind, y + lh * 0.8); y += lh; });
    y += 0.6;
  };
  const heading = (title: string) => {
    ensure(14);
    y += 2;
    font(12, 'bold', PDF_COLORS.primaryDark as RGB);
    doc.text(title, L, y + 4);
    doc.setDrawColor(...(PDF_COLORS.primary as RGB)); doc.setLineWidth(0.4); doc.line(L, y + 5.5, R, y + 5.5);
    y += 9;
  };
  const box = (title: string, body: () => void, fill: RGB, border: RGB, titleColour: RGB) => {
    // Measure by drawing into a scratch run is costly; estimate generously and draw the frame after.
    ensure(20);
    const page = doc.getNumberOfPages();
    const top = y;
    y += 2;
    font(10.5, 'bold', titleColour);
    doc.text(title, L + 3, y + 4);
    y += 6.5;
    const startPage = page;
    body();
    y += 1.5;
    if (doc.getNumberOfPages() === startPage) {
      doc.setDrawColor(...border); doc.setLineWidth(0.6);
      // Fill behind the text is not possible after drawing; a coloured left bar and frame mark the box instead.
      doc.setFillColor(...fill);
      doc.rect(L, top, 2, y - top, 'F');
      doc.rect(L, top, CW, y - top, 'S');
    }
    y += 3;
  };

  // ── Bottom line ──
  box(`Clinical bottom line — overall: ${SEVERITY_LABEL[a.overallSeverity]}`, () => {
    para(a.headline, { size: 11, style: 'bold', indent: 3 });
    para(`Setting: ${a.snapshot.setting}`, { size: 9, colour: [60, 60, 60], indent: 3 });
  }, SEV_COLOUR[a.overallSeverity], SEV_COLOUR[a.overallSeverity], SEV_COLOUR[a.overallSeverity]);

  // ── Critical alerts ──
  if (a.criticalAlerts.length) {
    box(`Critical alerts — act now (${a.criticalAlerts.length})`, () => {
      for (const al of a.criticalAlerts) {
        para(`${al.title}${al.origin === 'from App rules' ? ' [from App rules]' : ''} (${SEVERITY_LABEL[al.severity]})`, { style: 'bold', colour: [150, 0, 0], indent: 3, gap: 0.2 });
        if (al.detail && al.detail !== al.title) para(al.detail, { size: 9.5, indent: 6, gap: 0.2 });
        if (al.evidence.length) para(`Evidence: ${al.evidence.slice(0, 5).join('; ')}`, { size: 8.5, style: 'italic', colour: [90, 90, 90], indent: 6 });
      }
    }, [200, 30, 30], [200, 30, 30], [170, 0, 0]);
  }

  // ── Snapshot ──
  heading('Patient snapshot');
  const snap: [string, string][] = [
    ['Age / sex', `${a.snapshot.ageText} / ${a.snapshot.sex}`],
    ['Setting', a.snapshot.setting],
    ['Diagnoses', a.snapshot.diagnoses.join('; ') || 'None documented'],
    ['Allergies', a.snapshot.allergies],
    ['Current medicines', a.snapshot.medications.join('; ') || 'None on record'],
    ...(a.snapshot.wounds.length ? [['Wounds', a.snapshot.wounds.join('; ')] as [string, string]] : []),
  ];
  autoTable(doc, {
    startY: y, margin: { left: L, right: PDF_MARGINS.right, bottom: 26 }, theme: 'plain',
    styles: { font: PDF_FONTS.primary, fontSize: 9.5, cellPadding: 1.2, textColor: [0, 0, 0] },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 36 } },
    body: snap,
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 3;

  // ── Problems ──
  if (a.problems.length) {
    heading('Problem list');
    a.problems.forEach((p, i) => {
      para(`${i + 1}. ${p.title} — ${p.status}${p.trajectory !== 'unknown' ? `, ${p.trajectory}` : ''}`, { style: 'bold', gap: 0.2 });
      if (p.evidence.length) para(p.evidence.join('; '), { size: 8.5, style: 'italic', colour: [90, 90, 90], indent: 5 });
    });
  }

  // ── Vital signs ──
  heading('Vital signs and trends');
  if (a.vitals.rows.length) {
    autoTable(doc, {
      startY: y, margin: { left: L, right: PDF_MARGINS.right, bottom: 26 }, theme: 'grid',
      headStyles: { fillColor: [235, 238, 250], textColor: [0, 0, 0], fontStyle: 'bold' },
      styles: { font: PDF_FONTS.primary, fontSize: 8.5, cellPadding: 1.2, textColor: [0, 0, 0], lineColor: [200, 200, 200] },
      head: [['Parameter', 'Latest', 'When', 'Normal', 'Range seen', 'Trend (72 h)', 'Flag']],
      body: a.vitals.rows.map(r => [r.label, fmtVal(r.key, r.latest), format(new Date(r.latestAt), 'd MMM HH:mm'), r.range,
        r.count > 1 ? `${r.min}–${r.max} (${r.count})` : '1 reading', trendWord(r), FLAG_WORD[r.flag]]),
      didParseCell: c => { if (c.section === 'body' && c.column.index === 6 && c.cell.raw !== 'normal') { c.cell.styles.textColor = String(c.cell.raw).startsWith('CRITICAL') ? [200, 0, 0] : [180, 90, 0]; c.cell.styles.fontStyle = 'bold'; } },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 3;
    for (const s of a.vitals.scores) bullet(s.text, { size: 9.5, colour: s.severity && ['critical', 'life-threatening', 'significant'].includes(s.severity) ? [170, 0, 0] : [0, 0, 0] });
    drawVitalCharts();
    if (a.vitals.statements.length) {
      font(10, 'bold'); ensure(6); doc.text('Interpretation', L, y + 4); y += 6;
      for (const s of a.vitals.statements.slice(0, 16)) bullet(s.text, { size: 9.5 });
    }
  } else para('No vital signs on record.');

  // ── Laboratory ──
  heading('Laboratory results (abnormal first)');
  if (a.labs.rows.length) {
    autoTable(doc, {
      startY: y, margin: { left: L, right: PDF_MARGINS.right, bottom: 26 }, theme: 'grid',
      headStyles: { fillColor: [235, 238, 250], textColor: [0, 0, 0], fontStyle: 'bold' },
      styles: { font: PDF_FONTS.primary, fontSize: 8.5, cellPadding: 1.2, textColor: [0, 0, 0], lineColor: [200, 200, 200] },
      head: [['Test', 'Result', 'Unit', 'Reference', 'Flag', 'Trend', 'Date']],
      body: a.labs.rows.slice(0, 40).map(r => [r.label, r.latest, r.unit, r.range, FLAG_WORD[r.flag] ?? r.flag, r.trend, format(new Date(r.at), 'd MMM yy')]),
      didParseCell: c => { if (c.section === 'body' && c.column.index === 4 && c.cell.raw !== 'normal') { c.cell.styles.textColor = String(c.cell.raw).startsWith('CRITICAL') ? [200, 0, 0] : [180, 90, 0]; c.cell.styles.fontStyle = 'bold'; } },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 3;
    for (const s of a.labs.statements.slice(0, 14)) bullet(s.text, { size: 9.5 });
    if (a.labs.impression.length) { para('Laboratory engine impression', { style: 'bold', size: 10 }); a.labs.impression.slice(0, 5).forEach(t => bullet(t, { size: 9 })); }
  } else para('No laboratory results on record.');

  // ── Correlations ──
  if (a.correlations.length) {
    heading('Analysis — signs, vital signs and results together');
    for (const c of a.correlations) {
      para(`${c.title} (${SEVERITY_LABEL[c.severity]})`, { style: 'bold', colour: SEV_COLOUR[c.severity], gap: 0.3 });
      para(c.narrative, { size: 9.5, indent: 3, gap: 0.3 });
      if (c.evidence.length) para(`Evidence: ${c.evidence.slice(0, 6).join('; ')}`, { size: 8.5, style: 'italic', colour: [90, 90, 90], indent: 3, gap: 0.3 });
      if (c.basis) para(`Basis: ${c.basis}`, { size: 8.5, style: 'italic', colour: [90, 90, 90], indent: 3, gap: 0.3 });
      c.actions.slice(0, 6).forEach(x => bullet(x, { size: 9.5, indent: 3 }));
      y += 1;
    }
  }

  // ── Symptoms and signs ──
  const ss = a.symptomsAndSigns;
  if (ss.complaints.length || ss.redFlags.length || ss.present.length || ss.statements.length) {
    heading('Symptoms and signs');
    if (ss.complaints.length) para(`Presenting complaints: ${ss.complaints.join('; ')}`, { size: 9.5 });
    if (ss.redFlags.length) para(`Red flags: ${ss.redFlags.join('; ')}`, { size: 9.5, colour: [170, 0, 0] });
    if (ss.present.length) para(`Present: ${ss.present.join('; ')}`, { size: 9.5 });
    if (ss.absent.length) para(`Documented negatives: ${ss.absent.join('; ')}`, { size: 9, colour: [70, 70, 70] });
    if (a.engine === 'claude') ss.statements.forEach(s => bullet(s.text, { size: 9.5 }));
  }

  // ── Differentials ──
  if (a.differentials.length) {
    heading('Differential diagnosis');
    autoTable(doc, {
      startY: y, margin: { left: L, right: PDF_MARGINS.right, bottom: 26 }, theme: 'grid',
      headStyles: { fillColor: [235, 238, 250], textColor: [0, 0, 0], fontStyle: 'bold' },
      styles: { font: PDF_FONTS.primary, fontSize: 8.5, cellPadding: 1.2, textColor: [0, 0, 0], lineColor: [200, 200, 200] },
      columnStyles: { 0: { cellWidth: 44, fontStyle: 'bold' }, 1: { cellWidth: 20 } },
      head: [['Diagnosis', 'Likelihood', 'For', 'Against / not yet documented']],
      body: a.differentials.map(dd => [`${dd.diagnosis}${dd.dangerous ? ' (cannot-miss)' : ''}`, dd.likelihood, dd.for.join('; '), [...dd.against, ...dd.undocumented.map(u => `not documented: ${u}`)].join('; ')]),
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 3;
  }

  // ── Recommendations ──
  heading('Recommendations (suggestions for the treating clinician)');
  for (const g of REC_GROUPS) {
    const xs = a.recommendations[g.key];
    if (!xs.length) continue;
    para(g.label, { style: 'bold', size: 10, colour: g.key === 'immediate' ? [170, 0, 0] : [0, 0, 0], gap: 0.3 });
    xs.forEach(x => bullet(x, { size: 9.5 }));
  }

  if (a.uncertainty?.length) {
    heading('Uncertainty and what would change the assessment');
    a.uncertainty.forEach(x => bullet(x, { size: 9.5 }));
  }
  if (a.dataGaps.length || a.assumptions.length) {
    heading('Data gaps and assumptions');
    a.dataGaps.forEach(x => bullet(`Gap: ${x}`, { size: 9 }));
    a.assumptions.forEach(x => bullet(`Assumption: ${x}`, { size: 9, colour: [70, 70, 70] }));
  }
  if (a.sources.length) {
    heading('Records used');
    a.sources.forEach(s => bullet(`${s.label}: ${s.detail}`, { size: 8.5, colour: [70, 70, 70] }));
  }

  // ── Comment and signature ──
  if (input.comment?.trim()) {
    heading("Clinician's comment");
    para(input.comment.trim(), { size: 10 });
  }
  ensure(38);
  y += 4;
  font(10, 'normal');
  doc.text(`Reviewed and signed: ${format(now, 'd MMMM yyyy')}`, L, y + 4);
  y += 6;
  if (author.signatureDataUrl) {
    try { doc.addImage(author.signatureDataUrl, 'PNG', L, y, 40, 14); y += 15; } catch { y += 2; }
  } else { doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.3); doc.line(L, y + 10, L + 60, y + 10); y += 12; }
  font(10.5, 'bold'); doc.text(author.name || 'Clinician', L, y + 4); y += 5;
  font(9.5);
  if (author.qualifications) { doc.text(author.qualifications, L, y + 4); y += 4.5; }
  if (author.specialty) { doc.text(author.specialty, L, y + 4); y += 4.5; }
  if (author.mdcn) { doc.text(`MDCN Reg. No. ${author.mdcn}`, L, y + 4); y += 4.5; }

  // ── Footer on every page ──
  const total = doc.getNumberOfPages();
  // The report is always signed (above), so the footer says so rather than calling it decision support.
  const footer = `Prepared with the AstroHEALTH Medical Scribe (${engineLabel(a)}); reviewed and signed by ${author.name || 'the clinician'}.`;
  for (let i = 1; i <= total; i++) { doc.setPage(i); addBrandedFooter(doc, i, total, footer); }
  doc.setPage(total);
  return doc;

  // ── Small-multiple trend charts for the key parameters ──
  function drawVitalCharts() {
    const keys = ['temperature', 'pulse', 'rr', 'sbp', 'spo2', 'glucose'] as const;
    const rows = keys.map(k => a.vitals.rows.find(r => r.key === k)).filter((r): r is VitalRow => !!r && r.points.length >= 2);
    if (!rows.length) return;
    const cols = 3, gap = 4, cw = (CW - gap * (cols - 1)) / cols, ch = 30;
    font(10, 'bold'); ensure(8 + ch); doc.text('Trends', L, y + 4); y += 6;
    for (let i = 0; i < rows.length; i += cols) {
      ensure(ch + 4);
      rows.slice(i, i + cols).forEach((r, j) => chart(r, L + j * (cw + gap), y, cw, ch));
      y += ch + 4;
    }
  }

  function chart(r: VitalRow, x: number, top: number, w: number, h: number) {
    const pts = r.points.slice(-30);
    const band = normalRange(r.key, patient.ageYears);
    const vals = pts.map(p => p.v);
    let lo = Math.min(...vals, band.low ?? Infinity), hi = Math.max(...vals, band.high ?? -Infinity);
    if (!Number.isFinite(lo)) lo = Math.min(...vals);
    if (!Number.isFinite(hi)) hi = Math.max(...vals);
    const pad = (hi - lo) * 0.12 || Math.abs(hi) * 0.05 || 1;
    lo -= pad; hi += pad;
    const px = { l: x + 9, r: x + w - 2, t: top + 6, b: top + h - 4 };
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;
    const X = (t: number) => px.l + ((t - t0) / Math.max(1, t1 - t0)) * (px.r - px.l);
    const Y = (v: number) => px.b - ((v - lo) / (hi - lo)) * (px.b - px.t);
    doc.setDrawColor(190, 190, 190); doc.setLineWidth(0.2); doc.rect(x, top, w, h, 'S');
    if (band.low != null || band.high != null) {
      const yTop = Y(Math.min(hi, band.high ?? hi)), yBot = Y(Math.max(lo, band.low ?? lo));
      doc.setFillColor(225, 245, 230); doc.rect(px.l, yTop, px.r - px.l, Math.max(0.5, yBot - yTop), 'F');
    }
    font(7.5, 'bold'); doc.text(`${r.label} (${r.unit})`, x + 2, top + 4);
    font(6.5, 'normal', [90, 90, 90]);
    doc.text(String(Math.round(hi * 10) / 10), x + 1, px.t + 2);
    doc.text(String(Math.round(lo * 10) / 10), x + 1, px.b);
    doc.text(format(new Date(t0), 'd MMM'), px.l, top + h - 0.8);
    doc.text(format(new Date(t1), 'd MMM'), px.r, top + h - 0.8, { align: 'right' });
    const colour = SEV_COLOUR[r.flag.startsWith('critical') ? 'critical' : r.flag !== 'normal' ? 'significant' : 'normal'];
    doc.setDrawColor(...colour); doc.setLineWidth(0.5);
    for (let k = 1; k < pts.length; k++) doc.line(X(pts[k - 1].t), Y(pts[k - 1].v), X(pts[k].t), Y(pts[k].v));
    doc.setFillColor(...colour);
    for (const p of pts) doc.circle(X(p.t), Y(p.v), 0.6, 'F');
    doc.setTextColor(0, 0, 0);
  }
}
