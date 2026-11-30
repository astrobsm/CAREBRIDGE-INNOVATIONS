/**
 * Tendon repair rehabilitation: which week the patient is in and what the
 * hand therapist should be doing. Pure.
 *
 * Flexor (early active motion; Tang JB. Clin Plast Surg 2019;46:295-306; Peck
 * FH et al. J Hand Surg Eur 2014;39:888-894):
 *   days 0–20   weeks 0–3   dorsal blocking splint, protected active motion
 *   days 21–41  weeks 3–6   increasing active range, splint continues
 *   days 42–55  weeks 6–8   splint discarded, light functional use
 *   days 56–83  weeks 8–12  graded strengthening
 *   day 84 on   ≥ 12 weeks  outcome; tenolysis considered from 3 months
 * Extensor (Howell JW et al. J Hand Ther 2005;18:182-190; Evans RB; Doyle JR):
 *   protection 0–4 weeks (mallet, zones I–II: 0–8 weeks of continuous DIPJ
 *   extension), active motion 4–6, strengthening 6–12, outcome from 12 weeks.
 */

export type TendonKind = 'flexor' | 'extensor';

interface Phase { stageId: string; label: string; fromDay: number; therapy: string }

export const FLEXOR_PHASES: readonly Phase[] = [
  { stageId: 'w0_3', label: 'Weeks 0–3: protective splint and protected active motion', fromDay: 0, therapy: 'Dorsal blocking splint; full passive flexion, active extension to the splint, partial-range active flexion (place-and-hold); no gripping.' },
  { stageId: 'w3_6', label: 'Weeks 3–6: increasing active range, splint continues', fromDay: 21, therapy: 'Full-range active flexion, composite fist and tendon-gliding exercises; splint between exercises and at night.' },
  { stageId: 'w6_8', label: 'Weeks 6–8: splint discarded, light functional use', fromDay: 42, therapy: 'Splint off; light use; blocking exercises; gentle passive extension if a flexion contracture develops.' },
  { stageId: 'w8_12', label: 'Weeks 8–12: graded strengthening', fromDay: 56, therapy: 'Graded grip strengthening; return to normal use at about 12 weeks (heavy manual work later).' },
  { stageId: 'outcome', label: 'Outcome review (≥ 12 weeks)', fromDay: 84, therapy: 'Grade the result (TAM); tenolysis if active range lags passive after ≥ 3 months of therapy.' },
];

const extensorPhases = (mallet: boolean): Phase[] => [
  { stageId: 'protect', label: mallet ? 'Weeks 0–8: continuous DIPJ extension splint (mallet)' : 'Weeks 0–4: protection by zone', fromDay: 0, therapy: mallet ? 'Continuous DIPJ extension splint day and night; the joint must never drop into flexion.' : 'Zone-specific splint: PIPJ extension with short arc motion (zones III–IV) or relative motion extension splint (zones V–VII).' },
  { stageId: 'mobilise', label: mallet ? 'Weeks 8–10: graded active flexion, night splint' : 'Weeks 4–6: active motion out of the splint', fromDay: mallet ? 56 : 28, therapy: 'Graded active flexion; night extension splint; watch for extensor lag.' },
  { stageId: 'strengthen', label: mallet ? 'Weeks 10–12: graded strengthening' : 'Weeks 6–12: graded strengthening', fromDay: mallet ? 70 : 42, therapy: 'Composite flexion and strengthening; return to work.' },
  { stageId: 'outcome', label: 'Outcome review', fromDay: 84, therapy: 'Extensor lag and total active motion; tenolysis if adhesions after ≥ 3 months.' },
];

export interface TendonWeek {
  /** Whole days since the repair (0 on the day of repair). */
  day: number;
  /** Completed weeks since the repair. */
  weeksCompleted: number;
  /** The week the patient is in ("week 4" = days 21–27). */
  weekOf: number;
  stageId: string;
  stageLabel: string;
  therapy: string;
  next?: { stageId: string; label: string; inDays: number };
  /** From 3 months, tenolysis may be considered if adhesions limit active motion. */
  tenolysisWindow: boolean;
}

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** The rehabilitation week and phase for a tendon repaired on `repairDate`. */
export function tendonStageFor(kind: TendonKind, repairDate: Date | string, now: Date, opts: { mallet?: boolean } = {}): TendonWeek {
  const day = Math.max(0, Math.round((startOfDay(now).getTime() - startOfDay(new Date(repairDate)).getTime()) / DAY));
  const phases = kind === 'flexor' ? FLEXOR_PHASES : extensorPhases(!!opts.mallet);
  let i = 0;
  for (let k = 0; k < phases.length; k++) if (day >= phases[k].fromDay) i = k;
  const p = phases[i], n = phases[i + 1];
  return {
    day, weeksCompleted: Math.floor(day / 7), weekOf: Math.floor(day / 7) + 1,
    stageId: p.stageId, stageLabel: p.label, therapy: p.therapy,
    next: n ? { stageId: n.stageId, label: n.label, inDays: n.fromDay - day } : undefined,
    tenolysisWindow: day >= 90,
  };
}

/** Zone-specific points a hand surgeon expects in the note (Verdan / IFSSH zones). */
export const FLEXOR_ZONE_NOTES: Record<string, string> = {
  'Zone I': 'FDP alone (distal to the FDS insertion): avulsion (jersey finger, Leddy–Packer) may need re-insertion; protect the DIPJ.',
  'Zone II': '"No man\'s land": both tendons in the sheath; highest adhesion and re-rupture risk; vent A2 / A4 as needed; strict early active motion.',
  'Zone III': 'Palm: lumbrical origins; usually good outcome.',
  'Zone IV': 'Carpal tunnel: often with median nerve injury; release the transverse carpal ligament as needed.',
  'Zone V': 'Wrist / forearm: multiple tendons ± median / ulnar nerves and arteries ("spaghetti wrist"); nerve repair protocol limits early extension.',
  'Thumb (FPL)': 'FPL (zones T1–T3): avoid A1 / oblique pulley loss; separate thumb protocol.',
};
