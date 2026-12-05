/**
 * Surgical Fitness Engine: inputs → structured assessment. Pure and
 * deterministic (the "now" is an input).
 *
 * Each domain returns findings at a level (info < precaution < optimise <
 * postpone). The overall verdict is the highest level found. For urgent or
 * emergency surgery, and for source control of infection, an optimise /
 * postpone finding becomes a precaution ("correct in parallel; do not delay"),
 * unless the finding says it cannot be deferred.
 */
import { calculateCapriniScore } from '../../calculators/engine/calculationEngine';
import { rcri, stopBang, ariscat, isthDic, wifiIschaemia, wifiStage, fiFromIwgdf, type WifiGrade } from './calculators';
import { buildCtx, type Ctx } from './context';
import { anaemiaDomain, asaDomain, bleedingDomain, capriniInputFor, cardiacDomain, renalDomain, suggestAsa, vteDomain } from './domainsCore';
import { electrolytesDomain, frailtyDomain, glycaemicDomain, hivDomain, paediatricDomain, perfusionDomain, respiratoryDomain, sickleDomain } from './domainsSpecial';
import { fastingDomain, medicinesDomain, nutritionDomain, postOpDomain, woundDomain } from './domainsCare';
import { confirmedDoppler } from './readings';
import { LEVEL_RANK, type DomainResult, type FitnessAssessment, type FitnessInputs, type Level, type Verdict } from './types';

export const ENGINE_VERSION = 'surgical-fitness 1.0 (2026-12)';

const VERDICT_OF: Record<Level, Verdict> = { info: 'proceed', precaution: 'proceed_with_precautions', optimise: 'optimise', postpone: 'postpone' };

export function assessFitness(inputs: FitnessInputs): FitnessAssessment {
  const c = buildCtx(inputs);
  const asaInfo = suggestAsa(c);
  const nut = nutritionDomain(c);
  if (((c.renal.egfr ?? 99) < 30 || c.has('dialysis')) && !nut.domain.cites.includes('kdigoProtein')) nut.domain.cites.push('kdigoProtein');
  const domains: DomainResult[] = [
    renalDomain(c, asaInfo.asa),
    cardiacDomain(c, asaInfo.asa),
    asaDomain(c),
    bleedingDomain(c),
    vteDomain(c),
    anaemiaDomain(c, asaInfo.asa),
    sickleDomain(c),
    hivDomain(c),
    glycaemicDomain(c),
    respiratoryDomain(c),
    nut.domain,
    electrolytesDomain(c),
    frailtyDomain(c),
    paediatricDomain(c),
    perfusionDomain(c),
    medicinesDomain(c),
    fastingDomain(c),
    woundDomain(c, nut.status),
  ];
  const numbers = keyNumbers(c, asaInfo.asa);
  const sb = stopBang({ ...inputs.stopBang, hypertension: c.has('hypertension'), bmi: c.bmi, ageYears: c.ageYears, male: inputs.patient.sex === 'male' });
  const monitoring = [...new Set(domains.filter(d => d.applicable).flatMap(d => d.monitoring ?? []))];
  domains.push(postOpDomain(c, { asa: asaInfo.asa, rcri: numbers.rcri ?? null, osaHigh: !c.child && (sb.band === 'high' || c.has('osa')), nutrition: nut.status, targets: nut.targets, monitoring }));

  // Urgency: what would delay elective surgery becomes "correct in parallel".
  let urgencyNote: string | undefined;
  if (c.urgent) {
    let changed = 0;
    for (const d of domains) {
      for (const f of d.findings) {
        if (LEVEL_RANK[f.level] >= LEVEL_RANK.optimise && f.deferrable !== false) {
          f.text = `${f.text} [Urgent / source-control surgery: do not delay — correct in parallel.]`;
          f.level = 'precaution'; changed++;
        }
      }
      d.level = d.findings.reduce<Level>((a, f) => (LEVEL_RANK[f.level] > LEVEL_RANK[a] ? f.level : a), 'info');
    }
    if (changed) urgencyNote = `${inputs.procedure.sourceControl ? 'Source control of infection' : 'Urgent / emergency surgery'}: ${changed} finding${changed === 1 ? '' : 's'} that would delay elective surgery ${changed === 1 ? 'is' : 'are'} to be corrected in parallel, not by waiting.`;
  }

  const applicable = domains.filter(d => d.applicable);
  const top = applicable.reduce<Level>((a, d) => (LEVEL_RANK[d.level] > LEVEL_RANK[a] ? d.level : a), 'info');
  const reasons = applicable.flatMap(d => d.findings.filter(f => LEVEL_RANK[f.level] >= LEVEL_RANK.precaution).map(f => ({ domain: d.id, text: f.text, level: f.level })))
    .sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);
  const missingEssential = essentialMissing(c, applicable);

  return {
    engineVersion: ENGINE_VERSION,
    generatedAt: inputs.now,
    ageBand: c.bandLabel,
    ageYears: c.ageYears,
    verdict: VERDICT_OF[top],
    reasons,
    urgencyNote,
    domains,
    numbers,
    mealPlan: nut.targets,
    monitoring: [...new Set(domains.flatMap(d => d.monitoring ?? []))],
    missingEssential,
  };
}

