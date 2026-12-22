import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// The owner could not find the ward briefing: it sat at the bottom of a long
// Quick actions card and was missing from the phone's More menu. It must be in
// the top action row (beside Discharge) and in the More menu. Since 22 Dec 2026
// it is offered for every patient (a clinic briefing when not admitted).
describe('Team briefing button on the patient page', () => {
  const src = readFileSync('src/domains/patients/pages/PatientDetailsPage.tsx', 'utf8');
  it.each(['hub-team-briefing', 'more-team-briefing', 'quick-team-briefing'])('%s opens the briefing for any patient', id => {
    const at = src.indexOf(`data-testid="${id}"`);
    expect(at).toBeGreaterThan(-1);
    const before = src.slice(Math.max(0, at - 300), at);
    expect(before).toContain('/briefing/ward/${patient.id}');
    expect(before).not.toContain('{activeAdmission && (');
  });
});
