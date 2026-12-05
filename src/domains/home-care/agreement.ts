/**
 * The Home Care Service Agreement and Consent: a versioned template with
 * {{placeholders}} filled from the practice settings and the enrolment.
 * Pure, no imports beyond types.
 *
 * DRAFT FOR THE OWNER'S REVIEW: this text was written for the practice and
 * has not been reviewed by a lawyer. It must be read and approved by the
 * owner (and ideally a Nigerian lawyer) before it is sent to any patient.
 * Change the wording here and bump AGREEMENT_VERSION: a signed agreement
 * keeps the exact text and version it was signed on (and its SHA-256), so a
 * new version never alters an old signature.
 */

/**
 * v1: as first written. v2 (Dec 2026): medicines, laboratory tests and the
 * other exclusions stated plainly, and a key term to tick for them. v3 (Dec
 * 2026, after a review of Nigerian law; still a draft for the owner's lawyer):
 * electronic signature and signing certificate, visit location / photographs
 * / weekly updates, records kept abroad and assisted analysis (a new key
 * term), retention, 16- and 17-year-olds co-signing, adults who cannot decide
 * (the next-of-kin order), HIV non-disclosure, emergencies, and complaints /
 * mediation / regulators. Liability and refunds are unchanged.
 */
export const AGREEMENT_VERSION_V1 = 'HC-AGR-2026.12-v1';
export const AGREEMENT_VERSION_V2 = 'HC-AGR-2026.12-v2';
export const AGREEMENT_VERSION_V3 = 'HC-AGR-2026.12-v3';
export const AGREEMENT_VERSION = AGREEMENT_VERSION_V3;
export const AGREEMENT_TITLE = 'Home Care Service Agreement and Consent';

export const AGREEMENT_REVIEW_NOTICE = 'This agreement is a draft prepared for the practice. It must be reviewed and approved by the practice owner (and ideally a lawyer) before it is used with patients.';

export interface AgreementVars {
  practiceName: string;
  practiceAddress: string;
  practicePhone: string;
  practiceEmail: string;
  patientName: string;
  coordinatorName: string;
  coordinatorPhone: string;
  emergencyNumber: string;
  visitCancellationHours: number | string;
  terminationNoticeDays: number | string;
  refundDays: number | string;
  complaintsContact: string;
  disputeVenue: string;
  startDate: string;
  weeks: number | string;
  packageTotal: string;
  requiredUpfront: string;
  upfrontLabel: string;
  nearestFacility: string;
  safeguardingLead: string;
  safeguardingPhone: string;
}

/** Which patients a section or clause applies to (all when left out). */
export type AgreementAgeGroup = 'child' | 'adult' | 'older' | 'unknown';

/**
 * Conditions that add a section or a key term: sickle cell (conditions.ts);
 * youngPerson = the Patient is 16 or 17 and co-signs (v3 on; older versions
 * have nothing that depends on it).
 */
export interface AgreementOptions { sickleCell?: boolean; youngPerson?: boolean }

interface TemplateSection {
  id: string;
  title: string;
  paragraphs: string[];
  only?: AgreementAgeGroup[];
  needs?: keyof AgreementOptions;
}

