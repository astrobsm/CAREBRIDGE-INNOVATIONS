/**
 * VTE prophylaxis for condition reviews (owner-confirmed 27 Dec 2026; upper-limb tendon
 * outpatients never get prophylaxis, owner 27 Dec).
 *
 * Risk: the Caprini score the review already computes (core VTE section,
 * riskCalculators.scoreCaprini). Policy (NICE NG89 for people aged 16 and
 * over):
 *   - outpatient: no pharmacological prophylaxis; keep moving (in the way
 *     the condition allows: outpatientMovement) and drink to the fluid target;
 *   - admitted: Caprini 0 mobilise; 1–2 mechanical prophylaxis where safe;
 *     3 or more pharmacological prophylaxis unless bleeding risk forbids it;
 *   - bleeding risk (active bleeding, platelets under 50, clotting disorder,
 *     recent major bleed, severe liver disease, BP 230/120 or more):
 *     mechanical only, pharmacological once the risk has been reviewed;
 *   - heparin allergy or HIT: no heparin of any kind;
 *   - already anticoagulated: no extra prophylaxis.
 * Enoxaparin dose (owner-confirmed, common UK hospital bands): creatinine clearance
 * under 30 mL/min 20 mg once daily; weight under 50 kg 20 mg once daily;
 * 50–100 kg 40 mg once daily; 101–150 kg 40 mg twice daily; over 150 kg
 * 60 mg twice daily. No weight or no creatinine clearance: no dose — the
 * plan asks for them.
 * Lower-limb immobilisation (spec.immobilisation; NICE NG89 1.12): an
 * outpatient in a cast, boot or locked brace goes through the Caprini path
 * too: Caprini 0-2 no pharmacological prophylaxis; 3 or more enoxaparin as
 * above while immobilised, unless bleeding risk forbids it. No mechanical
 * line for an outpatient. The cast factor must be ticked in Caprini.
 * Anti-embolism stockings are not used with peripheral arterial disease, a
 * leg or foot ulcer, or peripheral neuropathy (NG89): intermittent pneumatic
 * compression instead, where available and the limb allows.
 * Surgeon's choice (spec.surgeonVte; owner 27 Dec 2026): an outpatient who
 * would get no prophylaxis can still be prescribed enoxaparin when the
 * surgeon ticks it. The anticoagulant, pregnancy, bleeding, heparin,
 * platelet and dose checks below still apply.
 */
import type { PlanContext, PlanContribution, RuleLine } from '../types';
import { G, L } from '../ruleKit';
import { chosen } from '../core/answers';
import type { ConditionInputs } from './inputs';
import type { ConditionSpec } from './types';
import { RX } from './rx';

export interface EnoxaparinDose {
  dose: string;
  frequency: 'od' | 'bd';
  why: string;
}

/** The prophylactic enoxaparin dose, or a reason it cannot be set. */
export function enoxaparinProphylaxisDose(weightKg: number | null, crcl: number | null): EnoxaparinDose | { missing: string[] } {
  const missing = [weightKg == null ? 'weight' : '', crcl == null ? 'creatinine clearance (needs creatinine, weight, age and sex)' : ''].filter(Boolean);
  if (missing.length) return { missing };
  const w = weightKg!, c = crcl!;
  if (c < 30) return { dose: '20 mg', frequency: 'od', why: `creatinine clearance ${c} mL/min (under 30)` };
  if (w < 50) return { dose: '20 mg', frequency: 'od', why: `weight ${w} kg (under 50 kg)` };
  if (w <= 100) return { dose: '40 mg', frequency: 'od', why: `weight ${w} kg, creatinine clearance ${c} mL/min` };
  if (w <= 150) return { dose: '40 mg', frequency: 'bd', why: `weight ${w} kg (101–150 kg)` };
  return { dose: '60 mg', frequency: 'bd', why: `weight ${w} kg (over 150 kg)` };
}

const BLEEDING_LABELS: Record<string, string> = {
  active_bleeding: 'active bleeding', coagulopathy: 'clotting disorder or INR above 1.5', recent_bleed: 'recent major bleed',
  severe_liver: 'severe liver disease', uncontrolled_bp: 'BP 230/120 or higher',
};

/**
 * How an outpatient keeps moving, by condition (owner, 26 Dec 2026: the
 * offloading wording is for foot ulcers and pressure sores only).
 */
