/**
 * The investigation request as an A4 PDF. Each department (haematology,
 * ultrasound, echocardiography...) starts on its own page, with the branded
 * header, the patient panel, its tests (only those ticked, in catalogue order),
 * the requester's block and a block for that department, so each page can be
 * sent to a different laboratory or unit. Pages are numbered.
 *
 * Replaces the browser print of the page, which printed the app's header on
 * a page of its own and ran the whole catalogue of unticked tests off the page.
 */
import type jsPDF from 'jspdf';
import type { InvestigationRequestBundle, InvestigationRequestItem, Patient } from '../../types';
import { INVESTIGATION_CATALOG } from '../../services/investigationRequestService';
import { addBrandedFooter, addBrandedHeader } from '../../utils/pdfUtils';
import { PDF_FONTS } from '../../utils/pdfConfig';
import { createSafePDF } from '../../utils/pdfTextSafe';
import { patientFullName } from '../../utils/patientName';

type RGB = [number, number, number];

export interface RequestSection {
  category: string;
  title: string;
  rows: { name: string; group: string; notes: string; /** Marked URGENT beside the test (its own urgency). */ urgent: boolean }[];
}

const isUrgent = (p: string | undefined) => p === 'urgent' || p === 'stat';

/**
 * The word on a page's priority badge. A request whose tests carry their own
 * urgency shows "URGENT" when all are urgent and "URGENT: 2 OF 3" when mixed;
 * older requests show the request's priority.
 */
export function sectionPriorityWord(section: RequestSection, bundle: Pick<InvestigationRequestBundle, 'items' | 'priority'>): { word: string; urgent: boolean } {
  if (!bundle.items.some(i => i.priority)) return { word: (bundle.priority || 'routine').toUpperCase(), urgent: isUrgent(bundle.priority) };
  const u = section.rows.filter(r => r.urgent).length;
  if (!u) return { word: 'ROUTINE', urgent: false };
  return { word: u === section.rows.length ? 'URGENT' : `URGENT: ${u} OF ${section.rows.length}`, urgent: true };
}

/** "Laboratory Request — Hematology" → "Hematology". */
export function departmentTitle(title: string): string {
  return title.replace(/^.*?—\s*/, '').trim() || title;
}

const MOD_WORD: Record<string, string> = { units: 'units', side: 'Side', site: 'Site', focus: 'Focus', question: 'Question', due: 'Due' };

/** Sections a laboratory receives (samples); the rest go to imaging, cardiology or a clinic. */
const LAB_SECTIONS = new Set(['hematology', 'biochemistry', 'microbiology', 'histopathology', '']);
export const isLabSection = (category: string) => LAB_SECTIONS.has(category);

/** The clinician's extras on a test, e.g. "2 units", "Side: left". */
export function modifierText(mods: InvestigationRequestItem['modifiers']): string {
  if (!mods) return '';
  return Object.entries(mods)
    // Keys starting with "_" are for the app only (a repeat's _dueAt), never printed.
    .filter(([k, v]) => !k.startsWith('_') && v !== '' && v !== undefined && v !== null && v !== false)
    .map(([k, v]) => (k === 'units' ? `${v} ${MOD_WORD.units}` : `${MOD_WORD[k] ?? k.charAt(0).toUpperCase() + k.slice(1)}: ${v}`))
    .join(', ');
}

