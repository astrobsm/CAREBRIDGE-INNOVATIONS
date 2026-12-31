/**
 * The outcome audit as files: the same tables go to the PDF (jsPDF +
 * autotable) and to an Excel workbook. The workbook is written here as a plain
 * .xlsx (Office Open XML in an uncompressed ZIP), so no spreadsheet library is
 * added to the app. Hospital numbers only: the report carries no names.
 */
import { monthLabel, NOT_RECORDED, OUTCOME_AUDIT_CONFIRMED, rangeLabel, type OutcomeAuditReport } from './outcomeAudit';

export type Cell = string | number | null;
export interface AuditTable { title: string; sheet: string; head: string[]; rows: Cell[][] }

const fmtPct = (p: number | null | undefined) => (p == null ? '' : `${p}%`);
const shortMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return y && mo ? new Date(y, mo - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : m;
};

export const DRAFT_LINE = 'DRAFT definitions: not yet confirmed by the practice owner.';

/** Every table in the report, in order. */
export function auditTables(r: OutcomeAuditReport): AuditTable[] {
  const months = r.months;
  const monthHead = months.map(shortMonth);
  const tables: AuditTable[] = [];

  tables.push({
    title: 'Activity by month', sheet: 'Activity',
    head: ['Month', 'Patients seen', 'Admissions', 'Operations', 'Reviews signed'],
    rows: [...r.activity.months.map(m => [monthLabel(m.month), m.patientsSeen, m.admissions, m.operations, m.reviewsSigned]),
      ...(months.length > 1 ? [[r.activity.totals.month, r.activity.totals.patientsSeen, r.activity.totals.admissions, r.activity.totals.operations, r.activity.totals.reviewsSigned]] : [])],
  });
  const breakdown = (title: string, sheet: string, first: string, rows: OutcomeAuditReport['activity']['reviewsByType']) => ({
    title, sheet, head: [first, ...(months.length > 1 ? monthHead : []), 'Total'],
    rows: rows.length ? rows.map(x => [x.label, ...(months.length > 1 ? months.map(m => x.byMonth[m] ?? 0) : []), x.total])
      : [['None in this period', ...(months.length > 1 ? months.map(() => null) : []), 0]],
  });
  tables.push(breakdown('Reviews signed, by review', 'Reviews', 'Review', r.activity.reviewsByType));
  tables.push(breakdown('Operations done, by procedure', 'Operations', 'Procedure', r.activity.operationsByProcedure));
  tables.push(breakdown('Admissions, by admitting diagnosis', 'Admissions', 'Admitting diagnosis', r.activity.admissionsByDiagnosis));

  tables.push({
    title: 'Wound outcomes, by condition', sheet: 'Wound outcomes',
    head: ['Condition', 'Wounds in care', 'Healed', 'Healing rate', 'Median days to heal', '4-week reading due', 'Met 40% by 4 weeks', '% met'],
    rows: r.wounds.map(w => [w.label, w.underCare, w.healed, fmtPct(w.healingRatePct), w.medianDaysToHeal ?? '', w.fourWeekAssessed, w.fourWeekMet, fmtPct(w.fourWeekPct)]),
  });

  tables.push({
    title: 'Complications', sheet: 'Complications',
    head: ['Measure', 'Count', 'Out of', 'Rate', 'Definition', 'Note'],
    rows: r.complications.map(c => c.status === 'not_recorded'
      ? [c.label, NOT_RECORDED, '', '', c.definition, c.notRecordedReason ?? '']
      : [c.label, c.count ?? 0, `${c.denominator ?? 0} ${c.denominatorLabel ?? ''}`.trim(), fmtPct(c.pct), c.definition, c.note ?? '']),
  });

  const cases = r.complications.flatMap(c => c.cases.map(x => [c.label, x.date, x.hospitalNumber, x.detail] as Cell[]));
  tables.push({
    title: 'Complication cases (hospital numbers only)', sheet: 'Cases',
    head: ['Measure', 'Date', 'Hospital number', 'Detail'],
    rows: cases.length ? cases : [['No cases in this period', '', '', '']],
  });

  tables.push({
    title: 'Notes', sheet: 'Notes', head: ['Note'],
    rows: [...(OUTCOME_AUDIT_CONFIRMED ? [] : [[DRAFT_LINE]]), ...r.notes.map(n => [n])],
  });
  return tables;
}

export const auditFileName = (r: OutcomeAuditReport, ext: 'pdf' | 'xlsx') =>
  `outcome-audit_${r.range.from}${r.range.to !== r.range.from ? `_to_${r.range.to}` : ''}.${ext}`;

/** jsPDF's built-in fonts are WinAnsi: spell out what they cannot draw. */
export function pdfSafe(s: string): string {
  return s
    .replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/²/g, '2')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x00-\xFF–—•…]/g, '?');
}

