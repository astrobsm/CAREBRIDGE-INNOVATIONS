import { describe, it, expect } from 'vitest';
import {
  CONDITIONS, CONDITION_BY_ID, findCondition, anticipatedComplicationsFor, followUpItemsFor,
  PAEDIATRIC_ADDON, isPaediatric, withPaediatricAddon, withPaediatricExam, conditionsIn, suggestedConditions,
} from '../conditions';
import { lundBrowderShares, lundBrowderTbsa, burnResuscitation, maintenanceMlPerHour, lrinec, LUND_BROWDER_REGIONS } from '../conditions/acute';
import { fontaine } from '../conditions/vascularTumour';
import { buildRulesPlan } from '../rulesPlan';
import { MODULES } from '../../clerking/modules';
import { PATIENT_COPY_EXCLUDE } from '../../procedureReview/pdf';
import { SCORE_TERMS } from '../../../patient-pack/patientPack';
import { clerking, complaint } from './fixtures';

const NEW_IDS = ['acute_burn', 'laceration', 'fracture', 'necrotising_soft_tissue_infection', 'malignancy', 'peripheral_arterial_disease', 'venous_leg_ulcer'];
const line = (plan: ReturnType<typeof buildRulesPlan>, id: string) => plan.lines.find(l => l.id === id);

describe('anticipated complications and follow-up items', () => {
  it('every template (old and new) has both, with unique ids and valid kinds', () => {
    // + 8 plastic / hand templates from the specialty audit (conditions/plasticHand.ts)
    // + 13 orthopaedic / trauma templates from batch 2 (conditions/orthoTrauma.ts).
    // + 18 general surgery / burn templates from batch 3 (conditions/genSurg.ts).
    // + 24 internal medicine templates from batch 4a (conditions/medicineChronic.ts, medicineAcute.ts).
    // + 19 templates for the remaining specialties from batch 4b (conditions/specialtiesPaedsObs.ts, specialtiesOther.ts).
    expect(CONDITIONS.length).toBe(25 + NEW_IDS.length + 8 + 13 + 18 + 24 + 19);
    for (const t of [...CONDITIONS, PAEDIATRIC_ADDON]) {
      const cx = t.anticipatedComplications ?? [];
      const fu = t.followUp?.items ?? [];
      expect(cx.length, `${t.id} complications`).toBeGreaterThan(0);
      expect(fu.length, `${t.id} follow-up items`).toBeGreaterThan(0);
      expect(new Set(cx.map(x => x.id)).size, `${t.id} complication ids`).toBe(cx.length);
      expect(new Set(fu.map(x => x.id)).size, `${t.id} follow-up ids`).toBe(fu.length);
      for (const x of cx) {
        expect(['routine', 'urgent', 'emergency']).toContain(x.severity);
        expect(x.watchFor.length, `${t.id}: ${x.id}`).toBeGreaterThan(0);
        expect(x.action.length).toBeGreaterThan(0);
      }
      for (const x of fu) {
        expect(['measure', 'check', 'score', 'question']).toContain(x.kind);
        if (x.options) expect(x.options.length).toBeGreaterThan(1);
      }
      if (t.followUp?.reviewIntervalDays != null) expect(t.followUp.reviewIntervalDays).toBeGreaterThan(0);
    }
  });
  it('a shared id means the same thing everywhere (so deduplication is safe)', () => {
    const cxName = new Map<string, string>(), fuLabel = new Map<string, string>();
    for (const t of [...CONDITIONS, PAEDIATRIC_ADDON]) {
      for (const x of t.anticipatedComplications ?? []) { expect(cxName.get(x.id) ?? x.name, x.id).toBe(x.name); cxName.set(x.id, x.name); }
      for (const x of t.followUp?.items ?? []) { expect(fuLabel.get(x.id) ?? x.label, x.id).toBe(x.label); fuLabel.set(x.id, x.label); }
    }
  });
  it('helpers merge conditions, deduplicated by id, and accept "paediatric"', () => {
    const cx = anticipatedComplicationsFor(['laceration', 'facial_laceration', 'unknown_id']);
    expect(new Set(cx.map(x => x.id)).size).toBe(cx.length);
    expect(cx.filter(x => x.id === 'wound_infection')).toHaveLength(1);
    expect(cx.map(x => x.id)).toContain('rabies');
    const fu = followUpItemsFor(['diabetic_foot', 'chronic_wound']);
    expect(new Set(fu.map(x => x.id)).size).toBe(fu.length);
    expect(fu.map(x => x.id)).toEqual(expect.arrayContaining(['wound_area', 'wound_granulation_pct', 'hba1c', 'capillary_glucose']));
    expect(followUpItemsFor(['acute_burn']).map(x => x.id)).toEqual(expect.arrayContaining(['burn_epithelialised_pct', 'graft_take_pct', 'itch_score', 'range_of_motion']));
    expect(followUpItemsFor(['fracture']).map(x => x.id)).toEqual(expect.arrayContaining(['neurovascular_status', 'splint_check', 'xray_union']));
    expect(anticipatedComplicationsFor(['paediatric']).map(x => x.id)).toContain('paed_dehydration');
    expect(anticipatedComplicationsFor([])).toEqual([]);
  });
});

