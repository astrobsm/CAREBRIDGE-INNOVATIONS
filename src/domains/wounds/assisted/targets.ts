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
import type { GraftPhotoAssessment, GraftSite, SkinGraftEpisode } from '../../skin-graft/types';
import type { HealingRate } from '../../skin-graft/services/graftTracing';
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
      escharPct: a.escharPct, exposedBonePct: a.exposedBonePct, exposedTendonPct: a.exposedTendonPct,
      exposedHardwarePct: a.exposedHardwarePct,
      foreignBody: a.foreignBody ? (a.foreignBodyNote || true) : undefined,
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
  // A Skin Graft Monitor photo is a graft or a donor site (the gallery knows which).
  const focus = source === 'skin_graft' ? (item.graftSite === 'donor' ? 'donor' : 'graft')
    : extra?.focus === 'scar' || extra?.focus === 'burn' ? extra.focus : undefined;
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

// ── Skin Graft Monitor ──────────────────────────────────────────────────────

const GRAFT_TYPE_LABEL: Record<string, string> = {
  stsg: 'split-thickness skin graft', ftsg: 'full-thickness skin graft', composite: 'composite graft',
  allograft: 'allograft', xenograft: 'xenograft', cultured_epithelium: 'cultured epithelium',
};

/**
 * The colours the clinician's tracings are drawn in on the stored frame, by
 * what they mark (kept equal to WoundTracer's STYLE; a test checks).
 */
export const GRAFT_TRACING_COLOURS = {
  recipient: {
    'grafted area (outer outline)': 'cyan #00E5FF', 'good take': 'bright green #76FF03', suspicious: 'orange #FF9100',
    raw: 'red #FF5252', slough: 'yellow #FFD740', necrotic: 'purple #B388FF', granulation: 'pink #FF80AB',
  },
  donor: {
    'donor site (outer outline)': 'cyan #00E5FF', epithelialised: 'light green #69F0AE', raw: 'red #FF5252', slough: 'yellow #FFD740',
  },
} as const;

const graftSrc = (a: GraftPhotoAssessment) => a.photo?.imageData || a.photo?.url || '';

/** A Skin Graft Monitor assessment: its stored frame plus up to two earlier ones of the same site. */
export function graftTarget(
  patient: PatientFacts, episode: SkinGraftEpisode, site: GraftSite, assessments: GraftPhotoAssessment[], a: GraftPhotoAssessment,
  rate?: HealingRate | null,
): AssistedReviewTarget | null {
  if (!graftSrc(a)) return null;
  const mine = assessments.filter(x => x.siteId === site.id && x.id !== a.id);
  const earlier = mine
    .filter(x => x.capturedAt < a.capturedAt && graftSrc(x))
    .sort((x, y) => y.capturedAt.localeCompare(x.capturedAt))
    .slice(0, MAX_PHOTOS - 1);
  const photos = [a, ...earlier].map(x => ({ id: `gr:${x.id}`, recordId: x.id, takenAt: x.capturedAt, src: graftSrc(x) }));
  const donor = site.kind === 'donor';
  const figures = donor ? {
    dressingStage: a.donor?.dressingStage, epithelialisedPercent: a.donor?.epithelializedPercent, rawPercent: a.donor?.rawPercent,
    epithelialisedAreaCm2: a.donor?.epithelializedAreaCm2, openAreaCm2: a.donor?.openAreaCm2,
    epithelialisedInferredFromOutline: a.donor?.epithelializedInferred || undefined, confidence: a.donor?.confidence,
  } : {
    takePercent: a.graft?.takePercent, suspiciousPercent: a.graft?.suspiciousPercent, lostPercent: a.graft?.lostPercent,
    closedPercent: a.graft?.healedPercent, goodTakeAreaCm2: a.graft?.viableAreaCm2, openAreaCm2: a.graft?.openAreaCm2,
    goodTakeInferredFromOutline: a.graft?.goodTakeInferred || undefined,
    percentagesOverTodaysOutline: a.graft?.denominatorIsToday || undefined, confidence: a.graft?.confidence,
  };
  const pct = (x: GraftPhotoAssessment) => (donor ? x.donor?.epithelializedPercent : x.graft?.takePercent);
  const series = [...mine.filter(x => x.capturedAt < a.capturedAt), a]
    .sort((x, y) => x.capturedAt.localeCompare(y.capturedAt))
    .filter(x => x.measurement?.areaCm2 != null || x.donor?.dressingStage)
    .slice(-8)
    .map(x => ({
      postOpDay: x.postOpDay, date: x.capturedAt.slice(0, 10),
      [donor ? 'epithelialisedPercent' : 'takePercent']: pct(x),
      ...(donor ? { dressingStage: x.donor?.dressingStage } : { suspiciousPercent: x.graft?.suspiciousPercent, closedPercent: x.graft?.healedPercent }),
    }));
  const m = a.measurement;
  const context = buildReviewContext({
    focus: donor ? 'donor' : 'graft',
    ...patientFacts(patient),
    graft: {
      siteKind: site.kind,
      site: [site.anatomicalLocation, site.bodySide].filter(Boolean).join(', '),
      graftType: episode.graftType ? GRAFT_TYPE_LABEL[episode.graftType] ?? episode.graftType : undefined,
      meshRatio: episode.meshRatio ? `1:${episode.meshRatio}` : undefined,
      graftThicknessMm: episode.graftThicknessMm,
      graftedAt: episode.graftedAt?.slice(0, 10),
      baselineAreaCm2: site.baselineAreaCm2,
      assessment: {
        postOpDay: a.postOpDay, capturedAt: a.capturedAt,
        tracedAreaCm2: m?.areaCm2, lengthCm: m?.lengthCm, widthCm: m?.widthCm, scale: m?.calibrationLabel ?? m?.calibrationMethod,
        imageQualityPercent: a.imageQuality?.score,
        ...figures,
        uncertaintyReasons: a.uncertaintyReasons,
        clinicianCorrection: a.review?.corrected,
      },
      series: series.length >= 2 ? series : undefined,
      healingRate: rate ? {
        fromPod: rate.fromPod, toPod: rate.toPod, percentPerDay: rate.percentPerDay,
        recentPercentPerDay: rate.recentPercentPerDay, openAreaCm2ClosedPerDay: rate.areaCm2PerDay,
      } : undefined,
      tracingColours: a.photo?.hasContourOverlay ? GRAFT_TRACING_COLOURS[site.kind] : undefined,
    },
    photoDates: photos.map(p => p.takenAt ?? '').filter(Boolean),
  });
  return {
    patientId: patient.id,
    hospitalId: episode.hospitalId || patient.hospitalId || patient.registeredHospitalId,
    source: 'skin_graft',
    sourceId: a.id,
    woundId: site.id,
    bodySite: [site.anatomicalLocation, site.bodySide].filter(Boolean).join(', ') || undefined,
    photos,
    context,
    title: [donor ? 'Donor site' : 'Skin graft', site.anatomicalLocation, a.postOpDay != null ? `POD ${a.postOpDay}` : '', day(a.capturedAt)]
      .filter(Boolean).join(', '),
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