/** The PDF (A4 landscape). jsPDF is imported here only, so the page loads without it. */
export async function buildAuditPdf(r: OutcomeAuditReport, practice: string, by: string, now = new Date()): Promise<Blob> {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const left = 12;
  doc.setFont('helvetica', 'bold').setFontSize(15);
  doc.text(pdfSafe(`${practice || 'AstroHEALTH'} - outcome audit: ${rangeLabel(r.range)}`), left, 15);
  doc.setFont('helvetica', 'normal').setFontSize(9);
  doc.text(pdfSafe(`Produced ${now.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}${by ? ` by ${by}` : ''}. Hospital numbers only.`), left, 21);
  let y = 26;
  if (!OUTCOME_AUDIT_CONFIRMED) {
    doc.setTextColor(146, 64, 14).setFont('helvetica', 'bold');
    doc.text(DRAFT_LINE, left, y);
    doc.setTextColor(0, 0, 0).setFont('helvetica', 'normal');
    y += 5;
  }
  for (const t of auditTables(r)) {
    if (t.sheet === 'Notes' && !OUTCOME_AUDIT_CONFIRMED) t.rows = t.rows.slice(1);
    const last = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
    if (last) y = last.finalY + 8;
    if (y > 180) { doc.addPage(); y = 15; }
    doc.setFont('helvetica', 'bold').setFontSize(11);
    doc.text(pdfSafe(t.title), left, y);
    autoTable(doc, {
      startY: y + 2,
      head: [t.head.map(pdfSafe)],
      body: t.rows.map(row => row.map(c => pdfSafe(c == null ? '' : String(c)))),
      styles: { fontSize: 7.5, cellPadding: 1.2, overflow: 'linebreak' },
      headStyles: { fillColor: [55, 65, 81] },
      margin: { left, right: 12 },
      ...(t.sheet === 'Complications' ? { columnStyles: { 0: { cellWidth: 32 }, 1: { cellWidth: 30 }, 2: { cellWidth: 34 }, 3: { cellWidth: 14 }, 4: { cellWidth: 80 } } } : {}),
    });
  }
  return doc.output('blob');
}

// ── Excel (.xlsx) without a library ──

const xmlEsc = (s: string) => s
  // eslint-disable-next-line no-control-regex
  .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A1-style column letters. */
export function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function sheetXml(t: AuditTable, preface: string[]): string {
  const rows: string[] = [];
  let r = 0;
  const line = (cells: Cell[], style = 0) => {
    r += 1;
    const cs = cells.map((c, i) => {
      const ref = `${colName(i)}${r}`;
      const s = style ? ` s="${style}"` : '';
      if (c == null || c === '') return '';
      if (typeof c === 'number' && Number.isFinite(c)) return `<c r="${ref}"${s}><v>${c}</v></c>`;
      return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(String(c))}</t></is></c>`;
    }).join('');
    rows.push(`<row r="${r}">${cs}</row>`);
  };
  for (const p of preface) line([p], 1);
  if (preface.length) r += 1;
  line(t.head, 1);
  for (const row of t.rows) line(row);
  const widths = t.head.map((h, i) => {
    const longest = Math.max(h.length, ...t.rows.map(row => String(row[i] ?? '').length));
    return `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(10, longest + 2))}" customWidth="1"/>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${widths}</cols><sheetData>${rows.join('')}</sheetData></worksheet>`;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** An uncompressed ("stored") ZIP of the given files. */
export function storedZip(files: { name: string; data: string }[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = enc.encode(f.data);
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034B50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true); lv.setUint16(12, 0x21, true); lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true);
    local.set(name, 30);
    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014B50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0x21, true); cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    chunks.push(local, data);
    central.push(cen);
    offset += local.length + data.length;
  }
  const cenSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054B50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cenSize, true); ev.setUint32(16, offset, true);
  const all = [...chunks, ...central, end];
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

/** The workbook's files: one sheet per table. */
export function auditXlsxFiles(r: OutcomeAuditReport, practice: string): { name: string; data: string }[] {
  const tables = auditTables(r);
  const title = `${practice || 'AstroHEALTH'} - outcome audit: ${rangeLabel(r.range)}`;
  const preface = [title, ...(OUTCOME_AUDIT_CONFIRMED ? [] : [DRAFT_LINE]), 'Hospital numbers only.'];
  const sheets = tables.map((t, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(t, i === 0 ? preface : []) }));
  const sheetName = (s: string) => xmlEsc(s.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31));
  return [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${tables.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${tables.map((t, i) => `<sheet name="${sheetName(t.sheet)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${tables.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${tables.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>` },
    ...sheets,
  ];
}

export function buildAuditXlsx(r: OutcomeAuditReport, practice: string): Blob {
  const zip = storedZip(auditXlsxFiles(r, practice));
  // storedZip allocates a fresh ArrayBuffer of exactly the ZIP's length.
  return new Blob([zip.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
