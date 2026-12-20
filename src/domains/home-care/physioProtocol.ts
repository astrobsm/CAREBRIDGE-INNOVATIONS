/**
 * Physiotherapy exercises a home care plan can set: a short standard library
 * (owner, 18 Dec 2026: "exercise library", each exercise assigned to the
 * physiotherapist or the family and tracked like the care tasks). Drafted
 * from common home and bedside rehabilitation practice; OWNER_CONFIRMED stays
 * false, and the plan says "draft", until the owner confirms the exercises,
 * the default amounts and the safety rules.
 *
 * Plain words: the family reads these on the family link.
 */

export const OWNER_CONFIRMED = true; // Owner signed off 20 Dec 2026 (ownerSignoff.test.ts pins the content).

export const EXERCISE_GROUPS = [
  { id: 'breathing', label: 'Breathing and chest' },
  { id: 'bed', label: 'In bed: circulation and stiffness' },
  { id: 'movement', label: 'Moving the joints' },
  { id: 'strength', label: 'Strength, standing and walking' },
] as const;
export type ExerciseGroup = typeof EXERCISE_GROUPS[number]['id'];

export interface Exercise {
  id: string;
  label: string;
  group: ExerciseGroup;
  /** Done on one side at a time: the plan says which side(s). */
  sided: boolean;
  sets: number;
  /** Repetitions in a set; or holdSeconds for a held position. */
  reps?: number;
  holdSeconds?: number;
  steps: string[];
  /** When not to do it, beyond the general rules. */
  caution?: string;
}

