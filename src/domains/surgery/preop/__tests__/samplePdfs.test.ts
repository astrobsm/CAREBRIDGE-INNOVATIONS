/**
 * Sample PDFs for review: a signed e-consent and the patient's pack with the
 * pre-op package's counselling. Written only when PREOP_SAMPLE_DIR is set
 * (`PREOP_SAMPLE_DIR=... npx vitest run samplePdfs`); otherwise the PDFs are
 * rendered and checked, nothing is written.
 */
import { describe, it, expect } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { buildPackageTemplate } from '../buildPackage';
import { newPackage, editItem, liveItems } from '../packageOps';
import { addSignedConsent, freezeConsent } from '../consentRecord';
import { renderConsentPdf } from '../consentPdf';
import { buildPatientPack, packText, renderPatientPack } from '../../../patient-pack/patientPack';
import { buildBeforeSurgery } from '../../../patient-pack/beforeSurgery';
import { getProcedureEducation } from '../../../../data/patientEducation';
import { skinGraft } from '../../../clinical/procedureReview/procedures/reconstruction/skinGraft';
import { inputFor, storedReview, surgeryFor, signing } from './fixtures';

/** A small PNG of a pen stroke (RGBA), so the sample shows a real signature image. */
function signaturePng(seed: number): string {
  const w = 300, h = 90;
  const px = new Uint8Array(w * h * 4).fill(255);
  for (let x = 10; x < w - 10; x++) {
    const y = Math.round(h / 2 + Math.sin((x + seed) / 14) * 22 * Math.cos(x / 50));
    for (let dy = -1; dy <= 1; dy++) {
      const o = ((y + dy) * w + x) * 4;
      px[o] = 20; px[o + 1] = 30; px[o + 2] = 80; px[o + 3] = 255;
    }
  }
  const raw = new Uint8Array(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; raw.set(px.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1); }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Uint8Array) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); Buffer.from(data).copy(out, 8);
    out.writeUInt32BE(crc(new Uint8Array(out.subarray(4, 8 + data.length))), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', new Uint8Array(deflateSync(raw))), chunk('IEND', new Uint8Array())]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

const DIR = process.env.PREOP_SAMPLE_DIR;
const AT = '2026-11-29T10:15:00.000Z';

describe('sample PDFs', () => {
  const review = storedReview(skinGraft, { 'core.smoking': 'current', 'core.diabetes': 'oral', 'core.anaesthesia_planned': 'general' });
  const input = inputFor({ review }, { medications: ['metformin 500 mg twice daily', 'rivaroxaban 20 mg'], comorbidities: ['type 2 diabetes'] });
  let pkg = newPackage(buildPackageTemplate(input), { kind: 'workflow' }, { id: 'u1', name: 'Dr Eze' }, AT);
  const fast = liveItems(pkg, 'fasting')[0];
  pkg = editItem(pkg, 'fasting', fast.id, `${fast.text} Your operation is the first on the list at 8 am.`);

  it('a signed e-consent', () => {
    const sigs = { patient: signaturePng(1), witness: signaturePng(9), surgeon: signaturePng(23) };
    const s = signing({ signatures: [
      { role: 'patient', name: 'Ada Obi', method: 'signature', at: AT, imageDataUrl: sigs.patient },
      { role: 'witness', name: 'Nurse Chioma Nwosu', method: 'signature', at: AT, imageDataUrl: sigs.witness },
      { role: 'surgeon', name: 'Dr Eze', method: 'signature', at: AT, imageDataUrl: sigs.surgeon },
    ], questionsNote: 'Asked about the donor-site scar and time off work; answered.', device: 'Samsung Galaxy Tab A8, Chrome 131' });
    const { content, contentHash } = freezeConsent({ pkg, surgeryId: 's1', patientId: 'p1', input: s, clinician: { id: 'u1', name: 'Dr Eze' }, at: AT });
    const doc = renderConsentPdf({ draft: content.draft, patient: input.pdfPatient, hospitalName: 'AstroHEALTH Plastic Surgery, Enugu', surgeonName: 'Dr Eze', scheduledDate: surgeryFor().scheduledDate },
      { content, contentHash, images: sigs });
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    pkg = addSignedConsent(pkg, { id: 'r1', version: 1, status: 'signed', content, contentHash, signedAt: AT });
    if (DIR) {
      mkdirSync(DIR, { recursive: true });
      writeFileSync(join(DIR, 'sample-signed-consent.pdf'), Buffer.from(doc.output('arraybuffer')));
      const blank = renderConsentPdf({ draft: content.draft, patient: input.pdfPatient, hospitalName: 'AstroHEALTH Plastic Surgery, Enugu', surgeonName: 'Dr Eze', scheduledDate: surgeryFor().scheduledDate });
      writeFileSync(join(DIR, 'sample-blank-consent-for-paper.pdf'), Buffer.from(blank.output('arraybuffer')));
    }
  });

  it('the patient pre-op pack (pre-op and post-op counselling, fasting, expectations)', () => {
    const surgery = surgeryFor({ preopPackage: pkg, surgeonFee: 250000, anaesthesiaFee: 60000, assistantFeePercentage: 20 });
    const d = buildPatientPack({
      surgery, patient: input.pdfPatient, hospitalName: 'AstroHEALTH Plastic Surgery, Enugu', clinicPhone: '0803 000 0000',
      review: { module: skinGraft, stored: review }, education: getProcedureEducation(skinGraft.catalog.educationId ?? '') ?? null, bom: null,
      before: buildBeforeSurgery({ anaesthesiaType: 'general', medicines: ['metformin 500 mg twice daily', 'rivaroxaban 20 mg'], fastingText: liveItems(pkg, 'fasting').map(i => i.text).join('\n') }),
      appointments: [], now: new Date('2026-11-29T10:00:00'),
    });
    const text = packText(d);
    expect(text).toMatch(/Getting ready: what we discussed with you/);
    expect(text).toMatch(/After your operation: what to expect/);
    expect(text).toMatch(/first on the list at 8 am/);
    expect(text).not.toMatch(/\bASA\b|Caprini/);
    const pdf = renderPatientPack(d);
    if (DIR) writeFileSync(join(DIR, 'sample-patient-preop-pack.pdf'), Buffer.from(pdf.output('arraybuffer')));
  });
});
