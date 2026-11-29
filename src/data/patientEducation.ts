// Comprehensive Patient Education Database for Surgical Procedures
// Used for auto-generating medico-legal patient counseling PDFs

export type AnesthesiaType = 'local' | 'regional' | 'spinal' | 'general' | 'sedation' | 'combined';

export interface Complication {
  name: string;
  description: string;
  likelihood: 'rare' | 'uncommon' | 'common' | 'very_common';
  percentage: string; // e.g., "<1%", "1-5%", "5-10%", ">10%"
  severity: 'minor' | 'moderate' | 'major' | 'life_threatening';
}

export interface LifestyleChange {
  category: string;
  recommendation: string;
  duration?: string;
  importance: 'essential' | 'recommended' | 'optional';
}

export interface PatientResponsibility {
  phase: 'pre_operative' | 'immediate_post_op' | 'recovery' | 'long_term';
  responsibility: string;
  importance: 'critical' | 'important' | 'helpful';
}

export interface ProcedureEducation {
  procedureId: string;
  procedureName: string;
  category: string;
  
  // Overview
  overview: string;
  aims: string[];
  indications: string[];
  
  // Anesthesia
  anesthesiaTypes: AnesthesiaType[];
  preferredAnesthesia: AnesthesiaType;
  anesthesiaDescription: string;
  
  // Expected Outcomes
  expectedOutcomes: string[];
  successRate: string;
  healingTime: string;
  hospitalStay: string;
  
  // Complications
  generalComplications: Complication[];
  specificComplications: Complication[];
  
  // Lifestyle & Recovery
  lifestyleChanges: LifestyleChange[];
  patientResponsibilities: PatientResponsibility[];
  
  // Follow-up
  followUpSchedule: string[];
  warningSignsToReport: string[];
  
  // Medico-legal
  alternativeTreatments?: string[];
  riskOfNotTreating?: string;
}

// Complication likelihood percentages
export const complicationLikelihood = {
  rare: { label: 'Rare', percentage: '<1%', color: 'text-green-600' },
  uncommon: { label: 'Uncommon', percentage: '1-5%', color: 'text-yellow-600' },
  common: { label: 'Common', percentage: '5-20%', color: 'text-orange-600' },
  very_common: { label: 'Very Common', percentage: '>20%', color: 'text-red-600' },
};

// General surgical complications (common to most procedures)
export const generalSurgicalComplications: Complication[] = [
  {
    name: 'Infection',
    description: 'Bacterial infection at the surgical site requiring antibiotics or drainage',
    likelihood: 'uncommon',
    percentage: '1-5%',
    severity: 'moderate',
  },
  {
    name: 'Bleeding/Haematoma',
    description: 'Collection of blood under the skin that may require drainage',
    likelihood: 'uncommon',
    percentage: '1-5%',
    severity: 'moderate',
  },
  {
    name: 'Wound Dehiscence',
    description: 'Partial or complete opening of the surgical wound',
    likelihood: 'rare',
    percentage: '<1%',
    severity: 'moderate',
  },
  {
    name: 'Seroma',
    description: 'Collection of clear fluid under the skin',
    likelihood: 'common',
    percentage: '5-15%',
    severity: 'minor',
  },
  {
    name: 'Scar Formation',
    description: 'All surgical wounds heal with scars; some may be hypertrophic or keloid',
    likelihood: 'very_common',
    percentage: '>90%',
    severity: 'minor',
  },
  {
    name: 'Nerve Damage',
    description: 'Temporary or permanent numbness, tingling, or pain near the surgical site',
    likelihood: 'uncommon',
    percentage: '1-5%',
    severity: 'moderate',
  },
  {
    name: 'Deep Vein Thrombosis (DVT)',
    description: 'Blood clot in leg veins that may travel to lungs (pulmonary embolism)',
    likelihood: 'rare',
    percentage: '<1%',
    severity: 'life_threatening',
  },
  {
    name: 'Anesthetic Complications',
    description: 'Reactions to anesthesia including allergic reactions, nausea, respiratory issues',
    likelihood: 'rare',
    percentage: '<1%',
    severity: 'major',
  },
];

