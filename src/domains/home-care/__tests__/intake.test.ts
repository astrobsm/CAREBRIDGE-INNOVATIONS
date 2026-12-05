/**
 * The two open home-care links (/home-care-apply and /home-care-join) and the
 * needs-assessment step: validation (the same rules the server applies), the
 * honeypot, the signature and its hash, the meds / lab exclusion, mapping an
 * application to a patient and a draft enrolment, a profile to a team
 * member, the registration-expiry flag, and the gate on sending the plan.
 * Pure logic only (no cloud sync, no database).
 */
import { describe, expect, it } from 'vitest';
import { clauseIdsFor, renderAgreement, templatePlaceholders, AGREEMENT_VERSION, AGREEMENT_VERSION_V1, AGREEMENT_VERSION_V2, type AgreementVars } from '../agreement';
import { agreementVersionFor, documentHash, feeSummaryText, patientDocument, type PatientBasics } from '../documents';
import {
  APPLY_CONDITIONS, APPLY_CONSENTS, CARE_NEEDS, COMPETENCIES, FEES_EXCLUSION_NOTICE, JOIN_CONSENTS, REFERENCE_PATTERN, WHAT_HAPPENS_NEXT,
  applicationProblem, intakeContentHash, intakeHashMatches, looksLikeBot, requiredApplyConsents, teamProfileProblem,
} from '../intake';
import {
  assessmentFromApplication, enrolmentFromApplication, matchCandidates, profileOptionLabel, registrationFlag, registrationInputFrom,
  teamMemberFromProfile, assessmentInviteText, type ApplicationRow, type TeamProfileRow,
} from '../intakeMapping';
import { assessmentState, canSendPlan, canStart, commencementChecklist } from '../lifecycle';
import { completeAssessment, newEnrolment, quickCompleteAssessment, reopenAssessment } from '../model';
import { applyFormToPayload, emptyApplyForm, emptyJoinForm, joinFormToPayload, restoreDraft, type ApplyForm, type JoinForm } from '../public/intakeForms';
import { HOME_CARE_APPLY_PATH, homeCareApplyLink, homeCareIntakeKind, homeCareJoinLink, isPublicHomeCareIntakePath, isPublicHomeCareLinkPath } from '../route';
import { DEFAULT_SETTINGS } from '../settings';
import { TEAM_ROLES } from '../types';
import { applyInviteText, joinInviteText } from '../whatsapp';

const NOW = new Date('2026-12-05T10:00:00Z');
const PNG = 'A'.repeat(400);
const actor = { id: 'u1', name: 'Nurse Coordinator' };

function applyForm(patch: Partial<ApplyForm> = {}): ApplyForm {
  return {
    ...emptyApplyForm(NOW.getTime() - 5 * 60_000),
    role: 'relative_carer', applicantName: 'Emeka Obi', applicantPhone: '08031234567', relationship: 'Son',
    fullName: 'Ada Ngozi Obi', dobMode: 'dob', dob: '1950-03-01', sex: 'female', phone: '08039876543', existing: 'no',
    house: '12 Ogui Road, Enugu', landmark: 'Near the market', lga: 'Enugu North', state: 'Enugu',
    needs: ['wound_care', 'physiotherapy'], description: 'Leg ulcer that needs dressing three times a week.',
    diagnosis: 'Venous leg ulcer', medicines: 'Metformin 500 mg; Amlodipine 5 mg', allergies: 'None',
    conditions: ['diabetes', 'hypertension'], mobility: 'with_help', livesWith: 'Daughter, Chioma',
    startDate: '2026-12-10', days: ['mon', 'wed', 'fri'], times: 'morning', heardFrom: 'whatsapp',
    consents: [...requiredApplyConsents('relative_carer')], signerName: 'Emeka Obi',
    ...patch,
  };
}