const SECTIONS_V1: TemplateSection[] = [
  {
    id: 'parties',
    title: 'Parties and definitions',
    paragraphs: [
      'This Agreement is made between {{practiceName}} of {{practiceAddress}} (“the Practice”) and {{patientName}} (“the Patient”), and, where the Agreement is signed on the Patient\'s behalf, the parent, legal guardian, relative or representative who signs it (“the Representative”). The Patient and the Representative are together called “the Client”.',
      '“Home care” means the health and personal care services described in the Care Plan attached to and forming part of this Agreement, delivered at the Patient\'s home. “The Care Team” means the professionals and care workers named in the Care Plan, engaged or coordinated by the Practice. “The Coordinator” means {{coordinatorName}} or any person the Practice names in writing to coordinate the Patient\'s home care.',
    ],
  },
  {
    id: 'scope',
    title: 'Purpose and scope of the services',
    paragraphs: [
      'The Practice will arrange and coordinate home care for the Patient in accordance with the Care Plan, starting on {{startDate}} for {{weeks}} week(s) unless ended earlier or extended under this Agreement. The Care Plan sets out the Patient\'s problems, the goals of care, the services each member of the Care Team will provide, the visit schedule, the monitoring to be done and the warning signs that require escalation.',
      'Services will be delivered with reasonable skill and care, in line with accepted professional standards and the Practice\'s policies, by persons who are appropriately qualified for the tasks they perform.',
    ],
  },
  {
    id: 'exclusions',
    title: 'Services not included',
    paragraphs: [
      'Unless the Care Plan expressly includes them, the services do not include: round-the-clock or live-in care; emergency response; ambulance transport; hospital admission, surgery, laboratory tests, imaging or specialist consultations; medicines, dressings, equipment and consumables beyond the estimate in the fee summary; household tasks unrelated to the Patient\'s care; or care for any person other than the Patient.',
      'Any service outside the Care Plan will be agreed and priced in writing before it is provided.',
    ],
  },
  {
    id: 'emergency',
    title: 'Home care is not an emergency service',
    paragraphs: [
      'The Care Team is present only during scheduled visits. Home care is not an emergency service and cannot replace a hospital. In an emergency — including difficulty breathing, chest pain, collapse, seizures, heavy bleeding, sudden weakness or confusion, or any situation the Client believes is life-threatening — the Client must call {{emergencyNumber}} and/or take the Patient to the nearest hospital ({{nearestFacility}}) immediately, and then inform the Coordinator on {{coordinatorPhone}}.',
      'The warning signs listed in the Care Plan, and the action to take for each, form part of this Agreement. The Client agrees to act on them without waiting for the next scheduled visit.',
    ],
  },
  {
    id: 'team',
    title: 'The Care Team, qualifications and supervision',
    paragraphs: [
      'Each professional member of the Care Team holds, and will maintain, a current registration or licence with the relevant Nigerian regulatory body (such as the Medical and Dental Council of Nigeria, the Nursing and Midwifery Council of Nigeria, or the Medical Rehabilitation Therapists Board) and will work within the scope of that registration and the Care Plan. Care assistants work under the direction of a registered professional.',
      'The Practice may change a member of the Care Team where necessary (for example for leave, illness or continuity of care) and will tell the Client of the change. The Practice will try to keep the same team members wherever possible.',
    ],
  },
  {
    id: 'visits',
    title: 'Visit schedule, changes, late and missed visits',
    paragraphs: [
      'Visits will take place as set out in the Care Plan. Visit times are approximate and may vary because of traffic, security or clinical priorities. If a team member will be significantly late or cannot attend, the Practice will inform the Client as early as possible and arrange a replacement visit where clinically needed.',
      'The Client may cancel or move a visit by giving at least {{visitCancellationHours}} hours\' notice to the Coordinator. A visit cancelled with less notice, or a visit at which the team member is refused entry or the Patient is not available, may be charged in full. A visit missed by the Practice will not be charged and will be replaced or credited.',
    ],
  },
  {
    id: 'fees',
    title: 'Fees, up-front payment and what the fee covers',
    paragraphs: [
      'The fees are set out in the fee summary attached to this Agreement. The total for the package is {{packageTotal}}. Fees are payable in advance. {{upfrontLabel}}: {{requiredUpfront}} must be paid, and the payment recorded by the Practice, before care starts. Care will not start until the Agreement is signed and that payment is received.',
      'The fee covers the visits by the Care Team listed in the Care Plan, care coordination, and the consumables estimate shown. Payment is made to the Practice only, by the methods shown in the payment instructions; the Client should not pay any team member directly, and should obtain a receipt for every payment.',
    ],
  },
  {
    id: 'extra_charges',
    title: 'Additional charges',
    paragraphs: [
      'Additional charges may arise for: medicines, consumables or equipment used beyond the estimate; extra or longer visits requested by the Client or needed because of a change in the Patient\'s condition; and services outside the Care Plan. Except in an urgent situation where delay would harm the Patient, the Practice will tell the Client of any additional charge and obtain the Client\'s agreement before incurring it.',
    ],
  },
  {
    id: 'refunds',
    title: 'Cancellation, suspension and refunds',
    paragraphs: [
      'If care ends early for any reason, the Practice will refund the fees paid for visits not yet delivered, less the cost of consumables already supplied and visits charged under clause {{ref:visits}}, within {{refundDays}} days of the end of care. Coordination fees for the period already begun are not refundable.',
      'The Practice may suspend visits if a payment due in advance is not received, if the home is unsafe for the Care Team, or if the conditions in clause {{ref:staff_safety}} arise. The Practice will explain the reason and, where the Patient\'s safety may be affected, advise the Client on alternative care.',
    ],
  },
  {
    id: 'responsibilities',
    title: 'Responsibilities of the Patient and family',
    paragraphs: [
      'The Client agrees to: provide a safe environment for care (safe access, adequate light, clean water, and pets secured); ensure a responsible adult is present during visits where the Care Plan requires it; give the Care Team access to the Patient at the agreed times; provide the medicines, supplies and equipment the Care Plan says the family will provide; give complete and honest information about the Patient\'s health, medicines and any other care being received; follow the Care Plan and the advice given; and tell the Coordinator promptly of any change in the Patient\'s condition, any hospital attendance, or any concern about the care.',
    ],
  },
  {
    id: 'consent_care',
    title: 'Consent to care and procedures within the plan',
    paragraphs: [
      'By signing, the Patient (or the Representative, where the Patient cannot consent) consents to the assessments, nursing and medical care, wound care, physiotherapy, dietary advice, administration of medicines, taking of samples for laboratory tests and other care described in the Care Plan, delivered by the Care Team.',
      'Before each examination or procedure the team member will explain what they intend to do and seek the Patient\'s agreement. Any procedure not described in the Care Plan, or carrying significant risk, will be explained and consented to separately. Consent may be refused for any particular part of the care at any time.',
    ],
  },
  {
    id: 'children',
    title: 'Children: parental consent, the child\'s agreement and supervision',
    only: ['child'],
    paragraphs: [
      'The Patient is a child (under 18 years). This Agreement and the consent in it must be signed by a parent or legal guardian who has parental responsibility for the child, and not by the child. The signer confirms that they hold parental responsibility and are entitled to consent to the child\'s care, and will tell the Practice at once of any court order or change affecting who may consent for the child.',
      'Where the child is old enough to understand (usually from about 7 years), the Care Team will explain the care in words the child understands and seek the child\'s agreement (assent) as well as the parent\'s or guardian\'s consent, and will take the child\'s views into account. If a child strongly objects to a non-urgent part of the care, the team will pause and discuss it with the parent or guardian.',
      'A parent, guardian or named responsible adult must be present for the whole of every visit. A team member will not start, and may end, a visit if no responsible adult is present, and such a visit may be charged as a late cancellation under clause {{ref:visits}}. The Care Team does not take over the parent\'s or guardian\'s responsibility for the child\'s supervision between or during visits.',
      'Medicine doses for children depend on weight. The Client agrees to allow the child to be weighed as the Care Plan requires and to give medicines only as prescribed for the child\'s current weight.',
    ],
  },
  {
    id: 'older',
    title: 'Older people: capacity, representatives and wishes',
    only: ['older'],
    paragraphs: [
      'The Patient is presumed able to make their own decisions, and will be involved in every decision about their care as far as they are able. Where the Patient is unable to understand, retain or weigh the information needed to decide, or to communicate a decision, this Agreement may be signed on their behalf by a person legally authorised to act for them or, where there is none, by their next of kin, who must act in the Patient\'s best interests and take account of the Patient\'s known wishes. The signer records who they are, their relationship, and why the Patient is not signing. If the Patient regains the ability to decide, their own decision will be sought.',
      'The Care Team will help the Patient and family record any wishes about future care, including where the Patient would prefer to be cared for and whether they wish to be transferred to hospital if they become seriously unwell. These wishes will be respected as far as the law and the Patient\'s safety allow.',
      'Because older people are at greater risk of falls, pressure injuries, sudden confusion (delirium), dehydration and medicine side effects, the Care Plan includes checks for these. The Client agrees to support the home falls-prevention measures in the Care Plan and to keep an up-to-date list of all medicines the Patient takes, including any bought without prescription or traditional remedies.',
    ],
  },
  {
    id: 'withdraw',
    title: 'The right to refuse or withdraw',
    paragraphs: [
      'The Patient may refuse any treatment and may withdraw from home care at any time. Where possible the Client should give {{terminationNoticeDays}} days\' notice to the Coordinator. The Practice will explain any risks of refusing or stopping care and, where appropriate, advise on other care. Refunds on withdrawal follow clause {{ref:refunds}}.',
    ],
  },
  {
    id: 'data',
    title: 'Health information, photographs and data protection',
    paragraphs: [
      'The Practice is the data controller for the Patient\'s personal data processed for home care. Health information is sensitive personal data under the Nigeria Data Protection Act 2023. The Client consents to the Practice and the Care Team collecting, recording and using the Patient\'s personal and health information — including clinical photographs of wounds and affected areas — for the specific purposes of providing, coordinating, documenting, reviewing and billing the Patient\'s care, and to that information being shared within the Care Team and with the Patient\'s other treating clinicians where needed for the Patient\'s care.',
      'Information is held securely in the Practice\'s electronic records and is not sold or used for marketing. Photographs are taken only with the Patient\'s agreement at the time and are not published or used for teaching in a way that identifies the Patient without separate written consent. The Patient has the rights given by the Act, including to be informed, to access and correct their information, and to withdraw this consent for the future (which may mean the Practice can no longer provide home care). Requests and concerns may be made to the Practice at {{practiceEmail}} or {{practicePhone}}, and complaints may be made to the Nigeria Data Protection Commission.',
    ],
  },
  {
    id: 'sensitive',
    title: 'Sensitive health conditions',
    paragraphs: [
      'Some health conditions (for example HIV, mental health conditions, or a genetic condition such as sickle cell disease) are especially sensitive. Information about them is sensitive personal data under the Nigeria Data Protection Act 2023. The Client gives explicit consent for such information to be shared only with the named members of the Care Team who need it to care for the Patient safely, and with no one else — including other family members and other team members — without the Patient\'s further consent, except where the law requires it.',
      'A sensitive condition is never a reason for the Practice or any team member to refuse, delay or limit care. Every team member uses the same infection-prevention precautions for every patient.',
    ],
  },
  {
    id: 'sickle_cell',
    title: 'Sickle cell disease',
    needs: 'sickleCell',
    paragraphs: [
      'The Patient has sickle cell disease. The Care Plan includes a home pain plan with the medicines, doses and maximum doses agreed by the doctor, fluid and warmth measures, and the medicines that prevent complications. The Client agrees to follow it and not to exceed the doses in it.',
      'Sickle cell disease can become life-threatening quickly. The Client agrees to take the Patient to hospital immediately, without waiting for a visit, for any of the warning signs listed in the Care Plan, including fever, chest pain or breathing difficulty, pain not controlled by the home plan, signs of stroke, or a prolonged painful erection. The Care Plan names the nearest facility able to give a blood transfusion.',
    ],
  },
  {
    id: 'confidentiality',
    title: 'Confidentiality',
    paragraphs: [
      'The Practice and every member of the Care Team will keep the Patient\'s information confidential and will disclose it only as permitted in clause {{ref:data}}, with the Patient\'s consent, or where the law requires or permits disclosure (for example to protect the Patient or another person from serious harm).',
    ],
  },
  {
    id: 'safeguarding',
    title: 'Safeguarding children and vulnerable adults',
    paragraphs: [
      'The Practice and every member of the Care Team have a duty to protect children and vulnerable adults from abuse, neglect and exploitation (including physical, emotional, sexual and financial abuse). The Practice\'s safeguarding lead is {{safeguardingLead}}, who may be reached on {{safeguardingPhone}}.',
      'A team member who has a concern that the Patient, or a child or vulnerable adult in the home, is being harmed or neglected will report it to the safeguarding lead the same day. Where a person is in immediate danger the team member will call {{emergencyNumber}}. The Client acknowledges that the Practice may share information with the appropriate authorities where it reasonably believes this is necessary to protect a person from serious harm or is required by law (including the Child\'s Rights Act 2003 and the applicable State law), and that this may be done without the Client\'s consent where seeking consent would increase the risk of harm.',
    ],
  },
  {
    id: 'staff_safety',
    title: 'Safety of the Care Team; zero tolerance of abuse',
    paragraphs: [
      'Members of the Care Team often work alone in the Patient\'s home. The Practice does not tolerate violence, threats, verbal abuse, harassment (including sexual harassment) or discrimination towards any team member by the Patient, family or any other person in the home. A team member may leave a visit at once if they feel unsafe.',
      'Such conduct, or a home that is persistently unsafe, entitles the Practice to suspend or end the services immediately, without prejudice to any other remedy. Team members may not accept money or gifts other than the fees paid to the Practice.',
    ],
  },
  {
    id: 'complaints',
    title: 'Concerns, complaints and escalation',
    paragraphs: [
      'Concerns about the care should first be raised with the Coordinator. If not resolved, a complaint may be made to {{complaintsContact}} at {{practicePhone}} or {{practiceEmail}}. The Practice will acknowledge a complaint within 3 working days and give a response within 14 days. Raising a concern will not affect the Patient\'s care. The Client may also contact the relevant professional regulator.',
    ],
  },
  {
    id: 'termination',
    title: 'Review, discharge and termination',
    paragraphs: [
      'The Care Plan will be reviewed on the review date in the plan and whenever the Patient\'s needs change. Home care ends when the goals in the Care Plan are met or the discharge criteria are reached, at the end of the agreed period, or earlier under this clause.',
      'Either party may end this Agreement by giving {{terminationNoticeDays}} days\' notice. The Practice may end it immediately if the conditions in clause {{ref:staff_safety}} arise, if fees due in advance remain unpaid after reminder, or if the Patient\'s needs can no longer be met safely at home, in which case the Practice will advise on appropriate alternative care. On ending, the Practice will provide a discharge summary and refund any balance under clause {{ref:refunds}}.',
    ],
  },
  {
    id: 'liability',
    title: 'Limitation of responsibility',
    paragraphs: [
      'The Practice is responsible for the services it provides under this Agreement and for the acts of the Care Team it engages while delivering them. Nothing in this Agreement limits or excludes any liability for death or personal injury caused by negligence, or any other liability that cannot lawfully be limited or excluded.',
      'Subject to that, the Practice is not responsible for: harm arising from the Client not following the Care Plan or the advice given, or from information withheld or given incorrectly; medicines, equipment or supplies provided by the Client or third parties; events between visits that the Practice could not reasonably have foreseen or prevented; or delays caused by circumstances beyond its reasonable control (such as strikes, insecurity, flooding or disruption of transport or communications).',
    ],
  },
  {
    id: 'law',
    title: 'Governing law and dispute resolution',
    paragraphs: [
      'This Agreement is governed by the laws of the Federal Republic of Nigeria. The parties will try in good faith to resolve any dispute through discussion, then by mediation. A dispute not resolved within 30 days may be referred to the courts of competent jurisdiction in {{disputeVenue}}.',
    ],
  },
  {
    id: 'entire',
    title: 'The whole agreement, changes and signature',
    paragraphs: [
      'This Agreement, the Care Plan and the fee summary together form the whole agreement between the parties. A change to the Care Plan that alters the services or the fees will be shared with the Client and agreed before it takes effect; a significant change will be signed again.',
      'The Client confirms that they have read this Agreement (or had it read and explained to them), had the opportunity to ask questions, and sign it voluntarily. An electronic signature on this document has the same effect as a handwritten signature. The signer\'s name, the date and time, the version of this text and a fingerprint (SHA-256) of the Care Plan and Agreement shown are recorded with the signature.',
    ],
  },
];