// Procedure-specific education database
export const procedureEducationDatabase: ProcedureEducation[] = [
  // BURNS SURGERY
  {
    procedureId: 'BURNS-001',
    procedureName: 'Split-Thickness Skin Graft (STSG)',
    category: 'Burns Surgery',
    overview: 'A split-thickness skin graft involves removing a thin layer of skin from a healthy part of your body (donor site) and placing it over the burn wound to promote healing.',
    aims: [
      'Close the burn wound to prevent infection',
      'Promote healing and reduce scarring',
      'Restore skin coverage and function',
      'Prevent contracture formation',
    ],
    indications: [
      'Deep partial-thickness burns',
      'Full-thickness burns after debridement',
      'Large wounds that cannot heal on their own',
      'Failed conservative wound management',
    ],
    anesthesiaTypes: ['general', 'regional', 'spinal'],
    preferredAnesthesia: 'general',
    anesthesiaDescription: 'This procedure is typically performed under general anesthesia where you will be completely asleep. In some cases, regional or spinal anesthesia may be used.',
    expectedOutcomes: [
      'Successful graft take in 80-95% of cases',
      'Wound closure within 2-3 weeks',
      'Improved skin coverage and protection',
      'Reduced risk of infection',
    ],
    successRate: '80-95% graft take rate',
    healingTime: '2-4 weeks for initial healing; 6-12 months for maturation',
    hospitalStay: '5-14 days depending on extent',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Graft Failure',
        description: 'The transplanted skin does not survive and may need repeat surgery',
        likelihood: 'uncommon',
        percentage: '5-20%',
        severity: 'moderate',
      },
      {
        name: 'Donor Site Pain',
        description: 'The area where skin was taken may be painful during healing',
        likelihood: 'very_common',
        percentage: '>80%',
        severity: 'minor',
      },
      {
        name: 'Contracture',
        description: 'Tightening of the grafted area that may restrict movement',
        likelihood: 'common',
        percentage: '10-30%',
        severity: 'moderate',
      },
      {
        name: 'Color Mismatch',
        description: 'The grafted skin may be lighter or darker than surrounding skin',
        likelihood: 'very_common',
        percentage: '>50%',
        severity: 'minor',
      },
      {
        name: 'Itching',
        description: 'Persistent itching during healing phase',
        likelihood: 'very_common',
        percentage: '>70%',
        severity: 'minor',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Wound Care',
        recommendation: 'Keep grafted area clean and follow dressing change instructions',
        duration: '4-6 weeks',
        importance: 'essential',
      },
      {
        category: 'Sun Protection',
        recommendation: 'Protect grafted skin from sun exposure for at least 12 months',
        duration: '12+ months',
        importance: 'essential',
      },
      {
        category: 'Physical Activity',
        recommendation: 'Avoid strenuous activities that may stress the graft site',
        duration: '4-6 weeks',
        importance: 'recommended',
      },
      {
        category: 'Nutrition',
        recommendation: 'Maintain high protein diet to support healing',
        duration: '6-8 weeks',
        importance: 'recommended',
      },
      {
        category: 'Smoking',
        recommendation: 'Do not smoke as it significantly impairs graft healing',
        duration: 'Permanent',
        importance: 'essential',
      },
      {
        category: 'Moisturizing',
        recommendation: 'Apply prescribed moisturizer regularly once wound heals',
        duration: '6-12 months',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Stop smoking at least 2 weeks before surgery',
        importance: 'critical',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Inform surgeon of all medications including herbal supplements',
        importance: 'critical',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Follow fasting instructions before surgery',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Keep the graft area immobile as instructed',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Report any fever, increased pain, or foul smell immediately',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend all follow-up appointments',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Perform prescribed exercises for contracture prevention',
        importance: 'important',
      },
      {
        phase: 'long_term',
        responsibility: 'Use pressure garments if prescribed',
        importance: 'important',
      },
      {
        phase: 'long_term',
        responsibility: 'Apply sunscreen (SPF 30+) to grafted areas',
        importance: 'important',
      },
    ],
    followUpSchedule: [
      '48-72 hours: First dressing check',
      '1 week: Wound assessment and dressing change',
      '2 weeks: Suture removal if applicable',
      '1 month: Healing assessment',
      '3 months: Scar assessment',
      '6 months: Long-term review',
      '12 months: Final assessment',
    ],
    warningSignsToReport: [
      'Fever above 38°C (100.4°F)',
      'Increasing pain not relieved by medication',
      'Foul-smelling discharge from wound',
      'Graft turning dark or black',
      'Spreading redness around the wound',
      'Excessive swelling',
      'Bleeding that does not stop with pressure',
    ],
    alternativeTreatments: [
      'Conservative wound care with dressings',
      'Negative pressure wound therapy',
      'Skin substitutes',
      'Full-thickness skin graft',
    ],
    riskOfNotTreating: 'Without treatment, the burn wound may fail to heal, become infected, develop severe scarring and contractures, and significantly impact quality of life and function.',
  },

  // WOUND CARE
  {
    procedureId: 'WOUND-001',
    procedureName: 'Surgical Wound Debridement',
    category: 'Wound Care',
    overview: 'Surgical debridement is the removal of dead, damaged, or infected tissue from a wound to promote healing. This can be performed at the bedside or in the operating theatre.',
    aims: [
      'Remove necrotic (dead) tissue',
      'Reduce bacterial load and infection risk',
      'Prepare wound bed for healing',
      'Stimulate healthy tissue growth',
    ],
    indications: [
      'Chronic non-healing wounds',
      'Infected wounds',
      'Diabetic foot ulcers',
      'Pressure sores',
      'Burn wounds',
      'Traumatic wounds with dead tissue',
    ],
    anesthesiaTypes: ['local', 'regional', 'general'],
    preferredAnesthesia: 'local',
    anesthesiaDescription: 'Minor debridement can be done with local anesthesia (numbing injection). Extensive debridement may require regional or general anesthesia.',
    expectedOutcomes: [
      'Clean wound bed ready for healing',
      'Reduced infection risk',
      'Improved wound healing',
      'Multiple sessions may be needed',
    ],
    successRate: 'Varies by wound type; generally improves healing by 50-70%',
    healingTime: 'Depends on wound size; weeks to months',
    hospitalStay: 'Day case to 1-3 days for extensive debridement',
    generalComplications: generalSurgicalComplications.filter(c => 
      ['Infection', 'Bleeding/Haematoma', 'Nerve Damage'].includes(c.name)
    ),
    specificComplications: [
      {
        name: 'Pain',
        description: 'Increased pain during and after the procedure',
        likelihood: 'common',
        percentage: '30-50%',
        severity: 'minor',
      },
      {
        name: 'Incomplete Debridement',
        description: 'Some dead tissue may remain requiring repeat procedure',
        likelihood: 'common',
        percentage: '20-40%',
        severity: 'minor',
      },
      {
        name: 'Wound Enlargement',
        description: 'The wound may appear larger after removing dead tissue',
        likelihood: 'very_common',
        percentage: '>50%',
        severity: 'minor',
      },
      {
        name: 'Exposure of Deeper Structures',
        description: 'Tendons, bone, or blood vessels may be exposed',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'moderate',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Wound Care',
        recommendation: 'Follow dressing change instructions carefully',
        duration: 'Until healed',
        importance: 'essential',
      },
      {
        category: 'Offloading',
        recommendation: 'Avoid pressure on the wound (especially for foot wounds)',
        duration: 'Until healed',
        importance: 'essential',
      },
      {
        category: 'Blood Sugar',
        recommendation: 'Maintain good blood sugar control if diabetic',
        duration: 'Ongoing',
        importance: 'essential',
      },
      {
        category: 'Nutrition',
        recommendation: 'Eat a balanced diet rich in protein and vitamins',
        duration: 'During healing',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Inform doctor of all medications especially blood thinners',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Take prescribed antibiotics as directed',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Keep wound clean and dry as instructed',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Monitor wound for signs of infection',
        importance: 'important',
      },
      {
        phase: 'long_term',
        responsibility: 'Address underlying conditions (diabetes, circulation)',
        importance: 'important',
      },
    ],
    followUpSchedule: [
      '2-3 days: First wound check',
      'Weekly: Until wound shows good healing',
      'As needed: Additional debridement sessions',
    ],
    warningSignsToReport: [
      'Increasing redness or warmth around wound',
      'Foul-smelling or increased discharge',
      'Fever or chills',
      'Increasing pain',
      'Dark discoloration of wound edges',
    ],
    alternativeTreatments: [
      'Enzymatic debridement (ointments)',
      'Mechanical debridement (wet-to-dry dressings)',
      'Maggot therapy',
      'Autolytic debridement (hydrogels)',
    ],
    riskOfNotTreating: 'Without debridement, dead tissue prevents healing, harbors bacteria leading to serious infection, and may result in spreading infection (cellulitis, sepsis) or limb loss.',
  },

  // NEGATIVE PRESSURE WOUND THERAPY
  {
    procedureId: 'NPWT-001',
    procedureName: 'Negative Pressure Wound Therapy (NPWT/VAC)',
    category: 'Wound Care',
    overview: 'NPWT uses a sealed dressing connected to a pump that applies controlled negative pressure (suction) to the wound, promoting healing by removing fluid, reducing swelling, and increasing blood flow.',
    aims: [
      'Accelerate wound healing',
      'Remove excess fluid and reduce swelling',
      'Increase blood flow to wound',
      'Reduce bacterial load',
      'Promote granulation tissue formation',
    ],
    indications: [
      'Complex or large wounds',
      'Diabetic foot ulcers',
      'Pressure ulcers',
      'Post-surgical wounds',
      'Skin grafts',
      'Open abdominal wounds',
    ],
    anesthesiaTypes: ['local', 'sedation'],
    preferredAnesthesia: 'local',
    anesthesiaDescription: 'Application and dressing changes may require local anesthesia or pain medication for comfort.',
    expectedOutcomes: [
      'Faster wound healing (30-50% faster)',
      'Reduced wound size',
      'Formation of healthy granulation tissue',
      'Preparation for skin grafting',
    ],
    successRate: '70-90% show significant improvement',
    healingTime: 'Treatment typically 1-6 weeks; healing continues after',
    hospitalStay: 'Can be managed as outpatient or during admission',
    generalComplications: generalSurgicalComplications.filter(c => 
      ['Infection', 'Bleeding/Haematoma'].includes(c.name)
    ),
    specificComplications: [
      {
        name: 'Pain During Dressing Change',
        description: 'Discomfort when foam is removed from wound',
        likelihood: 'common',
        percentage: '20-40%',
        severity: 'minor',
      },
      {
        name: 'Skin Maceration',
        description: 'Softening and damage to skin around the wound',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'minor',
      },
      {
        name: 'Bleeding',
        description: 'Bleeding from granulation tissue during dressing change',
        likelihood: 'common',
        percentage: '10-20%',
        severity: 'minor',
      },
      {
        name: 'Noise/Discomfort from Device',
        description: 'The pump may be noisy and uncomfortable to carry',
        likelihood: 'common',
        percentage: '30-50%',
        severity: 'minor',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Device Management',
        recommendation: 'Keep device charged and connected as instructed',
        duration: 'During treatment',
        importance: 'essential',
      },
      {
        category: 'Activity',
        recommendation: 'Limit activities that may dislodge the dressing',
        duration: 'During treatment',
        importance: 'recommended',
      },
      {
        category: 'Hygiene',
        recommendation: 'Keep dressing and surrounding skin clean and dry',
        duration: 'During treatment',
        importance: 'essential',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'immediate_post_op',
        responsibility: 'Ensure device remains connected and functioning',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Report any alarm sounds from the device',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend all dressing change appointments',
        importance: 'critical',
      },
    ],
    followUpSchedule: [
      'Every 2-3 days: Dressing change and wound assessment',
      'Weekly: Review of progress',
    ],
    warningSignsToReport: [
      'Device alarm that cannot be resolved',
      'Sudden increase in pain',
      'Heavy bleeding visible in canister',
      'Foul smell from dressing',
      'Fever or feeling unwell',
    ],
    alternativeTreatments: [
      'Standard wound dressings',
      'Surgical debridement alone',
      'Skin grafting',
    ],
    riskOfNotTreating: 'Without appropriate wound care, healing may be delayed, infection risk increases, and more extensive surgery may eventually be needed.',
  },

  // KELOID EXCISION
  {
    procedureId: 'SCAR-001',
    procedureName: 'Keloid Excision',
    category: 'Scar Management',
    overview: 'Keloid excision is the surgical removal of a keloid scar, which is an overgrowth of scar tissue that extends beyond the original wound. Surgery is combined with other treatments to prevent recurrence.',
    aims: [
      'Remove unsightly or symptomatic keloid',
      'Improve appearance and function',
      'Relieve symptoms such as itching or pain',
      'Prevent further growth',
    ],
    indications: [
      'Large or disfiguring keloids',
      'Keloids causing pain or itching',
      'Keloids restricting movement',
      'Failed conservative treatment',
    ],
    anesthesiaTypes: ['local', 'regional', 'general'],
    preferredAnesthesia: 'local',
    anesthesiaDescription: 'Most keloid excisions are performed under local anesthesia. Large keloids may require general anesthesia.',
    expectedOutcomes: [
      'Removal of visible keloid mass',
      'Improved appearance',
      'Relief of symptoms',
      'Risk of recurrence 20-80% without adjuvant therapy',
    ],
    successRate: '50-80% success with combined treatment',
    healingTime: '2-4 weeks for wound healing; 6-12 months for scar maturation',
    hospitalStay: 'Day case procedure',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Keloid Recurrence',
        description: 'The keloid returns, often larger than before',
        likelihood: 'common',
        percentage: '20-80% without adjuvant therapy',
        severity: 'moderate',
      },
      {
        name: 'Hypertrophic Scar',
        description: 'A raised but non-keloid scar forms',
        likelihood: 'common',
        percentage: '20-40%',
        severity: 'minor',
      },
      {
        name: 'Pain at Site',
        description: 'Persistent pain or sensitivity',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'minor',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Wound Care',
        recommendation: 'Follow precise wound care instructions',
        duration: '4-6 weeks',
        importance: 'essential',
      },
      {
        category: 'Steroid Injections',
        recommendation: 'Attend all scheduled steroid injection sessions',
        duration: '3-6 months',
        importance: 'essential',
      },
      {
        category: 'Pressure Therapy',
        recommendation: 'Wear pressure garments if prescribed',
        duration: '6-12 months',
        importance: 'recommended',
      },
      {
        category: 'Silicone Therapy',
        recommendation: 'Apply silicone sheets or gel as directed',
        duration: '3-6 months',
        importance: 'recommended',
      },
      {
        category: 'Sun Protection',
        recommendation: 'Protect scar from sun exposure',
        duration: '12+ months',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Understand and accept risk of recurrence',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Start adjuvant therapy as scheduled',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Complete full course of steroid injections',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Use silicone/pressure therapy consistently',
        importance: 'important',
      },
      {
        phase: 'long_term',
        responsibility: 'Report any signs of keloid returning',
        importance: 'important',
      },
    ],
    followUpSchedule: [
      '1 week: Wound check and first steroid injection',
      '3 weeks: Suture removal and second injection',
      '6 weeks: Third injection',
      'Monthly: For 3-6 months',
      '6 months: Progress review',
      '12 months: Final assessment',
    ],
    warningSignsToReport: [
      'Wound opening or infection',
      'Rapid scar growth or thickness',
      'Increasing pain or itching',
      'Redness or warmth around site',
    ],
    alternativeTreatments: [
      'Steroid injections alone',
      'Silicone therapy',
      'Pressure therapy',
      'Radiation therapy (in select cases)',
      'Cryotherapy',
      'Laser therapy',
    ],
    riskOfNotTreating: 'Keloids may continue to grow, cause pain, itching, or cosmetic concerns. They do not resolve spontaneously.',
  },

  // BREAST REDUCTION
  {
    procedureId: 'BREAST-001',
    procedureName: 'Breast Reduction (Reduction Mammoplasty)',
    category: 'Breast Surgery',
    overview: 'Breast reduction surgery removes excess breast tissue, fat, and skin to reduce breast size and reshape the breasts. It relieves physical symptoms and improves body proportions.',
    aims: [
      'Reduce breast size and weight',
      'Relieve back, neck, and shoulder pain',
      'Improve posture and mobility',
      'Achieve better breast proportion',
      'Enhance quality of life',
    ],
    indications: [
      'Symptomatic breast hypertrophy',
      'Chronic back, neck, or shoulder pain',
      'Skin irritation under breasts',
      'Difficulty with physical activities',
      'Psychological distress from breast size',
    ],
    anesthesiaTypes: ['general'],
    preferredAnesthesia: 'general',
    anesthesiaDescription: 'This procedure is performed under general anesthesia. You will be completely asleep throughout the surgery.',
    expectedOutcomes: [
      'Smaller, lighter, and lifted breasts',
      'Relief of physical symptoms in 80-90%',
      'Improved ability to exercise',
      'Better fitting clothes',
      'Enhanced self-confidence',
    ],
    successRate: '>90% patient satisfaction',
    healingTime: '2-4 weeks initial recovery; 3-6 months for final result',
    hospitalStay: 'Day case or 1-2 nights',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Nipple Sensation Changes',
        description: 'Temporary or permanent changes in nipple feeling',
        likelihood: 'common',
        percentage: '20-50%',
        severity: 'minor',
      },
      {
        name: 'Breastfeeding Difficulty',
        description: 'May not be able to breastfeed after surgery',
        likelihood: 'common',
        percentage: '30-50%',
        severity: 'moderate',
      },
      {
        name: 'Asymmetry',
        description: 'Breasts may not be perfectly symmetrical',
        likelihood: 'common',
        percentage: '10-20%',
        severity: 'minor',
      },
      {
        name: 'Fat Necrosis',
        description: 'Death of fatty tissue causing lumps',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'minor',
      },
      {
        name: 'Nipple Loss',
        description: 'Partial or complete loss of nipple (rare)',
        likelihood: 'rare',
        percentage: '<1%',
        severity: 'major',
      },
      {
        name: 'Need for Revision',
        description: 'Additional surgery to correct issues',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'moderate',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Activity',
        recommendation: 'Avoid heavy lifting and strenuous exercise',
        duration: '6 weeks',
        importance: 'essential',
      },
      {
        category: 'Support',
        recommendation: 'Wear supportive surgical bra 24/7',
        duration: '6-8 weeks',
        importance: 'essential',
      },
      {
        category: 'Sleeping',
        recommendation: 'Sleep on your back, slightly elevated',
        duration: '2-4 weeks',
        importance: 'recommended',
      },
      {
        category: 'Weight',
        recommendation: 'Maintain stable weight after surgery',
        duration: 'Permanent',
        importance: 'recommended',
      },
      {
        category: 'Work',
        recommendation: 'Plan for 2-4 weeks off work (desk job) or longer for physical work',
        duration: '2-6 weeks',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Stop smoking 4-6 weeks before surgery',
        importance: 'critical',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Achieve stable weight before surgery',
        importance: 'important',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Arrange help at home for first week',
        importance: 'important',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Wear surgical bra at all times',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend all follow-up appointments',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Report any signs of complication immediately',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Maintain stable weight',
        importance: 'important',
      },
    ],
    followUpSchedule: [
      '1 week: Wound check and drain removal if applicable',
      '2 weeks: Suture check',
      '6 weeks: Activity clearance',
      '3 months: Progress review',
      '6 months: Final assessment',
    ],
    warningSignsToReport: [
      'Fever above 38°C',
      'Severe or worsening pain',
      'Significant swelling or bruising',
      'Opening of wound',
      'Discharge from wound',
      'Darkening of nipple or skin',
      'Shortness of breath or chest pain',
    ],
    alternativeTreatments: [
      'Weight loss (may reduce breast size)',
      'Physical therapy',
      'Supportive bras',
      'Liposuction alone (limited cases)',
    ],
    riskOfNotTreating: 'Chronic pain, posture problems, skin problems, and psychological distress will likely continue or worsen over time.',
  },

  // CLEFT LIP REPAIR
  {
    procedureId: 'CONGEN-001',
    procedureName: 'Cleft Lip Repair',
    category: 'Congenital Anomaly Surgery',
    overview: 'Cleft lip repair is surgery to close the gap in the upper lip that a child is born with. It restores normal lip appearance and function for feeding and speech development.',
    aims: [
      'Close the gap in the lip',
      'Create normal lip shape and symmetry',
      'Improve feeding ability',
      'Allow normal speech development',
      'Enhance facial appearance',
    ],
    indications: [
      'Unilateral or bilateral cleft lip',
      'Usually performed at 3-6 months of age',
      'Child healthy enough for surgery',
    ],
    anesthesiaTypes: ['general'],
    preferredAnesthesia: 'general',
    anesthesiaDescription: 'The surgery is performed under general anesthesia. Your child will be completely asleep and feel no pain during the procedure.',
    expectedOutcomes: [
      'Closed lip with improved symmetry',
      'Better feeding ability',
      'Foundation for normal speech',
      'Scar will mature over 1-2 years',
      'May need revision surgery later',
    ],
    successRate: '>95% successful primary closure',
    healingTime: '2-4 weeks for initial healing; 1-2 years for scar maturation',
    hospitalStay: '1-2 nights',
    generalComplications: generalSurgicalComplications.filter(c => 
      ['Infection', 'Bleeding/Haematoma', 'Scar Formation'].includes(c.name)
    ),
    specificComplications: [
      {
        name: 'Asymmetry',
        description: 'Lip may not be perfectly symmetrical',
        likelihood: 'common',
        percentage: '20-40%',
        severity: 'minor',
      },
      {
        name: 'Notching of Lip',
        description: 'Irregularity in the lip border',
        likelihood: 'uncommon',
        percentage: '5-15%',
        severity: 'minor',
      },
      {
        name: 'Need for Revision',
        description: 'Additional surgery may be needed as child grows',
        likelihood: 'common',
        percentage: '20-50%',
        severity: 'minor',
      },
      {
        name: 'Fistula',
        description: 'Abnormal connection between mouth and nose',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'moderate',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Feeding',
        recommendation: 'Follow special feeding instructions post-surgery',
        duration: '2-4 weeks',
        importance: 'essential',
      },
      {
        category: 'Arm Restraints',
        recommendation: 'Use arm restraints to prevent child touching lip',
        duration: '2-3 weeks',
        importance: 'essential',
      },
      {
        category: 'Sun Protection',
        recommendation: 'Protect scar from sun exposure',
        duration: '12+ months',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Ensure child is healthy (no cold/fever) before surgery',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Follow special feeding instructions carefully',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Keep arm restraints on as instructed',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Apply scar treatment as prescribed',
        importance: 'important',
      },
      {
        phase: 'long_term',
        responsibility: 'Attend all follow-up and speech therapy appointments',
        importance: 'critical',
      },
    ],
    followUpSchedule: [
      '1 week: Wound check',
      '2 weeks: Suture removal',
      '3 months: Progress review',
      '6 months: Development check',
      'Annually: Until adulthood',
    ],
    warningSignsToReport: [
      'Fever',
      'Difficulty feeding',
      'Wound opening or oozing',
      'Increased swelling or redness',
      'Difficulty breathing',
    ],
    alternativeTreatments: [
      'No surgical alternatives available',
      'Pre-surgical molding may improve results',
    ],
    riskOfNotTreating: 'Without repair, the child will have difficulty feeding, speech problems, dental issues, and significant social and psychological impact.',
  },

  // CARPAL TUNNEL RELEASE
  {
    procedureId: 'HAND-001',
    procedureName: 'Carpal Tunnel Release',
    category: 'Hand Surgery',
    overview: 'Carpal tunnel release surgery cuts the ligament pressing on the median nerve in the wrist, relieving numbness, tingling, and weakness in the hand caused by carpal tunnel syndrome.',
    aims: [
      'Relieve pressure on the median nerve',
      'Reduce numbness and tingling',
      'Restore hand strength',
      'Prevent permanent nerve damage',
    ],
    indications: [
      'Carpal tunnel syndrome not responding to conservative treatment',
      'Severe or worsening symptoms',
      'Muscle wasting in the thumb',
      'Significant nerve damage on testing',
    ],
    anesthesiaTypes: ['local', 'regional'],
    preferredAnesthesia: 'local',
    anesthesiaDescription: 'The procedure is usually performed under local anesthesia with sedation. You will be awake but the hand will be completely numb.',
    expectedOutcomes: [
      'Relief of numbness and tingling in 70-90%',
      'Improved grip strength over time',
      'Night symptoms usually improve first',
      'Full recovery takes 6-12 weeks',
    ],
    successRate: '85-95% symptom improvement',
    healingTime: '2-6 weeks for wound healing; 3-6 months for full recovery',
    hospitalStay: 'Day case procedure',
    generalComplications: generalSurgicalComplications.filter(c => 
      ['Infection', 'Bleeding/Haematoma', 'Scar Formation', 'Nerve Damage'].includes(c.name)
    ),
    specificComplications: [
      {
        name: 'Pillar Pain',
        description: 'Pain at base of palm during gripping',
        likelihood: 'common',
        percentage: '20-40%',
        severity: 'minor',
      },
      {
        name: 'Scar Tenderness',
        description: 'Sensitivity over the scar',
        likelihood: 'common',
        percentage: '10-30%',
        severity: 'minor',
      },
      {
        name: 'Incomplete Relief',
        description: 'Some symptoms may persist',
        likelihood: 'uncommon',
        percentage: '5-15%',
        severity: 'minor',
      },
      {
        name: 'CRPS',
        description: 'Complex Regional Pain Syndrome (chronic pain condition)',
        likelihood: 'rare',
        percentage: '1-2%',
        severity: 'major',
      },
      {
        name: 'Recurrence',
        description: 'Symptoms may return over time',
        likelihood: 'rare',
        percentage: '1-5%',
        severity: 'moderate',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Hand Use',
        recommendation: 'Avoid heavy gripping and lifting',
        duration: '4-6 weeks',
        importance: 'essential',
      },
      {
        category: 'Splinting',
        recommendation: 'Wear splint as directed (usually at night)',
        duration: '2-4 weeks',
        importance: 'recommended',
      },
      {
        category: 'Exercises',
        recommendation: 'Perform finger and wrist exercises as prescribed',
        duration: '6-12 weeks',
        importance: 'recommended',
      },
      {
        category: 'Work Modification',
        recommendation: 'Modify repetitive hand activities long-term',
        duration: 'Permanent',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Stop blood thinners as advised',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Keep hand elevated to reduce swelling',
        importance: 'important',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Move fingers regularly to prevent stiffness',
        importance: 'important',
      },
      {
        phase: 'recovery',
        responsibility: 'Keep wound dry until healed',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Perform prescribed exercises',
        importance: 'important',
      },
    ],
    followUpSchedule: [
      '1-2 weeks: Wound check and suture removal',
      '6 weeks: Progress review',
      '3 months: Final assessment if needed',
    ],
    warningSignsToReport: [
      'Increasing pain despite medication',
      'Fever or wound redness',
      'Increasing numbness or weakness',
      'Inability to move fingers',
      'Wound opening or discharge',
    ],
    alternativeTreatments: [
      'Wrist splinting',
      'Steroid injections',
      'Activity modification',
      'Physical therapy',
    ],
    riskOfNotTreating: 'Without treatment, symptoms typically worsen, leading to permanent numbness, weakness, and muscle wasting in the thumb.',
  },

  // ABDOMINOPLASTY
  {
    procedureId: 'BODY-001',
    procedureName: 'Abdominoplasty (Tummy Tuck)',
    category: 'Body Contouring',
    overview: 'Abdominoplasty removes excess skin and fat from the abdomen and tightens the abdominal muscles. It improves the appearance of a protruding or loose abdomen.',
    aims: [
      'Remove excess abdominal skin and fat',
      'Tighten weakened or separated muscles',
      'Create a flatter, firmer abdomen',
      'Improve body contour and proportion',
    ],
    indications: [
      'Excess abdominal skin after weight loss',
      'Post-pregnancy abdominal changes',
      'Muscle separation (diastasis recti)',
      'Stable weight for at least 6 months',
    ],
    anesthesiaTypes: ['general'],
    preferredAnesthesia: 'general',
    anesthesiaDescription: 'This is a major surgery performed under general anesthesia. You will be completely asleep throughout.',
    expectedOutcomes: [
      'Flatter, firmer abdomen',
      'Improved waist definition',
      'Tighter abdominal muscles',
      'Permanent improvement if weight is maintained',
    ],
    successRate: '>90% patient satisfaction',
    healingTime: '2-4 weeks initial recovery; 3-6 months for final result',
    hospitalStay: '1-3 nights',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Seroma',
        description: 'Fluid collection under the skin requiring drainage',
        likelihood: 'common',
        percentage: '10-30%',
        severity: 'minor',
      },
      {
        name: 'Numbness',
        description: 'Permanent numbness of abdominal skin',
        likelihood: 'very_common',
        percentage: '50-80%',
        severity: 'minor',
      },
      {
        name: 'Wound Healing Problems',
        description: 'Delayed healing especially in smokers or diabetics',
        likelihood: 'uncommon',
        percentage: '5-15%',
        severity: 'moderate',
      },
      {
        name: 'Asymmetry',
        description: 'Uneven appearance of the abdomen',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'minor',
      },
      {
        name: 'Umbilical Issues',
        description: 'Belly button asymmetry or healing problems',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'minor',
      },
      {
        name: 'Skin Necrosis',
        description: 'Death of skin tissue requiring additional surgery',
        likelihood: 'rare',
        percentage: '1-3%',
        severity: 'major',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Activity',
        recommendation: 'Avoid heavy lifting and strenuous exercise',
        duration: '6-8 weeks',
        importance: 'essential',
      },
      {
        category: 'Posture',
        recommendation: 'Walk in a slightly bent position initially',
        duration: '1-2 weeks',
        importance: 'recommended',
      },
      {
        category: 'Garment',
        recommendation: 'Wear compression garment continuously',
        duration: '6-8 weeks',
        importance: 'essential',
      },
      {
        category: 'Smoking',
        recommendation: 'Do not smoke before or after surgery',
        duration: '6 weeks before and after',
        importance: 'essential',
      },
      {
        category: 'Weight',
        recommendation: 'Maintain stable weight after surgery',
        duration: 'Permanent',
        importance: 'essential',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Stop smoking 6 weeks before surgery',
        importance: 'critical',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Achieve target weight before surgery',
        importance: 'important',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Arrange help at home for 2 weeks',
        importance: 'important',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Wear compression garment 24/7',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Walk short distances to prevent blood clots',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Care for drains if in place',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Maintain weight and exercise regularly',
        importance: 'important',
      },
    ],
    followUpSchedule: [
      '1 week: Wound check and drain removal',
      '2 weeks: Suture removal',
      '6 weeks: Activity clearance',
      '3 months: Progress review',
      '6-12 months: Final assessment',
    ],
    warningSignsToReport: [
      'Severe or worsening pain',
      'Fever above 38°C',
      'Spreading redness around wound',
      'Foul-smelling discharge',
      'Darkening of skin',
      'Calf pain or swelling (blood clot)',
      'Shortness of breath or chest pain',
    ],
    alternativeTreatments: [
      'Diet and exercise alone',
      'Liposuction (for fat without excess skin)',
      'Mini-abdominoplasty (limited skin excess)',
      'Non-surgical skin tightening (limited results)',
    ],
    riskOfNotTreating: 'This is an elective procedure. Without surgery, excess skin and muscle laxity will remain and may worsen with age.',
  },
  
  // RAY AMPUTATION
  {
    procedureId: 'LIMB-001',
    procedureName: 'Ray Amputation',
    category: 'Limb Surgery',
    overview: 'A ray amputation is a surgical procedure that removes a toe (or finger) along with part or all of its corresponding metatarsal (or metacarpal) bone. This procedure is typically performed for severe diabetic foot infections, trauma, or tumors that cannot be treated with toe amputation alone.',
    aims: [
      'Remove infected or non-viable tissue to prevent spread of infection',
      'Preserve as much functional foot/hand as possible',
      'Promote healing and prevent further amputation',
      'Maintain weight-bearing capability for mobility',
      'Control pain and improve quality of life',
    ],
    indications: [
      'Diabetic foot infection extending to metatarsal bone (osteomyelitis)',
      'Gangrene involving toe and metatarsal',
      'Severe trauma with non-viable tissue',
      'Malignant tumors of the toe or metatarsal',
      'Failed toe amputation with persistent infection',
    ],
    anesthesiaTypes: ['spinal', 'regional', 'general'],
    preferredAnesthesia: 'spinal',
    anesthesiaDescription: 'Surgery is typically performed under spinal anesthesia which numbs the lower body, or regional nerve block. General anesthesia may be used in some cases.',
    expectedOutcomes: [
      'Removal of infected/diseased tissue',
      'Wound healing within 4-8 weeks',
      'Preserved walking ability with minor gait adjustment',
      'Custom footwear may be needed for comfort',
    ],
    successRate: '85-95% achieve wound healing with proper care',
    healingTime: '4-8 weeks for initial wound healing; 3-6 months for full recovery',
    hospitalStay: '2-5 days depending on infection control',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Wound Healing Failure',
        description: 'Poor healing especially in diabetics, may require further surgery',
        likelihood: 'common',
        percentage: '15-25%',
        severity: 'moderate',
      },
      {
        name: 'Residual Infection',
        description: 'Infection persisting after surgery requiring antibiotics or re-operation',
        likelihood: 'uncommon',
        percentage: '5-15%',
        severity: 'moderate',
      },
      {
        name: 'Phantom Pain',
        description: 'Sensation of pain in the removed part',
        likelihood: 'common',
        percentage: '10-30%',
        severity: 'moderate',
      },
      {
        name: 'Need for Higher Amputation',
        description: 'May require additional surgery if healing fails',
        likelihood: 'uncommon',
        percentage: '5-15%',
        severity: 'major',
      },
      {
        name: 'Gait Changes',
        description: 'Altered walking pattern requiring adaptation',
        likelihood: 'very_common',
        percentage: '50-80%',
        severity: 'minor',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Footwear',
        recommendation: 'Wear custom diabetic footwear with filler/insert',
        duration: 'Permanent',
        importance: 'essential',
      },
      {
        category: 'Wound Care',
        recommendation: 'Keep surgical site clean and dry; follow dressing instructions',
        duration: '4-8 weeks',
        importance: 'essential',
      },
      {
        category: 'Mobility',
        recommendation: 'Non-weight bearing initially, then gradual return to walking',
        duration: '2-6 weeks',
        importance: 'essential',
      },
      {
        category: 'Diabetes Management',
        recommendation: 'Strict blood sugar control to promote healing',
        duration: 'Permanent',
        importance: 'essential',
      },
      {
        category: 'Smoking',
        recommendation: 'Absolutely no smoking - impairs healing significantly',
        duration: 'Permanent',
        importance: 'essential',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Optimize blood sugar control before surgery',
        importance: 'critical',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Stop smoking immediately',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Keep foot elevated to reduce swelling',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Follow non-weight bearing instructions strictly',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend wound care appointments without fail',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Daily foot inspection to prevent future problems',
        importance: 'critical',
      },
    ],
    followUpSchedule: [
      '3-5 days: First wound check and dressing change',
      '1-2 weeks: Wound assessment and suture evaluation',
      '3-4 weeks: Wound healing progress check',
      '6-8 weeks: Assessment for footwear fitting',
      '3 months: Long-term healing review',
    ],
    warningSignsToReport: [
      'Increasing pain or swelling',
      'Fever above 38°C',
      'Foul smell or discharge from wound',
      'Wound edges separating',
      'Darkening of surrounding skin',
      'New numbness or coldness in foot',
    ],
    alternativeTreatments: [
      'Toe amputation alone (if metatarsal not involved)',
      'Conservative wound care (if minor infection)',
      'Revascularization surgery (if blood supply is the issue)',
    ],
    riskOfNotTreating: 'Untreated infection can spread to other toes, the foot, or into the bloodstream (sepsis), potentially requiring a below-knee amputation or becoming life-threatening.',
  },

  // BELOW KNEE AMPUTATION (BKA)
  {
    procedureId: 'LIMB-002',
    procedureName: 'Below Knee Amputation (BKA)',
    category: 'Limb Surgery',
    overview: 'A Below Knee Amputation (BKA), also known as a transtibial amputation, is a surgical procedure that removes the lower leg below the knee joint. The knee joint is preserved, which is critically important for future mobility with a prosthetic limb. This surgery is performed when the lower leg is too damaged or diseased to be saved, most commonly due to severe peripheral vascular disease, uncontrolled diabetic gangrene, life-threatening infection, irreparable trauma, or malignant tumors. The goal is to create a well-shaped, pain-free stump (residual limb) that heals well and is suitable for fitting a prosthetic leg.',
    aims: [
      'Remove the non-viable, infected, or diseased portion of the lower limb',
      'Preserve the knee joint to maximize future mobility with a prosthesis',
      'Create a well-padded, cylindrical stump suitable for prosthetic fitting',
      'Control life-threatening infection or gangrene',
      'Relieve intractable pain from ischaemia or tissue necrosis',
      'Prevent sepsis and save the patient\'s life',
    ],
    indications: [
      'Severe peripheral arterial disease (PAD) with non-reconstructable vascular disease and gangrene',
      'Diabetic foot with extensive gangrene or osteomyelitis not amenable to limb salvage',
      'Failed previous foot or ray amputation with progressive tissue loss',
      'Severe crush injury or mangled extremity not suitable for reconstruction',
      'Gas gangrene or necrotizing fasciitis of the lower leg',
      'Malignant bone or soft tissue tumour of the lower leg (e.g., osteosarcoma)',
      'Chronic osteomyelitis with non-functional limb',
      'Frostbite or extensive burns with non-viable tissue',
      'Intractable pain from complex regional pain syndrome (CRPS) as a last resort',
    ],
    anesthesiaTypes: ['spinal', 'general', 'regional'],
    preferredAnesthesia: 'spinal',
    anesthesiaDescription: 'Surgery is typically performed under spinal anaesthesia, which numbs the body from the waist down. This is preferred because many patients have significant cardiovascular comorbidities that make general anaesthesia higher risk. An epidural catheter may be placed for post-operative pain control. General anaesthesia is used when spinal is contraindicated or if the patient prefers.',
    expectedOutcomes: [
      'Complete removal of the diseased or non-viable lower limb segment',
      'Well-healed, pain-free residual limb (stump) within 6-8 weeks',
      'Prosthetic fitting at 6-12 weeks after surgery when stump has matured',
      'Return to independent mobility with prosthesis in 3-6 months',
      'Approximately 60-70% of BKA patients achieve functional prosthetic walking',
      'Preserved knee function for more natural gait with prosthesis vs above-knee amputation',
    ],
    successRate: '75-85% primary wound healing rate; 60-70% achieve independent prosthetic ambulation',
    healingTime: '6-8 weeks for wound healing; 3-6 months for stump maturation and prosthetic rehabilitation',
    hospitalStay: '7-14 days depending on wound healing, infection control, and physiotherapy progress',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Stump Wound Breakdown / Dehiscence',
        description: 'The surgical wound may fail to heal, especially in patients with poor blood supply or diabetes. May require wound care, skin grafting, or revision to a higher level.',
        likelihood: 'common',
        percentage: '10-30%',
        severity: 'major',
      },
      {
        name: 'Stump Infection',
        description: 'Deep or superficial infection of the amputation stump requiring antibiotics or surgical drainage',
        likelihood: 'common',
        percentage: '10-20%',
        severity: 'moderate',
      },
      {
        name: 'Phantom Limb Pain',
        description: 'Persistent sensation of pain, tingling, or cramping in the amputated part. Affects most amputees to some degree and may require long-term pain management.',
        likelihood: 'very_common',
        percentage: '50-80%',
        severity: 'moderate',
      },
      {
        name: 'Phantom Limb Sensation',
        description: 'Non-painful awareness or sensation of the missing limb (itching, warmth, movement). This is normal and usually diminishes over time.',
        likelihood: 'very_common',
        percentage: '80-100%',
        severity: 'minor',
      },
      {
        name: 'Stump Neuroma',
        description: 'Painful nerve ending growth in the stump that may cause shooting pain or hypersensitivity',
        likelihood: 'uncommon',
        percentage: '5-15%',
        severity: 'moderate',
      },
      {
        name: 'Need for Revision or Above-Knee Amputation',
        description: 'If the BKA stump fails to heal, a revision or conversion to above-knee amputation (AKA) may be needed. This occurs in approximately 10-15% of cases.',
        likelihood: 'uncommon',
        percentage: '10-15%',
        severity: 'major',
      },
      {
        name: 'Knee Flexion Contracture',
        description: 'Tightening of muscles causing the knee to remain bent, which interferes with prosthetic fitting. Prevented by proper positioning and early physiotherapy.',
        likelihood: 'common',
        percentage: '10-20%',
        severity: 'moderate',
      },
      {
        name: 'Deep Vein Thrombosis / Pulmonary Embolism',
        description: 'Blood clot formation in the remaining leg veins with risk of clot travelling to lungs. Prevented with blood thinning injections and early mobilization.',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'life_threatening',
      },
      {
        name: 'Contralateral Limb Loss',
        description: 'Patients with vascular disease have a 15-30% risk of needing amputation of the other leg within 5 years',
        likelihood: 'uncommon',
        percentage: '15-30% at 5 years',
        severity: 'major',
      },
      {
        name: 'Cardiovascular Events',
        description: 'Patients requiring BKA often have significant cardiovascular disease; risk of heart attack or stroke in the peri-operative period',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'life_threatening',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Stump Care',
        recommendation: 'Keep stump clean; wash daily with mild soap and water. Pat dry thoroughly. Inspect for skin breakdown, redness, or sores.',
        duration: 'Permanent',
        importance: 'essential',
      },
      {
        category: 'Stump Positioning',
        recommendation: 'Keep knee straight (extended) when lying down. Do NOT place pillow under knee. Lie prone (face down) for 30 minutes 2-3 times daily to prevent contracture.',
        duration: '8-12 weeks until prosthetic fitting',
        importance: 'essential',
      },
      {
        category: 'Compression & Bandaging',
        recommendation: 'Apply stump bandage/shrinker sock as instructed to shape the stump for prosthetic fitting',
        duration: 'Until prosthesis is fitted (6-12 weeks)',
        importance: 'essential',
      },
      {
        category: 'Physiotherapy & Exercises',
        recommendation: 'Perform daily exercises to strengthen arms, remaining leg, and core. Practice transfers and wheelchair skills. Progress to prosthetic gait training.',
        duration: '3-6 months intensive; ongoing maintenance',
        importance: 'essential',
      },
      {
        category: 'Diabetes Management',
        recommendation: 'Strict blood sugar control (HbA1c < 7%) to promote healing and protect the remaining limb',
        duration: 'Permanent',
        importance: 'essential',
      },
      {
        category: 'Smoking Cessation',
        recommendation: 'Absolutely NO smoking — this is the single most important modifiable risk factor for wound healing and protecting your other leg',
        duration: 'Permanent',
        importance: 'essential',
      },
      {
        category: 'Diet & Nutrition',
        recommendation: 'High-protein diet to promote wound healing. Adequate iron and vitamin C. May need nutritional supplements.',
        duration: 'During healing phase (8-12 weeks minimum)',
        importance: 'essential',
      },
      {
        category: 'Wheelchair & Mobility Aids',
        recommendation: 'Use wheelchair safely; do NOT lean forward without counterweight. Use walking frame/crutches only as instructed.',
        duration: 'Until independent with prosthesis',
        importance: 'essential',
      },
      {
        category: 'Psychological Support',
        recommendation: 'Limb loss causes grief and depression in many patients. Seek support from family, counselors, or amputee support groups.',
        duration: 'Ongoing as needed',
        importance: 'recommended',
      },
      {
        category: 'Remaining Foot Care',
        recommendation: 'Inspect remaining foot DAILY. Never walk barefoot. Wear well-fitting shoes. Report ANY injury or color change immediately.',
        duration: 'Permanent',
        importance: 'essential',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Optimize blood sugar control — target fasting glucose below 10 mmol/L before surgery',
        importance: 'critical',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Stop smoking immediately — at least 4 weeks before surgery if possible',
        importance: 'critical',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Inform surgeon of ALL medications including blood thinners, herbal/traditional remedies',
        importance: 'critical',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Attend pre-anaesthetic assessment and complete all requested blood tests and investigations',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Keep leg elevated on pillow for first 48 hours to reduce swelling',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Do NOT place pillow under knee — keep knee straight at all times when lying down',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Perform deep breathing exercises every hour to prevent lung complications',
        importance: 'important',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Report pain level honestly to ensure adequate pain control',
        importance: 'important',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend ALL physiotherapy sessions — this determines your mobility outcome',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Apply stump bandage/shrinker as taught by physiotherapist',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Practice lying face down (prone) for 30 minutes 2-3 times daily to prevent knee contracture',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend wound care appointments and do NOT remove dressings without instruction',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Attend prosthetic fitting and rehabilitation appointments',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Inspect stump skin daily for breakdown, redness, or sores',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Protect remaining foot — inspect daily, never walk barefoot, wear protective footwear',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Maintain cardiovascular follow-up and take prescribed medications for blood pressure, cholesterol, diabetes',
        importance: 'critical',
      },
    ],
    followUpSchedule: [
      '3-5 days: First wound inspection and dressing change',
      '10-14 days: Suture/staple removal and wound assessment',
      '3-4 weeks: Wound healing evaluation and early stump shaping',
      '6-8 weeks: Stump maturation assessment and prosthetic referral',
      '3 months: Prosthetic fitting and gait training commencement',
      '6 months: Prosthetic adjustment and rehabilitation progress review',
      '12 months: Annual review — stump, prosthesis, cardiovascular status, remaining limb',
      'Annually thereafter: Long-term follow-up for stump health, prosthetic needs, and vascular status',
    ],
    warningSignsToReport: [
      'Increasing pain, redness, or swelling in the stump',
      'Wound opening or pus discharge from the stump',
      'Fever above 38°C or feeling generally unwell',
      'Foul smell from the wound/dressing',
      'Active bleeding that does not stop with pressure',
      'Darkening or color change of the wound edges',
      'Sudden severe pain, swelling, or redness in the remaining leg (possible DVT)',
      'Chest pain, shortness of breath, or coughing blood (possible pulmonary embolism)',
      'Depression, hopelessness, loss of motivation — seek psychological support',
      'Any injury or color change on the remaining foot',
    ],
    alternativeTreatments: [
      'Vascular bypass surgery or angioplasty (if vessels are reconstructable)',
      'Ray amputation or transmetatarsal amputation (if disease is limited to the foot)',
      'Wound care and antibiotics alone (for limited infections with adequate blood supply)',
      'Hyperbaric oxygen therapy (limited availability in Nigeria; adjunctive only)',
      'Palliative/comfort care (if patient declines surgery or is unfit for anaesthesia)',
    ],
    riskOfNotTreating: 'Untreated gangrene or severe infection of the lower leg will progress. The infection can spread into the bloodstream (sepsis), which is life-threatening. Ischaemic pain will worsen progressively. Without amputation, the risk of septic shock, multi-organ failure, and death is very high. Early amputation gives the best chance of healing, rehabilitation, and return to independent mobility.',
  },

  // DIABETIC FOOT ULCER DEBRIDEMENT
  {
    procedureId: 'WOUND-002',
    procedureName: 'Diabetic Foot Ulcer Debridement',
    category: 'Wound Care Surgery',
    overview: 'Debridement is a surgical procedure to remove dead, damaged, or infected tissue from a diabetic foot ulcer. This creates a clean wound bed that allows healthy tissue to grow and promotes healing.',
    aims: [
      'Remove necrotic (dead) and infected tissue',
      'Reduce bacterial load and control infection',
      'Promote fresh granulation tissue growth',
      'Prepare wound bed for healing or grafting',
      'Prevent spread of infection to bone or blood',
    ],
    indications: [
      'Diabetic foot ulcer with necrotic tissue',
      'Infected foot wound not responding to antibiotics alone',
      'Sloughy wound bed preventing healing',
      'Preparation for skin grafting or flap coverage',
      'Osteomyelitis requiring bone debridement',
    ],
    anesthesiaTypes: ['local', 'regional', 'spinal', 'general'],
    preferredAnesthesia: 'regional',
    anesthesiaDescription: 'Most debridements are done under local or regional anesthesia. Patients with neuropathy may feel minimal discomfort. Extensive debridement may require spinal or general anesthesia.',
    expectedOutcomes: [
      'Clean wound bed with healthy bleeding tissue',
      'Reduced infection and bacterial count',
      'Foundation for wound healing to begin',
      'May require multiple debridement sessions',
    ],
    successRate: '70-85% of wounds improve significantly with regular debridement',
    healingTime: '6-16 weeks for complete healing (depends on wound size and blood supply)',
    hospitalStay: 'Usually outpatient; may require admission if extensive infection',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Incomplete Debridement',
        description: 'May need repeat procedure if all unhealthy tissue not removed',
        likelihood: 'common',
        percentage: '20-40%',
        severity: 'minor',
      },
      {
        name: 'Wound Enlargement',
        description: 'Wound initially appears larger as dead tissue is removed',
        likelihood: 'very_common',
        percentage: '>80%',
        severity: 'minor',
      },
      {
        name: 'Damage to Healthy Tissue',
        description: 'Rarely, healthy structures may be affected',
        likelihood: 'rare',
        percentage: '<1%',
        severity: 'moderate',
      },
      {
        name: 'Persistent Infection',
        description: 'Infection may continue requiring additional treatment',
        likelihood: 'uncommon',
        percentage: '10-20%',
        severity: 'moderate',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Offloading',
        recommendation: 'Do not bear weight on affected foot; use crutches, wheelchair, or special boot',
        duration: 'Until wound heals',
        importance: 'essential',
      },
      {
        category: 'Wound Care',
        recommendation: 'Daily dressing changes as instructed',
        duration: 'Until healed',
        importance: 'essential',
      },
      {
        category: 'Blood Sugar',
        recommendation: 'Maintain HbA1c below 7% for optimal healing',
        duration: 'Permanent',
        importance: 'essential',
      },
      {
        category: 'Nutrition',
        recommendation: 'High protein diet to support tissue repair',
        duration: 'Until healed',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Control blood sugar as instructed',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Keep wound clean and dry between dressing changes',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend all wound care clinic appointments',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Complete full course of prescribed antibiotics',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Inspect feet daily for new wounds',
        importance: 'critical',
      },
    ],
    followUpSchedule: [
      '2-3 days: First wound assessment and dressing change',
      'Weekly: Regular wound care appointments',
      'As needed: Repeat debridement if required',
      'Monthly: Progress assessment once improving',
    ],
    warningSignsToReport: [
      'Increasing redness spreading from wound',
      'Fever or chills',
      'Increasing pain (significant as diabetics often have neuropathy)',
      'Green or foul-smelling discharge',
      'Wound edges turning black',
    ],
    alternativeTreatments: [
      'Conservative dressings alone (minor wounds)',
      'Biological/enzymatic debridement (gel-based)',
      'Maggot therapy (biological debridement)',
      'Hyperbaric oxygen therapy (adjunct)',
    ],
    riskOfNotTreating: 'Untreated diabetic foot ulcers can lead to spreading infection, gangrene, osteomyelitis, sepsis, and may ultimately require amputation.',
  },

  // PRESSURE SORE SURGERY
  {
    procedureId: 'WOUND-003',
    procedureName: 'Pressure Sore (Pressure Ulcer) Surgery',
    category: 'Wound Care Surgery',
    overview: 'Surgery for pressure sores involves debridement of dead tissue and reconstruction of the wound, typically using flap surgery. A flap moves healthy tissue with its blood supply to cover the wound and provide durable coverage over bony prominences.',
    aims: [
      'Remove all infected and necrotic tissue',
      'Provide durable soft tissue coverage over bone',
      'Prevent recurrence by redistributing pressure',
      'Improve quality of life and reduce infection risk',
      'Enable better positioning and mobility',
    ],
    indications: [
      'Stage III or IV pressure ulcers not healing with conservative care',
      'Ulcers with exposed bone (osteomyelitis risk)',
      'Large wounds requiring flap reconstruction',
      'Recurrent pressure sores in motivated patients',
    ],
    anesthesiaTypes: ['spinal', 'general'],
    preferredAnesthesia: 'general',
    anesthesiaDescription: 'Usually performed under general anesthesia due to the length of surgery and positioning requirements. Spinal anesthesia may be suitable for some sacral/ischial sores.',
    expectedOutcomes: [
      'Complete wound closure with healthy tissue',
      'Durable coverage that can withstand some pressure',
      'Reduced risk of infection',
      'Healing of bone infection if present',
    ],
    successRate: '70-90% initial healing; recurrence rates 10-40% depending on patient factors',
    healingTime: '4-8 weeks for wound healing; 3-6 months for flap maturation',
    hospitalStay: '2-6 weeks (prolonged bed rest required post-operatively)',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Flap Failure',
        description: 'Partial or complete loss of the flap tissue',
        likelihood: 'uncommon',
        percentage: '5-15%',
        severity: 'major',
      },
      {
        name: 'Wound Dehiscence',
        description: 'Wound reopening, especially at stress points',
        likelihood: 'common',
        percentage: '10-25%',
        severity: 'moderate',
      },
      {
        name: 'Recurrence',
        description: 'Pressure sore returning at same or adjacent site',
        likelihood: 'common',
        percentage: '10-40%',
        severity: 'moderate',
      },
      {
        name: 'Seroma/Hematoma',
        description: 'Fluid or blood collection under flap',
        likelihood: 'common',
        percentage: '10-20%',
        severity: 'moderate',
      },
      {
        name: 'Osteomyelitis Persistence',
        description: 'Bone infection not completely cleared',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'major',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Positioning',
        recommendation: 'Strict bed rest with no pressure on surgical site',
        duration: '3-6 weeks',
        importance: 'essential',
      },
      {
        category: 'Pressure Relief',
        recommendation: 'Special pressure-relieving mattress and cushions',
        duration: 'Permanent',
        importance: 'essential',
      },
      {
        category: 'Turning',
        recommendation: 'Position changes every 2 hours once allowed',
        duration: 'Permanent',
        importance: 'essential',
      },
      {
        category: 'Nutrition',
        recommendation: 'High protein, high calorie diet with vitamin C and zinc',
        duration: '3-6 months',
        importance: 'essential',
      },
      {
        category: 'Skin Care',
        recommendation: 'Keep skin clean and moisturized; inspect daily',
        duration: 'Permanent',
        importance: 'essential',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Improve nutrition before surgery',
        importance: 'critical',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Stop smoking completely',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Remain in prescribed position without moving',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Gradual return to sitting as directed by surgeon',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Regular pressure relief and position changes',
        importance: 'critical',
      },
    ],
    followUpSchedule: [
      'Daily: Flap monitoring while in hospital',
      '2 weeks: First outpatient check after discharge',
      '4-6 weeks: Gradual sitting protocol begins',
      '3 months: Full healing assessment',
      '6-12 months: Long-term follow-up',
    ],
    warningSignsToReport: [
      'Flap changing color (pale, blue, or dark)',
      'Increasing swelling or pain at surgical site',
      'Wound edges separating',
      'Fever or chills',
      'Discharge from wound',
    ],
    alternativeTreatments: [
      'Conservative wound care (stage I-II ulcers)',
      'Negative pressure wound therapy (NPWT)',
      'Skin grafting (shallow wounds)',
      'Collagen dressings and growth factors',
    ],
    riskOfNotTreating: 'Untreated pressure sores can become life-threatening due to sepsis, osteomyelitis, or protein loss. They significantly impact quality of life and can prevent rehabilitation.',
  },

  // CONTRACTURE RELEASE
  {
    procedureId: 'RECON-001',
    procedureName: 'Contracture Release Surgery',
    category: 'Reconstructive Surgery',
    overview: 'Contracture release surgery involves cutting through or removing scar tissue that has caused tightening of the skin, muscles, or joints. This is often combined with skin grafting or flap coverage to prevent recurrence and restore function.',
    aims: [
      'Release tight scar tissue restricting movement',
      'Restore range of motion to affected joint',
      'Improve function and independence',
      'Prevent further joint damage',
      'Improve appearance where possible',
    ],
    indications: [
      'Post-burn scar contractures',
      'Post-traumatic contractures',
      'Congenital contractures',
      'Dupuytren\'s contracture',
      'Contractures limiting function or causing deformity',
    ],
    anesthesiaTypes: ['general', 'regional', 'local'],
    preferredAnesthesia: 'general',
    anesthesiaDescription: 'Usually performed under general anesthesia for extensive releases. Regional blocks may be used for hand or arm contractures. Local anesthesia suitable for minor releases.',
    expectedOutcomes: [
      'Improved range of motion',
      'Better function of affected area',
      'Reduced pain if present',
      'May require intensive physiotherapy post-operatively',
    ],
    successRate: '80-95% achieve significant improvement in range of motion',
    healingTime: '3-6 weeks for wound healing; 3-6 months for full rehabilitation',
    hospitalStay: '1-5 days depending on extent of surgery',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Recurrence',
        description: 'Contracture may recur if physiotherapy not followed',
        likelihood: 'common',
        percentage: '10-30%',
        severity: 'moderate',
      },
      {
        name: 'Skin Graft Failure',
        description: 'If grafting used, graft may not take completely',
        likelihood: 'uncommon',
        percentage: '5-15%',
        severity: 'moderate',
      },
      {
        name: 'Nerve Damage',
        description: 'Nearby nerves may be injured during release',
        likelihood: 'uncommon',
        percentage: '2-5%',
        severity: 'moderate',
      },
      {
        name: 'Joint Stiffness',
        description: 'New stiffness may develop without proper therapy',
        likelihood: 'common',
        percentage: '10-20%',
        severity: 'moderate',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Physiotherapy',
        recommendation: 'Intensive daily exercises and stretching',
        duration: '3-6 months minimum',
        importance: 'essential',
      },
      {
        category: 'Splinting',
        recommendation: 'Wear splint as instructed, often at night',
        duration: '3-12 months',
        importance: 'essential',
      },
      {
        category: 'Pressure Garments',
        recommendation: 'Wear pressure garments for scar management',
        duration: '6-12 months',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Attend physiotherapy assessment',
        importance: 'important',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Maintain splint position as instructed',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend all physiotherapy sessions without fail',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Continue home exercises as instructed',
        importance: 'critical',
      },
    ],
    followUpSchedule: [
      '1 week: Wound check and initial therapy',
      '2-3 weeks: Suture removal and therapy progression',
      '6 weeks: Range of motion assessment',
      '3 months: Progress review',
      '6-12 months: Long-term outcome assessment',
    ],
    warningSignsToReport: [
      'Severe pain not controlled by medication',
      'Numbness or tingling in fingers/toes',
      'Signs of infection',
      'Loss of range of motion gained after surgery',
    ],
    alternativeTreatments: [
      'Physiotherapy alone (mild contractures)',
      'Serial casting or splinting',
      'Steroid injections (some contractures)',
      'Observation if minimal functional limitation',
    ],
    riskOfNotTreating: 'Untreated contractures typically worsen over time, leading to permanent joint stiffness, deformity, pain, and loss of function.',
  },

  // SYNDACTYLY RELEASE
  {
    procedureId: 'CONGEN-002',
    procedureName: 'Syndactyly Release',
    category: 'Congenital Hand Surgery',
    overview: 'Syndactyly release is surgery to separate fingers or toes that are joined together from birth. The surgery creates individual digits and often requires skin grafts to cover the separated surfaces.',
    aims: [
      'Separate joined digits',
      'Create functional, independent fingers/toes',
      'Improve hand/foot function',
      'Achieve acceptable cosmetic appearance',
      'Allow normal growth and development',
    ],
    indications: [
      'Simple syndactyly (skin only)',
      'Complex syndactyly (bone/joint involvement)',
      'Complete or incomplete webbing',
      'Syndactyly affecting function or development',
    ],
    anesthesiaTypes: ['general'],
    preferredAnesthesia: 'general',
    anesthesiaDescription: 'Always performed under general anesthesia in children. The surgery is usually done between 6 months and 2 years of age for hand syndactyly.',
    expectedOutcomes: [
      'Separate, functional digits',
      'Improved grip and fine motor function',
      'Normal appearance (scars will fade)',
      'May need revision surgery as child grows',
    ],
    successRate: '90-95% good functional outcome',
    healingTime: '4-6 weeks for initial healing; months for final appearance',
    hospitalStay: 'Usually day surgery or 1 night',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Skin Graft Failure',
        description: 'Graft may not take, requiring repeat grafting',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'moderate',
      },
      {
        name: 'Web Creep',
        description: 'Web space migrating distally over time',
        likelihood: 'common',
        percentage: '10-20%',
        severity: 'minor',
      },
      {
        name: 'Finger Deviation',
        description: 'Finger may bend to one side during growth',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'moderate',
      },
      {
        name: 'Need for Revision',
        description: 'Additional surgery may be needed as child grows',
        likelihood: 'common',
        percentage: '15-30%',
        severity: 'minor',
      },
      {
        name: 'Scar Contracture',
        description: 'Scarring may cause tightness requiring revision',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'moderate',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Hand Protection',
        recommendation: 'Protect hand from injury; no rough play',
        duration: '6-8 weeks',
        importance: 'essential',
      },
      {
        category: 'Dressing Care',
        recommendation: 'Keep dressings clean and dry',
        duration: '2-3 weeks',
        importance: 'essential',
      },
      {
        category: 'Therapy',
        recommendation: 'Hand therapy exercises as directed',
        duration: 'As prescribed',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Ensure child is healthy before surgery',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Keep child calm and prevent scratching at dressing',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend all follow-up appointments',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Monitor hand function and growth',
        importance: 'important',
      },
    ],
    followUpSchedule: [
      '1 week: First dressing change',
      '2-3 weeks: Wound check and therapy start',
      '6 weeks: Hand function assessment',
      '3-6 months: Progress review',
      'Annually: Monitor for complications during growth',
    ],
    warningSignsToReport: [
      'Fever',
      'Increasing pain or swelling',
      'Discharge or bad smell from dressing',
      'Fingers changing color (blue, white, or dark)',
      'Splint coming loose',
    ],
    alternativeTreatments: [
      'Observation (if minimal functional impact)',
      'Prosthetic or orthotic devices (rare)',
    ],
    riskOfNotTreating: 'Untreated syndactyly may affect hand function, grip, and fine motor skills. It can also cause psychological distress. Delay in surgery may lead to finger deviation during growth.',
  },

  // WOUND EXCISION AND GRAFTING
  {
    procedureId: 'WOUND-004',
    procedureName: 'Wound Excision and Skin Grafting',
    category: 'Wound Care Surgery',
    overview: 'This procedure involves surgically removing unhealthy wound tissue (excision) and immediately covering the wound with a skin graft taken from another part of your body. This accelerates healing for wounds that cannot close on their own.',
    aims: [
      'Remove infected or non-viable tissue',
      'Provide immediate wound coverage',
      'Accelerate wound healing',
      'Reduce infection risk',
      'Minimize hospitalization time',
    ],
    indications: [
      'Chronic wounds not healing with conservative care',
      'Traumatic wounds with tissue loss',
      'Post-burn wounds requiring coverage',
      'Wounds with healthy granulation tissue ready for grafting',
      'Ulcers (diabetic, venous, arterial)',
    ],
    anesthesiaTypes: ['general', 'spinal', 'regional'],
    preferredAnesthesia: 'spinal',
    anesthesiaDescription: 'Usually performed under spinal or general anesthesia depending on wound location. Regional blocks may be used for extremity wounds.',
    expectedOutcomes: [
      'Wound covered and protected',
      'Faster healing than secondary intention',
      'Reduced infection risk',
      'Graft takes in 5-7 days if successful',
    ],
    successRate: '80-95% graft take with proper wound bed preparation',
    healingTime: '3-4 weeks for graft to mature; 2-3 months for final appearance',
    hospitalStay: '3-7 days (to monitor graft take)',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Graft Failure',
        description: 'Graft may not take due to infection, hematoma, or poor blood supply',
        likelihood: 'uncommon',
        percentage: '5-20%',
        severity: 'moderate',
      },
      {
        name: 'Donor Site Problems',
        description: 'Pain, infection, or delayed healing at donor site',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'minor',
      },
      {
        name: 'Graft Contracture',
        description: 'Graft may shrink causing tightness',
        likelihood: 'common',
        percentage: '10-30%',
        severity: 'moderate',
      },
      {
        name: 'Poor Cosmetic Result',
        description: 'Color mismatch, uneven texture, or obvious scarring',
        likelihood: 'common',
        percentage: '20-40%',
        severity: 'minor',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Immobilization',
        recommendation: 'Keep grafted area completely still',
        duration: '5-7 days',
        importance: 'essential',
      },
      {
        category: 'Elevation',
        recommendation: 'Keep grafted limb elevated',
        duration: '1-2 weeks',
        importance: 'essential',
      },
      {
        category: 'Donor Site Care',
        recommendation: 'Keep donor site dressing dry and intact',
        duration: '2-3 weeks',
        importance: 'essential',
      },
      {
        category: 'Sun Protection',
        recommendation: 'Protect grafted area from sun',
        duration: '1-2 years',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Ensure wound is clean and infection-free',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Absolute immobility of grafted area',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend dressing changes as scheduled',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Moisturize and protect grafted skin',
        importance: 'helpful',
      },
    ],
    followUpSchedule: [
      'Day 5-7: First graft inspection (critical)',
      '2 weeks: Graft assessment and ongoing care',
      '4 weeks: Donor and recipient site check',
      '3 months: Final healing assessment',
    ],
    warningSignsToReport: [
      'Graft looking dark, blue, or pale',
      'Foul smell from under dressing',
      'Fever',
      'Increasing pain',
      'Fluid leaking from graft edges',
    ],
    alternativeTreatments: [
      'Continued dressing changes (slower healing)',
      'Negative pressure wound therapy',
      'Skin substitutes or biological dressings',
      'Allow wound to heal by secondary intention',
    ],
    riskOfNotTreating: 'Without grafting, wounds heal slowly by scarring from the edges, leading to prolonged hospitalization, increased infection risk, and poorer cosmetic and functional outcomes.',
  },

  // LIPOMA EXCISION
  {
    procedureId: 'TUMOR-001',
    procedureName: 'Lipoma Excision',
    category: 'Soft Tissue Surgery',
    overview: 'A lipoma is a benign (non-cancerous) fatty tumor that grows slowly under the skin. Lipoma excision is a surgical procedure to remove the lipoma completely, usually through a small incision.',
    aims: [
      'Complete removal of the lipoma',
      'Confirm benign nature through laboratory analysis',
      'Relieve symptoms if present (pain, pressure)',
      'Improve cosmetic appearance',
      'Prevent further growth',
    ],
    indications: [
      'Lipoma causing pain or discomfort',
      'Rapidly growing lump (to rule out malignancy)',
      'Cosmetically unacceptable appearance',
      'Lipoma pressing on nerves or structures',
      'Uncertain diagnosis requiring tissue analysis',
    ],
    anesthesiaTypes: ['local', 'sedation'],
    preferredAnesthesia: 'local',
    anesthesiaDescription: 'Most lipomas are removed under local anesthesia with injection around the lump. Large or deep lipomas may require sedation or general anesthesia.',
    expectedOutcomes: [
      'Complete removal of the lipoma',
      'Minimal scarring (usually a thin line)',
      'Resolution of symptoms',
      'Histology confirming benign nature',
    ],
    successRate: '95-99% complete removal with low recurrence',
    healingTime: '2-4 weeks for wound healing',
    hospitalStay: 'Day surgery (go home same day)',
    generalComplications: generalSurgicalComplications.filter(c => c.severity !== 'life_threatening'),
    specificComplications: [
      {
        name: 'Recurrence',
        description: 'Lipoma may regrow if not completely removed',
        likelihood: 'rare',
        percentage: '1-3%',
        severity: 'minor',
      },
      {
        name: 'Seroma',
        description: 'Fluid collection in the space left by lipoma',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'minor',
      },
      {
        name: 'Contour Defect',
        description: 'Visible depression or irregularity after removal',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'minor',
      },
      {
        name: 'Nerve Damage',
        description: 'Numbness near the scar (usually temporary)',
        likelihood: 'uncommon',
        percentage: '2-5%',
        severity: 'minor',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Activity',
        recommendation: 'Avoid strenuous activity involving the area',
        duration: '1-2 weeks',
        importance: 'recommended',
      },
      {
        category: 'Wound Care',
        recommendation: 'Keep wound clean and dry',
        duration: '1-2 weeks',
        importance: 'essential',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Inform surgeon of blood thinners or allergies',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Rest the area and apply ice if instructed',
        importance: 'helpful',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend wound check appointment',
        importance: 'important',
      },
    ],
    followUpSchedule: [
      '7-14 days: Wound check and suture removal',
      '4 weeks: Final check if no concerns',
      'Histology results: Usually available at first follow-up',
    ],
    warningSignsToReport: [
      'Increasing swelling or pain',
      'Redness spreading from wound',
      'Fever',
      'Wound opening or discharge',
    ],
    alternativeTreatments: [
      'Observation (if asymptomatic)',
      'Liposuction (for very large, soft lipomas)',
      'Steroid injection (shrinks some lipomas)',
    ],
    riskOfNotTreating: 'Lipomas are benign and do not become cancer. However, they may continue to grow slowly and become more difficult to remove. Some lipomas cause pain or pressure symptoms.',
  },

  // INCISIONAL BIOPSY FOR SKIN MALIGNANCIES
  {
    procedureId: 'TUMOR-002',
    procedureName: 'Incisional Biopsy for Skin Malignancy',
    category: 'Oncology Surgery',
    overview: 'An incisional biopsy removes a small portion of a suspicious skin lesion for laboratory analysis to determine if cancer is present and what type. This information guides treatment planning.',
    aims: [
      'Obtain tissue for accurate diagnosis',
      'Determine the type and grade of cancer',
      'Plan appropriate treatment based on results',
      'Stage the disease for prognosis',
    ],
    indications: [
      'Large skin lesion where complete removal is difficult',
      'Suspected melanoma requiring depth assessment',
      'Lesion on cosmetically sensitive area',
      'Need for diagnosis before definitive surgery',
      'Suspected skin lymphoma or unusual tumor',
    ],
    anesthesiaTypes: ['local'],
    preferredAnesthesia: 'local',
    anesthesiaDescription: 'Performed under local anesthesia. The injection may sting briefly, then the area becomes numb for the procedure.',
    expectedOutcomes: [
      'Accurate tissue diagnosis',
      'Results typically available in 5-7 days',
      'Clear information to plan definitive treatment',
      'Small wound that heals in 1-2 weeks',
    ],
    successRate: '95%+ achieve diagnostic sample',
    healingTime: '1-2 weeks for biopsy site healing',
    hospitalStay: 'Outpatient (office procedure)',
    generalComplications: generalSurgicalComplications.filter(c => c.name !== 'Deep Vein Thrombosis (DVT)' && c.name !== 'Anesthetic Complications'),
    specificComplications: [
      {
        name: 'Non-diagnostic Sample',
        description: 'Sample may not be adequate, requiring repeat biopsy',
        likelihood: 'rare',
        percentage: '2-5%',
        severity: 'minor',
      },
      {
        name: 'Tumor Spread (theoretical)',
        description: 'Very rare concern about spreading cancer cells',
        likelihood: 'rare',
        percentage: '<1%',
        severity: 'moderate',
      },
      {
        name: 'Delayed Wound Healing',
        description: 'If cancer is present, healing may be affected',
        likelihood: 'uncommon',
        percentage: '5-10%',
        severity: 'minor',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Wound Care',
        recommendation: 'Keep biopsy site clean and covered',
        duration: '1-2 weeks',
        importance: 'essential',
      },
      {
        category: 'Activity',
        recommendation: 'Avoid activities that stretch or stress the wound',
        duration: '1 week',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Inform doctor of all medications especially blood thinners',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend results appointment to discuss findings',
        importance: 'critical',
      },
    ],
    followUpSchedule: [
      '5-7 days: Receive histology results',
      '1-2 weeks: Wound check and treatment planning',
      'Further appointments depend on diagnosis',
    ],
    warningSignsToReport: [
      'Significant bleeding not stopping with pressure',
      'Signs of infection (redness, swelling, pus)',
      'Fever',
      'Wound not healing',
    ],
    alternativeTreatments: [
      'Excisional biopsy (remove entire lesion)',
      'Punch biopsy (smaller sample)',
      'Shave biopsy (superficial lesions)',
      'Fine needle aspiration (some deep lesions)',
    ],
    riskOfNotTreating: 'Without biopsy, the diagnosis cannot be confirmed. This may delay treatment of a potentially curable cancer, allowing it to grow or spread.',
  },

  // MELANOMA WIDE LOCAL EXCISION
  {
    procedureId: 'TUMOR-003',
    procedureName: 'Melanoma Wide Local Excision',
    category: 'Oncology Surgery',
    overview: 'Wide local excision is the standard treatment for melanoma. It removes the melanoma along with a margin of normal skin around it to ensure all cancer cells are eliminated. The margin size depends on the thickness of the melanoma.',
    aims: [
      'Completely remove all melanoma cells',
      'Achieve clear surgical margins',
      'Reduce risk of local recurrence',
      'May be combined with sentinel lymph node biopsy',
      'Provide tissue for detailed staging',
    ],
    indications: [
      'Confirmed melanoma on biopsy',
      'All stages of primary melanoma',
      'Melanoma in situ (very early stage)',
      'Recurrent melanoma at primary site',
    ],
    anesthesiaTypes: ['local', 'general', 'spinal'],
    preferredAnesthesia: 'local',
    anesthesiaDescription: 'Small melanomas on accessible areas can be removed under local anesthesia. Larger excisions or those requiring sentinel node biopsy need general anesthesia.',
    expectedOutcomes: [
      'Complete removal with clear margins',
      'Definitive histology report with staging',
      'Wound may require skin graft or flap',
      'Basis for any further treatment decisions',
    ],
    successRate: '90-99% local control with appropriate margins',
    healingTime: '2-4 weeks for primary closure; 4-6 weeks if grafted',
    hospitalStay: 'Day surgery to 2-3 days (if grafting needed)',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Positive Margins',
        description: 'Cancer cells at edge of specimen requiring re-excision',
        likelihood: 'uncommon',
        percentage: '3-10%',
        severity: 'moderate',
      },
      {
        name: 'Lymphedema',
        description: 'Swelling if lymph nodes are also removed',
        likelihood: 'uncommon',
        percentage: '5-15%',
        severity: 'moderate',
      },
      {
        name: 'Numbness',
        description: 'Permanent numbness around scar',
        likelihood: 'common',
        percentage: '20-50%',
        severity: 'minor',
      },
      {
        name: 'Local Recurrence',
        description: 'Melanoma returning at or near surgical site',
        likelihood: 'rare',
        percentage: '2-5%',
        severity: 'major',
      },
      {
        name: 'Functional Limitation',
        description: 'Restricted movement if near joint (rare)',
        likelihood: 'rare',
        percentage: '1-5%',
        severity: 'moderate',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Sun Protection',
        recommendation: 'Strict sun protection and regular skin checks',
        duration: 'Lifelong',
        importance: 'essential',
      },
      {
        category: 'Wound Care',
        recommendation: 'Careful wound care as instructed',
        duration: '2-4 weeks',
        importance: 'essential',
      },
      {
        category: 'Activity',
        recommendation: 'Avoid stretching or stressing the wound',
        duration: '2-4 weeks',
        importance: 'essential',
      },
      {
        category: 'Skin Monitoring',
        recommendation: 'Monthly self-examination of all skin',
        duration: 'Lifelong',
        importance: 'essential',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Discuss margin requirements and closure options',
        importance: 'important',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Inform team of any new symptoms or lesions',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend to receive histology results and staging',
        importance: 'critical',
      },
      {
        phase: 'long_term',
        responsibility: 'Regular follow-up appointments for surveillance',
        importance: 'critical',
      },
    ],
    followUpSchedule: [
      '1-2 weeks: Wound check and histology results',
      '3 months: First surveillance visit',
      '6 months: Ongoing surveillance',
      'Years 1-5: Regular dermatology follow-up (3-6 monthly)',
      'Lifelong: Annual skin checks',
    ],
    warningSignsToReport: [
      'Any new lump or skin change anywhere',
      'Signs of wound infection',
      'Swelling in lymph node areas',
      'Unexplained weight loss or fatigue',
      'Any concerning symptoms',
    ],
    alternativeTreatments: [
      'Mohs surgery (for specific locations like face)',
      'Immunotherapy (for advanced disease)',
      'Radiation (rarely, if surgery not possible)',
    ],
    riskOfNotTreating: 'Melanoma is a potentially deadly cancer that can spread to lymph nodes and organs. Early complete excision offers the best chance of cure. Delayed treatment significantly worsens prognosis.',
  },

  // TRAUMA & WOUND REPAIR: LACERATION REPAIR (scalp, neck, trunk, limbs, foot, perineum)
  {
    procedureId: 'TRAUMA-001',
    procedureName: 'Laceration Repair (Cleaning and Stitching of a Cut)',
    category: 'Trauma & Wound Repair',
    overview: 'A laceration is a cut or tear in the skin. The wound is numbed, cleaned thoroughly, checked for damage to deeper parts (tendons, nerves, blood vessels, joints) and for anything left inside, and then closed with stitches, staples, skin glue or paper strips. Dirty wounds, bites and late wounds may be cleaned and left open for a few days before closing.',
    aims: [
      'Clean the wound to prevent infection',
      'Find and repair any injured deeper structure',
      'Close the wound so it heals quickly with a neat scar',
    ],
    indications: [
      'A cut that gapes, is deep or longer than about 1 cm',
      'A cut over a joint, on the scalp, neck, trunk, limbs, foot or genital area',
      'A wound with dirt, glass or another foreign body in it',
    ],
    anesthesiaTypes: ['local', 'regional', 'general'],
    preferredAnesthesia: 'local',
    anesthesiaDescription: 'Most cuts are repaired under local anaesthetic injected around the wound. A nerve block numbs a larger area. Children, and deep or complicated wounds, may need a general anaesthetic.',
    expectedOutcomes: [
      'A closed wound that heals in 1 to 2 weeks',
      'A scar that is red at first and fades over 12 to 18 months',
    ],
    successRate: 'Most simple lacerations heal without problems; wound infection occurs in about 1 to 5%',
    healingTime: '1-2 weeks for the skin; 12-18 months for the scar to mature',
    hospitalStay: 'Usually outpatient (day case); admission for deep injuries needing an operation',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      { name: 'Missed deep injury', description: 'An injured tendon, nerve or vessel noticed later as weakness or numbness', likelihood: 'uncommon', percentage: '1-5%', severity: 'moderate' },
      { name: 'Retained foreign body', description: 'A small piece of glass or dirt left in the wound, causing pain or infection', likelihood: 'uncommon', percentage: '1-5%', severity: 'minor' },
      { name: 'Hair loss along a scalp scar', description: 'A thin line without hair along a scalp scar', likelihood: 'uncommon', percentage: '1-5%', severity: 'minor' },
    ],
    lifestyleChanges: [
      { category: 'Wound care', recommendation: 'Keep the wound clean and dry for 48 hours, then wash gently and pat dry', duration: 'Until healed', importance: 'essential' },
      { category: 'Activity', recommendation: 'Avoid stretching or heavy use of the injured part until the stitches are out', duration: '1-2 weeks', importance: 'recommended' },
      { category: 'Sun protection', recommendation: 'Protect the scar from the sun with clothing or sunscreen', duration: '6-12 months', importance: 'recommended' },
    ],
    patientResponsibilities: [
      { phase: 'immediate_post_op', responsibility: 'Keep the injured part raised to reduce swelling', importance: 'important' },
      { phase: 'recovery', responsibility: 'Come back on the day given to have the stitches removed', importance: 'critical' },
      { phase: 'recovery', responsibility: 'Complete the tetanus (and, after a bite, rabies) injections', importance: 'critical' },
      { phase: 'long_term', responsibility: 'Massage the healed scar and protect it from the sun', importance: 'helpful' },
    ],
    followUpSchedule: [
      '2-3 days: Wound check (and closure of a wound left open)',
      'Stitch removal: face 5 days, scalp and neck 7-10 days, trunk and limbs 10-14 days, sole of the foot about 14 days',
      '3 months: Scar review if needed',
    ],
    warningSignsToReport: [
      'Increasing pain, redness, swelling or pus from the wound',
      'Fever or feeling unwell',
      'Numbness, weakness, coldness or paleness beyond the wound',
      'Bleeding that does not stop with firm pressure',
    ],
    alternativeTreatments: [
      'Healing by itself with dressings (slower, wider scar)',
      'Cleaning now and closing in a few days (delayed primary closure)',
      'Skin glue or paper strips for small, clean cuts',
    ],
    riskOfNotTreating: 'An uncleaned, unrepaired cut is more likely to become infected and heals slowly with a wider scar; an injury to a tendon, nerve or blood vessel underneath may be missed and cause permanent loss of function.',
  },

  // TRAUMA & WOUND REPAIR: FACIAL LACERATION REPAIR
  {
    procedureId: 'TRAUMA-002',
    procedureName: 'Facial Laceration Repair',
    category: 'Trauma & Wound Repair',
    overview: 'A cut on the face (eyelid, nose, lip, ear, cheek, eyebrow, forehead, chin or inside the mouth) is cleaned and repaired carefully in layers with very fine stitches, lining up the edges of the lip, eyelid, nostril and eyebrow exactly. Before the repair the nerves that move the face, the tear duct, the saliva duct and the eye are checked.',
    aims: [
      'Restore the normal shape of the face and its landmarks',
      'Repair any injured nerve, tear duct or saliva duct',
      'Give the neatest possible scar',
    ],
    indications: [
      'Cuts of the eyelid, nose, lip, ear, cheek, eyebrow, forehead or chin',
      'Cuts inside the mouth or of the tongue that gape or bleed',
      'Facial bites',
    ],
    anesthesiaTypes: ['local', 'regional', 'general'],
    preferredAnesthesia: 'local',
    anesthesiaDescription: 'Most facial cuts are repaired under local anaesthetic or a small nerve block. Young children and complex injuries may need a general anaesthetic.',
    expectedOutcomes: [
      'Stitches removed at about 5 days (eyelid margin and ear a little longer)',
      'A scar that fades and softens over 12 to 18 months',
    ],
    successRate: 'Facial wounds heal well because of the good blood supply; infection is uncommon',
    healingTime: '5-7 days for the skin; 12-18 months for the scar to mature',
    hospitalStay: 'Usually outpatient; admission for nerve, duct or eye injuries',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      { name: 'Step or notch at a landmark', description: 'A small step at the lip border, eyelid edge or nostril rim that may need a later correction', likelihood: 'uncommon', percentage: '1-5%', severity: 'minor' },
      { name: 'Eyelid turning out or watering eye', description: 'After eyelid injuries the lid can pull down or the eye can water', likelihood: 'uncommon', percentage: '1-5%', severity: 'moderate' },
      { name: 'Cauliflower ear', description: 'Blood collecting under the skin of the ear can cause permanent thickening', likelihood: 'uncommon', percentage: '1-5%', severity: 'moderate' },
      { name: 'Facial weakness or saliva leak', description: 'After deep cheek injuries, weakness of part of the face or a saliva leak can occur', likelihood: 'rare', percentage: '<1%', severity: 'major' },
    ],
    lifestyleChanges: [
      { category: 'Wound care', recommendation: 'Keep the wound clean and apply a thin layer of the ointment given, twice a day', duration: 'Until the stitches are out', importance: 'essential' },
      { category: 'Sun protection', recommendation: 'Protect the scar from the sun (hat, sunscreen)', duration: 'At least 6 months', importance: 'essential' },
      { category: 'Scar care', recommendation: 'Massage the healed scar and use silicone gel if advised', duration: '3-6 months', importance: 'recommended' },
    ],
    patientResponsibilities: [
      { phase: 'immediate_post_op', responsibility: 'Sleep with the head raised for the first nights to reduce swelling', importance: 'helpful' },
      { phase: 'recovery', responsibility: 'Come back at about 5 days to have the stitches removed', importance: 'critical' },
      { phase: 'recovery', responsibility: 'Keep the pressure pad on an injured ear until it is checked', importance: 'important' },
      { phase: 'long_term', responsibility: 'Wait 12 months before deciding on any scar revision', importance: 'helpful' },
    ],
    followUpSchedule: [
      '1-2 days: Check of an ear or nose pad when used',
      '5 days: Stitch removal',
      '3 months and 12 months: Scar review',
    ],
    warningSignsToReport: [
      'Increasing pain, redness, swelling or pus from the wound',
      'Blurred vision, a painful red eye, or an eye that will not close',
      'Weakness of part of the face, or fluid leaking from a cheek wound when eating',
      'A swollen, hot or very painful ear',
    ],
    alternativeTreatments: [
      'Skin glue or paper strips for small, clean, low-tension cuts',
      'Healing by itself (gives a worse scar on the face)',
    ],
    riskOfNotTreating: 'An unrepaired facial cut heals with a wider, more visible scar and can distort the eyelid, lip or nose; injuries to the facial nerve, tear duct or saliva duct are best repaired within the first days and are harder to treat later.',
  },

  // TRAUMA & WOUND REPAIR: HAND, FINGERTIP AND NAIL BED
  {
    procedureId: 'TRAUMA-003',
    procedureName: 'Hand, Fingertip and Nail Bed Repair',
    category: 'Trauma & Wound Repair',
    overview: 'Cuts of the hand and fingers are cleaned and every tendon, nerve and blood vessel is checked before closing. A nail bed injury is repaired after removing the nail, which is then put back to protect the repair. A fingertip injury is treated with dressings, a small flap of nearby skin, or by tidying and closing the tip.',
    aims: [
      'Keep the hand and fingers moving and feeling normally',
      'Restore the fingertip and allow a normal nail to grow',
      'Prevent infection and stiffness',
    ],
    indications: [
      'Cuts of the palm, back of the hand, fingers or thumb',
      'Nail bed injuries and crushed fingertips',
      'Fingertip amputations',
    ],
    anesthesiaTypes: ['local', 'regional', 'general'],
    preferredAnesthesia: 'local',
    anesthesiaDescription: 'A finger (digital) block or a wrist block numbs the hand; local anaesthetic with adrenaline is safe in the fingers. Children may need a general anaesthetic.',
    expectedOutcomes: [
      'Stitches out at 10 to 14 days',
      'A new nail grows over about 6 months after a nail bed repair',
      'Fingertip sensitivity and cold intolerance usually improve over 1 to 2 years',
    ],
    successRate: 'Most hand cuts with intact tendons and nerves heal with full function',
    healingTime: '2 weeks for the skin; 6 months for a new nail',
    hospitalStay: 'Usually outpatient (day case)',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      { name: 'Stiffness', description: 'Fingers can become stiff, especially after a crush; exercises help', likelihood: 'common', percentage: '5-20%', severity: 'moderate' },
      { name: 'Nail deformity', description: 'The new nail can be split, ridged or curved', likelihood: 'common', percentage: '5-20%', severity: 'minor' },
      { name: 'Cold intolerance and tender tip', description: 'The fingertip can ache in the cold and feel tender', likelihood: 'common', percentage: '5-20%', severity: 'minor' },
    ],
    lifestyleChanges: [
      { category: 'Elevation', recommendation: 'Keep the hand raised above the heart for 48 hours', duration: '48 hours', importance: 'essential' },
      { category: 'Movement', recommendation: 'Move the uninjured fingers from the first day', duration: 'Until healed', importance: 'essential' },
      { category: 'Work', recommendation: 'Avoid heavy or dirty manual work until the wound has healed', duration: '2-3 weeks', importance: 'recommended' },
    ],
    patientResponsibilities: [
      { phase: 'immediate_post_op', responsibility: 'Remove rings from the injured hand', importance: 'critical' },
      { phase: 'recovery', responsibility: 'Keep the dressing or splint clean and dry', importance: 'important' },
      { phase: 'recovery', responsibility: 'Come back at 10 to 14 days for stitch removal', importance: 'critical' },
      { phase: 'long_term', responsibility: 'Do the hand exercises you are given', importance: 'important' },
    ],
    followUpSchedule: [
      '3-5 days: Wound check and start of hand movement',
      '10-14 days: Stitch removal',
      '6 weeks and 6 months: Movement, nail growth and scar',
    ],
    warningSignsToReport: [
      'The finger becomes cold, pale or blue',
      'Increasing pain, swelling, redness or pus',
      'The finger swells like a sausage and hurts when straightened',
    ],
    alternativeTreatments: [
      'Dressings alone for small fingertip injuries (healing by itself)',
      'Shortening and closing the fingertip instead of a flap',
    ],
    riskOfNotTreating: 'An unrepaired hand wound can become infected and stiff; a missed tendon or nerve injury causes lasting weakness or numbness, and an unrepaired nail bed often leads to a deformed nail.',
  },

  // TRAUMA & WOUND REPAIR: BITE WOUNDS
  {
    procedureId: 'TRAUMA-004',
    procedureName: 'Bite Wound Management (Animal or Human Bite)',
    category: 'Trauma & Wound Repair',
    overview: 'A bite wound is washed with soap and running water for 15 minutes, cleaned, and any dead tissue removed. Bites on the face are usually stitched straight away; bites on the hand or foot, human bites and late bites are often left open for a few days to lower the risk of infection. After an animal bite you need rabies vaccine (and sometimes an immunoglobulin injection into the wound); after a human bite, blood tests may be offered.',
    aims: [
      'Prevent infection of the bite',
      'Prevent rabies after an animal bite',
      'Close the wound safely to give a good scar',
    ],
    indications: [
      'Dog, cat, monkey, bat or other animal bites',
      'Human bites, including a knuckle injury from a punch to the teeth',
    ],
    anesthesiaTypes: ['local', 'regional', 'general'],
    preferredAnesthesia: 'local',
    anesthesiaDescription: 'Most bites are cleaned under local anaesthetic. A knuckle (fight bite) injury or a deep hand bite is washed out in theatre.',
    expectedOutcomes: [
      'A clean wound, closed now or a few days later',
      'Protection against rabies when the full vaccine course is completed',
    ],
    successRate: 'Prompt cleaning and antibiotics prevent most bite infections; rabies vaccine is almost always effective when given on time and completed',
    healingTime: '1-3 weeks',
    hospitalStay: 'Usually outpatient; admission for hand infections or joint washouts',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      { name: 'Bite infection', description: 'Bites carry germs from the mouth and become infected more often than other cuts', likelihood: 'common', percentage: '5-20%', severity: 'moderate' },
      { name: 'Joint or tendon infection', description: 'A bite over a knuckle or finger can infect the joint or tendon sheath and needs an operation', likelihood: 'uncommon', percentage: '1-5%', severity: 'major' },
    ],
    lifestyleChanges: [
      { category: 'Vaccines', recommendation: 'Attend every rabies vaccine appointment on the dates given', duration: 'Until the course is complete', importance: 'essential' },
      { category: 'Elevation', recommendation: 'Keep a bitten hand or foot raised', duration: '2-3 days', importance: 'essential' },
    ],
    patientResponsibilities: [
      { phase: 'immediate_post_op', responsibility: 'Take every dose of the antibiotic', importance: 'critical' },
      { phase: 'recovery', responsibility: 'Come back the same day if the bite becomes red, swollen or painful', importance: 'critical' },
      { phase: 'recovery', responsibility: 'Report the animal and keep it observed for 10 days if possible', importance: 'important' },
    ],
    followUpSchedule: [
      '24-48 hours: Bite check for infection',
      'Days 3, 7 (and later per schedule): Rabies vaccine doses and wound review',
      '10-14 days: Stitch removal',
    ],
    warningSignsToReport: [
      'Increasing pain, redness, swelling or pus, or red streaks spreading from the bite',
      'Fever or feeling unwell',
      'Tingling at the bite, fever, or fear of water after an animal bite',
    ],
    alternativeTreatments: [
      'Leaving the wound open to heal by itself (larger scar)',
    ],
    riskOfNotTreating: 'Uncleaned bites often become infected and the infection can spread to joints, tendons, bone or the blood; without vaccine after an animal bite, rabies — which is fatal — can develop.',
  },
];