function keyNumbers(c: Ctx, asa: number): FitnessAssessment['numbers'] {
  const i = c.i; const p = i.procedure;
  const out: FitnessAssessment['numbers'] = { egfr: c.renal.egfr, egfrMethod: c.renal.method ?? undefined, ckdStage: c.renal.stage ?? undefined, crcl: c.renal.crcl, asa, bmi: c.bmi };
  if (c.ageYears != null && c.ageYears >= 16) out.caprini = calculateCapriniScore(capriniInputFor(c)).score;
  if (!c.child) {
    out.rcri = rcri({ highRiskSurgery: !!(p.upperAbdominal || p.intrathoracic), ihd: c.has('ihd'), heartFailure: c.has('heartFailure'), cerebrovascular: c.has('cerebrovascular'), insulin: c.has('insulinTreated') || c.meds.classes.has('insulin'), creatinineUmolL: c.lab('creatinine') }).score;
    out.stopBang = stopBang({ ...i.stopBang, hypertension: c.has('hypertension'), bmi: c.bmi, ageYears: c.ageYears, male: i.patient.sex === 'male' }).score;
    if (c.ageYears != null) out.ariscat = ariscat({ ageYears: c.ageYears, spo2: i.vitals.spo2?.value ?? null, respiratoryInfectionLastMonth: c.has('recentUrti'), hbGdl: c.lab('hb'), upperAbdominal: !!p.upperAbdominal, intrathoracic: !!p.intrathoracic, durationMin: p.durationMin ?? null, emergency: p.urgency === 'emergency' }).score;
  }
  const pt = c.lab('pt'); const ptc = c.lab('ptControl'); const inr = c.lab('inr');
  const dic = isthDic({ plt: c.lab('plt'), ddimerMgL: c.lab('ddimer'), ptProlongationS: pt != null && ptc != null ? pt - ptc : inr != null ? (inr - 1) * 12 : null, fibrinogen: c.lab('fibrinogen') });
  if (dic) out.isthDic = dic.score;
  const dop = confirmedDoppler(i.doppler);
  if (dop && i.foot.wound != null && i.foot.infection != null) {
    const g = [dop.right, dop.left].filter(Boolean).map(l => {
      const ankle = Math.min(...[l!.dpMmHg, l!.ptMmHg].filter((v): v is number => v != null && v > 0));
      return wifiIschaemia({ abi: l!.abi, anklePressure: Number.isFinite(ankle) ? ankle : null, toePressure: l!.toePressureMmHg, tcpo2: l!.tcpo2MmHg, nonCompressible: !!l!.nonCompressible });
    }).filter((x): x is WifiGrade => x != null);
    if (g.length) out.wifiStage = wifiStage(i.foot.wound as WifiGrade, Math.max(...g) as WifiGrade, fiFromIwgdf(i.foot.infection)).stage;
  }
  return out;
}

/** The inputs without which the verdict cannot be trusted. */
function essentialMissing(c: Ctx, domains: DomainResult[]): string[] {
  const out: string[] = [];
  if (c.i.patient.ageDays == null) out.push('Date of birth');
  if (c.weightKg == null && (c.child || c.i.procedure.grade !== 'minor')) out.push('Weight');
  if (c.i.vitals.sbp == null) out.push('Blood pressure');
  for (const d of domains) for (const f of d.findings) if (/^No (haemoglobin|creatinine)/.test(f.text)) out.push(f.text.startsWith('No haem') ? 'Full blood count' : 'Creatinine');
  return [...new Set(out)];
}

export { buildCtx };
