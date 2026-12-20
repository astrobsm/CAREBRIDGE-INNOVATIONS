/**
 * Standard home care tasks: the drop-down choices and the step-by-step
 * instructions for wound care, turning (repositioning), mouth care,
 * continence (diaper) care and vital signs.
 *
 * The owner chose (18 Dec 2026) standardised, tracked care tasks, each
 * assigned to a team member or to the family, with standard steps drafted
 * here and confirmed by the owner. OWNER_CONFIRMED stays false until then;
 * the plan editor says "draft" while it is.
 *
 * Wound products come from the unit's formulary (src/data/woundFormulary.ts)
 * so the plan, the dressing suggestions and the wound screens name the same
 * products.
 */

export const OWNER_CONFIRMED = true; // Owner signed off 20 Dec 2026 (ownerSignoff.test.ts pins the content).

export const CARE_TASK_KINDS = ['wound', 'reposition', 'oral', 'continence', 'vitals', 'medicine', 'exercise', 'feeding', 'fluids'] as const;
export type CareTaskKind = typeof CARE_TASK_KINDS[number];

/** The kinds added from the care-task drop-down; a medicine comes from a prescription (MedicinesEditor), an exercise from the library (ExercisesEditor). */
export const ADDABLE_TASK_KINDS = ['wound', 'reposition', 'oral', 'continence', 'vitals', 'feeding', 'fluids'] as const satisfies readonly CareTaskKind[];
export const CARE_TASK_LABEL: Record<CareTaskKind, string> = {
  wound: 'Wound care',
  reposition: 'Turning (repositioning)',
  oral: 'Mouth care',
  continence: 'Continence and diaper care',
  vitals: 'Vital signs',
  medicine: 'Medicine',
  exercise: 'Exercise',
  feeding: 'Feeding chart (meals, tube feeds, drinks)',
  fluids: 'Intake and output chart (fluids in and out)',
};

export const CARE_FREQUENCIES = [
  { id: 'every_visit', label: 'every visit' },
  { id: 'every_2h', label: 'every 2 hours' },
  { id: 'every_3h', label: 'every 3 hours' },
  { id: 'every_4h', label: 'every 4 hours' },
  { id: 'every_6h', label: 'every 6 hours' },
  { id: 'when_soiled', label: 'every 2 to 4 hours and whenever wet or soiled' },
  { id: 'three_daily', label: '3 times a day' },
  { id: 'twice_daily', label: 'twice a day (morning and night)' },
  { id: 'daily', label: 'once a day' },
  { id: 'alternate_days', label: 'every 2 days' },
  { id: 'twice_weekly', label: 'twice a week' },
  { id: 'weekly', label: 'once a week' },
  { id: 'every_8h', label: 'every 8 hours' },
  { id: 'when_needed', label: 'only when needed' },
  { id: 'once', label: 'once only' },
  { id: 'as_prescribed', label: 'as prescribed' },
] as const;
export type CareFrequency = typeof CARE_FREQUENCIES[number]['id'];

/** The frequencies offered for each task, the first being the default. */
export const FREQUENCIES_FOR: Record<CareTaskKind, CareFrequency[]> = {
  wound: ['alternate_days', 'daily', 'twice_daily', 'twice_weekly', 'weekly', 'every_visit'],
  reposition: ['every_2h', 'every_3h', 'every_4h', 'every_6h'],
  oral: ['twice_daily', 'three_daily', 'every_4h', 'daily'],
  continence: ['when_soiled', 'every_2h', 'every_4h'],
  vitals: ['every_visit', 'twice_daily', 'daily', 'every_4h', 'every_6h'],
  // Set from the prescription's frequency (careTasks.medicineFrequency), not chosen.
  exercise: ['twice_daily', 'three_daily', 'daily', 'alternate_days', 'twice_weekly', 'every_visit'],
  // How often a feed or meal is due; every one given is written on the chart.
  feeding: ['three_daily', 'every_4h', 'every_3h', 'every_6h', 'twice_daily'],
  // How often the chart is checked (urine bag emptied, totals looked at); every drink and every output is written down.
  fluids: ['every_4h', 'every_6h', 'three_daily', 'twice_daily', 'every_2h'],
  medicine: ['as_prescribed', 'daily', 'twice_daily', 'three_daily', 'every_8h', 'every_6h', 'every_4h', 'every_2h', 'weekly', 'when_needed', 'once'],
};

