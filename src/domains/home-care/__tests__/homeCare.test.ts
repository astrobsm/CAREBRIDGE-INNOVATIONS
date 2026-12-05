/**
 * Home care: fees, the lifecycle gate, who may sign (children, older
 * adults), the agreement, document hashes, HIV confidentiality and the sickle
 * cell red flags. Pure logic only (no cloud sync, no database).
 */
import { describe, expect, it } from 'vitest';
import { ageProfile, PAEDIATRIC_RED_FLAGS } from '../ageProfile';
import { clauseIdsFor, renderAgreement, sectionIdsFor, templatePlaceholders, type AgreementVars } from '../agreement';
import { hivSharedWith, SICKLE_RED_FLAGS } from '../conditions';
import { documentHash, memberDocument, patientDocument, type PatientBasics } from '../documents';
import { feeSummary, packageWeeks, paidTotal } from '../fees';
import { canStart, commencementChecklist, deriveStatus } from '../lifecycle';
import { missingRedFlags, newEnrolment, newMember, recordPayment, startCare, withDerived } from '../model';
import { canHomeCare } from '../permissions';
import { DEFAULT_SETTINGS } from '../settings';
import type { HomeCareEnrolment, PatientSubmissionPayload, SignedAgreement, TeamMember } from '../types';
import { memberPayloadProblem, patientPayloadProblem, signerProblem } from '../validate';
import { homeCareTokenFromPath, isPublicHomeCareLinkPath } from '../route';
import { memberInviteText, pinText } from '../whatsapp';

const NOW = new Date('2026-12-05T10:00:00Z');
const actor = { id: 'u1', name: 'Nurse Coordinator' };
const adult: PatientBasics = { firstName: 'Ada', lastName: 'Obi', hospitalNumber: 'H1', dateOfBirth: '1980-03-01', gender: 'female' };
const child: PatientBasics = { firstName: 'Chidi', lastName: 'Eze', hospitalNumber: 'H2', dateOfBirth: '2017-06-01', gender: 'male' };
const toddler: PatientBasics = { ...child, dateOfBirth: '2024-01-01' };
const older: PatientBasics = { firstName: 'Mama', lastName: 'Nwosu', hospitalNumber: 'H3', dateOfBirth: '1945-01-01', gender: 'female' };

const member = (role: TeamMember['role'], patch: Partial<TeamMember> = {}): TeamMember => ({
  ...newMember({ id: `m-${role}`, role, source: 'external', name: `${role} person`, phone: '08031234567' }),
  visitsPerWeek: 3, feePerVisit: 10000, feeSource: 'coordinator', registrationNumber: 'R1', ...patch,
});

function enrolment(group: 'adult' | 'child' | 'older' = 'adult', patch: Partial<HomeCareEnrolment> = {}): HomeCareEnrolment {
  const e = newEnrolment({ id: 'e1', patientId: 'p1', actor, settings: DEFAULT_SETTINGS, now: NOW, ageGroup: group });
  return withDerived({
    ...e,
    team: [member('nurse', { isLead: true }), member('care_assistant', { registrationNumber: undefined })],
    schedule: { startDate: '2026-12-10', durationWeeks: 4 },
    fees: { coordinationFee: { amount: 20000, basis: 'one_off' }, terms: 'full_package' },
    // The needs assessment is done (see intake.test.ts for the step itself).
    assessment: { source: 'direct', date: '2026-12-04', place: 'home', findings: 'Assessed at home', completedAt: NOW.toISOString(), completedBy: 'u1' },
    ...patch,
  }, NOW);
}

const sig = 'A'.repeat(300);

function signed(e: HomeCareEnrolment, p: PatientBasics, capacity: SignedAgreement['signer']['capacity'] = 'patient'): HomeCareEnrolment {
  const hash = documentHash(patientDocument(e, p, DEFAULT_SETTINGS, NOW));
  return {
    ...e,
    patientLink: { shareId: 's1', sentAt: NOW.toISOString(), expiresAt: NOW.toISOString(), contentHash: hash },
    agreement: {
      agreementVersion: 'v', contentHash: hash, signer: { name: 'Some One', capacity }, clauses: [], signatureDataUrl: 'data:image/png;base64,AAAA',
      signedAt: NOW.toISOString(), shareId: 's1', submissionId: 'sub1', acceptedBy: 'u1', acceptedAt: NOW.toISOString(),
    },
  };
}

