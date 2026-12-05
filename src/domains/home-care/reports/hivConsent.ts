/**
 * Who may receive a weekly report that includes HIV information (owner
 * decision, 2026-12-05): the patient, or a person the patient has agreed in
 * writing may know. For anyone else the clinician must confirm that written
 * agreement for that named person; the confirmation is kept with the report.
 */

export interface HivConsent {
  /** The reader the patient agreed may know. */
  recipientName: string;
  confirmedByName: string;
  /** ISO time the clinician confirmed it. */
  confirmedAt: string;
}

const norm = (s: string | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** null when the report may go to this reader; otherwise the reason it may not. */
export function hivReleaseProblem(o: {
  includeHiv: boolean;
  recipientIsPatient: boolean;
  recipientName?: string;
  consent?: HivConsent | null;
}): string | null {
  if (!o.includeHiv || o.recipientIsPatient) return null;
  if (!norm(o.recipientName)) return 'This report includes HIV information and the reader has no name. Send it to the patient, or leave HIV information out.';
  if (!o.consent) return `This report includes HIV information. Confirm that the patient has agreed in writing that ${o.recipientName} may know, or leave HIV information out.`;
  if (norm(o.consent.recipientName) !== norm(o.recipientName)) return `The patient's agreement on this report is for ${o.consent.recipientName}, not ${o.recipientName}. Leave HIV information out, or redraft for this reader.`;
  return null;
}

export function hivConsentFor(recipientName: string, actorName: string, now = new Date()): HivConsent {
  return { recipientName: recipientName.trim(), confirmedByName: actorName, confirmedAt: now.toISOString() };
}
