/**
 * Agreement v3 (HC-AGR-2026.12-v3): v1 and v2 still render byte for byte as
 * signed (pinned SHA-256s taken before v3 was written), v3 renders completely
 * and says what the owner decided, the 16/17 co-signature and the next-of-kin
 * order are required exactly where they apply (on the page and in the
 * migration), the doctor's capacity note, and the signing certificate.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { hashOf } from '../../surgery/preop/sha256';
import {
  AGREEMENT_REVIEW_NOTICE, AGREEMENT_TEMPLATES, AGREEMENT_VERSION, AGREEMENT_VERSION_V1, AGREEMENT_VERSION_V2, AGREEMENT_VERSION_V3,
  agreementText, clauseIdsFor, renderAgreement, sectionIdsFor, templatePlaceholders, type AgreementAgeGroup, type AgreementVars,
} from '../agreement';
import { certificateRows, certificateNotes, recordFromAgreement, recordFromPayload, signingRecordHash } from '../certificate';
import { documentHash, patientDocument, snapshotOf, type PatientBasics } from '../documents';
import { capacityNoteNeeded } from '../lifecycle';
import { acceptSignature, newEnrolment, recordCapacityNote, type SubmissionRow } from '../model';
import { signedCopyInput } from '../pdf';
import { canHomeCare } from '../permissions';
import { linkCertificateInput, signFormToPayload } from '../public/HomeCareLinkApp';
import { DEFAULT_SETTINGS, normaliseSettings } from '../settings';
import { renderSignedCopyPdf, pdfSafe } from '../signedCopyPdf';
import { NEXT_OF_KIN_ORDER, type PatientLinkDocument, type PatientSubmissionPayload } from '../types';
import { KIN_RANK_IDS, patientPayloadProblem, patientRequirementsOf, problemInWords, signerProblem } from '../validate';

const NOW = new Date('2026-12-05T10:00:00Z');
const actor = { id: 'u1', name: 'Dr Coordinator' };
const KEYS = ['complaintsContact', 'coordinatorName', 'coordinatorPhone', 'disputeVenue', 'emergencyNumber', 'nearestFacility', 'packageTotal', 'patientName', 'practiceAddress', 'practiceEmail', 'practiceName', 'practicePhone', 'refundDays', 'requiredUpfront', 'safeguardingLead', 'safeguardingPhone', 'startDate', 'terminationNoticeDays', 'upfrontLabel', 'visitCancellationHours', 'weeks'];
const vars = Object.fromEntries(KEYS.map(k => [k, `<${k}>`])) as unknown as AgreementVars;
const GROUPS: AgreementAgeGroup[] = ['child', 'adult', 'older', 'unknown'];
const ROOT = process.cwd();
const PNG = `data:image/png;base64,iVBORw0KGgo${'A'.repeat(600)}`;

const who = (dob: string): PatientBasics => ({ firstName: 'Ada', lastName: 'Obi', hospitalNumber: 'H1', dateOfBirth: dob, gender: 'female' });
const ADULT = '1980-03-01';
const OLDER = '1950-01-01';
const SEVENTEEN = '2009-06-01';
const SIXTEEN = '2010-06-01';
const FIFTEEN = '2011-06-01';
const enrolment = () => newEnrolment({ id: 'e1', patientId: 'p1', actor, settings: DEFAULT_SETTINGS, now: NOW });

// ── v1 and v2 never change ──────────────────────────────────────────────────

/** SHA-256 of renderAgreement() and of agreementText(), computed on the code BEFORE v3 was added. */
const GOLDEN: Record<string, string> = {
  'HC-AGR-2026.12-v1|child|false': 'b9b45ede54defcb2f0862d904f06d54ec093d954fd3fe18042f7056b4a0fc70d 0289745b3584c3d28021d106c3529bc096be31ab951ea9b12cc47c4cb3378687',
  'HC-AGR-2026.12-v1|child|true': 'bd0c909b12043914992b26142a598332f4ec7c0360ce1848cd18e1c9f24d2c55 9ce85665b238040a8807eefae773b1fc7db37b66b8f869e56c09f11b4e931215',
  'HC-AGR-2026.12-v1|adult|false': '72e9225358fb0909982103beadc15c499736c2ab82b4504b6791cd1eada2d49d 1bbbf5dfcc81b0a7e2a36c10831e87daddf54448bef6f4ee58a653f7883c6eb2',
  'HC-AGR-2026.12-v1|adult|true': '6cbc603711a0fd2c27670dd7ed484aa4ff01f7c7279068d7d4762bdad520926b 1b44b14268c3f549a640ad9eb811846ffa0496b16e96c363998981eba7af10c2',
  'HC-AGR-2026.12-v1|older|false': '93c5c251ab8fd7f37b20222d09128111ca9a1ba8e63c2e74d2d8855f05c75032 80c2877a67725ae5827606eb52b7834039c5ee5c7d6c752a767a910440e3ab13',
  'HC-AGR-2026.12-v1|older|true': 'ef9fdc00d384e8e2a97f5a4d81ca10c1eff73c3cb461a254e89e9807ee4e24fb 2010473f415e0e9c98944c214a9ddaeda06d7ec963a97539098f9a7db921eea5',
  'HC-AGR-2026.12-v1|unknown|false': '72e9225358fb0909982103beadc15c499736c2ab82b4504b6791cd1eada2d49d 1bbbf5dfcc81b0a7e2a36c10831e87daddf54448bef6f4ee58a653f7883c6eb2',
  'HC-AGR-2026.12-v1|unknown|true': '6cbc603711a0fd2c27670dd7ed484aa4ff01f7c7279068d7d4762bdad520926b 1b44b14268c3f549a640ad9eb811846ffa0496b16e96c363998981eba7af10c2',
  'HC-AGR-2026.12-v2|child|false': 'e06c064d8bd3304dfbd3760f9279939b13aada3c42b348c086afc8ae9abbe57f 71ef83c2cadf233fd1069b693875932a77665121dc94dd4c0fc7d82208bfae0a',
  'HC-AGR-2026.12-v2|child|true': '948518d169a9bbc4a748e5caad2cfeba75df0806ee38e5d66edf4233b6461717 1e3294f1259431b3ffebfde1cf6fe88bd013675bda940a878d88f3cc48c1721b',
  'HC-AGR-2026.12-v2|adult|false': '9102d9043ccac4ec4ec86e27f16252a9840780b6338938814597d053df28ee8a e84a2068dd6d2d843f956ceedeb3b52e7a79d856af27776975ac970977fcf213',
  'HC-AGR-2026.12-v2|adult|true': '4245178c468cf62da569ab6ecd6f2edc9288d9b96cd9806c188614714b1a5d14 2e437bc56d6278f8cd8a88f692c2ad9915e4213d9e86b9e22f22c52e6555d094',
  'HC-AGR-2026.12-v2|older|false': '6ee361a1ab1b882ad1a416a584982d9f3c9c2bf608988b55d3c0aefebea36319 2a232b4743d84740570cdbb58b4de740d76312adb00c43fb7ad52076f0ccc12d',
  'HC-AGR-2026.12-v2|older|true': '97e914e73fabc902cdc622fc9ae6237e1f5936411ae820b377ed75889dd53326 47c1a2d9992f37566182dc4c26a44dd814ff51c7d90f361d94fe142bb611f6f9',
  'HC-AGR-2026.12-v2|unknown|false': '9102d9043ccac4ec4ec86e27f16252a9840780b6338938814597d053df28ee8a e84a2068dd6d2d843f956ceedeb3b52e7a79d856af27776975ac970977fcf213',
  'HC-AGR-2026.12-v2|unknown|true': '4245178c468cf62da569ab6ecd6f2edc9288d9b96cd9806c188614714b1a5d14 2e437bc56d6278f8cd8a88f692c2ad9915e4213d9e86b9e22f22c52e6555d094',
};