interface TemplateClause { id: string; text: string; only?: AgreementAgeGroup[]; needs?: keyof AgreementOptions }

/** The key clauses the signer ticks one by one. Ids are checked by the server. */
const CLAUSES_V1: TemplateClause[] = [
  { id: 'read_understood', text: 'I have read the Care Plan, the fee summary and this Agreement (or had them read and explained to me) and I understand them.' },
  { id: 'not_emergency', text: 'I understand home care is not an emergency service, and in an emergency I will call {{emergencyNumber}} or go to the nearest hospital.' },
  { id: 'fees_upfront', text: 'I agree to the fees and that {{requiredUpfront}} is paid before care starts, with later periods paid in advance.' },
  { id: 'refunds', text: 'I understand the cancellation and refund terms, including late-cancelled visits.' },
  { id: 'responsibilities', text: 'I accept the responsibilities of the Patient and family, including a safe home and a responsible adult present when required.' },
  { id: 'consent_care', text: 'I consent to the care and procedures in the Care Plan, and I know I can refuse any part of it or withdraw at any time.' },
  { id: 'data', text: 'I consent to the Patient\'s health information and clinical photographs being processed and shared within the Care Team as described, under the Nigeria Data Protection Act 2023.' },
  { id: 'staff_safety', text: 'I understand the zero-tolerance policy on abuse of team members.' },
  { id: 'sensitive_sharing', text: 'I consent to sensitive health information being shared only with the named clinicians in the Care Team who need it.' },
  { id: 'safeguarding', text: 'I understand the Practice\'s duty to act on any concern that a child or vulnerable adult is being harmed or neglected.' },
  { id: 'parental_responsibility', only: ['child'], text: 'I am the child\'s parent or legal guardian, I hold parental responsibility, and I consent on the child\'s behalf.' },
  { id: 'responsible_adult', only: ['child'], text: 'A parent, guardian or named responsible adult will be present for the whole of every visit.' },
  { id: 'older_wishes', only: ['older'], text: 'I understand how the Patient\'s capacity, representatives and wishes about future care are handled, and I will support the falls-prevention and medicine-safety measures in the plan.' },
];

