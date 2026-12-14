/**
 * What an assisted review is asked about, built the same way wherever the
 * button is (the Wound Progress Monitor, the patient's photo gallery). Pure.
 *
 * The context carries the clinical facts only: age, sex, conditions,
 * allergies, the wound's recorded details and measurements. Never the
 * patient's name or hospital number.
 */
import type { Patient } from '../../../types';
import type { MonitoredWound, WoundAssessment } from '../monitorTypes';
import type { GalleryItem } from '../../photos/gallery';
import type { ScarAssessment, ScarCase, ScarTreatment } from '../../scar/types';
import type { NPWTSession } from '../../npwt/types';
import { buildReviewContext, type ReviewFocus, type WoundReviewContextInput } from './core';
import type { AssistedReviewTarget } from './AssistedReviewSheet';

const MAX_PHOTOS = 3;

export function ageInYears(dob: Date | string | undefined | null, at: Date = new Date()): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (!Number.isFinite(d.getTime())) return null;
  let age = at.getFullYear() - d.getFullYear();
  const m = at.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && at.getDate() < d.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
}

type PatientFacts = Pick<Patient, 'id' | 'dateOfBirth' | 'gender' | 'chronicConditions' | 'allergies'> & { hospitalId?: string; registeredHospitalId?: string };

const patientFacts = (p: PatientFacts): Pick<WoundReviewContextInput, 'ageYears' | 'sex' | 'conditions' | 'allergies'> => ({
  ageYears: ageInYears(p.dateOfBirth),
  sex: p.gender,
  conditions: (p.chronicConditions ?? []).filter(Boolean),
  allergies: (p.allergies ?? []).filter(Boolean),
});

const srcOf = (ph?: { imageData?: string; url?: string } | null) => ph?.imageData || ph?.url || '';
const firstPhoto = (a: WoundAssessment) => (a.photos ?? []).find(ph => srcOf(ph));
const dateOf = (a: WoundAssessment) => a.assessedAt || a.createdAt;
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export interface TrendFacts { status?: string; percentAreaReduction?: number; velocityCm2PerWeek?: number; assessmentCount?: number }

/** An assessment in the Wound Progress Monitor: its photo plus up to two earlier ones of the same wound. */
export function woundMonitorTarget(
  patient: PatientFacts, wound: MonitoredWound, assessments: WoundAssessment[], a: WoundAssessment, trend?: TrendFacts,
): AssistedReviewTarget | null {
  const main = firstPhoto(a);
  if (!main) return null;
  const at = dateOf(a);
  const earlier = assessments
    .filter(x => x.id !== a.id && dateOf(x) < at && firstPhoto(x))
    .sort((x, y) => dateOf(y).localeCompare(dateOf(x)))
    .slice(0, MAX_PHOTOS - 1);
  const photos = [{ a, ph: main }, ...earlier.map(x => ({ a: x, ph: firstPhoto(x)! }))].map(({ a: x, ph }) => ({
    id: ph.id, recordId: x.id, takenAt: ph.takenAt || dateOf(x), src: srcOf(ph),
  }));
  const context = buildReviewContext({
    ...patientFacts(patient),
    wound: {
      type: wound.woundType, chronicity: wound.woundChronicity, site: wound.anatomicalLocation, side: wound.bodySide,
      etiology: wound.etiology, stage: wound.stage, firstSeen: wound.dateFirstSeen || wound.dateOfInjury, cause: wound.cause,
    },
    assessment: {
      assessedAt: at, lengthCm: a.lengthCm, widthCm: a.widthCm, depthCm: a.depthCm, areaCm2: a.areaCm2,
      granulationPct: a.granulationPct, sloughPct: a.sloughPct, necroticPct: a.necroticPct, epithelialPct: a.epithelialPct,
      exudateAmount: a.exudateAmount, exudateType: a.exudateType, odour: a.odor, painLevel: a.painLevel,
      periwound: a.periWoundCondition, infectionSigns: a.infectionSigns, dressing: a.dressingType,
      scaleReliable: a.scaleReliable, notes: a.clinicalDescription,
    },
    trend: trend && (trend.assessmentCount ?? 0) >= 2 ? {
      status: trend.status, percentAreaReduction: trend.percentAreaReduction,
      velocityCm2PerWeek: trend.velocityCm2PerWeek, assessments: trend.assessmentCount,
    } : undefined,
    photoDates: photos.map(p => p.takenAt ?? '').filter(Boolean),
  });
  return {
    patientId: patient.id,
    hospitalId: wound.hospitalId || patient.hospitalId || patient.registeredHospitalId,
    source: 'wound_monitor',
    sourceId: a.id,
    woundId: wound.id,
    bodySite: [wound.anatomicalLocation, wound.bodySide].filter(Boolean).join(', ') || undefined,
    photos,
    context,
    title: [wound.label || wound.woundType || 'Wound', day(at)].filter(Boolean).join(', '),
  };
}