/** documentHash(patientDocument()) on v1 / v2 with the settings as they were (24 h, 'Enugu State'), before v3. */
const GOLDEN_DOCS: Record<string, string> = {
  [`${ADULT}|${AGREEMENT_VERSION_V1}`]: '4c2c5c8aaaafcba404354192cbab2db96b6fe21f46757fd0d0e90df414771beb',
  [`${ADULT}|${AGREEMENT_VERSION_V2}`]: '478a7d9bae6fa2a497ffb1b3d7482da0e9ea53b4ad3dddc0bc5724a41c45089b',
  ['2016-01-01|' + AGREEMENT_VERSION_V1]: 'f10b36f1ba3e538ac04ff0b451db009da3c68f7abd6a3f6998bb8fc250a02e6d',
  ['2016-01-01|' + AGREEMENT_VERSION_V2]: '6376ac6f66d2db43b0c8bc1036491e991298ad882669c5a1aea322e6ca5db9a9',
  [`${OLDER}|${AGREEMENT_VERSION_V1}`]: '977ff729df1848677247b7afba08d3e67b539f541c01ed91c3ca8c29e3c8d5d7',
  [`${OLDER}|${AGREEMENT_VERSION_V2}`]: '997e780f51fa379502accd3a854cfed6450b18fdb5f4bdf883e3b688146abc95',
  // A 16-year-old on v2: no co-signature rule in an old document.
  [`${SEVENTEEN}|${AGREEMENT_VERSION_V1}`]: 'f10b36f1ba3e538ac04ff0b451db009da3c68f7abd6a3f6998bb8fc250a02e6d',
  [`${SEVENTEEN}|${AGREEMENT_VERSION_V2}`]: '6376ac6f66d2db43b0c8bc1036491e991298ad882669c5a1aea322e6ca5db9a9',
};