describe('new condition templates', () => {
  it('are registered, with their own complaint or refining an existing one, and a locale entry', () => {
    for (const id of NEW_IDS) {
      const t = CONDITION_BY_ID[id];
      expect(t, id).toBeTruthy();
      expect(MODULES[t.history.id]).toBe(t.history);
      expect(t.sources.length).toBeGreaterThan(1);
      expect(t.plan.length).toBe(1);
    }
    expect(conditionsIn({ complaints: [complaint('burn', 'Burn')] }).map(t => t.id)).toContain('acute_burn');
    expect(conditionsIn({ complaints: [complaint('limb_injury', 'Limb injury / fracture')] }).map(t => t.id)).toContain('fracture');
    expect(conditionsIn({ complaints: [complaint('claudication', 'Leg pain on walking')] }).map(t => t.id)).toContain('peripheral_arterial_disease');
    expect(suggestedConditions({ complaints: [complaint('leg_ulcer', 'Leg ulcer')] }).map(t => t.id)).toEqual(expect.arrayContaining(['venous_leg_ulcer', 'peripheral_arterial_disease']));
    expect(suggestedConditions({ complaints: [complaint('cellulitis', 'Cellulitis')] }).map(t => t.id)).toContain('necrotising_soft_tissue_infection');
  });
  it('are found by what clinicians type', () => {
    const f = (q: string) => findCondition(q)?.id;
    expect(f('burn')).toBe('acute_burn');
    expect(f('fracture')).toBe('fracture');
    expect(f('open fracture of the tibia')).toBe('fracture');
    expect(f('venous ulcer')).toBe('venous_leg_ulcer');
    expect(f('venous leg ulcer, left')).toBe('venous_leg_ulcer');
    expect(f('leg ulcer')).toBe('chronic_wound');
    expect(f('necrotising fasciitis')).toBe('necrotising_soft_tissue_infection');
    expect(f('sarcoma')).toBe('malignancy');
    expect(f('squamous cell carcinoma')).toBe('malignancy');
    expect(f('claudication')).toBe('peripheral_arterial_disease');
    expect(f('dog bite')).toBe('laceration');
    expect(f('melanoma')).toBe('pigmented_lesion');
    expect(f('keloid')).toBe('keloid');
  });
  it('carry the safety-critical hard rules (NSTI, PAD, open fracture, venous compression)', () => {
    const plan = (cid: string, label: string, answers: Record<string, string | number | string[]> = {}, ctx = { ageYears: 50, sex: 'Male' }) =>
      buildRulesPlan({ data: clerking({ complaints: [complaint(cid, label, answers)], vitals: { weight: 70 } }), ctx });
    const nsti = plan('cond_necrotising_soft_tissue_infection', 'NSTI');
    expect(nsti.hardRules.join(' ')).toMatch(/never wait for imaging/);
    expect(nsti.hardRules.join(' ')).toMatch(/LRINEC is an aid only/);
    expect(line(nsti, 'proc:nsti_debride')?.urgency).toBe('urgent');
    const pad = plan('claudication', 'Leg pain on walking');
    expect(pad.hardRules.join(' ')).toMatch(/full compression at ABPI 0\.8 or more.*0\.5–0\.8.*no compression below 0\.5/);
    expect(pad.hardRules.join(' ')).toMatch(/No sharp debridement of dry ischaemic necrosis before vascular assessment/);
    const open = plan('limb_injury', 'Limb injury', { fx_ex_open: 'Open: wound communicates with the fracture', fx_ex_gustilo: 'IIIB — periosteal stripping, needs flap cover' });
    expect(open.hardRules.join(' ')).toMatch(/within 1 hour of injury/);
    expect(line(open, 'med:fx_open_abx')?.urgency).toBe('urgent');
    expect(line(open, 'proc:fx_cover')).toBeTruthy();
    expect(line(open, 'med:fx_open_abx')?.medication?.dose).toBe('1.2 g');
    const openPen = buildRulesPlan({ data: clerking({ complaints: [complaint('limb_injury', 'Limb injury', { fx_ex_open: 'Open: wound communicates with the fracture' })], vitals: { weight: 70 }, allergies: ['Penicillin'] }), ctx: { ageYears: 50, sex: 'Male' } });
    expect(line(openPen, 'med:fx_open_abx')?.medication?.drug).toMatch(/Cefuroxime.*clindamycin/);
    const openChild = buildRulesPlan({ data: clerking({ complaints: [complaint('limb_injury', 'Limb injury', { fx_ex_open: 'Open: wound communicates with the fracture' })], vitals: { weight: 20 } }), ctx: { ageYears: 6, sex: 'Male' } });
    expect(line(openChild, 'med:fx_open_abx')?.medication?.dose).toBe('600 mg');
    expect(line(buildRulesPlan({ data: clerking({ complaints: [complaint('limb_injury', 'Limb injury', { fx_ex_open: 'Open: wound communicates with the fracture' })], vitals: { weight: 50 } }), ctx: { ageYears: 14, sex: 'Male' } }), 'med:fx_open_abx')?.medication?.dose).toBe('1200 mg');
    const closed = plan('limb_injury', 'Limb injury', { fx_ex_open: 'Closed' });
    expect(closed.hardRules.join(' ')).not.toMatch(/within 1 hour/);
    expect(line(closed, 'med:fx_open_abx')).toBeUndefined();
    const vlu = plan('cond_venous_leg_ulcer', 'Venous leg ulcer', { vlu_ex_abpi: 0.6 });
    expect(line(vlu, 'proc:vlu_compression')?.text).toMatch(/Reduced \/ modified compression \(about 20–30 mmHg\) ONLY under specialist/);
    expect(line(vlu, 'proc:vlu_compression')?.withheld).toMatch(/specialist supervision/);
    expect(line(vlu, 'ref:vlu_arterial')).toBeTruthy();
    expect(line(plan('cond_venous_leg_ulcer', 'Venous leg ulcer', { vlu_ex_abpi: 0.4 }), 'proc:vlu_compression')?.withheld).toMatch(/below 0\.5/);
    expect(vlu.hardRules.join(' ')).toMatch(/falsely high/);
    expect(line(vlu, 'med:vlu_pentoxifylline')?.withheld).toBeUndefined();
    expect(line(plan('cond_venous_leg_ulcer', 'Venous leg ulcer'), 'med:vlu_pentoxifylline')?.withheld).toMatch(/alongside compression/);
    const cw = (abpi: number) => plan('chronic_ulcer', 'Chronic ulcer', { cw_cause: 'Venous', cw_ex_abpi: abpi });
    expect(line(cw(0.6), 'proc:cw_compression')?.text).toMatch(/Reduced.*specialist supervision/);
    expect(line(cw(0.4), 'proc:cw_compression')).toBeUndefined();
    expect(line(cw(0.4), 'ref:cw_vascular')?.text).toMatch(/no compression/);
    expect(line(cw(0.9), 'proc:cw_compression')?.text).toMatch(/Full compression/);
    const vluOk = plan('cond_venous_leg_ulcer', 'Venous leg ulcer', { vlu_ex_abpi: 1.0 });
    expect(line(vluOk, 'proc:vlu_compression')?.withheld).toBeUndefined();
    const vluNone = plan('cond_venous_leg_ulcer', 'Venous leg ulcer');
    expect(line(vluNone, 'proc:vlu_compression')?.withheld).toMatch(/ABPI not yet measured/);
  });
  it('sarcoma: imaging and core biopsy before excision; never shell out', () => {
    const p = buildRulesPlan({ data: clerking({ complaints: [complaint('cond_malignancy', 'Malignancy', { mal_type: 'Soft-tissue sarcoma', mal_ex_size: 8, mal_ex_depth: 'Deep to the fascia' })] }), ctx: { ageYears: 40 } });
    expect(p.hardRules.join(' ')).toMatch(/never "shell out"/);
    expect(line(p, 'inv:mal_mri')).toBeTruthy();
    expect(line(p, 'proc:mal_core')).toBeTruthy();
    expect(line(p, 'proc:mal_biopsy')).toBeUndefined();
  });
});