/** The record a gallery photo belongs to (shared with the wound monitor for its photos). */
export function gallerySourceOf(item: Pick<GalleryItem, 'id' | 'source'>): { source: AssistedReviewTarget['source']; sourceId: string } {
  if (item.source === 'wound_monitor') return { source: 'wound_monitor', sourceId: item.id.split(':')[1] ?? item.id };
  if (item.source === 'skin_graft') return { source: 'skin_graft', sourceId: item.id.replace(/^gr:/, '') };
  return { source: 'patient_photo', sourceId: item.id };
}

/** What a gallery photo may be reviewed as (a burn has no photo store of its own: owner's choice, 15 Dec 2026). */
export const GALLERY_FOCUSES: readonly ReviewFocus[] = ['wound', 'burn', 'scar'];

/** A photo in the patient's gallery (clinical or wound photo, or a skin-graft photo). */
export function galleryTarget(
  patient: PatientFacts, item: GalleryItem, extra?: { bodySite?: string; view?: string; focus?: ReviewFocus },
): AssistedReviewTarget | null {
  if (!item.src) return null;
  const { source, sourceId } = gallerySourceOf(item);
  const focus = extra?.focus && extra.focus !== 'wound' && extra.focus !== 'npwt' ? extra.focus : undefined;
  const context = buildReviewContext({
    focus,
    ...patientFacts(patient),
    photo: { kind: item.kind, bodySite: extra?.bodySite, view: extra?.view, caption: [item.label, item.caption].filter(Boolean).join(' — '), takenAt: item.takenAt },
    photoDates: [item.takenAt],
  });
  return {
    patientId: patient.id,
    hospitalId: patient.hospitalId || patient.registeredHospitalId,
    source, sourceId,
    bodySite: extra?.bodySite,
    photos: [{ id: item.id, recordId: sourceId, takenAt: item.takenAt, src: item.src }],
    context,
    title: [item.label || 'Photo', day(item.takenAt)].filter(Boolean).join(', '),
    // The patient's own photos can be reviewed as a wound, a burn or a scar.
    focusChoices: source === 'patient_photo' ? GALLERY_FOCUSES : undefined,
  };
}

// ── Scar Monitor ────────────────────────────────────────────────────────────

const scarPhoto = (a: ScarAssessment) =>
  (a.images ?? []).find(i => i.view === 'primary' && i.dataUrl) ?? (a.images ?? []).find(i => i.dataUrl);

const iso = (d: Date | string | undefined | null) => {
  if (!d) return undefined;
  const t = new Date(d);
  return Number.isFinite(t.getTime()) ? t.toISOString() : undefined;
};