/** The ticked tests by department, in the order of the catalogue (unknown tests last). */
export function requestSections(bundle: Pick<InvestigationRequestBundle, 'items'>): RequestSection[] {
  const ticked = bundle.items.filter(it => it.ticked);
  const order = new Map<string, number>();
  INVESTIGATION_CATALOG.forEach((c, ci) => c.groups.forEach((g, gi) => g.items.forEach((it, ii) => order.set(it.code, ci * 1e6 + gi * 1e3 + ii))));
  const sorted = [...ticked].sort((a, b) => (order.get(a.code) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.code) ?? Number.MAX_SAFE_INTEGER));
  const out: RequestSection[] = [];
  for (const it of sorted) {
    let sec = out.find(s => s.category === it.category);
    if (!sec) {
      const cat = INVESTIGATION_CATALOG.find(c => c.category === it.category);
      sec = { category: it.category, title: cat ? departmentTitle(cat.title) : String(it.category || 'Other'), rows: [] };
      out.push(sec);
    }
    sec.rows.push({ name: it.name, group: it.group || '', notes: modifierText(it.modifiers), urgent: isUrgent(it.priority) });
  }
  return out;
}

export function ageText(dateOfBirth: Patient['dateOfBirth'] | undefined, now = new Date()): string {
  if (!dateOfBirth) return '—';
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return '—';
  let years = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) years--;
  if (years >= 2) return `${years} years`;
  const months = Math.max(0, (now.getFullYear() - dob.getFullYear()) * 12 + now.getMonth() - dob.getMonth() - (now.getDate() < dob.getDate() ? 1 : 0));
  return `${months} months`;
}

export function investigationRequestFileName(patient: Pick<Patient, 'hospitalNumber'>, bundle: Pick<InvestigationRequestBundle, 'requestDate'>): string {
  const d = new Date(bundle.requestDate);
  const day = Number.isNaN(d.getTime()) ? 'request' : d.toISOString().slice(0, 10);
  return `Investigation-request-${(patient.hospitalNumber || 'patient').replace(/[^\w-]+/g, '')}-${day}.pdf`;
}

const PRIORITY_RGB: Record<InvestigationRequestBundle['priority'], RGB> = { routine: [75, 85, 99], urgent: [180, 83, 9], stat: [185, 28, 28] };
const SIDE_WORD = { left: 'Left', right: 'Right', bilateral: 'Bilateral', na: '' } as const;