describe('fees', () => {
  it('adds member visits, weekly items and one-off items into the package and the up-front amount', () => {
    const f = feeSummary(enrolment());
    // 2 members × 3 visits × 10 000 = 60 000 a week; 4 weeks = 240 000; + 20 000 once.
    expect(f.perWeek).toBe(60000);
    expect(f.packageTotal).toBe(260000);
    expect(f.requiredUpfront).toBe(260000);
    expect(f.missingFees).toEqual([]);
  });

  it('charges only the first period up front with first_period terms', () => {
    const f = feeSummary(enrolment('adult', { fees: { coordinationFee: { amount: 20000, basis: 'one_off' }, terms: 'first_period', periodWeeks: 1 } }));
    expect(f.requiredUpfront).toBe(80000);
  });

  it('assumes 4 weeks without an end and counts weeks from start to end', () => {
    expect(packageWeeks({})).toEqual({ weeks: 4, assumed: true });
    expect(packageWeeks({ startDate: '2026-12-01', endDate: '2026-12-14' }).weeks).toBe(2);
  });

  it('lists a member with no fee and leaves a declined member out', () => {
    const e = enrolment('adult', { team: [member('nurse', { feePerVisit: undefined }), member('doctor', { response: { decision: 'decline', respondedAt: '', submissionId: 'x' } })] });
    const f = feeSummary(e);
    expect(f.missingFees).toEqual(['nurse person']);
    expect(f.lines.some(l => l.label.includes('doctor'))).toBe(false);
  });

  it('ignores voided payments', () => {
    expect(paidTotal([
      { id: 'a', amount: 1000, date: '2026-12-01', method: 'cash', receivedBy: 'u', recordedAt: '' },
      { id: 'b', amount: 5000, date: '2026-12-01', method: 'cash', receivedBy: 'u', recordedAt: '', voidedAt: 'x' },
    ])).toBe(1000);
  });
});

describe('the lifecycle gate', () => {
  it('will not start care before the agreement is signed and the up-front payment received', () => {
    const e = enrolment();
    const hash = documentHash(patientDocument(e, adult, DEFAULT_SETTINGS, NOW));
    expect(canStart(e, hash).ok).toBe(false);
    const s = signed(e, adult);
    expect(canStart(s, hash).missing).toEqual([expect.stringContaining('Up-front payment')]);
    expect(() => startCare(s, actor, NOW, hash, 'adult')).toThrow(/cannot start/);
    const paid = recordPayment(s, { id: 'p', amount: 260000, date: '2026-12-05', method: 'transfer', reference: 'T1', receivedBy: 'u1', recordedAt: '' }, actor, NOW);
    expect(deriveStatus(paid)).toBe('paid');
    expect(canStart(paid, hash).ok).toBe(true);
    expect(startCare(paid, actor, NOW, hash, 'adult').status).toBe('active');
  });

  it('treats a signature as stale when the plan changes after signing', () => {
    const s = signed(enrolment(), adult);
    const changed = { ...s, plan: { ...s.plan, goals: ['A new goal'] } };
    const hash = documentHash(patientDocument(changed, adult, DEFAULT_SETTINGS, NOW));
    expect(commencementChecklist(changed, hash).find(i => i.id === 'signed')!.done).toBe(false);
  });

  it('for a child, needs paediatric competence and a parent / guardian signature', () => {
    const e = signed(enrolment('child'), child, 'patient');
    const hash = documentHash(patientDocument(e, child, DEFAULT_SETTINGS, NOW));
    const items = commencementChecklist(e, hash, 'child');
    expect(items.find(i => i.id === 'paediatric')!.done).toBe(false);
    expect(items.find(i => i.id === 'guardian')!.done).toBe(false);
    const ok = signed({ ...e, team: e.team.map(m => ({ ...m, paediatricCompetent: true })) }, child, 'parent_guardian');
    const items2 = commencementChecklist(ok, hash, 'child');
    expect(items2.find(i => i.id === 'paediatric')!.done).toBe(true);
    expect(items2.find(i => i.id === 'guardian')!.done).toBe(true);
  });
});

