/**
 * The standards every home-care team member is briefed on through their
 * link, and the default plan content (escalation red flags, infection
 * prevention, documentation after each visit). Pure data, no imports.
 *
 * Drawn from:
 *  - NICE NG21 "Home care: delivering personal care and practical support"
 *    (care planned with the person; visits long enough to do the work with
 *    dignity, short visits only for set tasks with a known worker; continuity
 *    of carers; missed and late visits avoided, monitored and acted on;
 *    a home care record kept and shared; medicines support set out in the
 *    plan; competent, supervised workers; planned review);
 *  - Joint Commission home-care themes (a handover communication process,
 *    an integrated patient-safety system for a home the organisation does
 *    not control, workplace-violence prevention for home-care staff, 2025);
 *  - WHO hand hygiene ("My 5 Moments") and standard precautions;
 *  - SBAR (Situation, Background, Assessment, Recommendation) for escalation
 *    and handover;
 *  - the Nigeria Data Protection Act 2023 (health data is sensitive personal
 *    data: processed for a stated purpose, shared on a need-to-know basis);
 *  - professional registration: MDCN, NMCN, MRTB, PCN, MLSCN.
 *
 * The owner should review these before use (see the PR notes).
 */

export interface StandardBlock {
  title: string;
  points: string[];
}

export const TEAM_STANDARDS: StandardBlock[] = [
  {
    title: 'Before and on arrival',
    points: [
      'Carry your identification and introduce yourself, your role and your profession at every visit.',
      'Tell the coordinator when you arrive and when you leave (a WhatsApp message is enough). If you will be late or cannot attend, tell the coordinator and the family as early as possible — never simply miss a visit.',
      'Ask for the patient\'s consent before each examination, procedure, photograph or treatment, and respect a refusal. Record it.',
      'Treat the patient, the family and their home with dignity and respect; keep to the agreed visit time and length.',
    ],
  },
  {
    title: 'Scope of practice',
    points: [
      'Work only within your professional registration, your competence and this plan. Hold a current licence from your regulator (MDCN, NMCN, MRTB, PCN, MLSCN or the relevant body) and tell the coordinator at once if it lapses or is restricted.',
      'Do not start, stop or change a treatment, medicine or dose that is not in the plan without the responsible doctor\'s instruction, recorded in writing (a message is acceptable).',
      'If something is beyond your competence or the plan, stop and escalate.',
    ],
  },
  {
    title: 'Medicines at home',
    points: [
      'Give or supervise only the medicines listed in the plan, at the stated dose, route and time, and record each one given, refused or missed.',
      'Check the patient\'s identity and allergies before giving any medicine. Never pre-pour doses for later, and never use another person\'s medicines.',
      'Report side effects, missing medicines, wrong labels or doses you are unsure of to the coordinator the same day.',
    ],
  },
  {
    title: 'Infection prevention and control',
    points: [
      'Clean your hands (soap and water, or alcohol hand rub) before touching the patient, before a clean or aseptic procedure, after body-fluid exposure, after touching the patient and after touching their surroundings (WHO "5 Moments").',
      'Use gloves, aprons and masks as the task requires; use aseptic technique for wounds, lines and catheters.',
      'Dispose of sharps in a sharps container and of clinical waste as agreed with the coordinator; never leave sharps in the home.',
      'Do not visit while you have a fever, diarrhoea, vomiting or another infection that could pass to the patient — tell the coordinator so cover can be arranged.',
    ],
  },
  {
    title: 'Sharps injury and blood exposure (PEP)',
    points: [
      'Use universal precautions with every patient: treat all blood and body fluids as potentially infectious. Never re-sheath needles; put sharps straight into the sharps container you bring or leave in the home.',
      'If you have a needlestick or sharps injury, or blood / body fluid splashes into your eyes, mouth or broken skin: let the wound bleed freely, wash with soap and running water (rinse eyes and mouth with clean water), and do not scrub or suck it.',
      'Report it to the coordinator IMMEDIATELY. Post-exposure prophylaxis (PEP) must start as soon as possible — ideally within 2 hours and no later than 72 hours — after assessment by a doctor. The practice will arrange the assessment and record the incident.',
    ],
  },
  {
    title: 'Documentation after every visit',
    points: [
      'Record every visit the same day: date, time in and out, what you observed (including vital signs where asked), the care given, medicines given, wound status and photographs if consented, the patient\'s response, any concern, and what happens next.',
      'Write in the home care record left in the house where one is kept, and send the visit summary to the coordinator.',
      'Records must be accurate, honest, legible and made at the time; never alter an earlier entry — add a dated correction.',
    ],
  },
  {
    title: 'Escalation and handover (SBAR)',
    points: [
      'If a red flag in the plan appears, act on it at once as the plan says: call the coordinator; if the patient is very unwell or the coordinator cannot be reached, call the emergency number and arrange transfer to the nearest facility.',
      'Escalate and hand over using SBAR: Situation (what is happening now), Background (diagnosis and plan), Assessment (your findings and vital signs), Recommendation (what you need and how urgently).',
      'Hand over to the next team member anything they must know before their visit.',
    ],
  },
  {
    title: 'Confidentiality and data protection',
    points: [
      'The patient\'s information is confidential and is sensitive personal data under the Nigeria Data Protection Act 2023. Use it only to care for this patient and share it only with the care team.',
      'Do not post or forward the patient\'s information or photographs on social media or to anyone outside the team; keep clinical photographs only in the practice app or as the coordinator directs, and delete copies from personal devices once sent.',
      'Do not forward this link or its PIN.',
    ],
  },
  {
    title: 'Your safety (lone working)',
    points: [
      'Share your visit times with the coordinator and check in and out. If you feel unsafe at any time, leave and call the coordinator.',
      'The practice has zero tolerance of violence, threats, harassment or abuse towards team members. Report every incident, however minor, the same day.',
      'Do not accept gifts or money from the patient or family beyond the agreed fees; all payments go through the practice.',
    ],
  },
  {
    title: 'Safeguarding',
    points: [
      'If you suspect the patient is being neglected, abused or exploited, or is not safe at home, tell the coordinator the same day. If there is immediate danger, call the emergency number.',
    ],
  },
];