// ── Version 2: what the fees do NOT cover, said plainly ─────────────────────
// Only these three sections change, and one key term is added; v1 stays
// exactly as it was so agreements signed on it keep verifying (their text and
// SHA-256 are rebuilt from AGREEMENT_TEMPLATES[v1]).

const V2_SECTION_TEXT: Record<string, string[]> = {
  exclusions: [
    'The home care fees cover only the visits and services listed in the Care Plan and the fee summary. They do NOT include, and the Practice bills separately, only if and when they are needed: medicines; laboratory tests and other investigations; imaging (such as X-rays and scans); dressings, consumables and equipment beyond those listed in the Care Plan and the fee summary; specialist consultations; ambulance transport or transfer; and hospital admission or surgery.',
    'Unless the Care Plan expressly includes them, the services also do not include round-the-clock or live-in care, emergency response, household tasks unrelated to the Patient\'s care, or care for any person other than the Patient. Any service outside the Care Plan will be agreed and priced in writing before it is provided.',
  ],
  fees: [
    'The fees are set out in the fee summary attached to this Agreement. The total for the package is {{packageTotal}}. Fees are payable in advance. {{upfrontLabel}}: {{requiredUpfront}} must be paid, and the payment recorded by the Practice, before care starts. Care will not start until the Agreement is signed and that payment is received.',
    'The fee covers the visits by the Care Team listed in the Care Plan, care coordination, and the consumables estimate shown. It does not cover medicines, laboratory tests or the other items listed in clause {{ref:exclusions}}, which are charged separately under clause {{ref:extra_charges}}. Payment is made to the Practice only, by the methods shown in the payment instructions; the Client should not pay any team member directly, and should obtain a receipt for every payment.',
  ],
  extra_charges: [
    'Medicines, laboratory tests and other investigations, imaging, consumables beyond those listed in the Care Plan, specialist consultations, ambulance transport or transfer, and hospital admission are not included in the home care fees. They are charged separately, only if and when they are needed, at the price of the supplier or facility (or the Practice\'s price list where the Practice provides them).',
    'Additional charges may also arise for extra or longer visits requested by the Client or needed because of a change in the Patient\'s condition, and for services outside the Care Plan. Where practicable, the Practice will tell the Client of any such charge, and obtain the Client\'s agreement, before incurring it. In an emergency, the care the Patient needs is given first and billed afterwards.',
  ],
};