describe('signed v1 and v2 agreements re-render byte for byte', () => {
  it.each(Object.keys(GOLDEN))('%s', key => {
    const [v, g, sc] = key.split('|');
    for (const extra of [{}, { youngPerson: true }]) {
      const a = renderAgreement(vars, g as AgreementAgeGroup, { sickleCell: sc === 'true', ...extra }, v);
      expect(a.version).toBe(v);
      expect(`${hashOf(a)} ${hashOf(agreementText(a))}`).toBe(GOLDEN[key]);
    }
  });

  it.each(Object.keys(GOLDEN_DOCS))('patient document %s', key => {
    const [dob, v] = key.split('|');
    // The settings as they were when v1 / v2 were signed: no built-in bank account yet.
    const old = { ...DEFAULT_SETTINGS, visitCancellationHours: 24, disputeVenue: 'Enugu State', bankName: '', accountName: '', accountNumber: '' };
    const fresh = newEnrolment({ id: 'e1', patientId: 'p1', actor: { id: 'u1', name: 'N' }, settings: old, now: NOW });
    // As enrolled then: plan options (2-weekly / monthly, 15 Dec 2026) did not exist, so no signed v1 / v2 record has them.
    const { planOptions: _po, ...feesThen } = fresh.fees;
    const e = { ...fresh, fees: feesThen };
    const d = patientDocument(e, who(dob), old, NOW, v);
    expect(d.signingRules).toBeUndefined();
    expect(documentHash(d)).toBe(GOLDEN_DOCS[key]);
  });

  it('v1 and v2 stay selectable; v3 is current', () => {
    expect(Object.keys(AGREEMENT_TEMPLATES)).toEqual([AGREEMENT_VERSION_V1, AGREEMENT_VERSION_V2, AGREEMENT_VERSION_V3]);
    expect(AGREEMENT_VERSION).toBe('HC-AGR-2026.12-v3');
    expect(renderAgreement(vars, 'adult', {}, AGREEMENT_VERSION_V2).version).toBe(AGREEMENT_VERSION_V2);
    expect(renderAgreement(vars, 'adult', {}, 'no-such-version').version).toBe(AGREEMENT_VERSION_V3);
  });
});

// ── v3 text ─────────────────────────────────────────────────────────────────

