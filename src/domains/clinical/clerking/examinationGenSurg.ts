/**
 * General surgery examination sections (specialty audit batch 3,
 * 30 Nov 2026): the surgical abdomen (peritonism, McBurney / Rovsing /
 * psoas / obturator, Murphy, mass description, DRE, bedside imaging), hernia,
 * anorectal examination with proctoscopy grading, neck and thyroid, and the
 * stoma. The breast, wound, burn, airway and pressure-area sections in
 * examination.ts were extended in place.
 *
 * Same contract as examination.ts: every finding offers "Not examined";
 * nothing is pre-filled as normal. Ids are new, never renamed.
 *
 * Sources:
 *  - Bailey & Love's Short Practice of Surgery, 28th ed. (2023): abdominal,
 *    hernia, anorectal and thyroid examination.
 *  - WSES Jerusalem guidelines (appendicitis, 2020): Alvarado / AIR scores,
 *    ultrasound first. Alvarado A. Ann Emerg Med 1986;15:557.
 *  - Tokyo Guidelines 2018: Murphy sign, ultrasound criteria.
 *  - Goligher's anorectal classification of haemorrhoids (grades I–IV);
 *    Goodsall's rule.
 *  - British Thyroid Association 2014: U1–U5 ultrasound and Thy1–Thy5 cytology
 *    grades; The Bethesda System for Reporting Thyroid Cytopathology (2017/2023).
 *  - WHO goitre grading (WHO / UNICEF / ICCIDD 2007).
 *  - ATLS 10th ed.: FAST, seat-belt sign, penetrating abdominal injury.
 */
import type { ExamSection, Question } from './types';

const NE = 'Not examined';
const sel = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  ({ id, label, type: 'select', options: [...options, NE], ...extra });
const multi = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  ({ id, label, type: 'multiselect', options: [...options, NE], ...extra });
const num = (id: string, label: string, unit: string): Question => ({ id, label, type: 'number', unit });