export function buildInvestigationRequestPdf(bundle: InvestigationRequestBundle, patient: Patient, opts: { hospitalName?: string; printedAt?: Date } = {}): jsPDF {
  const doc = createSafePDF('p', 'mm', 'a4');
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 15;
  const CW = W - 2 * M;
  const BOTTOM = H - 26;
  const F = PDF_FONTS.primary;
  const sections = requestSections(bundle);
  const hospitalName = opts.hospitalName || patient.hospitalName || 'AstroHEALTH Services';

  const font = (size: number, style: 'normal' | 'bold' | 'italic' = 'normal', color: RGB = [17, 24, 39]) => {
    doc.setFont(F, style); doc.setFontSize(size); doc.setTextColor(...color);
  };
  const lines = (text: string, width: number): string[] => doc.splitTextToSize(text || ' ', width) as string[];

  let y = 0;
  // ── Header and patient panel (at the top of every section's first page) ──
  const top = (subtitle: string, section?: RequestSection) => {
    y = addBrandedHeader(doc, { title: 'Investigation request', subtitle, hospitalName }, { includeDate: false });
    const badge = section ? sectionPriorityWord(section, bundle) : { word: (bundle.priority || 'routine').toUpperCase(), urgent: isUrgent(bundle.priority) };
    const pr = section && bundle.items.some(i => i.priority) ? (badge.urgent ? PRIORITY_RGB.urgent : PRIORITY_RGB.routine) : (PRIORITY_RGB[bundle.priority] ?? PRIORITY_RGB.routine);
    const prWord = badge.word;
    font(10, 'bold', [255, 255, 255]);
    const bw = doc.getTextWidth(prWord) + 8;
    doc.setFillColor(...pr);
    doc.roundedRect(W - M - bw, y - 17, bw, 7, 1.5, 1.5, 'F');
    doc.text(prWord, W - M - bw / 2, y - 12.3, { align: 'center' });

    const when = new Date(bundle.requestDate);
    const pairs: [string, string][] = [
      ['Patient', patientFullName(patient)],
      ['Hospital no.', patient.hospitalNumber || '—'],
      ['Age / sex', `${ageText(patient.dateOfBirth)} / ${patient.gender ? patient.gender.charAt(0).toUpperCase() + patient.gender.slice(1) : '—'}`],
      ['Ward', patient.ward || '—'],
      ['Requested', Number.isNaN(when.getTime()) ? '—' : when.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })],
      ['Side', SIDE_WORD[bundle.affectedSide ?? 'na'] || 'Not applicable'],
    ];
    const wide: [string, string][] = [];
    if (bundle.diagnosis?.trim()) wide.push(['Diagnosis', bundle.diagnosis.trim()]);
    if (bundle.clinicalNotes?.trim()) wide.push(['Clinical notes', bundle.clinicalNotes.trim()]);
    const colW = CW / 2;
    const labelW = 26;
    font(9.5);
    const wideLines = wide.map(([, v]) => lines(v, CW - labelW - 6));
    const panelH = 4 + Math.ceil(pairs.length / 2) * 6 + wideLines.reduce((n, l) => n + l.length * 4.4 + 1.6, 0) + 2;
    doc.setFillColor(243, 244, 246); doc.setDrawColor(209, 213, 219); doc.setLineWidth(0.2);
    doc.roundedRect(M, y, CW, panelH, 2, 2, 'FD');
    let py = y + 6;
    pairs.forEach(([k, v], i) => {
      const x = M + 3 + (i % 2) * colW;
      font(8.5, 'bold', [75, 85, 99]); doc.text(k, x, py);
      font(9.5, i === 0 ? 'bold' : 'normal'); doc.text(lines(v, colW - labelW - 6)[0], x + labelW, py);
      if (i % 2 === 1) py += 6;
    });
    if (pairs.length % 2) py += 6;
    wide.forEach(([k], i) => {
      font(8.5, 'bold', [75, 85, 99]); doc.text(k, M + 3, py);
      font(9.5, k === 'Diagnosis' ? 'bold' : 'normal');
      for (const l of wideLines[i]) { doc.text(l, M + 3 + labelW, py); py += 4.4; }
      py += 1.6;
    });
    y += panelH + 6;
  };

  // ── Tests ──
  const cols = { no: M + 2, test: M + 10, group: M + 88, notes: M + 128, box: W - M - 7.5 };
  const tableHead = () => {
    doc.setFillColor(31, 41, 55); doc.rect(M, y, CW, 7, 'F');
    font(8.5, 'bold', [255, 255, 255]);
    doc.text('#', cols.no, y + 4.8); doc.text('Test', cols.test, y + 4.8); doc.text('Panel', cols.group, y + 4.8); doc.text('Notes', cols.notes, y + 4.8);
    doc.text('Done', cols.box + 1.8, y + 4.8, { align: 'center' });
    y += 7;
  };
  const newPage = () => { doc.addPage(); y = 20; };

  // ── Requester and department blocks (on each section, so each page can go to its own department) ──
  const boxH = 34;
  const half = (CW - 6) / 2;
  const block = (x: number, title: string, rowsText: [string, string][]) => {
    doc.setDrawColor(156, 163, 175); doc.setLineWidth(0.3); doc.roundedRect(x, y, half, boxH, 2, 2, 'S');
    font(9.5, 'bold'); doc.text(title, x + 3, y + 6);
    let by = y + 12;
    for (const [k, v] of rowsText) {
      font(8.5, 'bold', [75, 85, 99]); doc.text(k, x + 3, by);
      if (v) { font(9.5); doc.text(lines(v, half - 34)[0], x + 31, by); }
      else { doc.setDrawColor(156, 163, 175); doc.setLineWidth(0.2); doc.line(x + 31, by + 0.8, x + half - 4, by + 0.8); }
      by += 5.5;
    }
  };
  const signOff = (category: string) => {
    if (y + 8 + boxH > BOTTOM) newPage(); else y += 8;
    block(M, 'Requested by', [
      ['Name', bundle.requestedByName || ''],
      ['Designation', bundle.clinicianDesignation || ''],
      ['Contact', bundle.clinicianBleep || ''],
      ['Signature', ''],
    ]);
    block(M + half + 6, isLabSection(category) ? 'For laboratory use' : 'For department use', isLabSection(category)
      ? [['Received (date/time)', ''], ['Received by', ''], ['Sample condition', ''], ['Lab number', '']]
      : [['Received (date/time)', ''], ['Received by', ''], ['Appointment', ''], ['Report number', '']]);
    y += boxH;
  };

  sections.forEach((s, si) => {
    if (si > 0) doc.addPage();
    const many = sections.length > 1 ? ` · request ${si + 1} of ${sections.length}` : '';
    top(`${s.title}: ${s.rows.length} test${s.rows.length === 1 ? '' : 's'}${many}`, s);
    font(12, 'bold'); doc.text('Tests requested', M, y); y += 4;
    tableHead();
    const deptBar = (cont: boolean) => {
      doc.setFillColor(224, 231, 255); doc.rect(M, y, CW, 6.5, 'F');
      font(9.5, 'bold', [30, 27, 75]);
      doc.text(`${s.title}${cont ? ' (continued)' : ''}`, M + 2, y + 4.5);
      font(8.5, 'normal', [55, 65, 81]);
      doc.text(`${s.rows.length} test${s.rows.length === 1 ? '' : 's'}`, W - M - 2, y + 4.5, { align: 'right' });
      y += 6.5;
    };
    deptBar(false);
    s.rows.forEach((r, i) => {
      font(9.5);
      const tl = lines(r.name, cols.group - cols.test - 3);
      font(8.5);
      const gl = lines(r.group, cols.notes - cols.group - 3);
      const nl = [...(r.urgent ? ['URGENT'] : []), ...(r.notes ? lines(r.notes, cols.box - cols.notes - 4) : [])];
      const rh = Math.max(tl.length * 4, gl.length * 3.5, nl.length * 3.5) + 1.6;
      if (y + rh > BOTTOM) { newPage(); tableHead(); deptBar(true); }
      if (i % 2) { doc.setFillColor(249, 250, 251); doc.rect(M, y, CW, rh, 'F'); }
      font(8.5, 'normal', [107, 114, 128]); doc.text(String(i + 1), cols.no, y + 3.9);
      font(9.5); tl.forEach((l, j) => doc.text(l, cols.test, y + 3.9 + j * 4));
      font(8.5, 'normal', [75, 85, 99]); gl.forEach((l, j) => doc.text(l, cols.group, y + 3.8 + j * 3.5));
      nl.forEach((l, j) => {
        if (r.urgent && j === 0) font(8.5, 'bold', PRIORITY_RGB.stat); else font(8.5, 'italic');
        doc.text(l, cols.notes, y + 3.8 + j * 3.5);
      });
      doc.setDrawColor(107, 114, 128); doc.setLineWidth(0.25); doc.rect(cols.box, y + 1, 3.4, 3.4);
      doc.setDrawColor(229, 231, 235); doc.setLineWidth(0.2); doc.line(M, y + rh, W - M, y + rh);
      y += rh;
    });
    signOff(s.category);
  });
  if (!sections.length) {
    top('No tests requested');
    font(9.5, 'italic', [107, 114, 128]); doc.text('No tests ticked on this request.', M + 2, y + 5); y += 8;
    signOff('');
  }

  // ── Footer on every page ──
  const pages = doc.getNumberOfPages();
  const printed = (opts.printedAt ?? new Date()).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    addBrandedFooter(doc, p, pages, `Request ${bundle.id.slice(0, 8).toUpperCase()} · printed ${printed}`);
  }
  return doc;
}