describe('agreement v3 renders completely', () => {
  it('uses the same placeholders as v2, all filled, every clause reference resolved, for every group', () => {
    expect(templatePlaceholders()).toEqual(KEYS);
    for (const g of GROUPS) for (const o of [{}, { sickleCell: true }, { youngPerson: true }, { sickleCell: true, youngPerson: true }]) {
      const a = renderAgreement(vars, g, o);
      const all = JSON.stringify(a);
      expect(all, `${g} ${JSON.stringify(o)}`).not.toMatch(/\{\{|\[see above\]|\[not set\]/);
      a.sections.forEach((s, i) => expect(s.title.startsWith(`${i + 1}. `)).toBe(true));
    }
  });

  it('keeps the review notice: still a draft for the owner\'s lawyer', () => {
    expect(renderAgreement(vars, 'adult').reviewNotice).toBe(AGREEMENT_REVIEW_NOTICE);
    expect(AGREEMENT_REVIEW_NOTICE).toMatch(/draft/);
  });
});

describe('agreement v3 says what the owner decided', () => {
  const adult = renderAgreement(vars, 'adult');
  const text = (a = adult, id?: string) => (id ? a.sections.find(s => s.id === id)!.paragraphs.join(' ') : a.sections.flatMap(s => s.paragraphs).join(' '));
  const v2 = renderAgreement(vars, 'adult', {}, AGREEMENT_VERSION_V2);

  it('1. electronic signature and the signing certificate', () => {
    expect(text(adult, 'entire')).toMatch(/same effect as a handwritten signature, as Nigerian law on electronic signatures allows/);
    expect(text(adult, 'entire')).toMatch(/signing certificate/);
    expect(text(adult, 'entire')).toMatch(/internet address/);
    expect(clauseIdsFor('adult')).toContain('e_signature');
  });

  it('2. visit location (the team, never the patient), photos, weekly updates and HIV in them', () => {
    const d = text(adult, 'data');
    expect(d).toMatch(/"Arrive" or "Leave"/);
    expect(d).toMatch(/The Patient is never tracked/);
    expect(d).toMatch(/wound, a dressing or the Patient's meals/);
    expect(d).toMatch(/agreement at the time/);
    expect(d).toMatch(/each week/);
    expect(d).toMatch(/plan link/);
    expect(d).toMatch(/HIV is included in an update only where the Patient has given written consent naming the reader/);
  });

  it('3. records abroad and de-identified assisted analysis, with its own ticked key term', () => {
    const s = text(adult, 'storage');
    expect(s).toMatch(/outside Nigeria/);
    expect(s).toMatch(/de-identified text/);
    expect(s).toMatch(/never the Patient's name, phone number or address/);
    const c = adult.clauses.find(x => x.id === 'storage_abroad')!;
    expect(c.text).toMatch(/explicit consent/);
    expect(c.text).toMatch(/outside Nigeria/);
    expect(c.text).toMatch(/clause \d+/);
    for (const g of GROUPS) expect(clauseIdsFor(g)).toContain('storage_abroad');
    expect(clauseIdsFor('adult', AGREEMENT_VERSION_V2)).not.toContain('storage_abroad');
  });

  it('4. retention: 10 years, or a child\'s 25th birthday if later', () => {
    expect(text(adult, 'retention')).toMatch(/10 years after home care ends/);
    expect(text(adult, 'retention')).toMatch(/25th birthday if that is later/);
    expect(text(adult, 'retention')).toMatch(/deleted, or anonymised/);
  });

  it('5. 16 and 17: the parent consents, the young person signs too (section and key term only then)', () => {
    expect(sectionIdsFor('child', { youngPerson: true })).toContain('young_person');
    expect(sectionIdsFor('child')).not.toContain('young_person');
    expect(sectionIdsFor('adult', { youngPerson: true })).not.toContain('young_person');
    expect(clauseIdsFor('child', AGREEMENT_VERSION, { youngPerson: true })).toContain('young_person');
    expect(clauseIdsFor('child')).not.toContain('young_person');
    const teen = renderAgreement(vars, 'child', { youngPerson: true });
    expect(text(teen, 'young_person')).toMatch(/parent or legal guardian gives the legal consent/);
    expect(text(teen, 'young_person')).toMatch(/The Patient also signs/);
    expect(text(teen, 'young_person')).toMatch(/unable to sign, the parent or guardian records the reason/);
  });

  it('6. adults who cannot decide: legally authorised person, else spouse, adult child, parent, adult sibling', () => {
    for (const g of ['adult', 'older', 'unknown'] as const) expect(sectionIdsFor(g)).toContain('capacity');
    expect(sectionIdsFor('child')).not.toContain('capacity');
    const c = text(adult, 'capacity');
    expect(c).toMatch(/legally authorised/);
    expect(c).toMatch(/first the Patient's spouse; then an adult child; then a parent; then an adult brother or sister/);
    expect(c).toMatch(/no person higher in this order is available and willing/);
    expect(c).toMatch(/a doctor of the Practice records in the Patient's records why the Patient cannot decide/);
    expect(text(renderAgreement(vars, 'older'), 'older')).toMatch(/clause \d+/);
  });

  it('7. HIV status never disclosed without written consent naming the person (HIV and AIDS (Anti-Discrimination) Act 2014)', () => {
    expect(text(adult, 'sensitive')).toMatch(/HIV and AIDS \(Anti-Discrimination\) Act 2014/);
    expect(text(adult, 'sensitive')).toMatch(/never disclosed to relatives, in reports, or to anyone outside the clinicians treating the Patient, without the Patient's written consent naming the person/);
  });

  it('8. emergencies: life-saving care and transfer first, family told, billed afterwards under the additional-charges clause', () => {
    const e = text(adult, 'emergency');
    const n = adult.sections.findIndex(s => s.id === 'extra_charges') + 1;
    expect(e).toMatch(/immediate life-saving care/);
    expect(e).toMatch(/without waiting for written consent or for payment/);
    expect(e).toMatch(/inform the Client and the family as soon as possible/);
    expect(e).toContain(`billed afterwards under clause ${n}`);
  });

  it('9. refunds unchanged; the patient may stop any treatment immediately', () => {
    // Same words as v2 (only the clause numbers it cites move, as sections were added).
    const words = (a: typeof adult) => text(a, 'refunds').replace(/clause \d+/g, 'clause N');
    expect(words(adult)).toBe(words(v2));
    expect(text(adult, 'refunds')).toMatch(/refund the fees paid for visits not yet delivered/);
    expect(text(adult, 'refunds')).toMatch(/Coordination fees for the period already begun are not refundable/);
    expect(text(adult, 'withdraw')).toMatch(/refuse or stop any treatment immediately, at any time, without giving notice/);
  });

  it('10. disputes: complaints (written reply in 14 days), Multi-Door Courthouse mediation, then the courts after 30 days; regulators any time', () => {
    const l = text(adult, 'law');
    expect(l).toMatch(/reply in writing within 14 days/);
    expect(l).toMatch(/Enugu State Multi-Door Courthouse, or to another mediator both parties agree/);
    expect(l).toMatch(/30 days after the mediation starts/);
    expect(l).toContain('courts of competent jurisdiction in <disputeVenue>');
    const c = text(adult, 'complaints');
    for (const r of ['Medical and Dental Council of Nigeria', 'Nigeria Data Protection Commission', 'Federal Competition and Consumer Protection Commission']) expect(c).toContain(r);
    expect(c).toMatch(/at any time/);
    expect(c).toMatch(/written reply within 14 days/);
  });

  it('11. liability is word for word as in v2 (and v1)', () => {
    const liab = (v: string) => AGREEMENT_TEMPLATES[v].sections.find(s => s.id === 'liability');
    expect(liab(AGREEMENT_VERSION_V3)).toEqual(liab(AGREEMENT_VERSION_V2));
    expect(liab(AGREEMENT_VERSION_V2)).toEqual(liab(AGREEMENT_VERSION_V1));
  });

  it('the refunds and fees sections are unchanged from v2', () => {
    for (const id of ['refunds', 'fees', 'exclusions', 'extra_charges', 'visits', 'scope']) {
      const sec = (v: string) => AGREEMENT_TEMPLATES[v].sections.find(s => s.id === id);
      expect(sec(AGREEMENT_VERSION_V3), id).toEqual(sec(AGREEMENT_VERSION_V2));
    }
  });
});

describe('settings defaults (the owner\'s saved values are kept)', () => {
  it('new defaults: refund 14 days, notice 7 days, cancellation 12 hours, disputes in Enugu, Enugu State', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ refundDays: 14, terminationNoticeDays: 7, visitCancellationHours: 12, disputeVenue: 'Enugu, Enugu State' });
  });
  it('a saved value is not replaced by the new default', () => {
    expect(normaliseSettings({ visitCancellationHours: 24, disputeVenue: 'Enugu State' })).toMatchObject({ visitCancellationHours: 24, disputeVenue: 'Enugu State' });
  });
});

// ── 16 and 17: the co-signature ─────────────────────────────────────────────

const baseForm = { name: 'Ngozi Obi', capacity: 'parent_guardian' as const, relationship: 'Mother', reason: 'The patient is a child (under 18).', phone: '', parentalResponsibility: true, childAssent: 'given' as const, lacksCapacity: '' as const, capacityConcern: '', clauses: [] as string[] };
const docFor = (dob: string, v?: string) => patientDocument(enrolment(), who(dob), DEFAULT_SETTINGS, NOW, v);
const allClauses = (d: PatientLinkDocument) => d.agreement.clauses.map(c => c.id);

describe('a patient of 16 or 17 co-signs (v3)', () => {
  it('the document asks for it at 16 and 17 only, and only on v3', () => {
    expect(docFor(SIXTEEN).signingRules).toEqual({ youngPersonSigns: true, nextOfKinOrder: false });
    expect(docFor(SEVENTEEN).signingRules?.youngPersonSigns).toBe(true);
    expect(docFor(FIFTEEN).signingRules?.youngPersonSigns).toBe(false);
    expect(docFor(ADULT).signingRules).toEqual({ youngPersonSigns: false, nextOfKinOrder: true });
    expect(docFor(SEVENTEEN, AGREEMENT_VERSION_V2).signingRules).toBeUndefined();
    expect(allClauses(docFor(SEVENTEEN))).toContain('young_person');
    expect(allClauses(docFor(FIFTEEN))).not.toContain('young_person');
    expect(docFor(SEVENTEEN).agreement.sections.map(s => s.id)).toContain('young_person');
  });

  it('is required for 16-17: refused without, accepted signed or "unable" with a reason', () => {
    const d = docFor(SEVENTEEN);
    const h = documentHash(d);
    const req = patientRequirementsOf(d, h);
    const form = { ...baseForm, clauses: allClauses(d) };
    const signed = signFormToPayload({ ...form, ypName: 'Chidi Obi' }, PNG, d, h, undefined, PNG);
    expect(patientPayloadProblem(signed, req)).toBeNull();
    const { youngPerson: _omit, ...without } = signed;
    expect(patientPayloadProblem(without, req)).toBe('young person');
    expect(patientPayloadProblem(signFormToPayload({ ...form, ypName: 'Chidi Obi' }, PNG, d, h, undefined, undefined), req)).toBe('young person signature');
    expect(patientPayloadProblem(signFormToPayload({ ...form, ypName: '' }, PNG, d, h, undefined, PNG), req)).toBe('young person name');
    expect(patientPayloadProblem(signFormToPayload({ ...form, ypUnable: true, ypReason: 'Too unwell after surgery' }, PNG, d, h), req)).toBeNull();
    expect(patientPayloadProblem(signFormToPayload({ ...form, ypUnable: true, ypReason: '' }, PNG, d, h), req)).toBe('young person reason');
    expect(problemInWords('young person reason')).toMatch(/why/);
  });

  it('is not asked for, and refused if sent, otherwise (15, adults, v2)', () => {
    for (const [dob, v] of [[FIFTEEN, undefined], [ADULT, undefined], [SEVENTEEN, AGREEMENT_VERSION_V2]] as const) {
      const d = docFor(dob, v);
      const h = documentHash(d);
      const form = dob === ADULT ? { ...baseForm, name: 'Ada Obi', capacity: 'patient' as const } : baseForm;
      const p = signFormToPayload({ ...form, clauses: allClauses(d), ypName: 'X Y' }, PNG, d, h, undefined, PNG);
      expect(p.youngPerson, `${dob} ${v}`).toBeUndefined();
      expect(patientPayloadProblem(p, patientRequirementsOf(d, h)), `${dob} ${v}`).toBeNull();
      expect(patientPayloadProblem({ ...p, youngPerson: { unable: true, unableReason: 'n/a' } }, patientRequirementsOf(d, h))).toBe('unknown field youngPerson');
    }
  });
});

// ── adults who cannot decide: the next-of-kin order ─────────────────────────

describe('the next-of-kin order (v3)', () => {
  const kin = { name: 'Emeka Obi', capacity: 'relative' as const, relationship: 'Son', reasonPatientNotSigning: 'Advanced dementia', patientLacksCapacity: true, capacityConcern: 'Cannot retain the information' };
  const req = { ageGroup: 'older' as const, assentExpected: false, nextOfKinOrder: true };

  it('is spouse, adult child, parent, adult sibling — the same list on the page, in validation and on the server', () => {
    expect(NEXT_OF_KIN_ORDER.map(k => k.id)).toEqual(['spouse', 'adult_child', 'parent', 'adult_sibling']);
    expect([...KIN_RANK_IDS]).toEqual(NEXT_OF_KIN_ORDER.map(k => k.id));
    const sql = readFileSync(join(ROOT, 'supabase/migrations/20261209100000_home_care_agreement_v3.sql'), 'utf8');
    expect(sql).toContain("NOT IN ('spouse', 'adult_child', 'parent', 'adult_sibling')");
  });

  it('a relative signing for an adult who cannot decide must give their place and confirm no one higher is available', () => {
    expect(signerProblem(kin, req)).toBe('kin order');
    expect(signerProblem({ ...kin, kinRank: 'adult_child' }, req)).toBe('higher kin');
    expect(signerProblem({ ...kin, kinRank: 'adult_child', noHigherKin: false }, req)).toBe('higher kin');
    expect(signerProblem({ ...kin, kinRank: 'cousin', noHigherKin: true }, req)).toBe('kin order');
    expect(signerProblem({ ...kin, kinRank: 'adult_child', noHigherKin: true }, req)).toBeNull();
  });

  it('does not rank a legally authorised representative, or a relative signing for a patient who CAN decide', () => {
    expect(signerProblem({ ...kin, capacity: 'legal_representative', relationship: 'Court-appointed guardian' }, req)).toBeNull();
    expect(signerProblem({ ...kin, patientLacksCapacity: false, capacityConcern: undefined }, req)).toBeNull();
  });

  it('is not part of v1 / v2 signing: the extra fields are refused there', () => {
    expect(signerProblem({ ...kin, kinRank: 'spouse', noHigherKin: true }, { ageGroup: 'older', assentExpected: false })).toBe('unknown signer field kinRank');
    expect(signerProblem(kin, { ageGroup: 'older', assentExpected: false })).toBeNull();
  });

  it('the page sends the rank, sets the relationship from it, and the server rule is met', () => {
    const d = docFor(OLDER);
    const h = documentHash(d);
    const p = signFormToPayload({
      name: 'Emeka Obi', capacity: 'relative', relationship: '', reason: 'Advanced dementia', phone: '', parentalResponsibility: false, childAssent: '',
      lacksCapacity: 'yes', capacityConcern: 'Cannot retain the information', clauses: allClauses(d), kinRank: 'adult_child', noHigherKin: true,
    }, PNG, d, h);
    expect(p.signer).toMatchObject({ kinRank: 'adult_child', noHigherKin: true, relationship: 'Adult son or daughter' });
    expect(patientPayloadProblem(p, patientRequirementsOf(d, h))).toBeNull();
  });
});

// ── the doctor's capacity note ─────────────────────────────────────────────

describe('the capacity note', () => {
  const signedBy = (capacity: 'patient' | 'relative') => ({
    ...enrolment(),
    agreement: { agreementVersion: AGREEMENT_VERSION, contentHash: 'a'.repeat(64), signer: { name: 'Emeka Obi', capacity }, clauses: [], signatureDataUrl: PNG, signedAt: NOW.toISOString(), shareId: 's1', submissionId: 'sub1', acceptedBy: 'u1', acceptedAt: NOW.toISOString() },
  });

  it('is prompted for an adult signed for by someone else, until a doctor records it', () => {
    const e = signedBy('relative');
    expect(capacityNoteNeeded(e, 'older')).toBe(true);
    expect(capacityNoteNeeded(e, 'child')).toBe(false);
    expect(capacityNoteNeeded(signedBy('patient'), 'adult')).toBe(false);
    expect(capacityNoteNeeded(enrolment(), 'adult')).toBe(false);
    expect(() => recordCapacityNote(e, { assessedByName: '', assessedOn: '2026-12-05', reason: 'Dementia' }, actor, NOW)).toThrow(/doctor/);
    expect(() => recordCapacityNote(e, { assessedByName: 'Dr Eze', assessedOn: '', reason: 'Dementia' }, actor, NOW)).toThrow(/date/);
    expect(() => recordCapacityNote(e, { assessedByName: 'Dr Eze', assessedOn: '2026-12-05', reason: '' }, actor, NOW)).toThrow(/why/);
    const noted = recordCapacityNote(e, { assessedByName: 'Dr Eze', assessedOn: '2026-12-04', reason: 'Advanced dementia: could not retain the information' }, actor, NOW);
    expect(noted.plan.capacityNote).toMatchObject({ assessedByName: 'Dr Eze', assessedOn: '2026-12-04', recordedBy: 'u1' });
    expect(capacityNoteNeeded(noted, 'older')).toBe(false);
    expect(noted.history.some(h => h.status === 'note' && /Capacity note recorded \(assessed by Dr Eze on 2026-12-04\)/.test(h.note ?? ''))).toBe(true);
    // The reason stays in the note itself, not in the history line.
    expect(JSON.stringify(noted.history)).not.toMatch(/dementia/);
  });

  it('never changes what was signed (no link document reads it)', () => {
    const e = enrolment();
    const noted = recordCapacityNote(e, { assessedByName: 'Dr Eze', assessedOn: '2026-12-04', reason: 'Stroke; cannot communicate a decision' }, actor, NOW);
    expect(documentHash(patientDocument(noted, who(OLDER), DEFAULT_SETTINGS, NOW))).toBe(documentHash(patientDocument(e, who(OLDER), DEFAULT_SETTINGS, NOW)));
  });

  it('only doctors may record it', () => {
    for (const r of ['doctor', 'consultant', 'registrar', 'house_officer', 'super_admin']) expect(canHomeCare(r, 'capacity'), r).toBe(true);
    for (const r of ['nurse', 'accountant', 'hospital_admin', 'home_care_giver']) expect(canHomeCare(r, 'capacity'), r).toBe(false);
  });
});

// ── the signing certificate ─────────────────────────────────────────────────

describe('the signing certificate', () => {
  const e = enrolment();
  const d = patientDocument(e, who(SEVENTEEN), DEFAULT_SETTINGS, NOW);
  const snap = snapshotOf(d, NOW);
  const payload = signFormToPayload({ ...baseForm, phone: '0803 123 4567', clauses: allClauses(d), ypName: 'Chidi Obi' }, PNG, snap.document as PatientLinkDocument, snap.contentHash, 'Mozilla/5.0 (Linux; Android 14)', PNG);
  const sub: SubmissionRow = {
    id: 'sub-123', share_id: 'share-456', enrolment_id: 'e1', patient_id: 'p1', kind: 'patient', recipient_key: 'patient',
    submitter_name: 'Ngozi Obi', submitter_phone: '0803 123 4567', content_hash: snap.contentHash, ip: '102.89.1.2', user_agent: 'Mozilla/5.0 (server-seen)',
    submitted_at: '2026-12-05T09:30:15Z', payload, status: 'pending',
  };
  // What the link returns once signed (app_home_care_link_open, v3).
  const sent = { submitted_at: sub.submitted_at, status: 'accepted' as const, payload: JSON.parse(JSON.stringify(payload)) as PatientSubmissionPayload, id: sub.id, share_id: sub.share_id, ip: sub.ip, user_agent: sub.user_agent };
  const pub = linkCertificateInput(snap.document as PatientLinkDocument, sent, { shared_by: 'Nurse Coordinator' }, true);
  const accepted = acceptSignature(e, sub, actor, new Date('2026-12-05T11:00:00Z'));
  const staff = signedCopyInput(accepted, who(SEVENTEEN), DEFAULT_SETTINGS, NOW)!;
  const rows = (c: typeof pub) => Object.fromEntries(certificateRows(c).map(r => [r.label, r.value]));

  it('the accepted agreement keeps the young person\'s signature and the browser the server saw', () => {
    expect(accepted.agreement!.youngPerson).toEqual(payload.youngPerson);
    expect(accepted.agreement!.userAgent).toBe('Mozilla/5.0 (server-seen)');
  });

  it('prints who signed, who else signed, when, where, the version and both fingerprints', () => {
    const r = rows(pub);
    expect(r['Signed by']).toBe('Ngozi Obi');
    expect(r['Signed as']).toBe('Parent / legal guardian — Mother');
    expect(r['Also signed by']).toBe('Chidi Obi (the patient, aged 16 or 17) signed as well, to show their own agreement.');
    expect(r['Date and time signed']).toMatch(/^5 December 2026(,| at) 10:30:15 \(Nigeria time, WAT\) — 2026-12-05T09:30:15\.000Z$/);
    expect(r['Signer\'s phone']).toBe('0803 123 4567');
    expect(r['Signed on']).toContain('share-456');
    expect(r['Submission reference']).toBe('sub-123');
    expect(r['Internet address (as the server recorded it)']).toBe('102.89.1.2');
    expect(r['Browser (as the server recorded it)']).toBe('Mozilla/5.0 (server-seen)');
    expect(r['Device (as the signing page reported it)']).toBe('Mozilla/5.0 (Linux; Android 14)');
    expect(r.Agreement).toContain(AGREEMENT_VERSION_V3);
    expect(r['Agreement fingerprint (SHA-256 of the plan and agreement shown)']).toBe(snap.contentHash);
    expect(r['Signing record fingerprint (SHA-256 of the signature record)']).toMatch(/^[0-9a-f]{64}$/);
    expect(r['Key terms ticked']).toBe(`${d.agreement.clauses.length} of ${d.agreement.clauses.length}`);
  });

  it('the signing record fingerprint covers the young person\'s signature, and the staff copy gives the same one', () => {
    const a = signingRecordHash(recordFromPayload(payload));
    expect(signingRecordHash(recordFromAgreement(accepted.agreement!))).toBe(a);
    expect(rows(staff)['Signing record fingerprint (SHA-256 of the signature record)']).toBe(a);
    expect(signingRecordHash(recordFromPayload({ ...payload, youngPerson: { unable: true, unableReason: 'Asleep' } }))).not.toBe(a);
    expect(signingRecordHash(recordFromPayload({ ...payload, clauses: payload.clauses.slice(1) }))).not.toBe(a);
    expect(staff.documentMatches).toBe(true);
    expect(rows(staff).Status).toMatch(/Accepted by the practice \(Dr Coordinator\)/);
  });

  it('invents nothing: what the server did not record says so', () => {
    const bare = linkCertificateInput(snap.document as PatientLinkDocument, { submitted_at: sub.submitted_at, status: 'pending', payload: { ...payload, device: undefined } }, { shared_by: null }, true);
    const r = rows(bare);
    expect(r['Internet address (as the server recorded it)']).toBe('Not recorded');
    expect(r['Browser (as the server recorded it)']).toBe('Not recorded');
    expect(r['Device (as the signing page reported it)']).toBe('Not recorded');
    expect(r['Submission reference']).toBeUndefined();
    expect(r['Link sent by']).toBeUndefined();
    expect(r.Status).toBe('Received by the practice');
  });

  it('the staff copy of a plan changed since signing says so', () => {
    const changed = { ...accepted, plan: { ...accepted.plan, goals: ['A new goal'] } };
    const c = signedCopyInput(changed, who(SEVENTEEN), DEFAULT_SETTINGS, NOW)!;
    expect(c.documentMatches).toBe(false);
    expect(certificateNotes(c)[0]).toMatch(/^WARNING: .*differs from what was signed/);
    expect(rows(c)['Agreement fingerprint (SHA-256 of the plan and agreement shown)']).toBe(snap.contentHash);
  });

  it('the PDF ends with the certificate page', async () => {
    const pdf = await renderSignedCopyPdf(pub);
    const raw = pdf.output();
    expect(raw.startsWith('%PDF')).toBe(true);
    expect(pdf.getNumberOfPages()).toBeGreaterThan(2);
    expect(raw).toContain('SIGNING CERTIFICATE');
    expect(raw).toContain(snap.contentHash);
    expect(raw).toContain('102.89.1.2');
    expect(raw).toContain('Chidi Obi');
    expect(raw.lastIndexOf('SIGNING CERTIFICATE')).toBeGreaterThan(raw.lastIndexOf('Key terms confirmed by the signer'));
  });

  it('prints only characters Helvetica can draw', () => {
    expect(pdfSafe('₦5,000 — “ok” ✓ → ≥')).toBe('NGN 5,000 - "ok" [x] -> >=');
  });
});

// ── the migration ───────────────────────────────────────────────────────────

describe('the v3 migration', () => {
  const file = 'supabase/migrations/20261209100000_home_care_agreement_v3.sql';
  const sql = readFileSync(join(ROOT, file), 'utf8');

  it('only redefines the two functions, keeps their grants, adds no table, policy or grant to anon tables', () => {
    expect([...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_]+)\(/g)].map(m => m[1])).toEqual(['app_home_care_payload_problem', 'app_home_care_link_open']);
    expect(sql).not.toMatch(/CREATE (TABLE|POLICY|TRIGGER)|ALTER TABLE|DROP /i);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.app_home_care_payload_problem\(public\.home_care_shares, JSONB\) FROM PUBLIC, anon, authenticated;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.app_home_care_link_open\(TEXT, TEXT\) TO anon, authenticated, service_role;/);
    expect(sql).not.toMatch(/GRANT [^;]*ON (TABLE )?public\.home_care_[a-z_]+ TO anon/i);
    expect(sql).toMatch(/SECURITY DEFINER/);
  });

  it('checks the v3 rules only when the document carries them', () => {
    expect(sql).toMatch(/'signingRules' -> 'youngPersonSigns'/);
    expect(sql).toMatch(/'signingRules' -> 'nextOfKinOrder'/);
    expect(sql).toMatch(/NOT \(v_teen AND k = 'youngPerson'\)/);
    expect(sql).toMatch(/NOT \(v_kin AND k IN \('kinRank', 'noHigherKin'\)\)/);
    for (const code of ['young person', 'young person reason', 'young person name', 'young person signature', 'kin order', 'higher kin']) expect(sql).toContain(`'${code}'`);
  });

  it('copies the original function bodies, changing only the v3 parts', () => {
    const orig = readFileSync(join(ROOT, 'supabase/migrations/20261205120000_home_care.sql'), 'utf8').replace(/\r\n/g, '\n');
    const body = (s: string, name: string) => { const i = s.indexOf(`FUNCTION public.${name}(`); return s.slice(i, s.indexOf('$$;', i)); };
    const now = sql.replace(/\r\n/g, '\n');
    // Every line of the original survives in the new definition.
    for (const name of ['app_home_care_payload_problem', 'app_home_care_link_open']) {
      const newBody = body(now, name);
      for (const line of body(orig, name).split('\n')) {
        if (/^\s*IF k NOT IN \('v', 'kind', 'signer'|^\s*'parentalResponsibility', 'childAssent'/.test(line)) continue; // extended in place
        expect(newBody, `${name}: ${line}`).toContain(line);
      }
    }
  });

  it('is written with CRLF line endings', () => {
    expect(sql.includes('\r\n')).toBe(true);
    expect(sql.replace(/\r\n/g, '').includes('\n')).toBe(false);
  });
});