// Mapping from surgical fee procedure names to education IDs
const procedureNameToEducationId: Record<string, string> = {
  // Trauma & wound repair (first, so "hand laceration" is not matched by "hand")
  'eyelid laceration': 'TRAUMA-002',
  'nose laceration': 'TRAUMA-002',
  'ear laceration': 'TRAUMA-002',
  'lip laceration': 'TRAUMA-002',
  'facial laceration': 'TRAUMA-002',
  'ear haematoma': 'TRAUMA-002',
  'septal haematoma': 'TRAUMA-002',
  'nail bed': 'TRAUMA-003',
  'fingertip': 'TRAUMA-003',
  'bite wound': 'TRAUMA-004',
  'fight bite': 'TRAUMA-004',
  'hand laceration': 'TRAUMA-003',
  'finger laceration': 'TRAUMA-003',
  'laceration': 'TRAUMA-001',
  'wound exploration': 'TRAUMA-001',
  'foreign body removal': 'TRAUMA-001',
  'degloving': 'WOUND-001',
  'traumatic wound debridement': 'WOUND-001',
  // Burns-related
  'split skin graft': 'BURNS-001',
  'skin graft': 'BURNS-001',
  'stsg': 'BURNS-001',
  'burn debridement': 'BURNS-001',
  'escharotomy': 'BURNS-001',
  // Wound care
  'wound debridement': 'WOUND-001',
  'wound closure': 'WOUND-001',
  'ulcer debridement': 'WOUND-001',
  'chronic wound': 'WOUND-001',
  'diabetic foot': 'WOUND-002',
  'diabetic ulcer': 'WOUND-002',
  'foot ulcer debridement': 'WOUND-002',
  'pressure sore': 'WOUND-003',
  'pressure ulcer': 'WOUND-003',
  'decubitus ulcer': 'WOUND-003',
  'bedsore': 'WOUND-003',
  'wound excision': 'WOUND-004',
  'wound grafting': 'WOUND-004',
  'excision and graft': 'WOUND-004',
  // NPWT
  'npwt': 'NPWT-001',
  'negative pressure': 'NPWT-001',
  'vac therapy': 'NPWT-001',
  // Scar revision & Contracture
  'scar revision': 'SCAR-001',
  'keloid': 'SCAR-001',
  'scar excision': 'SCAR-001',
  'z-plasty': 'SCAR-001',
  'contracture release': 'RECON-001',
  'contracture': 'RECON-001',
  'burn contracture': 'RECON-001',
  // Breast surgery
  'breast': 'BREAST-001',
  'mastectomy': 'BREAST-001',
  'breast reconstruction': 'BREAST-001',
  'breast reduction': 'BREAST-001',
  // Congenital
  'cleft lip': 'CONGEN-001',
  'cleft palate': 'CONGEN-001',
  'syndactyly': 'CONGEN-002',
  'syndactyly release': 'CONGEN-002',
  'webbed fingers': 'CONGEN-002',
  'webbed toes': 'CONGEN-002',
  'polydactyly': 'CONGEN-001',
  'congenital': 'CONGEN-001',
  // Hand surgery
  'hand': 'HAND-001',
  'carpal tunnel': 'HAND-001',
  'trigger finger': 'HAND-001',
  'tendon repair': 'HAND-001',
  'dupuytren': 'HAND-001',
  // Body contouring
  'abdominoplasty': 'BODY-001',
  'liposuction': 'BODY-001',
  'tummy tuck': 'BODY-001',
  'body contouring': 'BODY-001',
  // Limb surgery
  'ray amputation': 'LIMB-001',
  'toe amputation': 'LIMB-001',
  'metatarsal amputation': 'LIMB-001',
  'digital amputation': 'LIMB-001',
  'below knee amputation': 'LIMB-002',
  'bka': 'LIMB-002',
  'transtibial amputation': 'LIMB-002',
  'below-knee amputation': 'LIMB-002',
  'lower leg amputation': 'LIMB-002',
  // Tumor surgery
  'lipoma': 'TUMOR-001',
  'lipoma excision': 'TUMOR-001',
  'fatty tumor': 'TUMOR-001',
  'incisional biopsy': 'TUMOR-002',
  'skin biopsy': 'TUMOR-002',
  'punch biopsy': 'TUMOR-002',
  'skin malignancy': 'TUMOR-002',
  'melanoma': 'TUMOR-003',
  'melanoma excision': 'TUMOR-003',
  'wide local excision': 'TUMOR-003',
  'wide excision melanoma': 'TUMOR-003',
};

