/**
 * Staff ID cards: the pure rules (Staff IDs, status, people, text fit,
 * settings, verify address), the drawing (nothing overflows the card), the
 * PDF sizes, and the public verify page (never reaches the EMR, calls one
 * anonymous RPC, never shows a phone number). Fictional people only.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  NO_PHOTO_TEXT, cardDate, cardErrorText, cardFileName, cardStatus, currentCard, fitParagraph, fitText, formatStaffId, isStaffId,
  issueProblem, pdfSafe, prettifyRole, subjectFromProfile, subjectFromUser, wrapText, type StaffCardRow,
} from '../rules';
import { DEFAULT_CARD_SETTINGS, DEFAULT_FOOTER, cardImage, cardSettingsId, normaliseCardSettings } from '../settings';
import { VERIFY_STAFF_PATH, isPublicVerifyStaffPath, verifyStaffTokenFromPath, verifyStaffUrl } from '../route';
import { CARD_H, CARD_W, cardBack, cardFront, qrOps, textOverflows, type CardModel, type Op } from '../draw';
import { pdfMeasure, placeImage, renderCardPdf } from '../pdf';
import { addMonths, modelFromCard, previewModel } from '../model';
import { createVerifyApi } from '../public/api';
import { VerifyMessage, VerifyResultView, dayText } from '../public/VerifyStaffApp';

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const strip = (c: string) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

// A tiny valid JPEG-looking base64 (the drawing never decodes it in these tests).
const PHOTO = `data:image/jpeg;base64,${'/9j/4AAQ'.repeat(40)}`;
const TOKEN = 'Ab3dEf6hIj9kLm2nOp5qRs';

const card = (o: Partial<StaffCardRow> = {}): StaffCardRow => ({
  id: 'card-1', staff_id: 'AHS-HC-0007', kind: 'team', subject_id: 'profile-1', hospital_id: 'h1', name: 'Adaeze O. Testperson',
  role_label: 'Home Care Nurse', band: 'HOME CARE', contact_phone: '0800 000 0000', photo_mime: 'image/jpeg', photo_data: '/9j/4AAQ'.repeat(40),
  replaces_card_id: null, issued_at: '2026-12-08T10:00:00Z', issued_by: 'u1', issued_by_name: 'Coordinator Testname',
  expires_at: '2027-12-08T10:00:00Z', revoked_at: null, revoked_by: null, revoked_by_name: null, revoked_reason: null, ...o,
});

const model = (o: Partial<CardModel> = {}): CardModel => ({
  kind: 'team', band: 'HOME CARE', name: 'Adaeze O. Testperson', roleLabel: 'Home Care Nurse', staffId: 'AHS-HC-0007', phone: '0800 000 0000',
  photo: PHOTO, validUntil: '2027-12-08T10:00:00Z', verifyUrl: verifyStaffUrl('https://carebridge-innovations.vercel.app', TOKEN),
  settings: DEFAULT_CARD_SETTINGS, ...o,
});

describe('Staff IDs', () => {
  it('are the prefix and at least four digits, in order', () => {
    expect(formatStaffId('team', 1)).toBe('AHS-HC-0001');
    expect(formatStaffId('team', 12)).toBe('AHS-HC-0012');
    expect(formatStaffId('staff', 1)).toBe('AHS-ST-0001');
    expect(formatStaffId('staff', 9999)).toBe('AHS-ST-9999');
    expect(formatStaffId('staff', 10000)).toBe('AHS-ST-10000');
    expect(() => formatStaffId('team', 0)).toThrow();
    expect(() => formatStaffId('team', 1.5)).toThrow();
  });
  it('are recognised', () => {
    for (const s of ['AHS-HC-0001', 'AHS-ST-10000']) expect(isStaffId(s), s).toBe(true);
    for (const s of ['AHS-XX-0001', 'AHS-HC-01', 'ahs-hc-0001', '', null]) expect(isStaffId(s as string), String(s)).toBe(false);
  });
  it('match the format the server checks', () => {
    const sql = read('supabase/migrations/20261216100000_staff_id_cards.sql');
    expect(sql).toContain("CHECK (staff_id ~ '^AHS-(HC|ST)-[0-9]{4,5}$')");
    expect(sql).toContain("CASE WHEN v_n < 10000 THEN lpad(v_n::text, 4, '0') ELSE v_n::text END");
  });
});

describe('card status', () => {
  const now = new Date('2027-01-01T00:00:00Z');
  it('valid, expired, revoked, replaced', () => {
    expect(cardStatus(card(), now)).toBe('valid');
    expect(cardStatus(card({ expires_at: '2026-12-31T23:59:59Z' }), now)).toBe('expired');
    expect(cardStatus(card({ revoked_at: '2026-12-20T00:00:00Z', revoked_reason: 'Left the practice' }), now)).toBe('revoked');
    expect(cardStatus(card({ revoked_at: '2026-12-20T00:00:00Z', revoked_reason: 'replaced' }), now)).toBe('replaced');
    // revoked stays revoked after the date passes
    expect(cardStatus(card({ revoked_at: '2026-12-20T00:00:00Z', revoked_reason: 'Lost', expires_at: '2026-12-21T00:00:00Z' }), now)).toBe('revoked');
    expect(cardStatus(card({ expires_at: 'not a date' }), now)).toBe('expired');
  });
  it('the current card is the one not revoked, else the newest', () => {
    const a = card({ id: 'a', issued_at: '2026-01-01T00:00:00Z', revoked_at: '2026-06-01T00:00:00Z', revoked_reason: 'replaced' });
    const b = card({ id: 'b', issued_at: '2026-06-01T00:00:00Z' });
    expect(currentCard([a, b])?.id).toBe('b');
    const c = card({ id: 'c', issued_at: '2026-07-01T00:00:00Z', revoked_at: '2026-08-01T00:00:00Z', revoked_reason: 'Lost' });
    expect(currentCard([a, c])?.id).toBe('c');
    expect(currentCard([])).toBeNull();
  });
});

describe('people', () => {
  it('an approved team profile: band HOME CARE, the team role label', () => {
    const s = subjectFromProfile({ id: 'p1', name: '  Chidi   Testperson ', role: 'wound_care_nurse', phone: '0800 000 0001', status: 'approved', hospital_id: 'h1' });
    expect(s).toMatchObject({ kind: 'team', subjectId: 'p1', name: 'Chidi Testperson', roleLabel: 'Wound-care nurse', band: 'HOME CARE', eligible: true, phone: '0800 000 0001' });
    expect(subjectFromProfile({ id: 'p2', name: 'X Testperson', role: 'other', status: 'approved', payload: { roleDetail: 'Physiotherapy assistant' } }).roleLabel).toBe('Physiotherapy assistant');
    expect(subjectFromProfile({ id: 'p3', name: 'Y Testperson', role: 'nurse', status: 'pending' }).eligible).toBe(false);
  });
  it('an app user: band STAFF, the role prettified', () => {
    const s = subjectFromUser({ id: 'u1', firstName: 'Ngozi', lastName: 'Testdoctor', role: 'senior_registrar', phone: '0800 000 0002', isActive: true });
    expect(s).toMatchObject({ kind: 'staff', subjectId: 'u1', name: 'Ngozi Testdoctor', roleLabel: 'Senior Registrar', band: 'STAFF', eligible: true });
    expect(subjectFromUser({ id: 'u2', firstName: 'A', lastName: 'B', role: 'nurse', isActive: false }).eligible).toBe(false);
    expect(prettifyRole('lab_scientist')).toBe('Laboratory Scientist');
    expect(prettifyRole('home_care_giver')).toBe('Home Care Giver');
    expect(prettifyRole('')).toBe('Staff');
  });
  it('no photo: "Ask for their photo first"; offline: needs the internet', () => {
    const s = subjectFromUser({ id: 'u1', firstName: 'Ngozi', lastName: 'Testdoctor', role: 'doctor' });
    expect(issueProblem(s, null, true)).toContain(NO_PHOTO_TEXT);
    expect(issueProblem(s, PHOTO, false)).toMatch(/needs the internet/);
    expect(issueProblem(s, PHOTO, true)).toBeNull();
    expect(cardErrorText('no_photo')).toContain(NO_PHOTO_TEXT);
    expect(cardErrorText('has_card')).toMatch(/re-issue/);
  });
});

// Every character 0.5 em wide: easy to reason about.
const fake = (t: string, size: number) => t.length * size * 0.5;

describe('text fit', () => {
  it('keeps the largest size that fits on one line', () => {
    expect(fitText('Short', { maxWidth: 100, maxSize: 12, minSize: 6 }, fake)).toEqual({ lines: ['Short'], size: 12, truncated: false });
  });
  it('shrinks a long name to fit', () => {
    const f = fitText('Abcdefghij Klmnopqrst', { maxWidth: 100, maxSize: 12, minSize: 6 }, fake); // 21 chars: fits at 100 / 10.5 = 9.52
    expect(f.lines).toEqual(['Abcdefghij Klmnopqrst']);
    expect(f.size).toBeLessThanOrEqual(9.52);
    expect(f.size).toBeGreaterThan(9.2);
  });
  it('wraps to two balanced lines when one line would be too small', () => {
    const f = fitText('Chukwuemekannaya Obiageliamaka Testperson-Longname', { maxWidth: 100, maxSize: 10, minSize: 6, maxLines: 2 }, fake);
    expect(f.lines).toHaveLength(2);
    expect(f.truncated).toBe(false);
    for (const l of f.lines) expect(fake(l, f.size)).toBeLessThanOrEqual(100);
  });
  it('shortens with an ellipsis only when nothing else fits', () => {
    const f = fitText('Supercalifragilisticexpialidociousname', { maxWidth: 60, maxSize: 10, minSize: 6, maxLines: 2 }, fake);
    expect(f.truncated).toBe(true);
    expect(f.lines[0].endsWith('...')).toBe(true);
    expect(fake(f.lines[0], f.size)).toBeLessThanOrEqual(60);
  });
  it('wraps a paragraph into at most n lines', () => {
    expect(wrapText('one two three four', 10, 45, fake)).toEqual(['one two', 'three', 'four']);
    expect(wrapText('one two three four', 10, 50, fake)).toEqual(['one two', 'three four']);
    const p = fitParagraph('Providing compassionate, professional healthcare at your home.', { maxWidth: 120, maxSize: 8, minSize: 4, maxLines: 3 }, fake);
    expect(p.lines.length).toBeLessThanOrEqual(3);
    for (const l of p.lines) expect(fake(l, p.size)).toBeLessThanOrEqual(120);
  });
  it('Helvetica-safe text: Igbo and Yoruba accents simplified, nothing dropped silently', () => {
    expect(pdfSafe('Ọbịàgèlị Ụzọ')).toBe('Obiàgèli Uzo');
    expect(pdfSafe('O’Neil – Nurse')).toBe("O'Neil - Nurse");
  });
});

describe('settings', () => {
  it('defaults: the app domain as footer, 12 months, no pictures', () => {
    expect(normaliseCardSettings(undefined)).toEqual(DEFAULT_CARD_SETTINGS);
    expect(DEFAULT_CARD_SETTINGS.footer).toBe(DEFAULT_FOOTER);
    expect(DEFAULT_FOOTER).toBe('carebridge-innovations.vercel.app');
    expect(DEFAULT_CARD_SETTINGS.signatoryName).toBe('Authorised Signatory');
    expect(DEFAULT_CARD_SETTINGS.tagline).toBe('Providing compassionate, professional healthcare at your home.');
  });
  it('bad values fall back; text is trimmed and capped; pictures must be PNG or JPEG data', () => {
    const s = normaliseCardSettings({ validityMonths: 0, footer: '   ', tagline: 'x'.repeat(500), signatoryName: '  Dr  Test  ', logo: 'https://evil.example/logo.png', signature: 'data:image/svg+xml;base64,AAAA' });
    expect(s.validityMonths).toBe(12);
    expect(s.footer).toBe(DEFAULT_FOOTER);
    expect(s.tagline).toHaveLength(120);
    expect(s.signatoryName).toBe('Dr Test');
    expect(s.logo).toBeNull();
    expect(s.signature).toBeNull();
    expect(normaliseCardSettings({ validityMonths: 24 }).validityMonths).toBe(24);
    expect(normaliseCardSettings({ validityMonths: 61 }).validityMonths).toBe(12);
    expect(normaliseCardSettings({ validityMonths: '6' }).validityMonths).toBe(6);
    expect(cardImage('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(cardImage(`data:image/png;base64,${'A'.repeat(300_000)}`)).toBeNull();
    expect(cardSettingsId(' h1 ')).toBe('h1');
    expect(cardSettingsId(null)).toBe('practice');
  });
});

describe('the verify address', () => {
  it('is the app origin + /verify-staff/<code>', () => {
    expect(VERIFY_STAFF_PATH).toBe('/verify-staff');
    expect(verifyStaffUrl('https://carebridge-innovations.vercel.app/', TOKEN)).toBe(`https://carebridge-innovations.vercel.app/verify-staff/${TOKEN}`);
    expect(verifyStaffTokenFromPath(`/verify-staff/${TOKEN}`)).toBe(TOKEN);
    expect(verifyStaffTokenFromPath(`/verify-staff/${TOKEN}/`)).toBe(TOKEN);
    for (const p of ['/verify-staff/', '/verify-staff/short', `/verify-staff/${TOKEN}/x`, `/verify-staff/${TOKEN}!`]) expect(verifyStaffTokenFromPath(p), p).toBeNull();
    for (const p of ['/verify-staff', `/verify-staff/${TOKEN}`]) expect(isPublicVerifyStaffPath(p), p).toBe(true);
    for (const p of ['/', '/verify', '/verify-staffs', '/settings']) expect(isPublicVerifyStaffPath(p), p).toBe(false);
    expect(read('src/domains/staff-id-cards/route.ts')).not.toMatch(/^import\s/m);
  });
  it('the server makes 22-character codes the route accepts', () => {
    const sql = read('supabase/migrations/20261216100000_staff_id_cards.sql');
    expect(sql).toMatch(/left\(translate\(encode\(sha256\(convert_to\(s\.secret \|\| ':staff-card:' \|\| p_card_id, 'UTF8'\)\), 'base64'\), '\+\/', '-_'\), 22\)/);
    expect(sql).toContain("p_token !~ '^[A-Za-z0-9_-]{20,128}$'");
  });
});

describe('the card model', () => {
  it('from an issued card: the card\'s own name, role, photo and dates', () => {
    const m = modelFromCard(card(), DEFAULT_CARD_SETTINGS, { token: TOKEN, origin: 'https://x.test' });
    expect(m).toMatchObject({ name: 'Adaeze O. Testperson', staffId: 'AHS-HC-0007', band: 'HOME CARE', verifyUrl: `https://x.test/verify-staff/${TOKEN}`, validUntil: '2027-12-08T10:00:00Z' });
    expect(m.photo).toMatch(/^data:image\/jpeg;base64,/);
    expect(modelFromCard(card(), DEFAULT_CARD_SETTINGS, { token: null, origin: 'https://x.test' }).verifyUrl).toBeNull();
  });
  it('a preview before issuing has no Staff ID number yet and expires after the set months', () => {
    const s = subjectFromUser({ id: 'u1', firstName: 'Ngozi', lastName: 'Testdoctor', role: 'doctor' });
    const m = previewModel(s, { photo: PHOTO, settings: DEFAULT_CARD_SETTINGS, now: new Date('2026-12-08T00:00:00Z') });
    expect(m.staffId).toBe('AHS-ST-....');
    expect(m.validUntil.slice(0, 10)).toBe('2027-12-08');
    expect(addMonths(new Date('2027-01-31T00:00:00Z'), 1).toISOString().slice(0, 10)).toBe('2027-02-28');
    expect(cardDate('2027-12-08T23:30:00Z')).toBe('8 Dec 2027');
    expect(cardFileName(card({ name: 'Ọbị O\'Testperson' }), 'a4')).toBe("ID-card-AHS-HC-0007-Obi-O-Testperson-A4-sheet.pdf");
  });
});

describe('the drawing', () => {
  const texts = (ops: Op[]) => ops.filter((o): o is Extract<Op, { t: 'text' }> => o.t === 'text').map(o => o.s);
  it('front: band, name, role, Staff ID; back: the four rows, tagline, QR label, valid until, signatory, footer', () => {
    const f = texts(cardFront(model(), pdfMeasure));
    for (const t of ['AstroHealth', 'Services', 'HOME CARE', 'Adaeze O. Testperson', 'Home Care Nurse', 'Staff ID: ', 'AHS-HC-0007']) expect(f, t).toContain(t);
    const b = texts(cardBack(model(), pdfMeasure));
    for (const t of ['Staff Identification', 'Name:', 'Role:', 'Staff ID:', 'Contact:', '0800 000 0000', 'Scan to Verify', 'Staff ID', 'Valid until', '8 Dec 2027', 'Authorised Signatory', 'AstroHealth Services', DEFAULT_FOOTER]) expect(b, t).toContain(t);
    expect(texts(cardFront(model({ band: 'STAFF', kind: 'staff' }), pdfMeasure))).toContain('STAFF');
  });
  it('nothing overflows the card, even with a very long name, role and footer', () => {
    const long = model({
      name: 'Chukwuemekannaya Obiageliamaka Nwachukwu-Okonkwo Testperson',
      roleLabel: 'Senior Community Health Extension Worker and Wound-care Nurse',
      phone: '+234 800 000 0000 / +234 800 000 0001',
      settings: { ...DEFAULT_CARD_SETTINGS, footer: 'www.a-very-long-practice-website-address-for-testing.example.ng', tagline: 'A much longer tagline than the default one, to see that it is wrapped and shrunk inside the light-blue box.', signatoryName: 'Professor Chukwuemeka Testperson', signatoryTitle: 'Medical Director, AstroHealth Services' },
    });
    for (const m of [model(), long]) {
      expect(textOverflows(cardFront(m, pdfMeasure))).toEqual([]);
      expect(textOverflows(cardBack(m, pdfMeasure))).toEqual([]);
    }
    const front = cardFront(long, pdfMeasure).filter(o => o.t === 'text' && o.style === 'bold' && o.color === '#13287A');
    expect(front.length).toBe(2); // the long name went onto two lines
  });
  it('the QR code holds the verify address (version large enough, square)', () => {
    const [q] = qrOps(verifyStaffUrl('https://carebridge-innovations.vercel.app', TOKEN), 0, 0, 13);
    expect(q.t).toBe('qr');
    if (q.t !== 'qr') return;
    expect(q.n).toBeGreaterThanOrEqual(25);
    expect(q.dark).toHaveLength(q.n * q.n);
    // the three finder patterns: dark top-left corner modules
    expect(q.dark[0] && q.dark[q.n - 1] && q.dark[(q.n - 1) * q.n]).toBe(true);
    expect(qrOps(null, 0, 0, 13)[0].t).toBe('rect');
  });
  it('an uploaded logo replaces the drawn logo and lettering', () => {
    const logo = 'data:image/png;base64,iVBORw0KGgo=';
    const ops = cardFront(model({ settings: { ...DEFAULT_CARD_SETTINGS, logo } }), pdfMeasure);
    expect(ops.some(o => o.t === 'image' && o.src === logo)).toBe(true);
    expect(texts(ops)).not.toContain('AstroHealth');
  });
  it('a missing signature leaves a line to sign on', () => {
    const ops = cardBack(model(), pdfMeasure);
    expect(ops.some(o => o.t === 'image' && o.fit === 'contain')).toBe(false);
    expect(ops.some(o => o.t === 'rect' && o.fill === '#13287A' && o.h < 0.5)).toBe(true);
  });
  it('photos cover their frame from the top; logos fit inside', () => {
    expect(placeImage(300, 400, { x: 0, y: 0, w: 28, h: 31.6 }, 'cover', 0.3)).toMatchObject({ w: 28 });
    const c = placeImage(300, 400, { x: 0, y: 0, w: 28, h: 31.6 }, 'cover', 0.3);
    expect(c.h).toBeCloseTo(37.333, 2);
    expect(c.y).toBeCloseTo(-(37.333 - 31.6) * 0.3, 2);
    const l = placeImage(600, 200, { x: 0, y: 0, w: 30, h: 15 }, 'contain');
    expect(l).toMatchObject({ w: 30, h: 10 });
  });
});

describe('the PDF', () => {
  it('card: two pages of exactly 54 x 85.6 mm (front, back)', () => {
    const doc = renderCardPdf(model({ photo: null }), 'card');
    expect(doc.getNumberOfPages()).toBe(2);
    for (const p of [1, 2]) {
      doc.setPage(p);
      expect(doc.internal.pageSize.getWidth()).toBeCloseTo(CARD_W, 1);
      expect(doc.internal.pageSize.getHeight()).toBeCloseTo(CARD_H, 1);
    }
  });
  it('A4 print sheet: one A4 page with both sides', () => {
    const doc = renderCardPdf(model({ photo: null }), 'a4');
    expect(doc.getNumberOfPages()).toBe(1);
    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(210, 0);
    expect(doc.internal.pageSize.getHeight()).toBeCloseTo(297, 0);
  });
});

// ── The public verify page ──────────────────────────────────────────────────

function resolveLocal(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}
function walk(entry: string) {
  const files = new Set<string>(); const packages = new Set<string>(); const stack = [join(ROOT, entry)];
  while (stack.length) {
    const f = stack.pop()!;
    if (files.has(f)) continue;
    files.add(f);
    if (!/\.(t|j)sx?$/.test(f)) continue;
    const code = strip(readFileSync(f, 'utf8'));
    const specs: string[] = [];
    for (const m of code.matchAll(/\b(import|export)\s+(type\s)?[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g)) if (!m[2]) specs.push(m[3]);
    for (const m of code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) specs.push(m[1]);
    for (const m of code.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(m[1]);
    for (const s of specs) { const l = resolveLocal(f, s); if (l) stack.push(l); else if (!s.startsWith('.')) packages.add(s); }
  }
  return { files: [...files].map(p => relative(ROOT, p).replace(/\\/g, '/')).sort(), packages: [...packages].sort() };
}

describe('the public verify page', () => {
  const graph = walk('src/domains/staff-id-cards/public/boot.tsx');
  it('finds its modules (the walker works)', () => {
    for (const f of ['src/domains/staff-id-cards/public/VerifyStaffApp.tsx', 'src/domains/staff-id-cards/public/api.ts', 'src/domains/staff-id-cards/route.ts']) expect(graph.files, f).toContain(f);
  });
  it('never reaches the EMR, the card drawing or the PDF', () => {
    const bad = graph.files.filter(f => /^src\/(database|services|contexts)\/|^src\/bootEmr|^src\/App\.tsx$|^src\/domains\/staff-id-cards\/(service|sources|draw|pdf|components\/)/.test(f));
    expect(bad).toEqual([]);
    expect(graph.packages.filter(p => /supabase|dexie|jspdf|qrcode/.test(p))).toEqual([]);
  });
  it('calls only app_staff_card_verify, without cookies', () => {
    for (const f of graph.files.filter(x => /\.tsx?$/.test(x))) {
      const c = strip(readFileSync(join(ROOT, f), 'utf8'));
      expect(c, f).not.toMatch(/createClient\(|rest\/v1\/(?!rpc\/)|dangerouslySetInnerHTML|innerHTML|localStorage|indexedDB/);
    }
    const api = strip(read('src/domains/staff-id-cards/public/api.ts'));
    expect([...api.matchAll(/'(app_[a-z_]+)'/g)].map(m => m[1])).toEqual(['app_staff_card_verify']);
    expect(api).toMatch(/credentials: 'omit'/);
  });
  it('main.tsx starts it before the EMR; App.tsx has a lazy route outside the login guard', () => {
    const main = read('src/main.tsx');
    expect(main).toMatch(/\} else if \(isPublicVerifyStaffPath\(window\.location\.pathname\)\) \{[^}]*void import\('\.\/domains\/staff-id-cards\/public\/boot'\);/);
    expect(main.indexOf('isPublicVerifyStaffPath(window')).toBeLessThan(main.indexOf("void import('./bootEmr')"));
    const app = read('src/App.tsx');
    const route = app.indexOf('<Route path="/verify-staff/*"');
    expect(route).toBeGreaterThan(0);
    expect(route).toBeLessThan(app.indexOf('<Route element={isAuthenticated ? <AgreementGuard><MainLayout />'));
  });
  it('vercel.json: no-store, noindex, no-referrer, no framing', () => {
    const vercel = JSON.parse(read('vercel.json'));
    const rule = vercel.headers.find((h: { source: string }) => h.source === '/verify-staff/(.*)');
    const hv = Object.fromEntries(rule.headers.map((h: { key: string; value: string }) => [h.key, h.value]));
    expect(hv).toMatchObject({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
  });
  it('the API posts the code to the RPC with the anon key', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const api = createVerifyApi({ url: 'https://db.test/', anonKey: 'anon', fetchImpl: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ ok: false, error: 'not_found' }), { status: 200 }); }) as unknown as typeof fetch });
    expect(await api.verify(TOKEN)).toEqual({ ok: false, error: 'not_found' });
    expect(calls[0].url).toBe('https://db.test/rest/v1/rpc/app_staff_card_verify');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ p_token: TOKEN });
  });
  const result = { ok: true as const, status: 'valid' as const, valid: true, name: 'Adaeze O. Testperson', role_label: 'Home Care Nurse', staff_id: 'AHS-HC-0007', band: 'HOME CARE', photo_mime: 'image/jpeg', photo_data: '/9j/4AAQ', issued_at: '2026-12-08T10:00:00Z', expires_at: '2027-12-08T10:00:00Z', checked_at: '2026-12-09T10:00:00Z' };
  it('shows VALID with the public fields only', () => {
    const html = renderToStaticMarkup(createElement(VerifyResultView, { r: result }));
    expect(html).toContain('>VALID<');
    for (const t of ['Adaeze O. Testperson', 'Home Care Nurse', 'AHS-HC-0007', 'HOME CARE', '8 Dec 2027']) expect(html).toContain(t);
    expect(html).not.toMatch(/phone|contact|0800/i);
  });
  it('shows NOT VALID for revoked, replaced, expired and unknown cards', () => {
    for (const status of ['revoked', 'replaced', 'expired'] as const) {
      const html = renderToStaticMarkup(createElement(VerifyResultView, { r: { ...result, status, valid: false } }));
      expect(html, status).toContain('NOT VALID');
    }
    expect(renderToStaticMarkup(createElement(VerifyMessage, { state: { kind: 'not_found' } }))).toContain('NOT VALID');
    expect(dayText('2027-12-08T10:00:00Z')).toBe('8 Dec 2027');
  });
});

describe('the migration', () => {
  const sql = read('supabase/migrations/20261216100000_staff_id_cards.sql');
  it('is staged byte-identical for the owner to run, and ends by reloading the schema', () => {
    const staged = join(ROOT, '..', 'stage5-inputs', 'run-in-supabase-staff-id-cards.sql');
    if (existsSync(staged)) expect(readFileSync(staged, 'utf8').replace(/\r\n/g, '\n')).toBe(sql.replace(/\r\n/g, '\n'));
    expect(sql.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
  });
  it('anon may call only the verify function and reads no table', () => {
    const anonGrants = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\([^)]*\) TO ([^;]+);/g)].filter(m => /\banon\b/.test(m[2])).map(m => m[1]);
    expect(anonGrants).toEqual(['app_staff_card_verify']);
    expect(sql).not.toMatch(/GRANT [A-Z, ]+ ON public\.[a-z_, .]+ TO [^;]*\banon\b/);
    expect(sql).toMatch(/REVOKE ALL ON public\.staff_id_sequences, public\.staff_ids, public\.staff_id_cards, public\.staff_id_card_verify_log,\s+public\.staff_id_card_settings, public\.staff_id_card_secret FROM PUBLIC, anon, authenticated;/);
  });
  it('issuing, re-issuing and revoking check the manage permission on the server', () => {
    for (const fn of ['app_staff_card_issue', 'app_staff_card_reissue', 'app_staff_card_revoke']) {
      const body = sql.slice(sql.indexOf(`FUNCTION public.${fn}(`));
      expect(body.slice(0, body.indexOf('$$;')), fn).toMatch(/IF NOT public\.app_home_care_can_manage\(\) THEN RETURN jsonb_build_object\('ok', false, 'error', 'forbidden'\)/);
    }
  });
  it('the verify function returns no phone number', () => {
    const body = sql.slice(sql.indexOf('FUNCTION public.app_staff_card_verify('));
    const fn = body.slice(0, body.indexOf('$$;'));
    expect(fn).not.toMatch(/contact_phone|revoked_reason'|subject_id'|hospital_id'/);
  });
  it('the scoping file classifies the six tables', () => {
    const scoping = read('supabase/manual/20261020100000_hospital_scoping.sql');
    for (const t of ['staff_id_cards', 'staff_ids', 'staff_id_card_settings', 'staff_id_sequences', 'staff_id_card_verify_log', 'staff_id_card_secret']) expect(scoping).toContain(`('${t}',`);
  });
});