const SECTIONS_V2: TemplateSection[] = SECTIONS_V1.map(s => (V2_SECTION_TEXT[s.id] ? { ...s, paragraphs: V2_SECTION_TEXT[s.id] } : s));

const MEDS_LAB_CLAUSE: TemplateClause = {
  id: 'meds_lab_excluded',
  text: 'I understand that medicines, laboratory tests and other investigations are not included in the home care fees and are charged separately, only if and when they are needed.',
};

const CLAUSES_V2: TemplateClause[] = CLAUSES_V1.flatMap(c => (c.id === 'fees_upfront' ? [c, MEDS_LAB_CLAUSE] : [c]));

// ── Version 3: the owner's decisions after a review of Nigerian law ─────────
// Built from v2: the sections named below are rewritten, five are added, and
// the rest (liability, refunds, fees, …) are word for word as in v2. v1 and
// v2 stay in AGREEMENT_TEMPLATES untouched.

const ADULTS: AgreementAgeGroup[] = ['adult', 'older', 'unknown'];

const V3_SECTION_TEXT: Record<string, string[]> = {
  emergency: [
    'The Care Team is present only during scheduled visits. Home care is not an emergency service and cannot replace a hospital. In an emergency — including difficulty breathing, chest pain, collapse, seizures, heavy bleeding, sudden weakness or confusion, or any situation the Client believes is life-threatening — the Client must call {{emergencyNumber}} and/or take the Patient to the nearest hospital ({{nearestFacility}}) immediately, and then inform the Coordinator on {{coordinatorPhone}}.',
    'If an emergency happens while a member of the Care Team is with the Patient, the team member will give immediate life-saving care and arrange the Patient\'s transfer to hospital without waiting for written consent or for payment, and the Practice will inform the Client and the family as soon as possible. The cost of that care and of any transfer is billed afterwards under clause {{ref:extra_charges}}. A Patient who is able to decide may still refuse care, as clause {{ref:withdraw}} says.',
    'The warning signs listed in the Care Plan, and the action to take for each, form part of this Agreement. The Client agrees to act on them without waiting for the next scheduled visit.',
  ],
  children: [
    'The Patient is a child (under 18 years). The consent in this Agreement is given by a parent or legal guardian who has parental responsibility for the child, and the Agreement must be signed by that parent or guardian. The signer confirms that they hold parental responsibility and are entitled to consent to the child\'s care, and will tell the Practice at once of any court order or change affecting who may consent for the child.',
    'Where the child is old enough to understand (usually from about 7 years), the Care Team will explain the care in words the child understands and seek the child\'s agreement (assent) as well as the parent\'s or guardian\'s consent, and will take the child\'s views into account. If a child strongly objects to a non-urgent part of the care, the team will pause and discuss it with the parent or guardian.',
    'A parent, guardian or named responsible adult must be present for the whole of every visit. A team member will not start, and may end, a visit if no responsible adult is present, and such a visit may be charged as a late cancellation under clause {{ref:visits}}. The Care Team does not take over the parent\'s or guardian\'s responsibility for the child\'s supervision between or during visits.',
    'Medicine doses for children depend on weight. The Client agrees to allow the child to be weighed as the Care Plan requires and to give medicines only as prescribed for the child\'s current weight.',
  ],
  older: [
    'The Patient\'s ability to make their own decisions, and who may sign for the Patient if they cannot, are dealt with in clause {{ref:capacity}}.',
    'The Care Team will help the Patient and family record any wishes about future care, including where the Patient would prefer to be cared for and whether they wish to be transferred to hospital if they become seriously unwell. These wishes will be respected as far as the law and the Patient\'s safety allow.',
    'Because older people are at greater risk of falls, pressure injuries, sudden confusion (delirium), dehydration and medicine side effects, the Care Plan includes checks for these. The Client agrees to support the home falls-prevention measures in the Care Plan and to keep an up-to-date list of all medicines the Patient takes, including any bought without prescription or traditional remedies.',
  ],
  withdraw: [
    'The Patient may refuse or stop any treatment immediately, at any time, without giving notice. To end home care altogether, the Client should where possible give {{terminationNoticeDays}} days\' notice to the Coordinator. The Practice will explain any risks of refusing or stopping care and, where appropriate, advise on other care. Refunds on withdrawal follow clause {{ref:refunds}}.',
  ],
  data: [
    'The Practice is the data controller for the Patient\'s personal data processed for home care. Health information is sensitive personal data under the Nigeria Data Protection Act 2023. The Client consents to the Practice and the Care Team collecting, recording and using the Patient\'s personal and health information for the specific purposes of providing, coordinating, documenting, reviewing and billing the Patient\'s care, and to that information being shared within the Care Team and with the Patient\'s other treating clinicians where needed for the Patient\'s care.',
    'Visit records: when a member of the Care Team taps "Arrive" or "Leave" on their visit link, the location of the team member\'s phone and the time are recorded, and compared with the location of the Patient\'s home in the Care Plan, to confirm that the visit took place. The Patient is never tracked.',
    'Photographs: members of the Care Team may take clinical photographs during visits (for example of a wound, a dressing or the Patient\'s meals) for the Patient\'s care and records only, and only with the Patient\'s agreement at the time. Photographs are not published or used for teaching in a way that identifies the Patient without separate written consent.',
    'Weekly updates: a progress update is sent each week to the Patient or to a reader the Patient names, and can also be read on the Patient\'s plan link. Information about HIV is included in an update only where the Patient has given written consent naming the reader, and is never shown on the plan link.',
    'Information is not sold or used for marketing. The Patient has the rights given by the Act, including to be informed, to access and correct their information, to object, and to withdraw this consent for the future (which may mean the Practice can no longer provide home care). Requests and concerns may be made to the Practice at {{practiceEmail}} or {{practicePhone}}, and complaints may be made to the Nigeria Data Protection Commission.',
  ],
  sensitive: [
    'Some health conditions (for example HIV, mental health conditions, or a genetic condition such as sickle cell disease) are especially sensitive. Information about them is sensitive personal data under the Nigeria Data Protection Act 2023. The Client gives explicit consent for such information to be shared only with the named members of the Care Team who need it to care for the Patient safely, and with no one else — including other family members and other team members — without the Patient\'s further consent, except where the law requires it.',
    'In particular, as the HIV and AIDS (Anti-Discrimination) Act 2014 requires, the Patient\'s HIV status is never disclosed to relatives, in reports, or to anyone outside the clinicians treating the Patient, without the Patient\'s written consent naming the person to whom it may be disclosed.',
    'A sensitive condition is never a reason for the Practice or any team member to refuse, delay or limit care. Every team member uses the same infection-prevention precautions for every patient.',
  ],
  complaints: [
    'Concerns about the care should first be raised with the Coordinator. If they are not resolved, a complaint may be made through the Practice\'s complaints process to {{complaintsContact}} at {{practicePhone}} or {{practiceEmail}}. The Practice will acknowledge a complaint within 3 working days and give a written reply within 14 days. Raising a concern will not affect the Patient\'s care.',
    'The Patient (or the Client) may also complain at any time, whether or not the Practice\'s process has been used: to the Medical and Dental Council of Nigeria (or the professional regulator of the team member concerned) about professional conduct; to the Nigeria Data Protection Commission about personal data; and to the Federal Competition and Consumer Protection Commission as a consumer.',
  ],
  law: [
    'This Agreement is governed by the laws of the Federal Republic of Nigeria.',
    'A dispute about this Agreement or the care will be dealt with in stages. First, it is raised through the Practice\'s complaints process in clause {{ref:complaints}}, and the Practice will reply in writing within 14 days. If it is not resolved, either party may refer it to mediation at the Enugu State Multi-Door Courthouse, or to another mediator both parties agree. If it is not resolved within 30 days after the mediation starts, either party may refer it to the courts of competent jurisdiction in {{disputeVenue}}.',
    'Nothing in this clause prevents the Patient from complaining to a regulator at any time, as clause {{ref:complaints}} says.',
  ],
  entire: [
    'This Agreement, the Care Plan and the fee summary together form the whole agreement between the parties. A change to the Care Plan that alters the services or the fees will be shared with the Client and agreed before it takes effect; a significant change will be signed again.',
    'The Client confirms that they have read this Agreement (or had it read and explained to them), had the opportunity to ask questions, and sign it voluntarily. The Agreement is signed electronically, on a link protected by a PIN sent separately: the signer ticks each key term and signs on the screen. The parties agree that this electronic signature has the same effect as a handwritten signature, as Nigerian law on electronic signatures allows.',
    'The signer\'s name, their relationship to the Patient, the date and time, the version of this text and a fingerprint (SHA-256) of the Care Plan and Agreement shown are recorded with the signature, together with the technical details the Practice\'s server records (such as the internet address and the device used). After signing, the signer can download a copy of the signed Agreement with a signing certificate setting out these details, and the Practice will provide a copy on request.',
  ],
};