// Generate a generic procedure education based on complexity and name
function generateGenericProcedureEducation(procedureName: string, category: string = 'General Surgery'): ProcedureEducation {
  const isMinor = category.toLowerCase().includes('minor') || procedureName.toLowerCase().includes('excision') || procedureName.toLowerCase().includes('biopsy');
  const isMajor = category.toLowerCase().includes('major') || category.toLowerCase().includes('super');
  
  return {
    procedureId: `GEN-${Date.now()}`,
    procedureName: procedureName,
    category: category,
    overview: `${procedureName} is a surgical procedure that will be performed by your surgeon to address your specific medical condition. Your surgeon will explain the specific details of your case during your consultation.`,
    aims: [
      'Address your specific medical condition',
      'Improve your health and quality of life',
      'Minimize complications and promote healing',
      'Achieve the best possible surgical outcome',
    ],
    indications: [
      'As recommended by your surgeon based on your clinical assessment',
      'When conservative treatment has been unsuccessful or is not appropriate',
      'When surgical intervention offers the best outcome',
    ],
    anesthesiaTypes: isMinor ? ['local', 'sedation'] : ['general', 'regional', 'spinal'],
    preferredAnesthesia: isMinor ? 'local' : 'general',
    anesthesiaDescription: isMinor 
      ? 'This procedure may be performed under local anesthesia (numbing the area) with or without sedation to help you relax.'
      : 'This procedure is typically performed under general anesthesia where you will be completely asleep, or regional/spinal anesthesia depending on your case.',
    expectedOutcomes: [
      'Successful treatment of your condition',
      'Recovery time varies depending on the complexity of the procedure',
      'Your surgeon will discuss specific expected outcomes with you',
    ],
    successRate: 'Varies depending on specific condition and patient factors',
    healingTime: isMinor ? '1-2 weeks for initial healing' : isMajor ? '4-8 weeks for initial healing' : '2-4 weeks for initial healing',
    hospitalStay: isMinor ? 'Day case or overnight stay' : isMajor ? '3-7 days or longer' : '1-3 days depending on progress',
    generalComplications: generalSurgicalComplications,
    specificComplications: [
      {
        name: 'Procedure-specific complications',
        description: 'Your surgeon will discuss any specific risks related to your particular procedure',
        likelihood: 'uncommon',
        percentage: 'Varies',
        severity: 'moderate',
      },
    ],
    lifestyleChanges: [
      {
        category: 'Activity',
        recommendation: 'Avoid strenuous activity until cleared by your surgeon',
        duration: isMinor ? '1-2 weeks' : '4-6 weeks',
        importance: 'essential',
      },
      {
        category: 'Wound Care',
        recommendation: 'Keep surgical site clean and dry, follow dressing instructions',
        duration: 'Until wound is healed',
        importance: 'essential',
      },
      {
        category: 'Medications',
        recommendation: 'Take all prescribed medications as directed',
        importance: 'essential',
      },
      {
        category: 'Diet',
        recommendation: 'Maintain a healthy diet to promote healing',
        importance: 'recommended',
      },
    ],
    patientResponsibilities: [
      {
        phase: 'pre_operative',
        responsibility: 'Follow all pre-operative instructions including fasting requirements',
        importance: 'critical',
      },
      {
        phase: 'pre_operative',
        responsibility: 'Inform your surgeon of all medications including traditional/herbal remedies',
        importance: 'critical',
      },
      {
        phase: 'immediate_post_op',
        responsibility: 'Follow discharge instructions carefully',
        importance: 'critical',
      },
      {
        phase: 'recovery',
        responsibility: 'Attend all scheduled follow-up appointments',
        importance: 'important',
      },
      {
        phase: 'recovery',
        responsibility: 'Report any concerning symptoms immediately',
        importance: 'critical',
      },
    ],
    followUpSchedule: [
      isMinor ? 'Wound check at 7-10 days' : 'First follow-up at 1-2 weeks',
      'Subsequent visits as directed by your surgeon',
      'Contact clinic if any concerns arise before scheduled appointments',
    ],
    warningSignsToReport: [
      'Increasing pain not controlled by medications',
      'Fever above 38°C',
      'Increasing redness, swelling, or discharge from wound',
      'Bleeding that does not stop with pressure',
      'Any symptoms that concern you',
    ],
    alternativeTreatments: [
      'Conservative (non-surgical) management where appropriate',
      'Alternative surgical approaches may be available',
      'Discuss all options with your surgeon',
    ],
    riskOfNotTreating: 'Your surgeon will explain the specific risks of not proceeding with treatment based on your individual condition.',
  };
}

