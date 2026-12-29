/**
 * Trauma and wound repair: the catalogue (every region, provisional fees
 * copied from existing tiers), the procedure-review module family and its
 * region-specific consent, the clerking templates' wiring from region and
 * structure answers to catalogue lines, complaint matching, patient wording
 * and the manual plan builder's region groups.
 */
import { describe, it, expect } from 'vitest';
import { surgicalProcedures, procedureMatches } from '../../../../../../data/surgicalFees';
import { TRAUMA_FEE_TIERS, TRAUMA_REGIONS, TRAUMA_REPAIR_PROCEDURES } from '../../../../../../data/traumaRepairProcedures';
import { procedureEducationDatabase } from '../../../../../../data/patientEducation';
import { PROCEDURE_MODULES, getModule, modulesForFeeId } from '../../../registry';
import { planLines } from '../../../planBuilder';
import { contextFor, planFor, adult } from '../../../__tests__/fixtures';
import { PATIENT_COPY_EXCLUDE } from '../../../pdf';
import { patientText } from '../../../../../patient-pack/locale/en';
import { SCORE_TERMS } from '../../../../../patient-pack/patientPack';
import { buildRulesPlan } from '../../../../clerkingPlan/rulesPlan';
import { findCondition } from '../../../../clerkingPlan/conditions';
import { procedureCategories, procedureLine } from '../../../../clerkingPlan/manualPlan';
import { clerking, complaint } from '../../../../clerkingPlan/__tests__/fixtures';
import { searchComplaints } from '../../../../clerking/complaints';

const TR = patientText.plan.traumaRepair;
const byId = (id: string) => TRAUMA_REPAIR_PROCEDURES.find(p => p.id === id)!;

describe('trauma catalogue', () => {
  it('adds the entries to the one catalogue with unique ids', () => {
    const ids = surgicalProcedures.map(p => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of TRAUMA_REPAIR_PROCEDURES) expect(ids).toContain(p.id);
    expect(TRAUMA_REPAIR_PROCEDURES.length).toBeGreaterThanOrEqual(60);
  });

  it('covers every region, each entry searchable by synonyms', () => {
    for (const r of TRAUMA_REGIONS) expect(TRAUMA_REPAIR_PROCEDURES.some(p => p.region === r.id), r.id).toBe(true);
    for (const p of TRAUMA_REPAIR_PROCEDURES) {
      expect(p.category).toBe('trauma');
      expect(TRAUMA_REGIONS.map(r => r.id)).toContain(p.region);
      expect(p.synonyms?.length, p.id).toBeGreaterThan(0);
      expect(p.description?.length, p.id).toBeGreaterThan(20);
    }
  });

  it('names the procedures the owner listed', () => {
    const names = TRAUMA_REPAIR_PROCEDURES.map(p => p.name).join('\n');
    for (const re of [/Scalp laceration.*galeal/, /Forehead/, /Eyebrow.*no shaving/, /Eyelid.*lid margin/, /canalicular/, /Nose.*alar rim/, /Lip.*vermilion/, /Lip.*through-and-through/,
      /commissure/, /Ear.*cartilage/, /Auricular haematoma/, /parotid duct \/ facial nerve/, /Intraoral/, /Tongue/, /Chin/, /Neck.*platysma intact/, /platysma breached/,
      /chest, abdomen or back/, /Breast/, /Arm \/ forearm/, /Wrist/, /Hand laceration/, /Finger laceration/, /Fingertip.*terminalisation/, /V-Y advancement, cross-finger, thenar/,
      /Nail bed/, /Flexor tendon repair — zone II/, /Extensor tendon repair — zones V–IX/, /Digital nerve/, /Peripheral nerve/, /Vessel repair/, /Vessel ligation/,
      /Thigh \/ knee \/ leg/, /Ankle \/ foot/, /Sole/, /Toe/, /Perineal/, /Scrotal/, /Penile/, /Vulval/, /Degloving/, /Bite wound/, /Fight bite/, /foreign body/i,
      /debridement and washout/, /Delayed primary closure/, /Complex multilayer/, /visible or hair-bearing/, /general anaesthesia \(child\)/]) {
      expect(names, String(re)).toMatch(re);
    }
  });

  it('copies every fee from an existing entry of the same complexity, marked for the owner to confirm', () => {
    for (const p of TRAUMA_REPAIR_PROCEDURES) {
      expect(p.feeToConfirm).toBe(true);
      const mirror = surgicalProcedures.find(x => x.id === p.feeMirrors);
      expect(mirror, `${p.id} mirrors ${p.feeMirrors}`).toBeDefined();
      expect(mirror!.category).not.toBe('trauma');
      expect([p.minFee, p.maxFee, p.defaultFee, p.complexity]).toEqual([mirror!.minFee, mirror!.maxFee, mirror!.defaultFee, mirror!.complexity]);
    }
    for (const t of Object.values(TRAUMA_FEE_TIERS)) expect(surgicalProcedures.find(x => x.id === t.mirror)?.name).toBe(t.mirrorName);
  });

  it('links every entry to exactly one procedure-review module with a full consent spec', () => {
    for (const p of TRAUMA_REPAIR_PROCEDURES) {
      const mods = modulesForFeeId(p.id);
      expect(mods.map(m => m.id), p.id).toEqual([p.reviewModuleId]);
      const c = mods[0].consent!;
      expect(c, p.id).toBeDefined();
      expect(c.risks.length).toBeGreaterThan(2);
      expect(c.alternatives.length).toBeGreaterThan(0);
      expect(c.anaesthesiaOptions).toEqual(expect.arrayContaining(['local', 'regional', 'general']));
      expect(c.riskOfNotTreating.length).toBeGreaterThan(20);
    }
  });

  it('is found by what clinicians type', () => {
    const find = (q: string) => surgicalProcedures.filter(p => procedureMatches(p, q)).map(p => p.id);
    expect(find('cut on the eyelid')).toContain('trauma-eyelid-001');
    expect(find('lip lac')).toEqual(expect.arrayContaining(['trauma-lip-001', 'trauma-lip-002']));
    expect(find('fight bite')).toContain('trauma-any-005');
    expect(find('spaghetti wrist')).toContain('trauma-ul-003');
    expect(find('nail bed')).toContain('trauma-hand-003');
  });
});