describe('who may sign', () => {
  const base = (signer: PatientSubmissionPayload['signer']): PatientSubmissionPayload => ({
    v: 1, kind: 'patient', signer, clauses: ['a'], signature: { mime: 'image/png', data: sig }, agreementVersion: 'v1', contentHash: 'h',
  });
  const req = (ageGroup: 'child' | 'adult' | 'older', assentExpected = false) => ({ clauses: ['a'], contentHash: 'h', version: 'v1', ageGroup, assentExpected });

  it('a child: the parent / guardian signs, confirming parental responsibility and the child\'s assent', () => {
    const p = base({ name: 'Ngozi Eze', capacity: 'parent_guardian', relationship: 'Mother', reasonPatientNotSigning: 'The patient is a child.', parentalResponsibility: true, childAssent: 'given' });
    expect(patientPayloadProblem(p, req('child', true))).toBeNull();
  });

  it('a child: blocked when the minor signs as the patient', () => {
    expect(patientPayloadProblem(base({ name: 'Chidi Eze', capacity: 'patient' }), req('child'))).toBe('child signer');
  });

  it('a child: blocked without parental responsibility, or without assent from 7 years', () => {
    expect(signerProblem({ name: 'Ngozi Eze', capacity: 'parent_guardian', relationship: 'Mother', reasonPatientNotSigning: 'Child', parentalResponsibility: false }, req('child'))).toBe('parental responsibility');
    expect(signerProblem({ name: 'Ngozi Eze', capacity: 'parent_guardian', relationship: 'Mother', reasonPatientNotSigning: 'Child', parentalResponsibility: true }, req('child', true))).toBe('assent');
  });

  it('an older adult: a representative signs with relationship, reason and the capacity answer', () => {
    const ok = base({ name: 'Emeka Nwosu', capacity: 'relative', relationship: 'Son', reasonPatientNotSigning: 'Dementia; cannot understand the plan', patientLacksCapacity: true, capacityConcern: 'Advanced dementia' });
    expect(patientPayloadProblem(ok, req('older'))).toBeNull();
    expect(patientPayloadProblem(base({ name: 'Emeka Nwosu', capacity: 'relative', relationship: 'Son', reasonPatientNotSigning: 'Away' }), req('older'))).toBe('capacity question');
    expect(patientPayloadProblem(base({ name: 'Emeka Nwosu', capacity: 'relative', relationship: 'Son', reasonPatientNotSigning: 'Unwell', patientLacksCapacity: true }), req('older'))).toBe('capacity concern');
    expect(patientPayloadProblem(base({ name: 'Emeka Nwosu', capacity: 'relative', relationship: 'Son' }), req('older'))).toBe('reason');
  });

  it('an adult cannot be signed for as a "parent / guardian"', () => {
    expect(signerProblem({ name: 'Ngozi Eze', capacity: 'parent_guardian' }, req('adult'))).toBe('signer capacity');
  });

  it('refuses a changed document, a missing clause and a missing signature', () => {
    const p = base({ name: 'Ada Obi', capacity: 'patient' });
    expect(patientPayloadProblem({ ...p, contentHash: 'other' }, req('adult'))).toBe('content changed');
    expect(patientPayloadProblem({ ...p, clauses: [] }, req('adult'))).toBe('clauses');
    expect(patientPayloadProblem({ ...p, signature: { mime: 'image/png', data: 'x' } }, req('adult'))).toBe('signature');
  });

  it('a team member: accepting needs a fee, the registration number and every confirmation', () => {
    const p = { v: 1, kind: 'member', decision: 'accept', name: 'Nurse Joy', phone: '08031234567', feePerVisit: 15000, registrationNumber: 'RN1', confirmations: ['a', 'b'] };
    expect(memberPayloadProblem(p, ['a', 'b'])).toBeNull();
    expect(memberPayloadProblem({ ...p, registrationNumber: undefined }, ['a', 'b'])).toBe('registration number');
    expect(memberPayloadProblem({ ...p, registrationNumber: undefined }, ['a', 'b'], false)).toBeNull();
    expect(memberPayloadProblem({ ...p, confirmations: ['a'] }, ['a', 'b'])).toBe('confirmations');
    expect(memberPayloadProblem({ ...p, feePerVisit: -1 }, ['a', 'b'])).toBe('fee');
    expect(memberPayloadProblem({ v: 1, kind: 'member', decision: 'decline', name: 'Nurse Joy', phone: '08031234567', confirmations: [] }, ['a'])).toBeNull();
  });
});