// Helper function to get procedure education by ID or name
export function getProcedureEducation(procedureIdOrName: string): ProcedureEducation | undefined {
  // First try exact ID match
  let education = procedureEducationDatabase.find(p => p.procedureId === procedureIdOrName);
  if (education) return education;
  
  // Try to find by exact procedure name
  education = procedureEducationDatabase.find(p => 
    p.procedureName.toLowerCase() === procedureIdOrName.toLowerCase()
  );
  if (education) return education;
  
  // Try fuzzy match on procedure name
  const lowerName = procedureIdOrName.toLowerCase();
  for (const [keyword, educationId] of Object.entries(procedureNameToEducationId)) {
    if (lowerName.includes(keyword)) {
      education = procedureEducationDatabase.find(p => p.procedureId === educationId);
      if (education) return education;
    }
  }
  
  // Try partial match on procedure name in database
  education = procedureEducationDatabase.find(p => 
    p.procedureName.toLowerCase().includes(lowerName) ||
    lowerName.includes(p.procedureName.toLowerCase())
  );
  if (education) return education;
  
  // If no match found, generate generic education
  return generateGenericProcedureEducation(procedureIdOrName);
}

// Helper function to get procedures by category
export function getProceduresByCategory(category: string): ProcedureEducation[] {
  return procedureEducationDatabase.filter(p => p.category === category);
}

// Get all unique categories
export function getEducationCategories(): string[] {
  return [...new Set(procedureEducationDatabase.map(p => p.category))];
}

// Search procedures
export function searchProcedureEducation(query: string): ProcedureEducation[] {
  const lowerQuery = query.toLowerCase();
  return procedureEducationDatabase.filter(p =>
    p.procedureName.toLowerCase().includes(lowerQuery) ||
    p.category.toLowerCase().includes(lowerQuery) ||
    p.overview.toLowerCase().includes(lowerQuery)
  );
}