describe('trauma procedure-review modules', () => {
  const ids = ['laceration_repair', 'facial_laceration_repair', 'hand_wound_repair', 'bite_wound_management', 'traumatic_wound_debridement'];

  it('are registered in the trauma group, ask the core tetanus question and have patient education', () => {
    for (const id of ids) {
      const m = getModule(id)!;
      expect(m.group).toBe('trauma');
      expect(m.includeCore?.pre_op).toContain('tetanus');
      expect(procedureEducationDatabase.some(e => e.procedureId === m.catalog.educationId), id).toBe(true);
    }
    // The five repair modules and the open fracture condition review (stage 2, 29 Dec 2026).
    expect(PROCEDURE_MODULES.filter(m => m.group === 'trauma')).toHaveLength(6);
  });

  it('time suture removal by region: face 5, scalp 7–10, hand 10–14, sole 14', () => {
    const when = (id: string, region: string) => planFor(getModule(id)!, 'pre_op', { [`${id}.region`]: region }).followUp.map(v => v.when);
    expect(when('facial_laceration_repair', 'lip')).toContain('Day 5');
    expect(when('laceration_repair', 'scalp')).toContain('Day 7–10');
    expect(when('hand_wound_repair', 'finger')).toContain('Day 10–14');
    expect(when('laceration_repair', 'sole')).toContain('Day 14');
  });

  it('give antibiotics for bites and contamination only, with the rabies line', () => {
    const lines = (a: Record<string, string>) => planLines(planFor(getModule('laceration_repair')!, 'pre_op', a).plan).map(l => l.line.text);
    const bite = lines({ 'laceration_repair.region': 'forearm', 'laceration_repair.mechanism': 'dog_bite' });
    expect(bite.some(t => /^Co-amoxiclav/.test(t))).toBe(true);
    expect(bite.some(t => /rabies/.test(t))).toBe(true);
    expect(bite.some(t => /^Do not close now/.test(t))).toBe(false);
    expect(lines({ 'laceration_repair.region': 'forearm', 'laceration_repair.mechanism': 'sharp', 'laceration_repair.contamination': 'clean' }))
      .toContain('No antibiotics for a clean, early, well-irrigated wound');
    // A bite to the hand is left open; a facial bite is closed.
    const hand = planLines(planFor(getModule('bite_wound_management')!, 'pre_op', { 'bite_wound_management.region': 'hand', 'bite_wound_management.mechanism': 'dog_bite' }).plan).map(l => l.line.text);
    expect(hand.some(t => /^Do not close now/.test(t))).toBe(true);
    const face = planLines(planFor(getModule('bite_wound_management')!, 'pre_op', { 'bite_wound_management.region': 'face', 'bite_wound_management.mechanism': 'dog_bite' }).plan).map(l => l.line.text);
    expect(face.some(t => /^Facial bite: thorough irrigation/.test(t))).toBe(true);
  });

  it('send the canaliculus, facial nerve and platysma breach to the right people', () => {
    const facial = planLines(planFor(getModule('facial_laceration_repair')!, 'pre_op', { 'facial_laceration_repair.region': 'eyelid', 'facial_laceration_repair.structures': ['canaliculus', 'facial_nerve'] }).plan).map(l => l.line);
    expect(facial.some(l => /canalicular repair over a silicone stent/.test(l.text) && l.priority === 'urgent')).toBe(true);
    expect(facial.some(l => /Facial nerve branch injury/.test(l.text))).toBe(true);
    const neck = planLines(planFor(getModule('laceration_repair')!, 'pre_op', { 'laceration_repair.region': 'neck', 'laceration_repair.structures': ['platysma'] }).plan).map(l => l.line.text);
    expect(neck.some(t => /CT angiography/.test(t))).toBe(true);
  });

  it('show region-specific consent risks only for that region', () => {
    const risks = (id: string, a: Record<string, string | string[]>) => {
      const ctx = contextFor(getModule(id)!, 'pre_op', a);
      return (getModule(id)!.consent!.modifiers ?? []).filter(m => m.when(ctx)).map(m => m.text).join(' ');
    };
    const lid = risks('facial_laceration_repair', { 'facial_laceration_repair.region': 'eyelid' });
    expect(lid).toMatch(/ectropion/);
    expect(lid).not.toMatch(/lip border/);
    expect(risks('facial_laceration_repair', { 'facial_laceration_repair.region': 'lip' })).toMatch(/step at the lip border/);
    expect(risks('facial_laceration_repair', { 'facial_laceration_repair.region': 'nose' })).toMatch(/notch/);
    expect(risks('facial_laceration_repair', { 'facial_laceration_repair.region': 'ear' })).toMatch(/cauliflower ear/);
    expect(risks('laceration_repair', { 'laceration_repair.region': 'scalp' })).toMatch(/without hair/);
    expect(risks('facial_laceration_repair', { 'facial_laceration_repair.region': 'cheek' })).toMatch(/saliva/);
    expect(risks('laceration_repair', { 'laceration_repair.region': 'forearm', 'laceration_repair.mechanism': 'human_bite' })).toMatch(/Because this is a bite/);
    const hand = getModule('hand_wound_repair')!.consent!.risks.map(r => r.name).join(' ');
    expect(hand).toMatch(/Stiffness/);
    expect(hand).toMatch(/Cold sensitivity/);
    expect(hand).toMatch(/neuroma/);
    const tendon = getModule('tendon_repair')!.consent!.risks.map(r => r.name).join(' ');
    expect(tendon).toMatch(/Rupture/);
    for (const id of ids) {
      for (const m of getModule(id)!.consent!.modifiers ?? []) {
        expect(PATIENT_COPY_EXCLUDE.test(m.text), m.text).toBe(false);
      }
    }
  });

  it('plan hand therapy for hand wounds and treat the fingertip by Allen zone', () => {
    const out = planLines(planFor(getModule('hand_wound_repair')!, 'pre_op', { 'hand_wound_repair.region': 'fingertip', 'hand_wound_repair.allen': '2' }, adult({ ageYears: 30 })).plan).map(l => l.line.text);
    expect(out.some(t => /^Allen zone 2: V-Y advancement/.test(t))).toBe(true);
    expect(out.some(t => /hand therapy/i.test(t))).toBe(true);
  });
});