describe('the agreement', () => {
  const vars = Object.fromEntries(templatePlaceholders().map(k => [k, `<${k}>`])) as unknown as AgreementVars;

  it('fills every placeholder', () => {
    const a = renderAgreement(vars, 'adult', { sickleCell: true });
    const all = JSON.stringify(a);
    expect(all).not.toMatch(/\{\{/);
    expect(a.sections.map(s => s.title)[0]).toMatch(/^1\. /);
  });

  it('adds the children\'s section and guardian clauses only for a child, the older-person section only for 65+', () => {
    expect(sectionIdsFor('child')).toContain('children');
    expect(sectionIdsFor('adult')).not.toContain('children');
    expect(sectionIdsFor('older')).toContain('older');
    expect(clauseIdsFor('child')).toEqual(expect.arrayContaining(['parental_responsibility', 'responsible_adult']));
    expect(clauseIdsFor('adult')).not.toContain('parental_responsibility');
    expect(clauseIdsFor('older')).toContain('older_wishes');
  });

  it('always has the sensitive-information, safeguarding, data and liability sections; sickle cell only when on', () => {
    for (const id of ['sensitive', 'safeguarding', 'data', 'liability', 'law', 'emergency']) expect(sectionIdsFor('adult')).toContain(id);
    expect(sectionIdsFor('adult')).not.toContain('sickle_cell');
    expect(sectionIdsFor('adult', { sickleCell: true })).toContain('sickle_cell');
  });
});

describe('documents', () => {
  it('the patient document hash is stable across time of day (no clock in it)', () => {
    const e = enrolment();
    const a = documentHash(patientDocument(e, adult, DEFAULT_SETTINGS, NOW));
    const b = documentHash(patientDocument(e, adult, DEFAULT_SETTINGS, new Date('2026-12-05T18:30:00Z')));
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a child\'s patient document asks for assent from 7, not for a toddler', () => {
    expect(patientDocument(enrolment('child'), child, DEFAULT_SETTINGS, NOW).patient).toMatchObject({ ageGroup: 'child', assentExpected: true });
    expect(patientDocument(enrolment('child'), toddler, DEFAULT_SETTINGS, NOW).patient.assentExpected).toBe(false);
    expect(ageProfile(older.dateOfBirth, NOW).group).toBe('older');
  });

  it('a child\'s duty link carries the paediatric precautions and confirmations', () => {
    const e = enrolment('child');
    const d = memberDocument(e, e.team[0], child, DEFAULT_SETTINGS, NOW);
    expect(d.agePrecautions.length).toBeGreaterThan(0);
    expect(d.confirmations.map(c => c.id)).toEqual(expect.arrayContaining(['paediatric_competence', 'responsible_adult']));
    expect(e.plan.escalation!.map(r => r.sign)).toEqual(expect.arrayContaining(PAEDIATRIC_RED_FLAGS.map(r => r.sign)));
  });

  it('every clinical member\'s briefing has the sharps injury / PEP standard', () => {
    const e = enrolment();
    const d = memberDocument(e, e.team[0], adult, DEFAULT_SETTINGS, NOW);
    expect(JSON.stringify(d.standards)).toMatch(/72 hours/);
  });
});

describe('HIV confidentiality', () => {
  const withHiv = () => enrolment('adult', {
    team: [member('doctor', { isLead: true }), member('care_assistant')],
    plan: { ...enrolment().plan, problems: ['Chronic leg wound', 'HIV on ART'], conditions: { hiv: { enabled: true, artRegimen: 'TLD' } } },
  });

  it('is hidden from a care assistant by default and shown to the doctor', () => {
    const e = withHiv();
    const [doctor, carer] = e.team;
    expect(hivSharedWith(doctor)).toBe(true);
    expect(hivSharedWith(carer)).toBe(false);
    const forCarer = JSON.stringify(memberDocument(e, carer, adult, DEFAULT_SETTINGS, NOW));
    expect(forCarer).not.toMatch(/HIV|TLD|ART/);
    expect(forCarer).toMatch(/Chronic leg wound/);
    const forDoctor = JSON.stringify(memberDocument(e, doctor, adult, DEFAULT_SETTINGS, NOW));
    expect(forDoctor).toMatch(/HIV/);
    expect(forDoctor).toMatch(/TLD/);
  });

  it('the coordinator can switch it on for a care assistant, or off for a doctor', () => {
    const e = withHiv();
    expect(JSON.stringify(memberDocument(e, { ...e.team[1], shareHivInfo: true }, adult, DEFAULT_SETTINGS, NOW))).toMatch(/TLD/);
    expect(JSON.stringify(memberDocument(e, { ...e.team[0], shareHivInfo: false }, adult, DEFAULT_SETTINGS, NOW))).not.toMatch(/TLD/);
  });

  it('never appears in the team list or the WhatsApp invitation', () => {
    const e = withHiv();
    const d = patientDocument(e, adult, DEFAULT_SETTINGS, NOW);
    expect(JSON.stringify(d.team)).not.toMatch(/HIV/);
    const text = memberInviteText('https://x/home-care-link/t', { roleLabel: 'care assistant', patientInitials: 'A.O.', practiceName: 'P', expiresAt: NOW });
    expect(text).not.toMatch(/HIV|Ada|Obi/);
    expect(text).not.toMatch(/PIN is \d/);
    expect(pinText('1234', 'plan')).toMatch(/1234/);
  });
});

describe('sickle cell', () => {
  const withSickle = () => {
    const e = enrolment();
    return { ...e, plan: { ...e.plan, conditions: { sickleCell: { enabled: true, genotype: 'SS', painPlan: 'Paracetamol 1 g 6-hourly, max 4 g a day' } } } };
  };

  it('its red flags are offered for the escalation plan', () => {
    const missing = missingRedFlags(withSickle(), 'adult');
    expect(missing.map(r => r.sign)).toEqual(expect.arrayContaining(SICKLE_RED_FLAGS.map(r => r.sign)));
    const added = { ...withSickle(), plan: { ...withSickle().plan, escalation: [...(withSickle().plan.escalation ?? []), ...missing] } };
    expect(missingRedFlags(added, 'adult')).toEqual([]);
  });

  it('its red flags and pain plan appear in every member\'s duty link', () => {
    const e = withSickle();
    const d = memberDocument(e, e.team[1], adult, DEFAULT_SETTINGS, NOW);
    const s = JSON.stringify(d.conditions);
    expect(s).toMatch(/priapism/);
    expect(s).toMatch(/acute chest syndrome/);
    expect(s).toMatch(/max 4 g/);
  });

  it('adds the sickle cell section to the agreement', () => {
    expect(patientDocument(withSickle(), adult, DEFAULT_SETTINGS, NOW).agreement.sections.map(s => s.id)).toContain('sickle_cell');
  });
});

describe('permissions and routes', () => {
  it('lets nurses and doctors manage, the accountant record payments, a receptionist nothing', () => {
    expect(canHomeCare('nurse', 'manage')).toBe(true);
    expect(canHomeCare('nurse', 'payments')).toBe(false);
    expect(canHomeCare('accountant', 'payments')).toBe(true);
    expect(canHomeCare('receptionist', 'view')).toBe(false);
    expect(canHomeCare('super_admin', 'payments')).toBe(true);
  });

  it('recognises the public link path and its token', () => {
    expect(isPublicHomeCareLinkPath('/home-care-link/abcdefghijklmnopqrstuvwxyz_ABCDEF-0123456')).toBe(true);
    expect(isPublicHomeCareLinkPath('/home-care')).toBe(false);
    expect(homeCareTokenFromPath('/home-care-link/abcdefghijklmnopqrstuvwxyz_ABCDEF-0123456')).toBe('abcdefghijklmnopqrstuvwxyz_ABCDEF-0123456');
  });
});
