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
import { buildReviewContext, type WoundReviewContextInput } from './core';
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

/** A photo in the patient's gallery (clinical or wound photo, or a skin-graft photo). */
export function galleryTarget(
  patient: PatientFacts, item: GalleryItem, extra?: { bodySite?: string; view?: string },
): AssistedReviewTarget | null {
  if (!item.src) return null;
  const { source, sourceId } = gallerySourceOf(item);
  const context = buildReviewContext({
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
  };
}