describe('templates propose the matching catalogue repair', () => {
  const plan = (cid: string, label: string, answers: Record<string, string | number | string[]>, ageYears = 30) =>
    buildRulesPlan({ data: clerking({ complaints: [complaint(cid, label, answers)], vitals: { weight: 70 } }), ctx: { ageYears, sex: 'Male' } });
  const procs = (p: ReturnType<typeof plan>) => p.lines.filter(l => l.section === 'procedures');

  it('lip laceration crossing the vermilion → vermilion alignment repair', () => {
    const p = plan('facial_injury', 'Facial injury', { fl_ex_site: 'Lip (crossing the vermilion border)', fl_ex_depth: 'Into muscle', fl_mechanism: 'Sharp (glass / knife / machete)' });
    const l = p.lines.find(x => x.id === 'proc:fl_region_repair')!;
    expect(l.text).toMatch(/^Lip laceration repair — vermilion border alignment/);
    expect(l.procedureReviewModuleId).toBe('facial_laceration_repair');
    expect(l.patient).toMatch(/lining up the edge of the lip.*5 days/);
    const through = plan('facial_injury', 'Facial injury', { fl_ex_site: 'Lip (crossing the vermilion border)', fl_ex_depth: 'Through and through (lip / cheek)' });
    expect(through.lines.find(x => x.id === 'proc:fl_region_repair')!.text).toMatch(/^Lip laceration repair — full-thickness/);
  });

  it('eyelid margin → full-thickness lid repair; canaliculus → stented repair', () => {
    const p = plan('facial_injury', 'Facial injury', { fl_ex_site: 'Eyelid', fl_ex_lid_margin: 'Involved', fl_ex_lacrimal: 'Involved / suspected' });
    expect(p.lines.find(x => x.id === 'proc:fl_region_repair')!.text).toBe(byId('trauma-eyelid-002').name);
    expect(p.lines.find(x => x.id === 'proc:fl_canalicular')?.procedureReviewModuleId).toBe('facial_laceration_repair');
    expect(plan('facial_injury', 'Facial injury', { fl_ex_site: 'Eyelid', fl_ex_lid_margin: 'Not involved' }).lines.find(x => x.id === 'proc:fl_region_repair')!.text).toBe(byId('trauma-eyelid-001').name);
  });

  it('nose and ear cartilage, haematomas', () => {
    const p = plan('facial_injury', 'Facial injury', { fl_ex_site: 'Ear', fl_ex_cartilage: 'Yes — cartilage exposed or divided', fl_ex_haematoma: 'Ear (auricular) haematoma' });
    expect(p.lines.find(x => x.id === 'proc:fl_region_repair')!.text).toBe(byId('trauma-ear-002').name);
    expect(p.lines.find(x => x.id === 'proc:fl_ear_haematoma')).toBeTruthy();
    expect(plan('facial_injury', 'Facial injury', { fl_ex_site: 'Nose', fl_ex_cartilage: 'Yes — cartilage exposed or divided' }).lines.find(x => x.id === 'proc:fl_region_repair')!.text).toBe(byId('trauma-nose-002').name);
  });

  it('scalp: simple vs galeal repair', () => {
    const simple = plan('acute_wound', 'Fresh wound / laceration', { lac_ex_site: 'Scalp', lac_ex_length: 3, lac_ex_depth: 'Skin only', lac_mechanism: 'Sharp (knife / glass / machete)', lac_hours: 'Under 6', lac_contamination: 'Clean' });
    const l = simple.lines.find(x => x.id === 'proc:lac_repair')!;
    expect(l.text).toBe(byId('trauma-scalp-001').name);
    expect(l.procedureReviewModuleId).toBe('laceration_repair');
    expect(l.patient).toMatch(/7 to 10 days/);
    const galea = plan('acute_wound', 'Fresh wound / laceration', { lac_ex_site: 'Scalp', lac_ex_length: 4, lac_ex_deep: ['Galea breached (scalp)'], lac_hours: 'Under 6' });
    expect(galea.lines.find(x => x.id === 'proc:lac_repair')!.text).toBe(byId('trauma-scalp-002').name);
  });

  it('limbs, trunk, sole, genitals, foreign body and bites pick their entries', () => {
    const pick = (a: Record<string, string | number | string[]>) => procs(plan('acute_wound', 'Fresh wound / laceration', { lac_hours: 'Under 6', lac_contamination: 'Clean', ...a })).map(l => l.text);
    expect(pick({ lac_ex_site: 'Leg / knee', lac_ex_length: 8, lac_ex_depth: 'Into fat' })).toContain(byId('trauma-ll-002').name);
    expect(pick({ lac_ex_site: 'Trunk', lac_ex_length: 2, lac_ex_depth: 'Skin only' })).toContain(byId('trauma-trunk-001').name);
    expect(pick({ lac_ex_site: 'Sole of the foot', lac_ex_length: 2 })).toContain(byId('trauma-ll-005').name);
    expect(pick({ lac_ex_site: 'Scrotum', lac_ex_length: 2 })).toContain(byId('trauma-genital-001').name);
    expect(pick({ lac_ex_site: 'Forearm / arm', lac_ex_fb: 'Present' })).toContain(byId('trauma-any-006').name);
    expect(pick({ lac_ex_site: 'Forearm / arm', lac_mechanism: 'Dog bite' })).toContain(byId('trauma-any-004').name);
    expect(pick({ lac_ex_site: 'Leg / knee', lac_ex_tissue: 'Degloving' })).toContain(byId('trauma-any-003').name);
  });

  it('hand: flexor zone II, extensor, nail bed, fingertip, digital nerve', () => {
    const p = plan('finger_injury', 'Finger injury', { ht_ex_tendon: ['FDP absent', 'FDS absent'], ht_ex_flexor_zone: 'Zone II — A1 pulley to the FDS insertion', ht_digits: ['Index'] });
    const flexor = p.lines.find(x => x.id === 'proc:ht_flexor')!;
    expect(flexor.text).toMatch(/^Flexor tendon repair — zone II/);
    expect(flexor.procedureReviewModuleId).toBe('tendon_repair');
    expect(flexor.patient).toMatch(/bend the finger/);
    const nail = plan('finger_injury', 'Finger injury', { ht_ex_nailbed: 'Laceration / subungual haematoma over 50%', ht_ex_allen: 'Zone 2 — exposed distal phalanx, nail bed involved' });
    expect(nail.lines.find(x => x.id === 'proc:ht_nailbed')!.procedureReviewModuleId).toBe('hand_wound_repair');
    expect(nail.lines.find(x => x.id === 'proc:ht_nailbed')!.text).toMatch(/^Nail bed repair/);
    expect(nail.lines.find(x => x.id === 'proc:ht_tip')!.text).toMatch(/^Fingertip injury — local flap cover/);
    const ext = plan('hand_injury', 'Hand injury', { ht_ex_tendon: ['Extensor lag / mallet'], ht_ex_extensor_zone: 'Zones V–VI — knuckle / back of the hand' });
    expect(ext.lines.find(x => x.id === 'proc:ht_extensor')!.text).toBe(byId('trauma-tendon-006').name);
    const nerve = plan('finger_injury', 'Finger injury', { ht_ex_sensation: 'Reduced — digital nerve injury suspected' });
    expect(nerve.lines.find(x => x.id === 'proc:ht_nerve')!.procedureReviewModuleId).toBe('nerve_repair_hand_trauma');
    const simple = plan('finger_injury', 'Finger injury', { ht_digits: ['Middle'] });
    expect(simple.lines.find(x => x.id === 'proc:ht_simple')!.text.startsWith(byId('trauma-hand-002').name)).toBe(true);
  });

  it('every catalogue line carries a module and patient wording', () => {
    const all = [
      plan('facial_injury', 'Facial injury', { fl_ex_site: 'Tongue' }, 6),
      plan('acute_wound', 'Fresh wound / laceration', { lac_ex_site: 'Hand / wrist', lac_ex_tendon: 'Absent', lac_mechanism: 'Human bite / clenched-fist (fight bite)' }),
      plan('limb_injury', 'Limb injury', { fx_ex_open: 'Open: wound communicates with the fracture', fx_ex_gustilo: 'IIIA — extensive soft-tissue damage, bone can be covered' }),
    ].flatMap(p => p.lines).filter(l => l.section === 'procedures' && TRAUMA_REPAIR_PROCEDURES.some(t => l.text.startsWith(t.name)));
    expect(all.length).toBeGreaterThan(3);
    for (const l of all) {
      expect(l.procedureReviewModuleId, l.text).toBeTruthy();
      expect(l.patient, l.text).toBeTruthy();
    }
    expect(all.map(l => l.text)).toEqual(expect.arrayContaining([byId('trauma-oral-002').name, byId('trauma-any-009').name, byId('trauma-any-005').name, byId('trauma-any-001').name]));
  });
});