export interface CareMaterial { id: string; label: string }

/** Materials to choose for mouth care; the first ones are ticked by default. */
export const ORAL_MATERIALS: CareMaterial[] = [
  { id: 'soft_brush', label: 'Soft toothbrush' },
  { id: 'toothpaste', label: 'Fluoride toothpaste (a pea-sized amount)' },
  { id: 'swabs', label: 'Gauze or foam mouth swabs (if the patient cannot brush)' },
  { id: 'lip_balm', label: 'Lip balm or petroleum jelly' },
  { id: 'mouthwash', label: 'Alcohol-free mouthwash' },
  { id: 'denture_cup', label: 'Denture cup and brush' },
  { id: 'gloves', label: 'Gloves' },
];
export const ORAL_DEFAULT = ['soft_brush', 'toothpaste', 'lip_balm', 'gloves'];

/** Materials to choose for continence care. */
export const CONTINENCE_MATERIALS: CareMaterial[] = [
  { id: 'adult_diapers', label: 'Adult diapers (correct size)' },
  { id: 'underpads', label: 'Disposable underpads' },
  { id: 'wipes', label: 'Unscented wipes, or warm water, mild soap and a soft cloth' },
  { id: 'barrier_cream', label: 'Barrier cream (zinc oxide or petroleum jelly)' },
  { id: 'gloves', label: 'Gloves' },
  { id: 'waste_bags', label: 'Waste bags' },
  { id: 'urinal_bedpan', label: 'Urinal or bedpan' },
];
export const CONTINENCE_DEFAULT = ['adult_diapers', 'underpads', 'wipes', 'barrier_cream', 'gloves', 'waste_bags'];

/** Vital signs to choose; the first four are ticked by default. */
export const VITAL_ITEMS: CareMaterial[] = [
  { id: 'bp', label: 'Blood pressure' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'temp', label: 'Temperature' },
  { id: 'spo2', label: 'Oxygen saturation (SpO2)' },
  { id: 'rr', label: 'Breathing rate' },
  { id: 'glucose', label: 'Blood sugar' },
  { id: 'pain', label: 'Pain score' },
  { id: 'weight', label: 'Weight' },
];
export const VITALS_DEFAULT = ['bp', 'pulse', 'temp', 'spo2'];

/** Positions for turning, in order. */
export const TURN_POSITIONS = ['Left side (tilted about 30 degrees, pillow behind the back)', 'On the back', 'Right side (tilted about 30 degrees, pillow behind the back)'];

/** Step-by-step: the wound steps are built from the chosen products (careTasks.ts woundSteps). */
export const WOUND_STEPS = {
  start: ['Wash your hands and put on clean gloves. Explain to the patient what you will do.'],
  analgesia: 'If the change is painful, spray the numbing spray on the wound and wait about 5 minutes.',
  remove: ['Remove the old dressing gently (wet it with the cleaning spray if it sticks). Look at it: how wet, what colour, any smell.', 'Remove the gloves, wash your hands, and put on new gloves.'],
  cleanse: (product: string) => `Clean the wound and the skin around it with ${product}.`,
  look: 'Look at the wound for signs of infection: spreading redness, warmth, swelling, pus, a bad smell, more pain, or fever. Any of these: tell the nurse or coordinator today.',
  primary: (product: string) => `Put ${product} on the wound bed.`,
  secondary: (product: string) => `Cover with ${product}.`,
  end: ['Put the waste in a bag and tie it, remove the gloves and wash your hands.', 'Record the size, how wet it was and the dressing used; take a photo on the visit link when asked.'],
};

export const REPOSITION_STEPS = [
  'Turn the patient on time, in order: left side, back, right side (or as the nurse shows you). Write each turn on the turning chart.',
  'Lift with a sheet and two people; do not drag the skin across the bed.',
  'Put a pillow between the knees and keep the heels off the bed with a pillow under the calves (not under the knees).',
  'At each turn, look at the skin over the bony parts: back of the head, shoulders, elbows, lower back, hips, heels. Redness that does not fade within 30 minutes: tell the nurse today, and keep the patient off that area.',
  'Do not lay the patient on a red area or on tubes or folds in the sheet. Keep the sheet dry and smooth.',
  'If the head of the bed is raised for eating, keep it at 30 degrees or less at other times unless the doctor says otherwise.',
];