/** A Scar Monitor assessment: its primary photo plus up to two earlier ones of the same scar. */
export function scarTarget(
  patient: PatientFacts, scar: ScarCase, assessments: ScarAssessment[], a: ScarAssessment, treatments: ScarTreatment[] = [],
): AssistedReviewTarget | null {
  const main = scarPhoto(a);
  if (!main) return null;
  const earlier = assessments
    .filter(x => x.id !== a.id && x.assessedAt < a.assessedAt && scarPhoto(x))
    .sort((x, y) => y.assessedAt.localeCompare(x.assessedAt))
    .slice(0, MAX_PHOTOS - 1);
  const photos = [{ x: a, img: main }, ...earlier.map(x => ({ x, img: scarPhoto(x)! }))].map(({ x, img }) => ({
    id: img.id, recordId: x.id, takenAt: img.capturedAt || x.assessedAt, src: img.dataUrl,
  }));
  const m = a.morphometry;
  const context = buildReviewContext({
    focus: 'scar',
    ...patientFacts(patient),
    scar: {
      classification: scar.classification?.clinician ?? scar.classification?.suggested,
      classificationConfirmed: !!scar.classification?.clinician,
      site: scar.anatomicalSite,
      laterality: scar.laterality === 'not_applicable' ? undefined : scar.laterality,
      onset: scar.onsetAt, cause: scar.causeOfScar, priorTreatments: scar.priorTreatments,
      originalWoundAreaCm2: scar.originalWoundAreaCm2, originalWoundLengthCm: scar.originalWoundLengthCm,
      assessment: {
        assessedAt: a.assessedAt, baseline: a.isBaseline,
        areaCm2: m?.areaCm2, maxLengthCm: m?.maxLengthCm, maxWidthCm: m?.maxWidthCm,
        extensionBeyondOriginalPercent: m?.extensionBeyondOriginalPercent,
        measurementLimitations: m?.limitations,
        examination: a.exam ? { ...a.exam, examinedBy: undefined, examinedAt: undefined } : undefined,
        patientReported: a.patientReported ? { ...a.patientReported, freeText: undefined, recordedAt: undefined } : undefined,
        scores: (a.validatedScores ?? []).map(s => ({ scale: s.scaleId, total: s.total })),
        quality: a.quality, notes: a.clinicianNotes,
      },
      treatments: [...treatments].sort((x, y) => y.administeredAt.localeCompare(x.administeredAt)).slice(0, 8)
        .map(t => ({ kind: t.kind, at: t.administeredAt, dose: t.dose, session: t.sessionNumber, adverseEvents: t.adverseEvents })),
    },
    photoDates: photos.map(p => p.takenAt ?? '').filter(Boolean),
  });
  return {
    patientId: patient.id,
    hospitalId: scar.hospitalId || patient.hospitalId || patient.registeredHospitalId,
    source: 'scar_assessment',
    sourceId: a.id,
    woundId: scar.id,
    bodySite: [scar.anatomicalSite, scar.laterality === 'not_applicable' ? '' : scar.laterality].filter(Boolean).join(', ') || undefined,
    photos,
    context,
    title: [scar.label || 'Scar', day(a.assessedAt)].filter(Boolean).join(', '),
  };
}

// ── NPWT ────────────────────────────────────────────────────────────────────

/** The names of the agents ticked (the form stores one boolean each). */
const ticked = (o?: object | null) => {
  if (!o) return undefined;
  const names = Object.entries(o as Record<string, unknown>).filter(([k, v]) => k !== 'other' && v === true).map(([k]) => k);
  const other = (o as { other?: string }).other?.trim();
  return [...names, ...(other ? [other] : [])];
};

const sameSite = (a?: string, b?: string) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/** An NPWT session's photo plus up to two earlier ones of the same site (same patient). */
export function npwtTarget(patient: PatientFacts, sessions: NPWTSession[], s: NPWTSession): AssistedReviewTarget | null {
  if (!s.imageBase64) return null;
  const at = iso(s.sessionDate) ?? '';
  const earlier = sessions
    .filter(x => x.id !== s.id && x.patientId === s.patientId && x.imageBase64 && sameSite(x.woundLocation, s.woundLocation) && (iso(x.sessionDate) ?? '') < at)
    .sort((x, y) => (iso(y.sessionDate) ?? '').localeCompare(iso(x.sessionDate) ?? ''))
    .slice(0, MAX_PHOTOS - 1);
  const photos = [s, ...earlier].map(x => ({ id: `npwt:${x.id}`, recordId: x.id, takenAt: iso(x.sessionDate), src: x.imageBase64! }));
  const d = s.dimensions;
  const context = buildReviewContext({
    focus: 'npwt',
    ...patientFacts(patient),
    npwt: {
      wound: s.woundClassification || s.woundType, chronicity: s.woundChronicity, woundClass: s.woundClass, site: s.woundLocation,
      sessionDate: at, lengthCm: d?.length, widthCm: d?.width, depthCm: d?.depth, undermining: d?.undermining, tunnelling: d?.tunneling,
      cycle: s.cycleType, cycleNumber: s.cycleNumber, pressureMmHg: s.pressureSetting, mode: s.therapyMode,
      nextChange: iso(s.nextChangeDate), condition: s.woundCondition, exudateAmount: s.exudateAmount, exudateType: s.exudateType,
      granulationPct: s.granulationPercent, agentsUsed: ticked(s.agentsUsed), cleaningAgents: ticked(s.cleaningAgents),
      complications: s.complications, notes: s.clinicalNotes,
    },
    photoDates: photos.map(p => p.takenAt ?? '').filter(Boolean),
  });
  return {
    patientId: patient.id,
    hospitalId: s.hospitalId || patient.hospitalId || patient.registeredHospitalId,
    source: 'npwt_session',
    sourceId: s.id,
    bodySite: s.woundLocation || undefined,
    photos,
    context,
    title: ['NPWT', s.woundLocation, `cycle ${s.cycleNumber}`, day(at)].filter(Boolean).join(', '),
  };
}
