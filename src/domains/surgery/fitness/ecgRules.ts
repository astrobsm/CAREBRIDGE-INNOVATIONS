/**
 * The fitness engine's ECG finding rules, on their own so the ECG tracing
 * reader (surgery/ecg) gives the same advice from the same thresholds. Pure.
 *
 * Call with a CONFIRMED reading only (readings.ts confirmedEcg): these rules
 * do not check confirmation themselves. Each finding names the ECG value that
 * triggered it.
 */
import type { EcgReading, Level } from './types';

export interface EcgRuleFinding {
  level: Level;
  text: string;
  cites: string[];
  /** The ECG value that triggered the finding, e.g. "QTc 520 ms". */
  trigger: string;
}

export interface EcgRuleContext {
  /** An arrhythmia is already recorded for the patient (AF is then not "new"). */
  knownArrhythmia: boolean;
  /** Coronary disease is already recorded (Q waves then add nothing new). */
  knownIhd: boolean;
  /** QT-prolonging drugs the patient is on, by name. */
  qtDrugs: string[];
}

export function ecgRuleFindings(ecg: EcgReading, c: EcgRuleContext): EcgRuleFinding[] {
  const out: EcgRuleFinding[] = [];
  const find = (level: Level, text: string, cites: string[], trigger: string) => out.push({ level, text, cites, trigger });
  if (ecg.rhythm === 'af' || ecg.rhythm === 'flutter') {
    const newAf = ecg.newFinding !== false && !c.knownArrhythmia;
    const fast = (ecg.rate ?? 0) >= 110;
    find(newAf || fast ? 'optimise' : 'precaution', `${newAf ? 'New ' : ''}atrial ${ecg.rhythm === 'af' ? 'fibrillation' : 'flutter'}${fast ? ` with rate ${ecg.rate}` : ''}: rate control to resting HR <110, start anticoagulation by stroke risk, echo — ${newAf ? 'defer elective surgery for assessment' : 'continue rate control and plan anticoagulant interruption'} (ESC 2022).`, ['esc2022'],
      `Rhythm ${ecg.rhythm === 'af' ? 'atrial fibrillation' : 'atrial flutter'}${fast ? `, rate ${ecg.rate}` : ''}`);
  }
  if (ecg.avBlock === 'complete' || ecg.avBlock === 'mobitz2') find('postpone', `${ecg.avBlock === 'complete' ? 'Complete' : 'Mobitz II'} heart block: pacing indication — defer surgery and refer to cardiology for a pacemaker (ESC 2022, Rec Table 23, IIa C); temporary pacing only if surgery is urgent.`, ['esc2022'],
    `AV block ${ecg.avBlock === 'complete' ? 'complete' : 'Mobitz II'}`);
  if (ecg.bundleBranchBlock === 'bifascicular') find('precaution', 'Bifascicular block: prophylactic pacing not indicated, but have transcutaneous pacing available (ESC 2022).', ['esc2022'], 'Bundle branch block bifascicular');
  if (ecg.acuteIschaemia) find('postpone', 'Acute ischaemia / injury pattern on the ECG: postpone elective surgery; urgent troponin and cardiology review.', ['esc2022'], 'Acute ischaemia / injury pattern');
  if (ecg.lvhStrain) find('precaution', 'LVH with strain: echocardiogram before intermediate/high-risk surgery; control blood pressure.', ['esc2022'], 'LVH with strain');
  if (ecg.oldInfarct && !c.knownIhd) find('precaution', 'Q waves suggesting an old infarct with no recorded coronary disease: count as ischaemic heart disease (RCRI) and consider echo.', ['lee1999'], 'Old infarct (Q waves)');
  if (ecg.qtcMs != null) {
    const qt = c.qtDrugs;
    if (ecg.qtcMs > 500) {
      find('optimise', `QTc ${ecg.qtcMs} ms (>500): high torsades risk — correct K⁺ (aim ≥4.0) and Mg²⁺, stop or replace QT-prolonging drugs${qt.length ? ` (${qt.join(', ')})` : ''}; avoid ondansetron, droperidol and haloperidol for PONV (FDA 2012), use alternatives; cardiology input.`, ['drew2010', 'fda2012ondansetron'], `QTc ${ecg.qtcMs} ms`);
    } else if (ecg.qtcMs >= 470) {
      find('precaution', `QTc ${ecg.qtcMs} ms (borderline-prolonged): check K⁺/Mg²⁺; avoid adding QT drugs${qt.length ? ` (already on ${qt.join(', ')})` : ''}; if ondansetron is used, single dose ≤4 mg with ECG monitoring.`, ['drew2010', 'fda2012ondansetron'], `QTc ${ecg.qtcMs} ms`);
    }
  }
  return out;
}