/** Sections new in v3, and the section each follows. */
const V3_NEW_SECTIONS: { after: string; section: TemplateSection }[] = [
  {
    after: 'children',
    section: {
      id: 'young_person',
      title: 'Young people aged 16 and 17',
      only: ['child'],
      needs: 'youngPerson',
      paragraphs: [
        'The Patient is 16 or 17 years old. The parent or legal guardian gives the legal consent to the care in this Agreement. The Patient also signs this Agreement, to show that the care has been explained to them and that they agree to it. If the Patient is unable to sign, the parent or guardian records the reason, and the Care Team will still explain the care to the Patient and take their views into account.',
        'The Care Team will speak with the Patient directly about their care, respect their privacy as far as their safety allows, and involve them in decisions about their care. If the Patient and the parent or guardian disagree about a non-urgent part of the care, the team will pause and discuss it with them both.',
      ],
    },
  },
  {
    after: 'young_person',
    section: {
      id: 'capacity',
      title: 'Adults who cannot make their own decisions',
      only: ADULTS,
      paragraphs: [
        'Every adult Patient is presumed able to make their own decisions, and will be involved in every decision about their care as far as they are able. A Patient who is able to decide but cannot sign may ask another person to sign at their direction, and the signer records this. Where the Patient is unable to understand, retain or weigh the information needed to decide, or to communicate a decision, a doctor of the Practice records in the Patient\'s records why the Patient cannot decide, who assessed this and when.',
        'The person who signs for a Patient who cannot decide must be a person legally authorised to act for the Patient (for example under a court order or a valid power of attorney). Where there is none, the signer must be the Patient\'s next of kin in this order: first the Patient\'s spouse; then an adult child; then a parent; then an adult brother or sister. The signer states their relationship to the Patient and why the Patient is not signing, and confirms that no person higher in this order is available and willing to sign.',
        'The signer must act in the Patient\'s best interests and take account of the Patient\'s known wishes and values. If the Patient regains the ability to decide, their own decision will be sought and followed.',
      ],
    },
  },
  {
    after: 'data',
    section: {
      id: 'storage',
      title: 'Where records are kept, and assisted analysis',
      paragraphs: [
        'The Practice keeps its records on secure cloud servers, which may be located outside Nigeria. The Practice chooses providers that apply appropriate security measures, and limits access to the records to its authorised staff.',
        'The Practice may use an optional assisted-analysis service (a computer service that helps clinicians summarise or review notes). Only de-identified text is sent to it: never the Patient\'s name, phone number or address. What it produces is checked by a clinician and does not replace clinical judgement.',
        'By ticking the key term on records kept abroad, the Client gives explicit consent, under the Nigeria Data Protection Act 2023, to the Patient\'s records being kept on servers that may be outside Nigeria and to de-identified text being sent to the assisted-analysis service. This consent may be withdrawn for the future by telling the Practice, which will then explain what this means for the Patient\'s care.',
      ],
    },
  },
  {
    after: 'storage',
    section: {
      id: 'retention',
      title: 'How long records are kept',
      paragraphs: [
        'The Practice keeps the Patient\'s home-care records, including photographs, visit records and signed documents, for 10 years after home care ends or, where the Patient is a child, until the Patient\'s 25th birthday if that is later. After that the records are securely deleted, or anonymised so that the Patient can no longer be identified.',
      ],
    },
  },
];