export function outpatientMovement(moduleId: string): string {
  if (moduleId === 'diabetic_foot_ulcer_review') return 'keep moving within the offloading limits (weight off the ulcer)';
  if (moduleId === 'pressure_sore_review') return 'keep moving and change position regularly, keeping weight off the sore';
  if (moduleId === 'tendon_injury_upper_limb_review') return 'keep walking normally and move the joints you are allowed to move, as the splint allows';
  if (moduleId === 'tendon_injury_lower_limb_review') return 'keep moving the joints you are allowed to move and walk as the cast, boot or brace allows';
  if (moduleId === 'hand_infection_review') return 'keep walking normally; keep the hand raised';
  if (moduleId === 'venous_leg_ulcer_review') return 'keep walking in the compression and exercise the ankle; raise the legs when resting';
  if (moduleId === 'cellulitis_abscess_review') return 'keep moving and raise the affected part when resting';
  if (moduleId === 'burns_review') return 'keep moving, do the stretching exercises for the burned joints, and raise burned hands or legs when resting';
  if (moduleId === 'keloid_scar_review') return 'keep moving as usual';
  return 'keep moving as the treatment allows';
}

/** The surgeon's optional outpatient prescription, through the usual checks. */
function surgeonChoiceLine(ctx: PlanContext, i: ConditionInputs, opt: { duration: string | null; reason: string | null }): RuleLine {
  const c = ctx.scores.caprini;
  const caprini = c && c.total != null ? `; Caprini ${c.total} (${c.band?.label ?? 'risk'})` : '';
  const why = `Surgeon's choice for an outpatient (not routine: NICE NG89 covers people in hospital)${opt.reason ? `: ${opt.reason}` : ''}${caprini}`;
  if (i.anticoagulated) return L('Already anticoagulated: no extra VTE prophylaxis; check the dose against the kidney function and the bleeding risk', why);
  if (i.pregnant) return L('Pregnant or possibly pregnant: prophylaxis by booking weight per RCOG Green-top 37a, agreed with the obstetric team', `${why}; pregnancy`, 'urgent');
  if (!i.bleedingAnswered) return L('Record the bleeding risks in this review before prescribing VTE prophylaxis', why, 'urgent');
  const bleed = i.bleeding.filter(b => b !== 'heparin_allergy').map(b => BLEEDING_LABELS[b] ?? b);
  if (i.platelets != null && i.platelets < 50) bleed.push(`platelets ${i.platelets}`);
  if (bleed.length) return L('No pharmacological prophylaxis until the bleeding risk has been reviewed', `${why}; bleeding risk: ${bleed.join(', ')}`, 'urgent');
  if (i.heparinBarred) return L('A non-heparin agent (e.g. fondaparinux) only on haematology advice — no enoxaparin or heparin', `${why}; heparin allergy or HIT recorded`, 'urgent');
  if (i.platelets == null) return L('Platelet count before the first enoxaparin dose, then every 2–4 days for the first 2 weeks if heparin was given in the last 100 days', `${why}; baseline platelets (BSH HIT guideline)`, 'urgent');
  const dose = enoxaparinProphylaxisDose(i.weightKg, i.crcl);
  if ('missing' in dose) return L(`Record the ${dose.missing.join(' and ')} to set the enoxaparin dose`, why, 'urgent');
  return RX({ name: 'Enoxaparin', drugId: 'enoxaparin', dose: dose.dose, frequency: dose.frequency, route: 'SC',
    duration: opt.duration || 'as the surgeon decides' }, `${why}; dose by ${dose.why}`, 'routine');
}