describe('free-text complaints find the right template', () => {
  it.each([
    ['LIP LACERATION', 'facial_laceration'],
    ['lip laceration', 'facial_laceration'],
    ['cut on the eyelid', 'facial_laceration'],
    ['eyelid laceration, right upper lid', 'facial_laceration'],
    ['nose laceration', 'facial_laceration'],
    ['ear haematoma', 'facial_laceration'],
    ['scalp laceration', 'laceration'],
    ['scalp laceration after a fall', 'laceration'],
    ['finger laceration', 'hand_trauma'],
    ['left index finger laceration', 'hand_trauma'],
    ['nail bed laceration', 'hand_trauma'],
    ['wrist laceration', 'hand_trauma'],
    ['sole laceration', 'laceration'],
    ['degloving injury of the leg', 'laceration'],
    ['dog bite', 'laceration'],
  ])('%s → %s', (q, id) => {
    expect(findCondition(q)?.id).toBe(id);
  });

  it('the complaint search finds the refined complaint', () => {
    expect(searchComplaints('lip laceration')[0].complaint.id).toBe('facial_injury');
    expect(searchComplaints('nail bed laceration').map(r => r.complaint.id)).toContain('finger_injury');
  });
});

describe('patient wording and the manual plan builder', () => {
  it('has plain wording for every entry and every region', () => {
    for (const p of TRAUMA_REPAIR_PROCEDURES) {
      expect(TR.procedures[p.id], p.id).toBeTruthy();
      const r = (TR.regions as Record<string, { stitches: string; aftercare: readonly string[]; warning: readonly string[] }>)[p.region!];
      expect(r?.stitches, p.region).toBeTruthy();
      expect(r.aftercare.length).toBeGreaterThan(0);
      expect(r.warning.length).toBeGreaterThan(0);
      for (const s of [TR.procedures[p.id], r.stitches, ...r.aftercare, ...r.warning]) {
        expect(PATIENT_COPY_EXCLUDE.test(s), s).toBe(false);
        expect(SCORE_TERMS.test(s), s).toBe(false);
      }
    }
  });

  it('lists trauma repairs grouped by region, with module links and patient wording', () => {
    const cats = procedureCategories();
    const eyelid = cats.find(c => c.id === 'trauma:eyelid')!;
    expect(eyelid.label).toMatch(/Trauma & wound repair — Eyelid/);
    expect(eyelid.procedures.map(p => p.id)).toEqual(['trauma-eyelid-001', 'trauma-eyelid-002', 'trauma-eyelid-003']);
    expect(cats.filter(c => c.id.startsWith('trauma:')).length).toBe(TRAUMA_REGIONS.length);
    expect(cats.find(c => c.id === 'minor')).toBeTruthy();
    const l = procedureLine(byId('trauma-lip-001'), 'today', 'manual:procedures:t');
    expect(l.procedureReviewModuleId).toBe('facial_laceration_repair');
    expect(l.patient).toMatch(/^Careful stitching of a cut on the lip.* Planned today\. .*5 days/);
  });
});