function joinForm(patch: Partial<JoinForm> = {}): JoinForm {
  return {
    ...emptyJoinForm(NOW.getTime() - 5 * 60_000),
    name: 'Joy Eze', role: 'nurse', regBody: 'NMCN', regNumber: 'RN123456', regExpires: '2027-06-30',
    qualifications: 'RN, RM', years: '8', competencies: ['wound_care', 'elderly'], phone: '08031112222', email: 'joy@example.com',
    homeArea: 'Independence Layout', coverAreas: 'Enugu East, Enugu North', days: ['mon', 'tue'], times: 'any', fee: '15,000',
    referees: [{ name: 'Dr Ike Nwosu', phone: '08033334444', relationship: 'Former matron' }, { name: '', phone: '', relationship: '' }],
    consents: JOIN_CONSENTS.map(c => c.id), signerName: 'Joy Eze',
    ...patch,
  };
}

const app = (patch: Partial<ApplyForm> = {}) => applyFormToPayload(applyForm(patch), `data:image/png;base64,${PNG}`, NOW, 'test');
const profile = (patch: Partial<JoinForm> = {}) => joinFormToPayload(joinForm(patch), PNG, NOW);

describe('the application form', () => {
  it('a complete application passes the same checks the server applies, and its hash matches', () => {
    const p = app();
    expect(applicationProblem(p, NOW)).toBeNull();
    expect(p.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(intakeHashMatches(p)).toBe(true);
    expect(p.signature.data).toBe(PNG);
  });

  it('a filled honeypot or a form sent in seconds is a bot', () => {
    expect(applicationProblem(app({ website: 'http://spam.example' }), NOW)).toBe('spam');
    expect(applicationProblem(app({ startedAt: NOW.getTime() - 2000 }), NOW)).toBe('spam');
    expect(looksLikeBot({ fillSeconds: 60 })).toBe(false);
  });

  it('needs a signature and the signer\'s full name', () => {
    expect(applicationProblem(applyFormToPayload(applyForm(), '', NOW), NOW)).toBe('signature');
    expect(applicationProblem(app({ signerName: 'Emeka' }), NOW)).toBe('signer name');
  });

  it('needs every consent shown, including that medicines and laboratory services are not in the fees', () => {
    expect(requiredApplyConsents('patient')).toContain('meds_lab_excluded');
    expect(APPLY_CONSENTS.find(c => c.id === 'meds_lab_excluded')!.text)
      .toBe('I understand that medicines and laboratory services are not included in the home care fees and will be charged separately if needed.');
    const without = app({ consents: requiredApplyConsents('relative_carer').filter(c => c !== 'meds_lab_excluded') });
    expect(applicationProblem(without, NOW)).toBe('consents');
    expect(applicationProblem(app({ consents: requiredApplyConsents('patient') }), NOW)).toBe('consents');
  });

  it('the tick is part of what the signature covers', () => {
    const p = app();
    const q = { ...p, consents: p.consents.filter(c => c !== 'meds_lab_excluded') };
    expect(intakeContentHash(q)).not.toBe(p.contentHash);
    expect(intakeHashMatches({ ...p, care: { ...p.care, description: 'Something else entirely' } })).toBe(false);
    // The image, the honeypot, the timing and the device are outside the hash.
    expect(intakeContentHash({ ...p, signature: { ...p.signature, data: 'B'.repeat(400) }, fillSeconds: 999, device: 'x' })).toBe(p.contentHash);
  });

  it('for a patient under 18 the applicant must be the parent or guardian', () => {
    const child = { fullName: 'Chidi Kene Eze', dob: '2017-06-01' };
    expect(applicationProblem(app(child), NOW)).toBe('child applicant');
    const ok = app({ ...child, role: 'parent_guardian', relationship: 'Mother', consents: requiredApplyConsents('parent_guardian') });
    expect(applicationProblem(ok, NOW)).toBeNull();
    expect(applicationProblem(app({ role: 'parent_guardian', relationship: 'Mother', consents: requiredApplyConsents('parent_guardian') }), NOW)).toBe('guardian of adult');
  });

  it('refuses unknown fields, an unknown care need and an over-long description', () => {
    expect(applicationProblem({ ...app(), extra: 1 }, NOW)).toMatch(/extra/);
    expect(applicationProblem({ ...app(), care: { ...app().care, needs: ['magic'] } }, NOW)).toBe('care needs');
    expect(applicationProblem(app({ description: 'x'.repeat(2500) }), NOW)).toBe('description');
  });

  it('never asks about HIV', () => {
    expect(APPLY_CONDITIONS.map(c => c.id).join(' ')).not.toMatch(/hiv/i);
  });

  it('shows what happens next and the fees exclusion word for word', () => {
    expect(WHAT_HAPPENS_NEXT).toHaveLength(4);
    expect(FEES_EXCLUSION_NOTICE).toBe('The home care fees cover the visits and services in your plan. Medicines, laboratory tests and other investigations are NOT included. They are charged separately, only if and when they are needed, and we will tell you before any such charge.');
  });

  it('restores a saved draft over the empty form and ignores junk', () => {
    const empty = emptyApplyForm(1);
    expect(restoreDraft(empty, JSON.stringify({ fullName: 'Ada Obi', nonsense: true, needs: 'not-a-list' }))).toMatchObject({ fullName: 'Ada Obi', needs: [] });
    expect(restoreDraft(empty, '{oops')).toEqual(empty);
  });
});

describe('the team sign-up form', () => {
  it('a complete profile passes; a blank referee row is dropped; the fee is read without commas', () => {
    const p = profile();
    expect(teamProfileProblem(p)).toBeNull();
    expect(p.referees).toHaveLength(1);
    expect(p.feePerVisit).toBe(15000);
    expect(intakeHashMatches(p)).toBe(true);
  });

  it('honeypot, signature, consents and registration are enforced', () => {
    expect(teamProfileProblem(profile({ website: 'x' }))).toBe('spam');
    expect(teamProfileProblem(joinFormToPayload(joinForm(), '', NOW))).toBe('signature');
    expect(teamProfileProblem(profile({ consents: ['data_directory', 'standards', 'confidentiality'] }))).toBe('consents');
    expect(teamProfileProblem(profile({ regNumber: '' }))).toBe('registration');
    expect(teamProfileProblem(profile({ role: 'care_assistant', regBody: '', regNumber: '', regExpires: '' }))).toBeNull();
  });

  it('collects no bank or ID details', () => {
    expect(Object.keys(profile()).join(' ')).not.toMatch(/bank|account|nin|bvn|passport/i);
  });
});

describe('from an application to a patient and a draft enrolment', () => {
  const row: ApplicationRow = {
    id: 'app-1', reference: 'HC-ABC234', hospital_id: null, patient_name: 'Ada Ngozi Obi', contact_phone: '08031234567',
    applicant_role: 'relative_carer', applicant_name: 'Emeka Obi', applicant_phone: '08031234567', care_needs: ['wound_care'],
    lga: 'Enugu North', state: 'Enugu', payload: app(), content_hash: '', consent_version: '', signer_name: 'Emeka Obi',
    submitted_at: NOW.toISOString(), status: 'pending', reviewed_by_name: null, reviewed_at: null, decision_note: null,
    patient_id: null, enrolment_id: null, ip: null, user_agent: null,
  };

  it('finds the existing patient by phone, hospital number or name and date of birth — never silently', () => {
    const patients = [
      { id: 'p1', firstName: 'Ada', lastName: 'Obi', dateOfBirth: '1950-03-01', phone: '+234 803 987 6543' },
      { id: 'p2', firstName: 'Ada', lastName: 'Obi', dateOfBirth: '1990-01-01' },
      { id: 'p3', firstName: 'Bola', lastName: 'Ade', nextOfKin: { phone: '2348031234567' } },
      { id: 'p4', firstName: 'Zed', lastName: 'Zee' },
      { id: 'p5', firstName: 'Ada', lastName: 'Obi', dateOfBirth: '1950-03-01', isActive: false },
    ];
    const c = matchCandidates(row.payload, patients);
    expect(c.map(x => x.patient.id)).toEqual(['p1', 'p3', 'p2']);
    expect(c[0].reasons).toEqual(['phone', 'name and date of birth']);
    expect(matchCandidates(app({ existing: 'yes', hospitalNumber: 'h-77' }), [{ id: 'p9', hospitalNumber: 'H77' }])[0].reasons).toEqual(['hospital number']);
  });

  it('registers a new patient with a blank folder number and the relative as next of kin', () => {
    const r = registrationInputFrom(row.payload, 'hosp-1');
    expect(r).toMatchObject({ firstName: 'Ada', middleName: 'Ngozi', lastName: 'Obi', dobMode: 'dob', dateOfBirth: '01/03/1950', gender: 'female', folderNumber: '', nextOfKinName: 'Emeka Obi', hospitalId: 'hosp-1' });
    expect(registrationInputFrom(app({ dobMode: 'age', ageYears: '76', dob: '' }))).toMatchObject({ dobMode: 'age', ageYears: '76' });
  });

  it('prefills the draft enrolment and its needs assessment, and links the application', () => {
    const base = newEnrolment({ id: 'e1', patientId: 'p1', actor, settings: DEFAULT_SETTINGS, now: NOW, ageGroup: 'older', applicationId: 'app-1' });
    const e = enrolmentFromApplication(base, row, NOW);
    expect(e.applicationId).toBe('app-1');
    expect(e.address).toMatchObject({ houseAddress: '12 Ogui Road, Enugu', lga: 'Enugu North', whoIsHome: 'Daughter, Chioma' });
    expect(e.schedule.startDate).toBe('2026-12-10');
    expect(e.plan.problems![0]).toBe('Venous leg ulcer');
    expect(e.plan.problems).toHaveLength(3);
    expect(e.plan.problems!.join(' ')).toMatch(/[Dd]iabetes/);
    expect(e.plan.allergies).toEqual([]);
    expect(e.plan.medications!.map(m => m.name)).toEqual(['Metformin 500 mg', 'Amlodipine 5 mg']);
    expect(e.plan.emergencyContacts![0]).toMatchObject({ name: 'Emeka Obi', phone: '08031234567' });
    expect(e.plan.interventions!.map(i => i.role)).toEqual(['wound_care_nurse', 'physiotherapist']);
    expect(e.assessment).toMatchObject({ source: 'application', place: 'home', homeVisit: true });
    expect(e.assessment!.completedAt).toBeUndefined();
    expect(assessmentState(e)).toBe('pending');
    expect(assessmentFromApplication(app({ mobility: 'bedbound' })).careLevel).toBe('daily');
  });

  it('the assessment invitation names the visit fee only when set, and the meds / lab exclusion', () => {
    const o = { practiceName: 'AstroHEALTH', practicePhone: '0800' };
    expect(assessmentInviteText(row, o)).not.toMatch(/₦/);
    expect(assessmentInviteText(row, { ...o, visitFee: 10000 })).toMatch(/10,000/);
    expect(assessmentInviteText(row, o)).toMatch(/[Mm]edicines/);
  });
});

describe('from a team profile to the TeamEditor', () => {
  const p = profile();
  const row: TeamProfileRow = {
    id: 'tp-1', reference: 'HT-ABC234', hospital_id: null, name: p.name, role: 'nurse', phone: p.phone, email: p.email ?? null,
    registration_body: 'NMCN', registration_number: 'RN123456', registration_expires_on: '2027-06-30', home_area: p.homeArea,
    competencies: ['wound_care', 'paediatric'], fee_per_visit: '15000', payload: p, content_hash: p.contentHash, consent_version: p.consentVersion,
    signer_name: 'Joy Eze', submitted_at: NOW.toISOString(), status: 'approved', reviewed_by_name: 'Coord', reviewed_at: NOW.toISOString(),
    decision_note: null, registration_verified_on: '2026-12-05', verification_note: null, ip: null, user_agent: null,
  };

  it('prefills the member with role, contact, registration, competencies, availability and fee', () => {
    const m = teamMemberFromProfile(row, 'm1');
    expect(m).toMatchObject({
      id: 'm1', profileId: 'tp-1', role: 'nurse', source: 'external', name: 'Joy Eze', phone: '08031112222',
      registrationBody: 'NMCN', registrationNumber: 'RN123456', registrationExpiresOn: '2027-06-30',
      competencies: ['wound_care', 'paediatric'], paediatricCompetent: true, feePerVisit: 15000, feeSource: 'coordinator',
    });
    expect(m.visitPattern).toMatch(/Mon/);
    expect(profileOptionLabel(row, NOW)).toMatch(/Joy Eze/);
  });

  it('flags an expired or soon-expiring registration', () => {
    expect(registrationFlag('2026-12-01', NOW)).toBe('expired');
    expect(registrationFlag('2027-01-15', NOW)).toBe('expiring');
    expect(registrationFlag('2027-06-30', NOW)).toBe('current');
    expect(registrationFlag(null, NOW)).toBe('unknown');
    expect(profileOptionLabel({ ...row, registration_expires_on: '2026-01-01' }, NOW)).toMatch(/EXPIRED/i);
  });
});

describe('the needs assessment', () => {
  const fresh = () => newEnrolment({ id: 'e1', patientId: 'p1', actor, settings: DEFAULT_SETTINGS, now: NOW, ageGroup: 'adult' });

  it('a new direct enrolment starts with the assessment to do, which blocks sending the plan', () => {
    const e = fresh();
    expect(assessmentState(e)).toBe('pending');
    expect(canSendPlan(e).ok).toBe(false);
    expect(commencementChecklist(e).find(i => i.id === 'assessment')!.done).toBe(false);
    expect(canStart(e).missing).toContain('Needs assessment done');
  });

  it('is completed with a date, a place and findings — or in one tap with a note', () => {
    const e = fresh();
    expect(() => completeAssessment(e, { source: 'direct', date: '2026-12-05' }, actor, NOW)).toThrow(/where/);
    expect(() => completeAssessment(e, { source: 'direct', date: '2026-12-05', place: 'clinic', findings: 'Needs daily dressing' }, actor, NOW)).toThrow(/care level/);
    const done = completeAssessment(e, { source: 'direct', date: '2026-12-05', place: 'clinic', findings: 'Needs daily dressing', careLevel: 'daily' }, actor, NOW);
    expect(assessmentState(done)).toBe('complete');
    expect(canSendPlan(done)).toEqual({ ok: true });
    expect(done.assessment!.completedByName).toBe('Nurse Coordinator');
    expect(() => quickCompleteAssessment(e, '', actor, NOW)).toThrow();
    const quick = quickCompleteAssessment(e, 'Seen in clinic at discharge', actor, NOW);
    expect(quick.assessment).toMatchObject({ quick: true });
    expect(assessmentState(quick)).toBe('complete');
    expect(assessmentState(reopenAssessment(quick, actor, NOW))).toBe('pending');
  });

  it('an older enrolment with none recorded is warned about, not blocked', () => {
    const legacy = { ...fresh(), assessment: undefined, status: 'team_invited' as const };
    expect(assessmentState(legacy)).toBe('not_recorded');
    const gate = canSendPlan(legacy);
    expect(gate.ok).toBe(true);
    expect(gate.warning).toMatch(/No needs assessment/);
    const item = commencementChecklist(legacy).find(i => i.id === 'assessment')!;
    expect(item.done).toBe(true);
    expect(item.warning).toMatch(/Not recorded/);
  });
});

describe('the fees exclusion everywhere fees appear, and the agreement version', () => {
  const adult: PatientBasics = { firstName: 'Ada', lastName: 'Obi', hospitalNumber: 'H1', dateOfBirth: '1980-03-01', gender: 'female' };
  const e = newEnrolment({ id: 'e1', patientId: 'p1', actor, settings: DEFAULT_SETTINGS, now: NOW, ageGroup: 'adult' });
  const vars = Object.fromEntries(templatePlaceholders().map(k => [k, `<${k}>`])) as unknown as AgreementVars;

  it('the patient link (v2) carries it; a v1 document does not, so v1 signatures still verify', () => {
    expect(patientDocument(e, adult, DEFAULT_SETTINGS, NOW).fees.excludedNotice).toBe(FEES_EXCLUSION_NOTICE);
    const v1 = patientDocument(e, adult, DEFAULT_SETTINGS, NOW, AGREEMENT_VERSION_V1);
    expect(v1.fees.excludedNotice).toBeUndefined();
    expect(documentHash(v1)).not.toBe(documentHash(patientDocument(e, adult, DEFAULT_SETTINGS, NOW)));
    const signedV1 = { ...e, agreement: { agreementVersion: AGREEMENT_VERSION_V1 } as never };
    expect(agreementVersionFor(signedV1)).toBe(AGREEMENT_VERSION_V1);
    expect(agreementVersionFor(e)).toBe(AGREEMENT_VERSION);
  });

  it('the WhatsApp summary says it', () => {
    expect(feeSummaryText(e, adult, DEFAULT_SETTINGS)).toContain(FEES_EXCLUSION_NOTICE);
  });

  it('agreement v2 makes it a ticked key term (kept in v3); v1 is unchanged', () => {
    expect(AGREEMENT_VERSION_V2).toBe('HC-AGR-2026.12-v2');
    expect(AGREEMENT_VERSION).toBe('HC-AGR-2026.12-v3');
    expect(clauseIdsFor('adult', AGREEMENT_VERSION_V2)).toContain('meds_lab_excluded');
    expect(clauseIdsFor('adult')).toContain('meds_lab_excluded');
    expect(clauseIdsFor('adult', AGREEMENT_VERSION_V1)).not.toContain('meds_lab_excluded');
    expect(JSON.stringify(renderAgreement(vars, 'adult'))).toMatch(/laboratory/);
    expect(renderAgreement(vars, 'adult', {}, AGREEMENT_VERSION_V1).version).toBe(AGREEMENT_VERSION_V1);
  });
});

describe('routes and sharing', () => {
  it('recognises the two open paths, and keeps them apart from the PIN link', () => {
    expect(homeCareIntakeKind('/home-care-apply')).toBe('apply');
    expect(homeCareIntakeKind('/home-care-apply/')).toBe('apply');
    expect(homeCareIntakeKind('/home-care-join')).toBe('join');
    expect(homeCareIntakeKind('/home-care')).toBeNull();
    expect(homeCareIntakeKind('/home-care-applyx')).toBeNull();
    expect(isPublicHomeCareIntakePath('/home-care-join')).toBe(true);
    expect(isPublicHomeCareLinkPath(HOME_CARE_APPLY_PATH)).toBe(false);
    expect(homeCareApplyLink('https://app.example/')).toBe('https://app.example/home-care-apply');
    expect(homeCareJoinLink('https://app.example')).toBe('https://app.example/home-care-join');
  });

  it('the invitations carry the link, the emergency warning and the exclusion; the join one asks for no bank details', () => {
    const a = applyInviteText('https://x/home-care-apply', { practiceName: 'AstroHEALTH', phone: '0800' });
    expect(a).toMatch(/home-care-apply/);
    expect(a).toMatch(/not for emergencies/);
    expect(a).toMatch(/[Mm]edicines and laboratory tests are charged separately/);
    expect(joinInviteText('https://x/home-care-join', { practiceName: 'AstroHEALTH' })).toMatch(/never ask for bank or ID/);
  });

  it('references look like HC-XXXXXX / HT-XXXXXX without ambiguous letters', () => {
    expect(REFERENCE_PATTERN.test('HC-ABC234')).toBe(true);
    expect(REFERENCE_PATTERN.test('HT-ZZ2299')).toBe(true);
    expect(REFERENCE_PATTERN.test('HC-ABCO10')).toBe(false);
  });

  it('every list the server checks has the same ids as the form', () => {
    // Checked against the SQL in publicLinkAndMigration.test.ts; here only that the lists are non-empty and unique.
    for (const list of [CARE_NEEDS, APPLY_CONDITIONS, APPLY_CONSENTS, JOIN_CONSENTS, COMPETENCIES]) {
      const ids = list.map(x => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(TEAM_ROLES.length).toBeGreaterThan(0);
  });
});