export function conditionVte(ctx: PlanContext, i: ConditionInputs, spec: ConditionSpec): PlanContribution | null {
  const immob = spec.immobilisation?.(ctx) ?? null;
  const outImmob = i.setting === 'outpatient' && !!immob;
  const castNote = immob && !i.anticoagulated && !(i.ageYears != null && i.ageYears < 16) && !chosen(ctx.answers, 'core.caprini').includes('immobilizing_cast')
    ? L("Tick 'Immobilising plaster cast' in the Caprini factors: the leg is immobilised (it adds 2 points)", `Lower-limb immobilisation: ${immob}`, 'urgent')
    : null;
  const h = (...items: (RuleLine | null)[]): PlanContribution => ({ general: [G('VTE prophylaxis', ...[castNote, ...items].filter((x): x is RuleLine => !!x))] });
  const stockingWhy = spec.stockingsUnsafe?.(ctx) ?? null;
  const mech = stockingWhy
    ? `Intermittent pneumatic compression where available and the legs allow; no anti-embolism stockings (${stockingWhy})`
    : 'Mechanical prophylaxis: anti-embolism stockings or intermittent pneumatic compression, unless contraindicated';
  if (i.ageYears != null && i.ageYears < 16) {
    return h(L('No routine pharmacological VTE prophylaxis under 16: keep the child moving and drinking; discuss with the paediatric team if there are major risk factors', 'Child under 16 — outside NICE NG89'));
  }
  if (i.setting == null) {
    return h(L('Record the care setting (outpatient or admitted) to decide VTE prophylaxis', 'Care setting not recorded'));
  }
  if (i.setting === 'outpatient' && !immob) {
    const opt = spec.surgeonVte?.(ctx) ?? null;
    if (!opt) {
      return h(L(`No pharmacological VTE prophylaxis as an outpatient: ${outpatientMovement(ctx.module.id)}, and drink to the fluid target`, 'Outpatient (NICE NG89 covers people in hospital)'));
    }
    return h(surgeonChoiceLine(ctx, i, opt));
  }
  if (i.anticoagulated) {
    return h(L('Already anticoagulated: no extra VTE prophylaxis; check the dose against the kidney function and the bleeding risk', 'On an anticoagulant'));
  }
  const c = ctx.scores.caprini;
  if (!c || c.total == null) {
    return h(L('Complete the Caprini VTE risk assessment (in this review) to decide prophylaxis',
      outImmob ? `Lower-limb immobilisation (${immob}): VTE risk assessment (NICE NG89 1.12)` : 'Admitted: VTE risk assessment is required on admission (NICE NG89)', 'urgent'));
  }
  const why = `Caprini ${c.total} (${c.band?.label ?? 'risk'})${outImmob ? `; lower-limb immobilisation (${immob})` : ''}`;
  // An outpatient in a cast or boot: no mechanical line (not practical at home).
  const mechLine = (w: string) => (outImmob ? null : L(mech, w));
  if (outImmob && c.total <= 2) {
    return h(L('No pharmacological VTE prophylaxis at this risk: keep moving, weight-bear as allowed and drink to the fluid target; reassess if risk factors change', `${why} (NICE NG89 1.12)`));
  }
  if (c.total === 0) return h(L('Early mobilisation; no specific VTE prophylaxis needed', why));
  if (c.total <= 2) return h(L(mech, `${why} (NICE NG89)`));
  if (i.pregnant) {
    return h(L(`Pregnant or possibly pregnant: prophylaxis by booking weight per RCOG Green-top 37a, agreed with the obstetric team; ${mech.charAt(0).toLowerCase()}${mech.slice(1)}`, `${why}; pregnancy`, 'urgent'));
  }
  if (!i.bleedingAnswered) {
    return h(
      L('Record the bleeding risks in this review before prescribing VTE prophylaxis', `${why}: pharmacological prophylaxis is indicated if bleeding risk allows (NICE NG89)`, 'urgent'),
      mechLine(why),
    );
  }
  const plateletsLow = i.platelets != null && i.platelets < 50;
  const bleed = i.bleeding.filter(b => b !== 'heparin_allergy').map(b => BLEEDING_LABELS[b] ?? b);
  if (plateletsLow) bleed.push(`platelets ${i.platelets}`);
  if (bleed.length) {
    return h(L(outImmob ? 'No pharmacological prophylaxis until the bleeding risk has been reviewed' : `${mech} now; pharmacological prophylaxis only after the bleeding risk has been reviewed`, `${why}; bleeding risk: ${bleed.join(', ')} (NICE NG89)`, 'urgent'));
  }
  if (i.heparinBarred) {
    return h(L(`${outImmob ? 'A' : `${mech}; a`} non-heparin agent (e.g. fondaparinux) only on haematology advice — no enoxaparin or heparin`, `${why}; heparin allergy or HIT recorded (BSH 2012; ASH 2018)`, 'urgent'));
  }
  if (i.platelets == null) {
    return h(
      L('Platelet count before the first enoxaparin dose, then every 2–4 days for the first 2 weeks if heparin was given in the last 100 days', 'Enoxaparin: baseline platelets (BSH HIT guideline)', 'urgent'),
      mechLine(why),
    );
  }
  const dose = enoxaparinProphylaxisDose(i.weightKg, i.crcl);
  if ('missing' in dose) {
    return h(
      L(`Record the ${dose.missing.join(' and ')} to set the enoxaparin dose`, `${why}: pharmacological prophylaxis indicated (NICE NG89)`, 'urgent'),
      mechLine(why),
    );
  }
  return h(
    RX({ name: 'Enoxaparin', drugId: 'enoxaparin', dose: dose.dose, frequency: dose.frequency, route: 'SC',
      duration: outImmob ? 'the time in the cast or boot' : 'as long as mobility is reduced (usually at least 7 days)' },
      `${why}: pharmacological prophylaxis indicated (NICE NG89${outImmob ? ' 1.12' : ''}); dose by ${dose.why}`, c.total >= 5 ? 'urgent' : 'routine'),
    mechLine(why),
  );
}
