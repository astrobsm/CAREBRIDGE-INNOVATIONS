#!/usr/bin/env node
/**
 * Build src/domains/owner-signoff/data/items.ts: every item awaiting the
 * owner's sign-off (Settings -> Owner sign-off), from the same sources as the
 * printed checklist:
 *
 *   A. Lab request form: the tube for each test (listed below).
 *   B. Consumable prices      <inputs>/consumable-prices-to-confirm.csv
 *   C. Procedure fees         <inputs>/*-fees-to-confirm.csv (six files),
 *                             matched to the catalogue (src/data/*Procedures.ts)
 *                             by region and name, so a confirmed fee is applied
 *                             to the right catalogue id.
 *   D. Clinical questions     <inputs>/specialty-audit-*.md, section "## 3."
 *                             (the Fees items are section C).
 *   E. Dose auto-fill checks  every `// CHECK:` comment in src/data/dosing/*.ts.
 *   F. Drug-reaction screen   src/domains/medications/reactionTables.ts.
 *
 * Item ids are derived from the source and a key (catalogue id; file + drug +
 * a hash of the CHECK text; ...), never from a position, so re-generating
 * after the sources change does not orphan the owner's answers.
 *
 *   node scripts/build-signoff-items.mjs [--inputs <stage5-inputs folder>] [--check]
 *
 * <inputs> defaults to ../stage5-inputs beside the repository (or
 * $SIGNOFF_INPUTS). --check exits 1 if items.ts is out of date, writing nothing.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argAt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const INPUTS = resolve(argAt('--inputs') ?? process.env.SIGNOFF_INPUTS ?? join(REPO, '..', 'stage5-inputs'));
const OUT = join(REPO, 'src', 'domains', 'owner-signoff', 'data', 'items.ts');
const CHECK_ONLY = args.includes('--check');

if (!existsSync(INPUTS)) {
  console.error(`Inputs folder not found: ${INPUTS}\nPass --inputs <folder with the *-to-confirm.csv files and specialty-audit-*.md>.`);
  process.exit(2);
}

const read = (p) => readFileSync(p, 'utf8').replace(/^﻿/, '');
const repoFile = (...p) => read(join(REPO, ...p));
const inputFile = (name) => read(join(INPUTS, name));

/** FNV-1a 32-bit, 8 hex digits: a short, stable key for a piece of text. */
export function hash8(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    for (const byte of Buffer.from(String.fromCodePoint(cp), 'utf8')) {
      h ^= byte;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return h.toString(16).padStart(8, '0');
}
const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const plain = (s) => String(s).replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim();

/** RFC 4180 CSV (quoted fields, doubled quotes, newlines inside quotes). */
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); if (row.some((f) => f !== '')) rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}
const num = (v) => { const n = Number(String(v ?? '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? Math.round(n) : undefined; };

const items = [];
const seen = new Set();
function add(item) {
  if (seen.has(item.id)) throw new Error(`Duplicate item id ${item.id}`);
  seen.add(item.id);
  items.push(Object.fromEntries(Object.entries(item).filter(([, v]) => v !== undefined && v !== '')));
}

// ── A. Lab tubes ────────────────────────────────────────────────────────────
const TUBES = [
  ['Full blood count (FBC)', 'EDTA tube (purple top)'],
  ['ESR', 'EDTA tube (purple top)', 'Many labs use a citrate (black / Westergren) tube for ESR instead: check what your lab uses.'],
  ['Creatinine, urea, electrolytes, LFTs, CRP and other serum tests', 'Plain or gel tube (red or yellow top)'],
  ['Clotting (PT / INR, APTT)', 'Citrate tube (light blue top), filled to the line'],
  ['Blood glucose', 'Fluoride oxalate tube (grey top)'],
  ['Tests on heparinised blood', 'Lithium heparin tube (green top)'],
  ['Arterial blood gas', 'Heparinised blood-gas syringe'],
  ['Blood culture', 'Blood culture bottles (aerobic and anaerobic)'],
  ['Urine, stool, sputum, CSF, pus / aspirate', 'Sterile universal container'],
  ['24-hour urine', '24-hour urine container'],
  ['Swabs', 'Swab in transport medium'],
  ['Tissue for histology', '10% formalin container'],
];
for (const [test, tube, flag] of TUBES) {
  add({ id: `tube:${slug(test)}`, section: 'A', group: 'Lab request form', title: test, current: tube, detail: flag,
    flagged: flag ? true : undefined, answerType: 'ok_change', source: 'Lab request form' });
}

// ── B. Consumable prices ────────────────────────────────────────────────────
for (const r of parseCsv(inputFile('consumable-prices-to-confirm.csv'))) {
  const price = num(r.provisional_price_ngn);
  const sizes = (r.sizes || '').split('|').map((s) => s.trim()).filter(Boolean).join(', ');
  add({ id: `price:${r.id}`, section: 'B', group: r.category, title: r.name, current: price !== undefined ? `₦${price.toLocaleString('en-US')} per ${r.unit}` : '(no price)',
    detail: [sizes && `Sizes: ${sizes}`, r.notes].filter(Boolean).join('. '), answerType: 'price', provisional: price, unit: r.unit,
    catalogueId: r.id, source: 'consumable-prices-to-confirm.csv' });
}

// ── C. Procedure fees ───────────────────────────────────────────────────────
const CATALOGUES = ['traumaRepairProcedures', 'plasticHandProcedures', 'orthoTraumaProcedures', 'genSurgWoundBurnProcedures',
  'internalMedicineProcedures', 'remainingSpecialtyProcedures'];
const catalogue = [];
for (const f of CATALOGUES) {
  const src = repoFile('src', 'data', `${f}.ts`);
  const re = /^\s*[a-z]\(\s*'([^']+)',\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"),\s*'([a-z_]+)'/gm;
  for (const m of src.matchAll(re)) {
    catalogue.push({ id: m[1], name: (m[2] ?? m[3]).replace(/\\(.)/g, '$1'), region: m[4], file: f });
  }
}
const FEE_FILES = [
  ['Trauma repair (lacerations, scalp, face)', 'trauma-repair-fees-to-confirm.csv'],
  ['Plastic, reconstructive and hand surgery', 'plastic-hand-procedure-fees-to-confirm.csv'],
  ['Orthopaedics and trauma', 'ortho-trauma-procedure-fees-to-confirm.csv'],
  ['General surgery, wounds and burns', 'gensurg-wounds-burns-procedure-fees-to-confirm.csv'],
  ['Internal medicine', 'internal-medicine-procedure-fees-to-confirm.csv'],
  ['Paediatrics, O&G, dermatology, ENT, eye, urology, oncology', 'remaining-specialties-procedure-fees-to-confirm.csv'],
];
const unmatched = [];
const usedCatalogue = new Set();
for (const [group, file] of FEE_FILES) {
  for (const r of parseCsv(inputFile(file))) {
    const name = r.Procedure;
    const hits = catalogue.filter((c) => norm(c.name) === norm(name) && c.region === r.Region && !usedCatalogue.has(c.id));
    const byName = hits.length ? hits : catalogue.filter((c) => norm(c.name) === norm(name) && !usedCatalogue.has(c.id));
    const hit = byName.length === 1 ? byName[0] : undefined;
    const fee = num(r['Provisional fee (NGN)']);
    const min = num(r['Range min']);
    const max = num(r['Range max']);
    if (hit) usedCatalogue.add(hit.id);
    else unmatched.push(`${file}: [${r.Region}] ${name}`);
    add({ id: hit ? `fee:${hit.id}` : `fee:unmatched:${hash8(`${r.Region}|${norm(name)}`)}`, section: 'C', group, title: name,
      current: fee !== undefined ? `₦${fee.toLocaleString('en-US')}` : '(no fee)',
      detail: [min !== undefined && max !== undefined ? `Range ₦${min.toLocaleString('en-US')}–₦${max.toLocaleString('en-US')}` : '',
        r['Copied from'] ? `fee copied from ${r['Copied from']}` : '', hit ? '' : 'NOT FOUND in the procedure catalogue: a confirmed fee cannot be applied automatically'].filter(Boolean).join('; '),
      answerType: 'fee', provisional: fee, range: min !== undefined && max !== undefined ? [min, max] : undefined,
      catalogueId: hit?.id, region: r.Region, source: file });
  }
}

// ── D. Clinical questions ───────────────────────────────────────────────────
const AUDITS = [
  ['Plastic, reconstructive and hand surgery', 'specialty-audit-1-plastic-hand.md', 'plastic-hand'],
  ['Orthopaedics and trauma', 'specialty-audit-2-ortho-trauma.md', 'ortho-trauma'],
  ['General surgery, wounds and burns', 'specialty-audit-3-gensurg-wounds-burns.md', 'gensurg'],
  ['Adult internal medicine', 'specialty-audit-4a-internal-medicine.md', 'internal-medicine'],
  ['Paediatrics, O&G, dermatology, psychiatry, ENT, ophthalmology, urology, oncology', 'specialty-audit-4b-remaining-specialties.md', 'remaining'],
];
for (const [group, file, key] of AUDITS) {
  const text = inputFile(file).replace(/\r\n/g, '\n');
  const m = text.match(/^## 3\..*?$([\s\S]*?)^## 4\./m);
  const body = m ? m[1] : '';
  const qs = [];
  const extra = [];
  for (const line of body.split('\n')) {
    if (/^\d+\.\s/.test(line)) qs.push([line.replace(/^\d+\.\s+/, '')]);
    else if (/^\s+[-*]\s/.test(line) && qs.length) qs[qs.length - 1].push(line.replace(/^\s+[-*]\s+/, ''));
    else if (line.trim() && qs.length && !line.startsWith(' ')) extra.push(line.trim());
  }
  const all = [...qs.filter((q) => !/^\*\*Fees\.\*\*/.test(q[0])), ...extra.map((x) => [x])];
  const keys = new Map();
  for (const [first, ...subs] of all) {
    const bold = first.match(/^\*\*(.+?)\*\*/);
    const title = bold ? plain(bold[1]).replace(/[.:]$/, '') : plain(first).slice(0, 90);
    const rest = bold ? first.slice(bold[0].length).trim() : (plain(first).length > 90 ? first : '');
    let id = `q:${key}:${bold ? slug(bold[1]) : hash8(norm(plain(first)))}`;
    const n = (keys.get(id) ?? 0) + 1; keys.set(id, n);
    if (n > 1) id += `-${n}`;
    add({ id, section: 'D', group, title, current: [plain(rest), ...subs.map((s) => `• ${plain(s)}`)].filter(Boolean).join('\n') || plain(first),
      answerType: 'ok_change', source: file });
  }
}

// ── E. Dose auto-fill checks ────────────────────────────────────────────────
const GROUPS = { analgesics: 'Analgesics and NSAIDs', antiinfectives: 'Anti-infectives', cardiovascular: 'Cardiovascular',
  cns: 'Nervous system and psychiatry', emergency: 'Emergency and anaesthesia', endocrine: 'Endocrine',
  gi: 'Gastrointestinal', nutrition: 'Vitamins, minerals and nutrition (incl. haematinics, antioxidants)', respiratory: 'Respiratory',
  skinEye: 'Skin and eye', tropical: 'Tropical and antiparasitic' };
const dosingDir = join(REPO, 'src', 'data', 'dosing');
for (const fn of readdirSync(dosingDir).filter((f) => f.endsWith('.ts')).sort()) {
  if (['index.ts', 'types.ts'].includes(fn)) continue;
  const file = fn.replace(/\.ts$/, '');
  const lines = read(join(dosingDir, fn)).split(/\r?\n/);
  let drug = null;
  const keys = new Map();
  for (let i = 0; i < lines.length; i++) {
    const nm = lines[i].match(/^\s{4}name:\s*(?:'((?:[^'\\]|\\.)+)'|"((?:[^"\\]|\\.)+)")/);
    if (nm) drug = (nm[1] ?? nm[2]).replace(/\\(.)/g, '$1');
    // "// CHECK: ..." or a CHECK inside a longer comment ("// Oral NAC ... CHECK: Fluimucil ...").
    const cm = lines[i].match(/\/\/\s*(.*?)\bCHECK\b:?\s*(.*)$/);
    if (!cm) continue;
    let note = cm[1].trim() ? `${cm[1].trim()} Check: ${cm[2].trim()}` : cm[2].trim();
    let j = i + 1;
    while (j < lines.length && /^\s*\/\/(?!\s*CHECK)/.test(lines[j])) { note += ' ' + lines[j].replace(/^\s*\/\/\s*/, '').trim(); j++; }
    const next = j < lines.length ? lines[j].trim() : '';
    const mm = next.match(/minMonths:\s*(\d+),\s*maxMonths:\s*(\d+)/);
    const fmt = (x) => (x >= 24 && x % 12 === 0 ? `${x / 12} y` : `${x} mo`);
    const ctx = mm ? `Child band ${fmt(+mm[1])}–${fmt(+mm[2])}` : '';
    const d = drug ?? '(general)';
    let id = `dose:${file}:${slug(d)}:${hash8(norm(note))}`;
    const n = (keys.get(id) ?? 0) + 1; keys.set(id, n);
    if (n > 1) id += `-${n}`;
    add({ id, section: 'E', group: GROUPS[file] ?? file, title: d, current: note, detail: [ctx, `src/data/dosing/${fn} line ${i + 1}`].filter(Boolean).join(' · '),
      answerType: 'ok_change', source: `src/data/dosing/${fn}` });
  }
}

// Dosing sources that disagree with each other (none changed: a pharmacist picks one). Each quote must
// still be in its file, so the item cannot silently go stale.
const DISAGREEMENTS = [
  {
    key: 'gabapentin-renal', title: 'Gabapentin — kidney dosing (three sources disagree)',
    ask: 'A pharmacist to pick ONE kidney-dosing table for gabapentin; the other two are then changed to match.',
    quotes: [
      ['src/data/dosing/cns.ts', 'Dose suggestion on the prescribe form', "eGFR 50–79: 600–1800 mg a day; 30–49: 300–900 mg a day; 15–29: 150–600 mg a day; under 15: 150–300 mg a day."],
      ['src/services/gfrDosingService.ts', 'GFR dosing service', "mild: { dose: '300-600mg 8-hourly' },\n      moderate: { dose: '200-300mg 12-hourly', warning: 'Reduce dose and frequency' },\n      severe: { dose: '100-300mg once daily', warning: 'Significant accumulation', requiresMonitoring: true },\n      dialysis: { dose: '100-300mg after dialysis'"],
      ['src/services/renalDosingService.ts', 'Kidney dosing box on the prescribe form', "{ gfrThreshold: 60, adjustedDose: '300-900mg TDS', adjustmentType: 'reduce_dose' },\n      { gfrThreshold: 30, adjustedDose: '200-700mg BD', adjustmentType: 'reduce_both' },\n      { gfrThreshold: 15, adjustedDose: '100-300mg daily', adjustmentType: 'reduce_both' },\n      { gfrThreshold: 10, adjustedDose: '100-300mg every 48 hours', adjustmentType: 'reduce_both' },"],
    ],
  },
];
for (const d of DISAGREEMENTS) {
  const parts = d.quotes.map(([file, where, quote]) => {
    const text = read(join(REPO, ...file.split('/'))).replace(/\r\n/g, '\n');
    if (!text.includes(quote)) throw new Error(`${d.key}: the quoted text is no longer in ${file}; update the quote in DISAGREEMENTS`);
    return `${where} (${file}): ${quote.replace(/\s*\n\s*/g, ' ')}`;
  });
  // Same id shape as the CHECK items (dose:<source>:<drug>:<hash>), keyed on the fixed key, never a position.
  add({ id: `dose:disagree:${d.key}:${hash8(d.key)}`, section: 'E', group: 'Dosing sources that disagree', title: d.title, current: parts.join(' | '), detail: d.ask,
    flagged: true, answerType: 'ok_change', source: d.quotes.map((q) => q[0]).join(', ') });
}

// ── F. Drug-reaction screen ─────────────────────────────────────────────────
const rx = repoFile('src', 'domains', 'medications', 'reactionTables.ts');
const unq = (s) => s.replace(/\\'/g, "'");
function strList(name) {
  const m = rx.match(new RegExp(`export const ${name}: string\\[\\] = \\[([\\s\\S]*?)\\r?\\n\\];`));
  if (!m) throw new Error(`reactionTables.ts: ${name} not found`);
  return [...m[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((x) => unq(x[1]));
}
const RX = 'src/domains/medications/reactionTables.ts';
add({ id: 'rx:universal', section: 'F', group: 'Asked before every dose', title: 'Universal reaction screen',
  current: strList('UNIVERSAL_SCREEN').join(', '), detail: "Asked before every dose, besides the medicine's own side effects.", answerType: 'ok_change', source: RX });
for (const t of strList('ANAPHYLAXIS_EMERGENCY')) {
  add({ id: `rx:emergency:${hash8(norm(t))}`, section: 'F', group: 'Anaphylaxis emergency box (Resuscitation Council UK 2021)', title: t.split(/[.;:]\s| — /)[0].slice(0, 80),
    current: t, answerType: 'ok_change', source: RX });
}
for (const m of rx.matchAll(/who: '([^']+)'.*?dose: '([^']+)'/g)) {
  add({ id: `rx:adrenaline:${slug(m[1])}`, section: 'F', group: 'Anaphylaxis emergency box (Resuscitation Council UK 2021)', title: `IM adrenaline — ${m[1]}`,
    current: m[2], answerType: 'ok_change', source: RX });
}
const ALT = {
  penicillin_mild: 'Mild reaction to a penicillin → cefuroxime 500 mg 12 hourly, clarithromycin 500 mg 12 hourly, or clindamycin 300 mg 6 hourly',
  penicillin_severe: 'Serious reaction / anaphylaxis to a penicillin → avoid all beta-lactams; clindamycin or clarithromycin; senior review',
  cephalosporin: 'Reaction to a cephalosporin → clarithromycin or clindamycin (no penicillin, cephalosporin or carbapenem)',
  nsaid: 'Reaction to an NSAID → paracetamol 1 g 6 hourly',
  opioid_sedation: 'Over-sedation / slow breathing on an opioid → stop, naloxone, senior review before any further opioid',
  tramadol_nausea: 'Nausea on tramadol → oral morphine 5 mg 4 hourly when needed, or co-codamol 30/500 two tablets 6 hourly',
  morphine_nausea: 'Nausea on morphine → tramadol 50 mg 6 hourly, or co-codamol 30/500 two tablets 6 hourly',
  opioid_other: 'Other reaction to an opioid → paracetamol',
  metronidazole: 'Reaction to metronidazole → clindamycin, or co-amoxiclav 625 mg 8 hourly (not with a penicillin allergy)',
  quinolone: 'Reaction to a quinolone → co-amoxiclav or ceftriaxone 1 g IV daily, by indication and culture',
  acei_cough: 'Cough on an ACE inhibitor → losartan 50 mg daily',
  acei_swelling: 'Angioedema on an ACE inhibitor → no automatic alternative (an ARB can also cause it); senior review',
  metoclopramide: 'Reaction to metoclopramide → ondansetron 4 mg 8 hourly',
  heparin: 'Bleeding or falling platelets on a heparin → no automatic alternative; senior review',
};
const altSection = rx.slice(rx.indexOf('export const ALTERNATIVES'), rx.indexOf('export const NO_ALTERNATIVE'));
const altIds = [...altSection.matchAll(/\{ id: '([a-z_]+)',/g)].map((m) => m[1]);
const missingAlt = altIds.filter((id) => !ALT[id]);
if (missingAlt.length) throw new Error(`reactionTables.ts: no checklist wording for alternative(s) ${missingAlt.join(', ')}: add them to ALT`);
for (const id of altIds) {
  const [when, what] = ALT[id].split(' → ');
  add({ id: `rx:alt:${id}`, section: 'F', group: 'Suggested alternatives (the prescriber decides)', title: when, current: what, answerType: 'ok_change', source: RX });
}
const remSection = rx.slice(rx.indexOf('export const REMEDIES'));
for (const m of remSection.matchAll(/\{ id: '([a-z_]+)',[^\n]*?title: '([^']+)',\s*text: '((?:[^'\\]|\\.)*)'/g)) {
  add({ id: `rx:remedy:${m[1]}`, section: 'F', group: 'Remedies for a reaction already present', title: m[2], current: unq(m[3]), answerType: 'ok_change', source: RX });
}

// ── Write ───────────────────────────────────────────────────────────────────
const counts = items.reduce((a, i) => ({ ...a, [i.section]: (a[i.section] ?? 0) + 1 }), {});
const body = [
  '// GENERATED by scripts/build-signoff-items.mjs — do not edit by hand; re-run the script.',
  '// Every item awaiting the owner\'s sign-off (Settings -> Owner sign-off). Ids are stable keys',
  '// (catalogue id, file + drug + hash of the CHECK text...): an answer stays attached when re-generated.',
  "import type { SignoffItem } from '../types';",
  '',
  `export const SIGNOFF_ITEM_COUNTS = ${JSON.stringify(counts)} as const;`,
  '',
  `/** Fee rows of the CSVs not found in the procedure catalogue (a confirmed fee cannot be applied to them). */`,
  `export const UNMATCHED_FEES: string[] = ${JSON.stringify(unmatched)};`,
  '',
  'export const SIGNOFF_ITEMS: SignoffItem[] = [',
  ...items.map((i) => `  ${JSON.stringify(i)},`),
  '];',
  '',
].join('\n');

const before = existsSync(OUT) ? read(OUT) : '';
if (CHECK_ONLY) {
  // Line endings ignored: git may check the file out with CRLF on Windows.
  const eol = (s) => String(s ?? '').replace(/\r\n/g, '\n');
  if (eol(before) !== eol(body)) { console.error('items.ts is out of date: run node scripts/build-signoff-items.mjs'); process.exit(1); }
  console.log('items.ts is up to date', counts);
} else {
  writeFileSync(OUT, body, 'utf8');
  console.log(`Wrote ${items.length} items to ${OUT}`, counts);
}
if (unmatched.length) console.warn(`Unmatched fees (${unmatched.length}):\n  ${unmatched.join('\n  ')}`);