const SECTIONS_V3: TemplateSection[] = (() => {
  const out = SECTIONS_V2.map(s => (V3_SECTION_TEXT[s.id] ? { ...s, paragraphs: V3_SECTION_TEXT[s.id] } : s));
  for (const n of V3_NEW_SECTIONS) out.splice(out.findIndex(s => s.id === n.after) + 1, 0, n.section);
  return out;
})();

const V3_CLAUSE_TEXT: Record<string, string> = {
  not_emergency: 'I understand home care is not an emergency service: in an emergency I will call {{emergencyNumber}} or go to the nearest hospital, and if an emergency happens during a visit the team will give life-saving care and arrange transfer to hospital first, and bill for it afterwards.',
  data: 'I consent to the Patient\'s health information, the clinical photographs taken during visits and the weekly progress updates being processed and shared as described in clause {{ref:data}}, under the Nigeria Data Protection Act 2023.',
  sensitive_sharing: 'I consent to sensitive health information being shared only with the named clinicians in the Care Team who need it, and I understand that the Patient\'s HIV status is never disclosed to anyone else without the Patient\'s written consent naming the person.',
};

const V3_NEW_CLAUSES: { after: string; clause: TemplateClause }[] = [
  { after: 'read_understood', clause: { id: 'e_signature', text: 'I agree to sign this Agreement electronically, and I understand that my electronic signature has the same effect as a handwritten signature.' } },
  { after: 'data', clause: { id: 'storage_abroad', text: 'I give explicit consent for the Patient\'s records to be kept on secure cloud servers that may be outside Nigeria, and for de-identified text (never the Patient\'s name, phone number or address) to be sent to the optional assisted-analysis service, as described in clause {{ref:storage}}.' } },
  { after: 'responsible_adult', clause: { id: 'young_person', only: ['child'], needs: 'youngPerson', text: 'The Patient is 16 or 17: I give the legal consent as parent or guardian, and the Patient signs as well to show their own agreement (or I record why they are unable to).' } },
];

