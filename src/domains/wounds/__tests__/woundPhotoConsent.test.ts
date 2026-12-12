/**
 * Consent for clinical photography in the Wound Monitor, asked once per
 * patient and remembered without a new column: the rule (pure) and the
 * device reads (in-memory stand-in for Dexie, as the scan-queue tests use).
 * Fictional patients and records.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const stores: Record<string, Map<string, any>> = {
    patientPhotos: new Map(), woundAssessments: new Map(), clinicalEncounters: new Map(), surgeries: new Map(),
  };
  const broken = new Set<string>();
  const table = (name: string) => ({
    where: (field: string) => ({
      equals: (v: unknown) => ({
        toArray: async () => {
          if (broken.has(name)) throw new Error(`${name} unreadable`);
          return [...stores[name].values()].filter(r => r[field] === v).map(r => structuredClone(r));
        },
      }),
    }),
  });
  const db = {
    patientPhotos: table('patientPhotos'), woundAssessments: table('woundAssessments'),
    clinicalEncounters: table('clinicalEncounters'), surgeries: table('surgeries'),
  };
  return { stores, broken, db };
});

vi.mock('../../../database', () => ({ db: h.db }));

import { consentIsKnown, photoConsentAnswers, photographyConsentStatus } from '../services/woundPhotoConsent';
import { loadPhotoConsentEvidence, loadPhotoConsentStatus, rememberConsentConfirmed, resetConsentSessionForTests } from '../services/woundPhotoConsentStore';

const PT = 'pt-test-ada';
const OTHER = 'pt-test-bola';

const review = (answer: '' | 'yes' | 'no', recordedAt: string, extra: Record<string, unknown> = {}) => ({
  procedureReview: { status: 'signed', counselling: { photographyConsent: answer, recordedAt } }, createdAt: recordedAt, ...extra,
});
const surgery = (consents: Array<{ status: string; photographyConsent: 'yes' | 'no'; signedAt: string }>) => ({
  preopPackage: { consents: consents.map(c => ({ status: c.status, content: { photographyConsent: c.photographyConsent, signedAt: c.signedAt } })) },
});

describe('the rule', () => {
  it('nothing recorded: unknown, so the monitor asks', () => {
    expect(photographyConsentStatus({})).toEqual({ state: 'unknown' });
    expect(photographyConsentStatus({ photos: [{ consentForPhotography: false, takenAt: '2026-12-01T10:00:00Z' }] })).toEqual({ state: 'unknown' });
    expect(photographyConsentStatus({ encounters: [review('', '2026-12-01T10:00:00Z')] })).toEqual({ state: 'unknown' });
  });

  it('known from a patient photo saved with consent', () => {
    const s = photographyConsentStatus({ photos: [{ consentForPhotography: true, takenAt: '2026-12-01T10:00:00Z' }] });
    expect(s).toMatchObject({ state: 'known', source: 'photo' });
    expect(consentIsKnown(s)).toBe(true);
  });

  it('known from a Wound Monitor frame saved with consent (the photos JSONB)', () => {
    expect(photographyConsentStatus({ woundAssessments: [{ assessedAt: '2026-12-01T10:00:00Z', photos: [null, { consentForPhotography: true }] }] }))
      .toMatchObject({ state: 'known', source: 'wound_photo', since: '2026-12-01T10:00:00.000Z' });
  });

  it("known from the procedure review's counselling 'yes', and from a signed consent 'yes' (where link-signed consents are filed)", () => {
    expect(photographyConsentStatus({ encounters: [review('yes', '2026-11-20T09:00:00Z')] })).toMatchObject({ state: 'known', source: 'procedure_review' });
    expect(photographyConsentStatus({ surgeries: [surgery([{ status: 'signed', photographyConsent: 'yes', signedAt: '2026-11-21T09:00:00Z' }])] }))
      .toMatchObject({ state: 'known', source: 'signed_consent' });
  });

  it("the latest answer an explicit 'no': declined, with its date", () => {
    const s = photographyConsentStatus({
      photos: [{ consentForPhotography: true, takenAt: '2026-11-01T10:00:00Z' }],
      encounters: [review('no', '2026-11-15T08:30:00Z')],
    });
    expect(s).toEqual({ state: 'declined', declinedAt: '2026-11-15T08:30:00.000Z', source: 'procedure_review' });
    expect(consentIsKnown(s)).toBe(false);
    expect(photographyConsentStatus({ surgeries: [surgery([{ status: 'signed', photographyConsent: 'no', signedAt: '2026-11-21T09:00:00Z' }])] }))
      .toMatchObject({ state: 'declined', source: 'signed_consent' });
  });

  it("a 'yes' after the 'no' (new consent obtained) makes it known again", () => {
    const e = {
      encounters: [review('no', '2026-11-15T08:30:00Z')],
      photos: [{ consentForPhotography: true, takenAt: '2026-12-02T10:00:00Z' }],
    };
    expect(photographyConsentStatus(e)).toMatchObject({ state: 'known', source: 'photo' });
    expect(photographyConsentStatus({ encounters: [review('no', '2026-11-15T08:30:00Z')], confirmedAt: '2026-12-11T09:00:00Z' }))
      .toMatchObject({ state: 'known', source: 'this_session' });
  });

  it("at the same moment a 'no' decides", () => {
    expect(photographyConsentStatus({
      photos: [{ consentForPhotography: true, takenAt: '2026-11-15T08:30:00Z' }],
      encounters: [review('no', '2026-11-15T08:30:00Z')],
    })).toMatchObject({ state: 'declined' });
  });

  it('a review entered in error records nothing', () => {
    expect(photographyConsentStatus({ encounters: [review('yes', '2026-11-20T09:00:00Z', { status: 'cancelled' })] })).toEqual({ state: 'unknown' });
    expect(photographyConsentStatus({ encounters: [{ procedureReview: { status: 'entered_in_error', counselling: { photographyConsent: 'no', recordedAt: '2026-11-20T09:00:00Z' } } }] })).toEqual({ state: 'unknown' });
  });

  it('a withdrawn signed consent counts as declined from the time it was withdrawn', () => {
    const withdrawn = { status: 'withdrawn', withdrawal: { at: '2026-11-25T10:00:00Z' }, content: { photographyConsent: 'yes', signedAt: '2026-11-21T09:00:00Z' } };
    expect(photographyConsentStatus({ surgeries: [{ preopPackage: { consents: [withdrawn] } }] }))
      .toEqual({ state: 'declined', declinedAt: '2026-11-25T10:00:00.000Z', source: 'withdrawn_consent' });
    // A photo taken with consent before the withdrawal does not outweigh it...
    expect(photographyConsentStatus({
      photos: [{ consentForPhotography: true, takenAt: '2026-11-22T09:00:00Z' }],
      surgeries: [{ preopPackage: { consents: [withdrawn] } }],
    })).toMatchObject({ state: 'declined' });
    // ...but new consent confirmed afterwards does.
    expect(photographyConsentStatus({
      surgeries: [{ preopPackage: { consents: [withdrawn] } }],
      confirmedAt: '2026-11-26T08:00:00Z',
    })).toMatchObject({ state: 'known', source: 'this_session' });
  });

  it('answers are listed oldest first, a record without a date first', () => {
    const answers = photoConsentAnswers({
      encounters: [review('no', '2026-11-15T08:30:00Z')],
      photos: [{ consentForPhotography: true, takenAt: '2026-12-02T10:00:00Z' }, { consentForPhotography: true }],
    });
    expect(answers.map(a => `${a.answer}@${a.at}`)).toEqual(['yes@', 'no@2026-11-15T08:30:00.000Z', 'yes@2026-12-02T10:00:00.000Z']);
  });
});

describe('reading it from the device', () => {
  beforeEach(() => {
    for (const s of Object.values(h.stores)) s.clear();
    h.broken.clear();
    resetConsentSessionForTests();
  });

  it("reads this patient's photos, wound frames, procedure reviews and signed consents only", async () => {
    h.stores.patientPhotos.set('ph-1', { id: 'ph-1', patientId: OTHER, consentForPhotography: true, takenAt: '2026-12-01T10:00:00Z' });
    expect(await loadPhotoConsentStatus(PT)).toEqual({ state: 'unknown' });

    h.stores.clinicalEncounters.set('enc-1', { id: 'enc-1', patientId: PT, ...review('no', '2026-11-15T08:30:00Z') });
    expect(await loadPhotoConsentStatus(PT)).toMatchObject({ state: 'declined', declinedAt: '2026-11-15T08:30:00.000Z' });

    h.stores.woundAssessments.set('wa-1', { id: 'wa-1', patientId: PT, assessedAt: '2026-12-03T10:00:00Z', photos: [{ id: 'f1', consentForPhotography: true }] });
    expect(await loadPhotoConsentStatus(PT)).toMatchObject({ state: 'known', source: 'wound_photo' });

    h.stores.surgeries.set('s-1', { id: 's-1', patientId: PT, ...surgery([{ status: 'signed', photographyConsent: 'no', signedAt: '2026-12-05T10:00:00Z' }]) });
    expect(await loadPhotoConsentStatus(PT)).toMatchObject({ state: 'declined', source: 'signed_consent' });
  });

  it('a photo saved with consent is remembered (on any device, through the synced patient_photos)', async () => {
    h.stores.patientPhotos.set('ph-2', { id: 'ph-2', patientId: PT, kind: 'wound', consentForPhotography: true, takenAt: '2026-12-11T09:00:00Z' });
    expect(await loadPhotoConsentStatus(PT)).toMatchObject({ state: 'known', source: 'photo' });
  });

  it('a confirmation on this device counts until the photo carries it, for that patient only', async () => {
    rememberConsentConfirmed(PT, '2026-12-11T09:00:00Z');
    expect(await loadPhotoConsentStatus(PT)).toMatchObject({ state: 'known', source: 'this_session' });
    expect(await loadPhotoConsentStatus(OTHER)).toEqual({ state: 'unknown' });
    resetConsentSessionForTests();
    expect(await loadPhotoConsentStatus(PT)).toEqual({ state: 'unknown' });
  });

  it('a table that cannot be read counts as empty (it asks rather than fails)', async () => {
    h.stores.patientPhotos.set('ph-3', { id: 'ph-3', patientId: PT, consentForPhotography: true, takenAt: '2026-12-01T10:00:00Z' });
    h.broken.add('surgeries');
    const e = await loadPhotoConsentEvidence(PT);
    expect(e.surgeries).toEqual([]);
    expect(photographyConsentStatus(e)).toMatchObject({ state: 'known' });
  });
});