export const ORAL_STEPS = [
  'Sit the patient up (or turn the head to one side if they cannot sit) so they do not choke.',
  'Wash your hands and put on gloves.',
  'Brush the teeth, gums and tongue gently for about 2 minutes with a pea-sized amount of toothpaste; the patient spits out and does not rinse with a lot of water.',
  'If the patient cannot brush or swallow safely, clean the mouth with a damp swab, a little at a time.',
  'Dentures: take them out, brush them, and leave them out overnight in a clean cup of water.',
  'Put lip balm or petroleum jelly on dry lips.',
  'Look for sores, white patches, bleeding gums, or a dry, cracked mouth: tell the nurse.',
];

export const CONTINENCE_STEPS = [
  'Check the diaper on time and whenever the patient says it is wet or you smell stool.',
  'Wash your hands, put on gloves and keep the patient covered for privacy.',
  'Remove the diaper by rolling it inwards. Clean from front to back with water and mild soap or wipes; use a clean part of the cloth for each wipe.',
  'Pat the skin dry (do not rub), including the skin folds.',
  'Put a thin layer of barrier cream on the skin of the bottom and groin.',
  'Put on a new diaper of the right size, not too tight; smooth the underpad and sheet.',
  'Look for redness, broken skin or a rash: tell the nurse today. Note diarrhoea, blood, very dark or very little urine.',
  'Bag the waste, remove the gloves and wash your hands.',
];

export const VITALS_STEPS = [
  'The patient rests for 5 minutes, sitting or lying, before the readings.',
  'Record each reading on the visit link (or the family record) straight away.',
  'Any reading in the warning signs of this plan: follow what the plan says to do.',
];

/** The feeding chart (draft until the owner confirms; owner chose meals, tube feeds and drinks, 19 Dec 2026). */
export const FEEDING_STEPS = [
  'Write every meal, tube feed and drink on the feeding chart as soon as it is given, with the time.',
  'Meals by mouth: write what was offered and how much was eaten: all, three-quarters, half, a quarter, or none.',
  'Sit the patient upright for meals and tube feeds, and keep them sitting up (at least 30 degrees) for 30 to 60 minutes after.',
  'Tube feeds (NG or PEG): write the ml of feed given and the ml of water used to flush the tube.',
  'Drinks: write what was given and how many ml (a standard cup holds about 200 ml).',
  'Tell the nurse or coordinator the same day if the patient eats half or less at two meals in a row, vomits, coughs or chokes on feeds, or the tube is blocked, leaking or has moved.',
];

/** The intake and output chart (draft until the owner confirms; owner asked for it 20 Dec 2026). */
export const FLUID_STEPS = [
  'Write down everything that goes in and everything that comes out, with the time, as soon as it happens.',
  'In: every drink and every tube feed, in ml (a standard cup holds about 200 ml; a sachet of pure water 500 ml).',
  'Out: measure urine in a jug or the urinal (or read the catheter bag before you empty it) and write the ml. Vomit, loose stool or a drain: write the ml, or your best guess and tick "estimated".',
  'Name each drain the same way every time (for example "right side drain") so the team can follow each one.',
  'Look at the totals for the last 24 hours on the chart. Tell the nurse or coordinator the same day if very little urine is passed, the urine is very dark, or there is repeated vomiting or diarrhoea.',
];

/** Giving a medicine at home (draft until the owner confirms). The prescription's own instructions come first. */
export const MEDICINE_STEPS = [
  'Wash your hands.',
  'Check the name and strength on the pack against this card before every dose.',
  'Give the dose shown, at the times shown, the way shown (by mouth, on the skin, by injection). Do not crush tablets or open capsules unless the nurse or pharmacist says it is safe.',
  'Tap Done when it is given, so the team can see it.',
  'A missed dose: give it when you remember, unless the next dose is nearly due. Never give two doses together. Ask the nurse if unsure.',
  'Call the coordinator at once if a rash, itching, or swelling of the face or lips starts. Difficulty breathing: go to the hospital now.',
  'Keep medicines in their packs, away from children, heat and sunlight.',
];

/** Added for antibiotics. */
export const ANTIBIOTIC_STEP = 'Give the whole course, even when the patient seems better, unless the doctor stops it.';