export const EXERCISES: Exercise[] = [
  {
    id: 'deep_breathing', label: 'Deep breathing', group: 'breathing', sided: false, sets: 1, reps: 5,
    steps: ['Sit up, or lie with the head and shoulders raised on pillows.', 'Breathe in slowly through the nose, as deep as you can.', 'Hold the breath for 3 seconds.', 'Breathe out slowly through the mouth.', 'Rest, then repeat.'],
  },
  {
    id: 'supported_cough', label: 'Supported cough', group: 'breathing', sided: false, sets: 1, reps: 2,
    steps: ['Sit up and lean forward a little.', 'Hold a folded towel or pillow firmly over any wound on the chest or belly.', 'Take 2 deep breaths, then breathe in again and cough firmly once or twice.', 'Spit any phlegm into a tissue and throw it away.'],
  },
  {
    id: 'ankle_pumps', label: 'Ankle pumps', group: 'bed', sided: true, sets: 1, reps: 10,
    steps: ['Lie or sit with the legs straight.', 'Pull the toes and foot up towards the face.', 'Then point the toes away, like pressing a pedal.', 'Keep a steady rhythm.'],
    caution: 'Stop and call the coordinator if the calf is swollen, hot, red or painful.',
  },
  {
    id: 'ankle_circles', label: 'Ankle circles', group: 'bed', sided: true, sets: 1, reps: 10,
    steps: ['Lie or sit with the legs straight.', 'Turn the foot slowly in a circle one way, then the other way.'],
  },
  {
    id: 'quad_sets', label: 'Thigh tightening (knee press)', group: 'bed', sided: true, sets: 1, reps: 10, holdSeconds: 5,
    steps: ['Lie with the legs straight.', 'Tighten the muscle on the front of the thigh, pressing the back of the knee down into the bed.', 'Hold for 5 seconds, then relax.'],
  },
  {
    id: 'glute_squeezes', label: 'Buttock squeezes', group: 'bed', sided: false, sets: 1, reps: 10, holdSeconds: 5,
    steps: ['Lie on the back.', 'Squeeze the buttocks together.', 'Hold for 5 seconds, then relax.'],
  },
  {
    id: 'heel_slides', label: 'Heel slides', group: 'movement', sided: true, sets: 1, reps: 10,
    steps: ['Lie on the back with the legs straight.', 'Slide the heel up towards the buttock, bending the knee as far as is comfortable.', 'Slide it back down slowly.'],
  },
  {
    id: 'hip_abduction', label: 'Leg out to the side', group: 'movement', sided: true, sets: 1, reps: 10,
    steps: ['Lie on the back with the legs straight and the toes pointing up.', 'Slide the leg out to the side, keeping it on the bed.', 'Slide it back to the middle.'],
    caution: 'After a hip replacement, only as the physiotherapist shows.',
  },
  {
    id: 'arm_raises', label: 'Arm raises', group: 'movement', sided: true, sets: 1, reps: 10,
    steps: ['Lie on the back or sit up.', 'Lift the arm up in front of you and over the head as far as is comfortable (help it with the other hand if needed).', 'Lower it slowly.'],
  },
  {
    id: 'elbow_bends', label: 'Elbow bends', group: 'movement', sided: true, sets: 1, reps: 10,
    steps: ['With the arm by the side, bend the elbow to bring the hand to the shoulder.', 'Straighten it fully.'],
  },
  {
    id: 'straight_leg_raise', label: 'Straight leg raise', group: 'strength', sided: true, sets: 1, reps: 10,
    steps: ['Lie on the back. Bend the other knee with the foot flat on the bed.', 'Tighten the thigh of the straight leg.', 'Lift the straight leg to the height of the other knee, hold for 3 seconds.', 'Lower it slowly.'],
  },
  {
    id: 'bridging', label: 'Bridging (hips up)', group: 'strength', sided: false, sets: 1, reps: 10,
    steps: ['Lie on the back with both knees bent and the feet flat on the bed.', 'Squeeze the buttocks and lift the hips off the bed.', 'Hold for 3 seconds, then lower slowly.'],
    caution: 'Not over a pressure sore on the buttocks or back unless the physiotherapist says so.',
  },
  {
    id: 'seated_knee_extension', label: 'Knee straightening in a chair', group: 'strength', sided: true, sets: 1, reps: 10,
    steps: ['Sit well back in a firm chair.', 'Straighten the knee to lift the foot until the leg is straight.', 'Hold for 3 seconds, then lower slowly.'],
  },
  {
    id: 'seated_marching', label: 'Marching in a chair', group: 'strength', sided: false, sets: 1, reps: 10,
    steps: ['Sit well back in a firm chair.', 'Lift one knee up, put the foot down, then the other knee, like marching.'],
  },
  {
    id: 'sit_to_stand', label: 'Sit to stand', group: 'strength', sided: false, sets: 1, reps: 5,
    steps: ['Sit near the front of a firm chair with arms, feet flat and a little apart.', 'Lean forward, push up with the hands on the arms of the chair and stand up.', 'Stand tall for a moment, then sit down slowly with control.', 'Someone stands beside the patient every time until the physiotherapist says it is safe alone.'],
  },
  {
    id: 'supported_walking', label: 'Walking with support', group: 'strength', sided: false, sets: 1, reps: 1,
    steps: ['Use the walking aid the physiotherapist gave (frame or stick), and good shoes or slippers with grip.', 'Walk the distance the plan says, with someone beside the patient.', 'Clear the floor of mats, wires and water first.', 'Rest in a chair when tired.'],
    caution: 'Never walk alone until the physiotherapist says so.',
  },
];

export const exerciseOf = (id: string) => EXERCISES.find(x => x.id === id);

export const EXERCISE_SIDES = [
  { id: 'both', label: 'both sides' },
  { id: 'left', label: 'left' },
  { id: 'right', label: 'right' },
] as const;
export type ExerciseSide = typeof EXERCISE_SIDES[number]['id'];

/** Said with every exercise (draft until the owner confirms). */
export const EXERCISE_SAFETY = [
  'Move slowly and breathe normally: do not hold the breath while pushing.',
  'Some stretching discomfort is fine; sharp or new pain is not. Stop that exercise.',
  'Stop and rest if the patient becomes short of breath, dizzy, sweaty or very tired. Call the coordinator if it does not settle in a few minutes.',
  'Chest pain, or a calf that is suddenly swollen, hot and painful: stop, and call the coordinator at once.',
  'Do not exercise a limb with a fresh skin graft, flap or fracture unless the physiotherapist has said so.',
];