const CLAUSES_V3: TemplateClause[] = (() => {
  const out = CLAUSES_V2.map(c => (V3_CLAUSE_TEXT[c.id] ? { ...c, text: V3_CLAUSE_TEXT[c.id] } : c));
  for (const n of V3_NEW_CLAUSES) out.splice(out.findIndex(c => c.id === n.after) + 1, 0, n.clause);
  return out;
})();

/** Every version ever sent, so an agreement signed on an older one is rebuilt exactly as signed. */
export const AGREEMENT_TEMPLATES: Record<string, { sections: TemplateSection[]; clauses: TemplateClause[] }> = {
  [AGREEMENT_VERSION_V1]: { sections: SECTIONS_V1, clauses: CLAUSES_V1 },
  [AGREEMENT_VERSION_V2]: { sections: SECTIONS_V2, clauses: CLAUSES_V2 },
  [AGREEMENT_VERSION_V3]: { sections: SECTIONS_V3, clauses: CLAUSES_V3 },
};

/** A known version, else the current one. */
export const agreementVersionOr = (v: string | undefined | null) => (v && AGREEMENT_TEMPLATES[v] ? v : AGREEMENT_VERSION);

/**
 * Versions signed before the v3 signing rules (a 16- or 17-year-old co-signs;
 * the next-of-kin order for an adult who cannot decide). Their documents carry
 * no `signingRules`, so they hash and are checked exactly as before.
 */
export const hasSigningRules = (v: string) => v !== AGREEMENT_VERSION_V1 && v !== AGREEMENT_VERSION_V2;

const SECTIONS = SECTIONS_V3;
const CLAUSES = CLAUSES_V3;

export const AGREEMENT_CLAUSE_IDS = CLAUSES.map(c => c.id);

const applies = (only: AgreementAgeGroup[] | undefined, g: AgreementAgeGroup) => !only || only.includes(g);
const sectionApplies = (s: TemplateSection | TemplateClause, g: AgreementAgeGroup, o: AgreementOptions) => applies(s.only, g) && (!s.needs || !!o[s.needs]);

/** The clause ids the signer must tick for a patient of this age group. */
export const clauseIdsFor = (g: AgreementAgeGroup, version: string = AGREEMENT_VERSION, o: AgreementOptions = {}) =>
  AGREEMENT_TEMPLATES[agreementVersionOr(version)].clauses.filter(c => sectionApplies(c, g, o)).map(c => c.id);
/** The section ids shown for a patient of this age group. */
export const sectionIdsFor = (g: AgreementAgeGroup, o: AgreementOptions = {}, version: string = AGREEMENT_VERSION) =>
  AGREEMENT_TEMPLATES[agreementVersionOr(version)].sections.filter(s => sectionApplies(s, g, o)).map(s => s.id);
export const AGREEMENT_SECTION_IDS = SECTIONS.map(s => s.id);

const PLACEHOLDER = /\{\{([a-zA-Z]+)\}\}/g;
const REF = /\{\{ref:([a-z_]+)\}\}/g;

export function fill(text: string, vars: AgreementVars, refs: Record<string, number> = {}): string {
  return text.replace(REF, (_w, id: string) => (refs[id] ? String(refs[id]) : '[see above]')).replace(PLACEHOLDER, (_whole, key: string) => {
    const v = (vars as unknown as Record<string, unknown>)[key];
    const s = v == null ? '' : String(v).trim();
    return s || '[not set]';
  });
}

/** Placeholders the template uses (for tests). */
export function templatePlaceholders(version: string = AGREEMENT_VERSION): string[] {
  const out = new Set<string>();
  const t0 = AGREEMENT_TEMPLATES[agreementVersionOr(version)];
  for (const t of [...t0.sections.flatMap(s => s.paragraphs), ...t0.clauses.map(c => c.text)]) {
    for (const m of t.matchAll(PLACEHOLDER)) out.add(m[1]);
  }
  return [...out].sort();
}

export interface RenderedAgreement {
  version: string;
  title: string;
  sections: { id: string; title: string; paragraphs: string[] }[];
  clauses: { id: string; text: string }[];
  reviewNotice: string;
}

/** The agreement for a patient of this age group: sections numbered in order, clause references resolved. */
export function renderAgreement(vars: AgreementVars, group: AgreementAgeGroup = 'adult', opts: AgreementOptions = {}, version: string = AGREEMENT_VERSION): RenderedAgreement {
  const v = agreementVersionOr(version);
  const t = AGREEMENT_TEMPLATES[v];
  const sections = t.sections.filter(s => sectionApplies(s, group, opts));
  const refs: Record<string, number> = Object.fromEntries(sections.map((s, i) => [s.id, i + 1]));
  return {
    version: v,
    title: AGREEMENT_TITLE,
    sections: sections.map((s, i) => ({ id: s.id, title: `${i + 1}. ${s.title}`, paragraphs: s.paragraphs.map(p => fill(p, vars, refs)) })),
    clauses: t.clauses.filter(c => sectionApplies(c, group, opts)).map(c => ({ id: c.id, text: fill(c.text, vars, refs) })),
    reviewNotice: AGREEMENT_REVIEW_NOTICE,
  };
}

/** The agreement as plain text (for the PDF and for reading aloud). */
export function agreementText(a: RenderedAgreement): string {
  return [
    a.title.toUpperCase(),
    `Version ${a.version}`,
    '',
    ...a.sections.flatMap(s => [s.title, ...s.paragraphs, '']),
    'Key terms confirmed by the signer:',
    ...a.clauses.map(c => `- ${c.text}`),
  ].join('\n');
}
