/**
 * The planned operation's risk profile: NICE NG45 grade, ESC 2022 surgical
 * (cardiovascular) risk, CHEST 2022 bleeding-risk class, and the site flags the
 * rules need. Derived from the surgery record's category and the procedure
 * name by keyword; the clinician can change any of it on the sheet. Pure.
 */
import type { Anaesthesia, BleedingRiskClass, CvSurgicalRisk, ProcedurePlan, SurgeryGrade, Urgency } from './types';
import type { AnaesthesiaType } from '../../../types';

export const ANAESTHESIA_LABEL: Record<Anaesthesia, string> = {
  local: 'Local anaesthetic',
  local_sedation: 'Local + sedation',
  peripheral_block: 'Regional / peripheral nerve block',
  neuraxial: 'Spinal / epidural (neuraxial)',
  general: 'General anaesthetic',
};

export const GRADE_LABEL: Record<SurgeryGrade, string> = { minor: 'Minor', intermediate: 'Intermediate', major: 'Major', complex: 'Major / complex' };
export const CV_LABEL: Record<CvSurgicalRisk, string> = { low: 'Low (<1%)', intermediate: 'Intermediate (1–5%)', high: 'High (>5%)' };
export const BLEED_LABEL: Record<BleedingRiskClass, string> = { minimal: 'Minimal', low_moderate: 'Low / moderate (<2%)', high: 'High (≥2%)' };

/** The surgery record's anaesthesia type, in the engine's terms. */
export function fromAnaesthesiaType(t: AnaesthesiaType | string | undefined | null): Anaesthesia {
  switch (t) {
    case 'spinal': case 'epidural': return 'neuraxial';
    case 'regional': return 'peripheral_block';
    case 'local': return 'local';
    case 'sedation': return 'local_sedation';
    default: return 'general';
  }
}

const has = (re: RegExp, s: string) => re.test(s);

/** Build the profile from what the record knows. */
export function deriveProcedure(i: {
  name: string;
  category?: 'minor' | 'intermediate' | 'major' | 'super_major' | null;
  /** surgicalFees complexity level1–4 when picked from the catalogue. */
  complexity?: 'level1' | 'level2' | 'level3' | 'level4' | null;
  type?: 'elective' | 'emergency' | null;
  anaesthesia?: AnaesthesiaType | string | null;
}): ProcedurePlan {
  const n = (i.name || '').toLowerCase();
  let grade: SurgeryGrade =
    i.category === 'super_major' || i.complexity === 'level4' ? 'complex'
      : i.category === 'major' || i.complexity === 'level3' ? 'major'
        : i.category === 'intermediate' || i.complexity === 'level2' ? 'intermediate'
          : i.category === 'minor' || i.complexity === 'level1' ? 'minor' : 'intermediate';
  if (has(/free flap|microsurg|replant|craniofacial|complex head/, n)) grade = 'complex';

  const amputation = has(/amputat|disarticulat/, n);
  const foot = has(/\b(foot|toe|ray|hallux|heel|ankle|diabetic foot|plantar|forefoot|transmetatarsal)\b/, n);
  const lowerLimb = foot || has(/\b(leg|knee|thigh|limb|bka|aka|below knee|above knee|femo|tibia|fibula|popliteal|venous|varicose)\b/, n);
  const freeFlap = has(/free flap|microsurg|replant|alt\b|rff\b|diep|fibula flap/, n);
  const headNeck = has(/head|neck|cleft|palate|mandib|maxill|parotid|thyroid|facial|craniofac|rhinoplast|ear recon|lip\b/, n);
  const upperAbdominal = has(/laparotomy|abdominoplasty|gastr|hepat|chole|splen|hernia repair \(upper|abdominal wall/, n);
  const intrathoracic = has(/thoracotomy|thoracic|lung|oesophag|esophag|sternotomy/, n);
  const sourceControl = has(/incision (and|&) drainage|drainage|debrid|abscess|necrotis|necrotiz|fasciotomy|escharotomy|wound toilet|sequestrectomy/, n);
  const majorVascular = has(/aort|bypass|revasculari|endarterectomy/, n);

  // ESC 2022 Table 5: reconstructive and superficial surgery are low risk; head & neck,
  // major orthopaedic and intraperitoneal intermediate; aortic/major vascular and open
  // lower-limb revascularisation or amputation high.
  let cvRisk: CvSurgicalRisk = grade === 'minor' ? 'low' : 'low';
  if (headNeck && grade !== 'minor') cvRisk = 'intermediate';
  if (upperAbdominal || intrathoracic || has(/hip|spine|laparotomy|cystectomy|nephrectomy|hysterectomy/, n)) cvRisk = 'intermediate';
  if (amputation && lowerLimb && has(/below knee|above knee|bka|aka|major amput|limb salvage/, n)) cvRisk = 'high';
  if (majorVascular) cvRisk = 'high';

  // CHEST 2022: high bleeding risk = ≥2% major bleeding within 30 days.
  let bleedingRisk: BleedingRiskClass = grade === 'minor' ? 'low_moderate' : grade === 'intermediate' ? 'low_moderate' : 'high';
  if (has(/biopsy \(skin|skin biopsy|steroid injection|keloid steroid|dental|cataract|ingrown/, n)) bleedingRisk = 'minimal';
  if (freeFlap || has(/burn wound excision|extensive skin graft|liposuction|abdominoplasty|breast reduction|neuro|spinal|intracranial|tumour|tumor|reconstruction/, n)) bleedingRisk = 'high';

  const urgency: Urgency = i.type === 'emergency' ? (sourceControl ? 'urgent' : 'emergency') : 'elective';
  const durationMin = grade === 'minor' ? 45 : grade === 'intermediate' ? 90 : grade === 'major' ? 150 : 240;
  return {
    name: i.name, grade, cvRisk, bleedingRisk, urgency,
    anaesthesia: fromAnaesthesiaType(i.anaesthesia ?? (grade === 'minor' ? 'local' : 'general')),
    sourceControl, lowerLimb, foot, amputation, freeFlap, upperAbdominal, intrathoracic, headNeck,
    durationMin,
    bloodLossOver500: grade === 'major' || grade === 'complex' || has(/burn wound excision|extensive skin graft|liposuction|amput/, n),
    tourniquet: (lowerLimb || has(/hand|finger|tendon|carpal|trigger|syndactyl|arm|forearm/, n)) && !has(/varicose|venous/, n),
    profileSource: i.category || i.complexity ? 'Surgery record / catalogue category + procedure name' : 'Procedure name (keywords): check it',
  };
}