/** What a team member confirms on accepting the assignment (ids are checked by the server). */
export const MEMBER_CONFIRMATIONS: { id: string; text: string }[] = [
  { id: 'registration', text: 'I hold a current registration / licence for the work I will do, and the details I gave are correct.' },
  { id: 'follow_plan', text: 'I will follow this plan and work within my scope of practice and competence.' },
  { id: 'documentation', text: 'I will document every visit the same day and report concerns and red flags at once.' },
  { id: 'confidentiality', text: 'I will keep the patient\'s information confidential and share it only with the care team.' },
  { id: 'infection', text: 'I will follow hand hygiene and infection-prevention practice at every visit.' },
];

export const MEMBER_CONFIRMATION_IDS = MEMBER_CONFIRMATIONS.map(c => c.id);

/** Suggested red flags for a new plan (editable). */
export const DEFAULT_ESCALATION = [
  { sign: 'Temperature 38.0 °C or more, rigors, or new confusion', action: 'Call the coordinator now for a same-day review.', urgency: 'call_coordinator' as const },
  { sign: 'Breathing difficulty, chest pain, collapse, fits, heavy bleeding, or the patient cannot be woken', action: 'Call 112 / take the patient to the nearest facility now, then tell the coordinator.', urgency: 'go_to_hospital' as const },
  { sign: 'Wound: spreading redness, new pus or bad smell, wound breaking down, or new severe pain', action: 'Photograph (with consent) and send to the coordinator; same-day review.', urgency: 'same_day_review' as const },
  { sign: 'Not eating or drinking for 24 hours, very little urine, or repeated vomiting / diarrhoea', action: 'Call the coordinator the same day.', urgency: 'same_day_review' as const },
  { sign: 'A fall, a new pressure sore, or a medicine error', action: 'Make safe, then call the coordinator now and record it.', urgency: 'call_coordinator' as const },
];

export const DEFAULT_INFECTION_PREVENTION = [
  'Hand hygiene before and after every patient contact (WHO 5 Moments)',
  'Aseptic technique for wounds, drains, lines and catheters',
  'Gloves / apron as the task requires; clean equipment between patients',
  'Sharps container in the home; clinical waste bagged and removed as agreed',
  'Staff with an infection do not visit; cover arranged by the coordinator',
];

export const DEFAULT_DOCUMENTATION = [
  'Date, time in and time out',
  'Observations (vital signs as the plan asks) and the patient\'s condition',
  'Care and treatment given; medicines given, refused or missed',
  'Wound status (and photographs if consented)',
  'Concerns, red flags and who was told',
  'Next visit and anything the next team member must know',
];

export const DEFAULT_MONITORING_RECORD = ['Temperature', 'Pulse', 'Blood pressure', 'Respiratory rate', 'SpO₂', 'Pain score'];
