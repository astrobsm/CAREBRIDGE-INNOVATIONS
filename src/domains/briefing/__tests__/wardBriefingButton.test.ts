import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// The owner could not find the ward briefing: it sat at the bottom of a long
// Quick actions card and was missing from the phone's More menu. It must be in
// the top action row (beside Discharge) and in the More menu, for admitted
// patients only.
describe('ward Team briefing button on the patient page', () => {
  const src = readFileSync('src/domains/patients/pages/PatientDetailsPage.tsx', 'utf8');
  it.each(['hub-team-briefing', 'more-team-briefing', 'quick-team-briefing'])('%s opens the ward briefing for an active admission', id => {
    const at = src.indexOf(`data-testid="${id}"`);
    expect(at).toBeGreaterThan(-1);
    const before = src.slice(Math.max(0, at - 400), at);
    expect(before).toContain('{activeAdmission && (');
    expect(before).toContain('/briefing/ward/${activeAdmission.patientId}');
  });
});
