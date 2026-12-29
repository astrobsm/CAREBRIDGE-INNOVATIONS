/**
 * Where the patient hub sends the clinician. Pure, so the links are tested:
 * every one carries the patient.
 */

import { patientModuleLinks } from './patientModuleLinks';
import { conditionReviewLinks } from '../clinical/procedureReview/condition/catalog';

export interface HubLink {
  id: string;
  label: string;
  href: string;
  hint?: string;
}

const q = encodeURIComponent;

/**
 * The one "Start consultation" list. It replaces the five competing ways to
 * document a visit (classic form, structured clerking, procedure review,
 * quick follow-up form, mode switch) with each option listed once.
 */
export function consultationOptions(patientId: string, hasInitialClerking: boolean): {
  primary: HubLink[];
  procedureReview: HubLink[];
  quickNote: HubLink;
} {
  const base = `/patients/${q(patientId)}`;
  return {
    primary: [
      {
        id: 'initial', label: 'Initial clerking',
        hint: 'Structured history, examination, problem list and plan. Use for a new problem.',
        href: `${base}?tab=visits&clerk=initial`,
      },
      hasInitialClerking
        ? {
          id: 'follow_up', label: 'Follow-up visit',
          hint: 'Review the tracked problems and plan from the last clerking.',
          href: `${base}?tab=visits&clerk=follow_up`,
        }
        : {
          id: 'follow_up', label: 'Follow-up visit',
          hint: 'Interval history, examination and plan. (No structured clerking yet.)',
          href: `${base}/follow-up`,
        },
      {
        id: 'wound_clinic', label: 'Wound clinic visit',
        hint: 'Clerking with the wound clinic protocol plan: baseline tests, micronutrients, monitoring.',
        href: `${base}?tab=visits&clerk=initial&condition=chronic_ulcer`,
      },
      {
        id: 'derm_rheum', label: 'Skin lesion / ulcer: derm & rheum review',
        hint: 'Atypical ulcer screen, cited knowledge base and score tools; assisted review only when you ask.',
        href: `/derm-rheum?patient=${q(patientId)}`,
      },
    ],
    procedureReview: [
      { id: 'pre_op', label: 'Pre-op', href: `${base}/procedure-review?phase=pre_op` },
      { id: 'post_op', label: 'Post-op', href: `${base}/procedure-review?phase=post_op` },
      { id: 'pr_follow_up', label: 'Follow-up', href: `${base}/procedure-review?phase=follow_up` },
      { id: 'wound_review', label: 'Wound', href: `${base}/procedure-review?phase=wound_review` },
    ],
    quickNote: {
      id: 'quick_note', label: 'Quick note',
      hint: 'The classic free-text encounter form.',
      href: `${base}/encounter`,
    },
  };
}

/** The hub's quick actions (besides Start consultation). */
export function hubQuickActions(patientId: string): HubLink[] {
  const base = `/patients/${q(patientId)}`;
  return [
    { id: 'book', label: 'Book appointment', href: `/appointments/new?patientId=${q(patientId)}` },
    { id: 'education', label: 'Patient education', href: `/patient-education?patientId=${q(patientId)}` },
    { id: 'procedure_review', label: 'Procedure review', href: `${base}/procedure-review` },
    { id: 'surgery', label: 'Schedule surgery', href: `/surgery/workflow/${q(patientId)}` },
    { id: 'vitals', label: 'Record vitals', href: `${base}/vitals` },
    { id: 'investigations', label: 'Request investigations', href: `${base}/investigations/request` },
    { id: 'summary', label: 'Clinical summary', href: `${base}/clinical-summary` },
    // An invited specialist's review: typed or scanned, harmonised into the summary and the medicines.
    { id: 'mdt', label: 'MDT entry', href: `${base}/mdt?new=1` },
    // Same link as the "Nutrition" module chip: the planner opens on this patient's 7-day meal plan.
    { id: 'nutrition_plan', label: 'Nutrition plan', href: `/nutrition?patientId=${q(patientId)}` },
    // Enrol the patient for home care (team, plan, fees, agreement), or open their enrolments.
    { id: 'home_care', label: 'Home care', href: `/home-care?patientId=${q(patientId)}` },
    // The medication chart: the patient's Medications tab, scrolled to Today's doses (give a dose, prescribe, withdraw).
    { id: 'medications', label: 'Medication chart', href: `${base}?tab=medications&chart=1` },
    // Intake / output, running bags and whether the patient is getting enough (the Fluids tab).
    { id: 'fluids', label: 'Fluid chart', href: `${base}?tab=fluids` },
    // The in-hospital pharmacy showing only this patient's prescriptions and consumable requests ("Show all" lifts it).
    { id: 'pharmacy', label: 'Pharmacy', href: `/pharmacy?patientId=${q(patientId)}` },
    // Cannulas, giving sets, syringes, dressings... for the in-hospital pharmacy (opens the request sheet).
    { id: 'consumables', label: 'Request consumables', href: `${base}?tab=medications&consumables=1` },
    // Critical case analysis (App rules offline, or Claude), case summary PDF and addressed medical report letters.
    { id: 'scribe', label: 'Medical scribe', href: `${base}/scribe` },
  ];
}

/**
 * Specialty modules opened with this patient: the condition reviews that are
 * built (diabetic foot ulcer first; the others appear as they are built),
 * then the specialty modules.
 */
export function hubModuleLinks(patientId: string, reviewedConditions?: ReadonlySet<string>): HubLink[] {
  return [...conditionReviewLinks(patientId, reviewedConditions), ...patientModuleLinks(patientId)];
}

/** The URL that opens the hub with the consultation chooser up. */
export const consultationChooserHref = (patientId: string) => `/patients/${q(patientId)}?consult=1`;