describe('acute burn', () => {
  it('Lund–Browder shares sum to 100 at every age, with the child head larger', () => {
    for (const age of [0, 3, 7, 12, 16, 40, null]) {
      const s = lundBrowderShares(age);
      expect(Object.values(s).reduce((a, b) => a + b, 0)).toBe(100);
    }
    expect(lundBrowderShares(0.5).head).toBe(19);
    expect(lundBrowderShares(30).head).toBe(7);
    expect(LUND_BROWDER_REGIONS).toHaveLength(12);
  });
  it('TBSA from regions; null when none entered', () => {
    expect(lundBrowderTbsa({ head: 50, ant_trunk: 100 }, 1)).toBe(8.5 + 13);
    expect(lundBrowderTbsa({ head: 50, ant_trunk: 100 }, 40)).toBe(3.5 + 13);
    expect(lundBrowderTbsa({}, 40)).toBeNull();
  });
  it('ATLS 10th: adult 2, child 3 mL/kg/%TBSA, half in 8 h from the burn; Holliday–Segar maintenance', () => {
    expect(burnResuscitation(70, 20, false, 2, 500)).toEqual({ mlPerKg: 2, total: 2800, firstHalf: 1400, secondHalfRate: 88, rateNow: 150 });
    expect(burnResuscitation(20, 12, true, null, null)).toEqual({ mlPerKg: 3, total: 720, firstHalf: 360, secondHalfRate: 23, rateNow: null });
    expect(maintenanceMlPerHour(8)).toBe(32);
    expect(maintenanceMlPerHour(15)).toBe(50);
    expect(maintenanceMlPerHour(30)).toBe(70);
  });
  it('major burn (owner threshold) gets resuscitation fluid; a child also gets maintenance; a minor burn does not', () => {
    const burn = (tbsa: number, weight: number, age: number) => buildRulesPlan({ data: clerking({ complaints: [complaint('burn', 'Burn', { ab_hours: 1 })], exam: { local_burn: { tbsa_percent: tbsa } }, vitals: { weight } }), ctx: { ageYears: age, sex: 'Male' } });
    const adult = burn(20, 70, 30);
    expect(line(adult, 'med:ab_fluids')?.text).toMatch(/ATLS 10th.*2800 mL/);
    expect(line(adult, 'med:ab_fluids')?.why).toMatch(/2 mL × 70 kg × 20%/);
    expect(line(adult, 'med:ab_maintenance')).toBeUndefined();
    const child = burn(12, 20, 5);
    expect(line(child, 'med:ab_fluids')?.text).toMatch(/720 mL/);
    expect(line(child, 'med:ab_maintenance')?.text).toMatch(/60 mL\/h/);
    expect(line(burn(9, 20, 5), 'med:ab_fluids')).toBeUndefined();
    expect(line(burn(14, 70, 30), 'med:ab_fluids')).toBeUndefined();
  });
});