export const GENSURG_EXAM_SECTIONS: Record<string, ExamSection> = {
  abdo_surgical: { id: 'abdo_surgical', title: 'Abdomen — surgical signs and bedside imaging', questions: [
    sel('as_max_tender', 'Site of maximal tenderness', ['None', 'Right iliac fossa', 'Left iliac fossa', 'Suprapubic', 'Umbilical / central', 'Epigastrium', 'Right upper quadrant', 'Left upper quadrant', 'Loin / flank', 'Generalised']),
    sel('as_peritonism', 'Peritonism', ['None', 'Localised (guarding / rebound in one area)', 'Generalised (guarding everywhere, board-like rigidity)'],
      { redFlags: ['Localised (guarding / rebound in one area)', 'Generalised (guarding everywhere, board-like rigidity)'] }),
    sel('as_mcburney', "Tenderness at McBurney's point", ['No', 'Yes']),
    sel('as_rovsing', 'Rovsing sign (pressure on the left causes right iliac fossa pain)', ['Negative', 'Positive']),
    sel('as_psoas_obturator', 'Psoas / obturator sign', ['Negative', 'Psoas positive (retrocaecal)', 'Obturator positive (pelvic)']),
    sel('as_cough_test', 'Pain on coughing / percussion tenderness', ['No', 'Yes']),
    sel('as_murphy', 'Murphy sign', ['Negative', 'Positive']),
    sel('as_distension', 'Distension', ['None', 'Mild', 'Central (small bowel)', 'Gross, tympanitic, in the flanks (large bowel / volvulus)']),
    sel('as_bruising', 'Skin signs', ['None', 'Flank / periumbilical bruising (Grey Turner / Cullen)', 'Seat-belt / tyre mark', 'Penetrating wound', 'Evisceration'],
      { redFlags: ['Flank / periumbilical bruising (Grey Turner / Cullen)', 'Penetrating wound', 'Evisceration'] }),
    sel('as_mass_site', 'Mass', ['None', 'Right iliac fossa', 'Left iliac fossa', 'Epigastric', 'Right upper quadrant (liver / gallbladder)', 'Left upper quadrant (spleen)', 'Loin (ballotable kidney)',
      'Pelvic (cannot get below it)', 'Umbilical', 'Sausage-shaped mass (intussusception)']),
    multi('as_mass_features', 'Mass features', ['Tender', 'Hard', 'Smooth', 'Irregular / nodular', 'Pulsatile and expansile', 'Moves with respiration', 'Fixed',
      'Palpable gallbladder with jaundice (Courvoisier)', 'Mobile, rope-like or doughy (worm bolus)'], { redFlags: ['Pulsatile and expansile'] }),
    num('as_liver_span', 'Liver span (mid-clavicular line)', 'cm'),
    sel('as_succussion', 'Succussion splash', ['Absent', 'Present']),
    multi('as_dre', 'Digital rectal examination', ['Normal', 'Empty rectum', 'Hard faeces', 'Mass felt', 'Blood on the glove', 'Melaena on the glove', 'Tender on the right (pelvic appendix)',
      'Ballooned empty rectum', 'Reduced anal tone'], { redFlags: ['Mass felt', 'Melaena on the glove'] }),
    num('as_rectal_mass_cm', 'Rectal mass: distance from the anal verge', 'cm'),
    sel('as_hernia_orifices', 'Hernial orifices', ['Intact', 'Reducible hernia', 'Irreducible, non-tender', 'Irreducible, tender (strangulation?)'], { redFlags: ['Irreducible, tender (strangulation?)'] }),
    num('as_alvarado', 'Alvarado score (if calculated)', '/10'),
    sel('as_fast', 'FAST / bedside ultrasound in trauma', ['Not done', 'Negative', 'Free fluid in the abdomen', 'Pericardial fluid'], { redFlags: ['Free fluid in the abdomen', 'Pericardial fluid'] }),
    sel('as_erect_cxr', 'Erect chest X-ray', ['Not done', 'No free gas', 'Free gas under the diaphragm'], { redFlags: ['Free gas under the diaphragm'] }),
    sel('as_axr', 'Abdominal X-ray', ['Not done', 'Normal', 'Dilated small bowel', 'Dilated large bowel', 'Coffee-bean loop (sigmoid volvulus)', 'Soft-tissue mass / target sign (intussusception)']),
    sel('as_ultrasound', 'Abdominal ultrasound', ['Not done', 'Normal', 'Inflamed appendix / right iliac fossa collection', 'Gallstones with a thick wall / pericholecystic fluid', 'Dilated bile ducts',
      'Free fluid / collection', 'Liver lesion', 'Target sign (intussusception)', 'Other']),
  ] },
  hernia_exam: { id: 'hernia_exam', title: 'Hernia examination', questions: [
    sel('hx_site', 'Site', ['Inguinal', 'Femoral', 'Umbilical', 'Paraumbilical', 'Epigastric', 'Incisional', 'Parastomal', 'Spigelian', 'Other']),
    sel('hx_side', 'Side', ['Left', 'Right', 'Bilateral', 'Midline']),
    sel('hx_tubercle', 'Relation to the pubic tubercle', ['Above and medial (inguinal)', 'Below and lateral (femoral)', 'Not applicable']),
    sel('hx_reducible', 'Reducibility', ['Reducible', 'Irreducible, non-tender', 'Irreducible, tender and tense'], { redFlags: ['Irreducible, tender and tense'] }),
    sel('hx_cough', 'Cough impulse', ['Present', 'Absent']),
    sel('hx_deep_ring', 'Controlled by pressure over the deep ring', ['Yes (indirect)', 'No (direct)', 'Not tested']),
    sel('hx_scrotal', 'Extends into the scrotum / labium', ['No', 'Yes']),
    sel('hx_get_above', 'Can get above the scrotal swelling', ['Yes (scrotal: hydrocele / testis)', 'No (inguinoscrotal hernia)', 'Not applicable']),
    sel('hx_transillum', 'Transilluminates', ['Yes', 'No', 'Not applicable']),
    sel('hx_skin', 'Skin over it', ['Normal', 'Red / discoloured / oedematous'], { redFlags: ['Red / discoloured / oedematous'] }),
    num('hx_defect', 'Defect width (ventral / incisional)', 'cm'),
    sel('hx_contralateral', 'Other side', ['Normal', 'Hernia also present']),
    sel('hx_testes', 'Testes (boys and men)', ['Both in the scrotum', 'Undescended — palpable in the groin', 'Undescended — impalpable', 'Retractile', 'Not applicable']),
  ] },
  anorectal_exam: { id: 'anorectal_exam', title: 'Anorectal examination', questions: [
    multi('ax_inspection', 'Inspection', ['Normal', 'Skin tag / sentinel pile', 'Posterior midline fissure', 'Anterior or off-midline fissure (look for another cause)', 'External opening of a fistula',
      'Perianal abscess (fluctuant, red)', 'Prolapsed haemorrhoids', 'Thrombosed external haemorrhoid', 'Full-thickness rectal prolapse (concentric rings)', 'Mucosal prolapse (radial folds)',
      'Warts', 'Ulcer / mass at the anal verge', 'Excoriation / soiling'],
    { redFlags: ['Anterior or off-midline fissure (look for another cause)', 'Perianal abscess (fluctuant, red)', 'Ulcer / mass at the anal verge'] }),
    sel('ax_fistula', 'Fistula external opening (Goodsall)', ['Not applicable', 'Anterior, under 3 cm from the verge (straight track)', 'Posterior or over 3 cm (curved track to the posterior midline)', 'Several openings']),
    sel('ax_tone', 'Anal tone', ['Normal', 'High / spasm (fissure)', 'Reduced', 'Not tested (too painful)']),
    sel('ax_dre_mass', 'Mass on DRE', ['None', 'Intraluminal mass', 'Extrinsic mass']),
    num('ax_mass_cm', 'Mass: distance from the anal verge', 'cm'),
    sel('ax_proctoscopy', 'Proctoscopy — haemorrhoids (Goligher)', ['Not done', 'None', 'Grade I (bleed, no prolapse)', 'Grade II (prolapse, reduce by themselves)', 'Grade III (prolapse, need pushing back)', 'Grade IV (permanently prolapsed)']),
    sel('ax_sigmoidoscopy', 'Rigid / flexible sigmoidoscopy', ['Not done', 'Normal', 'Proctitis', 'Polyp', 'Tumour', 'Blood coming from higher up'], { redFlags: ['Tumour'] }),
  ] },
  neck_thyroid: { id: 'neck_thyroid', title: 'Neck and thyroid examination', questions: [
    sel('nt_goitre', 'Thyroid', ['No goitre', 'Diffuse goitre', 'Multinodular goitre', 'Solitary nodule', 'Lump not thyroid (moves separately)']),
    sel('nt_who_grade', 'WHO goitre grade', ['0 — none', '1 — palpable, not visible with the neck normal', '2 — visible with the neck normal']),
    sel('nt_moves', 'Movement', ['Moves on swallowing (thyroid)', 'Moves on tongue protrusion (thyroglossal)', 'Does not move']),
    sel('nt_consistency', 'Consistency', ['Soft', 'Firm', 'Hard', 'Cystic']),
    sel('nt_fixed', 'Mobility', ['Mobile', 'Fixed to surrounding structures'], { redFlags: ['Fixed to surrounding structures'] }),
    sel('nt_retrosternal', 'Lower border', ['Lower border felt', 'Lower border not felt (retrosternal)', 'Pemberton sign positive (plethora on raising the arms)'],
      { redFlags: ['Pemberton sign positive (plethora on raising the arms)'] }),
    sel('nt_trachea', 'Trachea', ['Central', 'Deviated', 'Compressed / stridor'], { redFlags: ['Compressed / stridor'] }),
    sel('nt_voice', 'Voice', ['Normal', 'Hoarse', 'Weak / breathy'], { redFlags: ['Hoarse'] }),
    sel('nt_nodes', 'Cervical lymph nodes', ['None', 'Same side (levels II–VI)', 'Both sides', 'Supraclavicular'], { redFlags: ['Same side (levels II–VI)', 'Both sides', 'Supraclavicular'] }),
    multi('nt_eye', 'Eye signs', ['None', 'Lid lag / lid retraction', 'Exophthalmos', 'Restricted eye movements / diplopia', 'Corneal exposure'], { redFlags: ['Corneal exposure'] }),
    multi('nt_toxic_signs', 'Thyroid status signs', ['None', 'Tremor', 'Warm moist skin', 'Tachycardia / AF', 'Proximal weakness', 'Bruit over the gland', 'Slow relaxing reflexes, dry skin']),
    sel('nt_cords', 'Vocal cords (laryngoscopy)', ['Not done', 'Both mobile', 'One cord palsy', 'Both impaired'], { redFlags: ['One cord palsy', 'Both impaired'] }),
    sel('nt_neck_site', 'Non-thyroid neck lump', ['Not applicable', 'Anterior triangle', 'Posterior triangle', 'Supraclavicular', 'Submandibular', 'Parotid / pre-auricular', 'Midline']),
    sel('nt_us', 'Thyroid ultrasound (BTA U grade)', ['Not done', 'U1–U2 (benign)', 'U3 (indeterminate)', 'U4–U5 (suspicious / malignant)'], { redFlags: ['U4–U5 (suspicious / malignant)'] }),
    sel('nt_fna', 'Cytology (Thy / Bethesda)', ['Not done', 'Thy1 / Bethesda I (non-diagnostic)', 'Thy2 / Bethesda II (benign)', 'Thy3 / Bethesda III–IV (indeterminate)',
      'Thy4 / Bethesda V (suspicious)', 'Thy5 / Bethesda VI (malignant)'], { redFlags: ['Thy4 / Bethesda V (suspicious)', 'Thy5 / Bethesda VI (malignant)'] }),
  ] },
  stoma_exam: { id: 'stoma_exam', title: 'Stoma examination', questions: [
    sel('sx_colour', 'Stoma colour', ['Pink / red, moist', 'Dusky', 'Black / necrotic'], { redFlags: ['Dusky', 'Black / necrotic'] }),
    sel('sx_height', 'Height', ['Spouted (about 2 cm, ileostomy)', 'Flush', 'Retracted below the skin']),
    multi('sx_complications', 'Complications', ['None', 'Prolapse', 'Parastomal hernia', 'Stenosis', 'Mucocutaneous separation', 'Peristomal skin excoriation', 'Peristomal abscess / fistula', 'Bleeding / varices']),
    sel('sx_output', 'Output', ['Formed', 'Semi-formed', 'Liquid', 'High output (over 1.5 L a day)', 'None'], { redFlags: ['High output (over 1.5 L a day)'] }),
  ] },
};