describe('scores used as aids', () => {
  it('LRINEC (Wong 2004)', () => {
    expect(lrinec({ crpMgL: 200, wbc: 30, hbGdl: 10, naMmolL: 130, creatUmolL: 160, glucoseMmolL: 12 })).toBe(13);
    expect(lrinec({ crpMgL: 10, wbc: 8, hbGdl: 14, naMmolL: 140, creatUmolL: 80, glucoseMmolL: 5 })).toBe(0);
    expect(lrinec({ crpMgL: 10, wbc: null, hbGdl: 14, naMmolL: 140, creatUmolL: 80, glucoseMmolL: 5 })).toBeNull();
  });
  it('Fontaine', () => {
    expect(fontaine('Claudication (calf / thigh / buttock pain on walking, relieved by rest)', 100)).toBe('IIb');
    expect(fontaine('Claudication (calf / thigh / buttock pain on walking, relieved by rest)', 300)).toBe('IIa');
    expect(fontaine('Tissue loss (ulcer / gangrene)', null)).toBe('IV');
    expect(fontaine(undefined, null)).toBeNull();
  });
});

describe('paediatric add-on', () => {
  it('applies under 16 only', () => {
    expect(isPaediatric(0)).toBe(true);
    expect(isPaediatric(15.9)).toBe(true);
    expect(isPaediatric(16)).toBe(false);
    expect(isPaediatric(null)).toBe(false);
    expect(isPaediatric(undefined)).toBe(false);
    expect(isPaediatric(-1)).toBe(false);
    expect(isPaediatric(Number.NaN)).toBe(false);
  });
  it('appends its module and exam once, and only for a child', () => {
    const mods = [MODULES.burn];
    expect(withPaediatricAddon(mods, 5).map(m => m.id)).toEqual(['burn', 'addon_paediatric']);
    expect(withPaediatricAddon(withPaediatricAddon(mods, 5), 5)).toHaveLength(2);
    expect(withPaediatricAddon(mods, 30)).toBe(mods);
    expect(withPaediatricExam([], 2).map(s => s.id)).toEqual(['addon_paediatric_exam']);
    expect(withPaediatricExam([], 40)).toEqual([]);
  });
  it('question ids are prefixed and do not collide with any template', () => {
    const ids = new Set(CONDITIONS.flatMap(t => [...t.history.questions, ...t.exam.questions].map(q => q.id)));
    for (const q of [...PAEDIATRIC_ADDON.history.questions, ...PAEDIATRIC_ADDON.exam.questions]) {
      expect(q.id.startsWith('paed_')).toBe(true);
      expect(ids.has(q.id)).toBe(false);
      for (const r of q.redFlags ?? []) expect(q.options).toContain(r);
    }
    expect(PAEDIATRIC_ADDON.history.questions.find(q => q.id === 'paed_imm_doses')?.options?.some(o => /Penta/.test(o))).toBe(true);
  });
  it('plan: weight-based dosing reminder; safeguarding concern is clinician-only and a hard rule', () => {
    const ctx = (answers: Record<string, string | string[]>) => {
      const a = (id: string) => answers[id];
      return { a, is: (id: string, ...v: string[]) => { const x = a(id); return Array.isArray(x) ? x.some(y => v.includes(y)) : x != null && v.includes(x); }, num: () => null, has: (id: string) => a(id) != null,
        facts: { weightKg: null, isChild: true } as never };
    };
    const quiet = PAEDIATRIC_ADDON.plan(ctx({}));
    expect(quiet.find(l => l.id === 'mon:paed_weight')?.text).toMatch(/WEIGH THE CHILD TODAY/);
    expect(quiet.find(l => l.id === 'ref:paed_protection')).toBeUndefined();
    const worried = ctx({ paed_sg_pattern: ['Immersion scald (glove / stocking, sharp tide-line, spared flexures)'] });
    const lines = PAEDIATRIC_ADDON.plan(worried);
    const prot = lines.find(l => l.id === 'ref:paed_protection');
    expect(prot?.urgency).toBe('urgent');
    expect(prot?.patient).toBeUndefined();
    expect(PAEDIATRIC_ADDON.hardRules(worried).join(' ')).toMatch(/do not discharge/);
    for (const l of lines) if (l.patient) { expect(PATIENT_COPY_EXCLUDE.test(l.patient), l.patient).toBe(false); expect(SCORE_TERMS.test(l.patient)).toBe(false); }
  });
});
