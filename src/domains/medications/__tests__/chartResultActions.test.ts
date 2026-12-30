/**
 * The medication chart page's result warnings get the Medications tab's own
 * Withhold and Change / stop (owner 30 Dec 2026): one shared form file, no
 * second copy of the logic.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const src = (p: string) => readFileSync(resolve(__dirname, '../../../..', p), 'utf8');

describe('medication chart page: result warning actions', () => {
  it('uses the shared Change / stop and Withhold forms, for doctors', () => {
    const page = src('src/domains/medication-chart/pages/MedicationChartPage.tsx');
    expect(page).toContain("import { ChangeForm, WithholdForm } from '../../medications/components/ChangeStopForm';");
    expect(page).toMatch(/\{doctor && \(\(\) => \{\s*const rx = rxLineOfRow\(medication\);/);
    expect(page).toContain('data-testid="chart-result-withhold"');
    expect(page).toContain('data-testid="chart-result-change"');
    expect(page).toContain('<PrescribeForm patient={selectedPatient} active={chartLines}');
  });

  it('the Medications tab uses the same Change / stop form', () => {
    const tab = src('src/domains/medications/components/MedicationsTab.tsx');
    expect(tab).toContain("import { ChangeForm } from './ChangeStopForm';");
    expect(tab).not.toContain('function ChangeForm(');
    const shared = src('src/domains/medications/components/ChangeStopForm.tsx');
    expect(shared).toContain('export function ChangeForm(');
    expect(shared).toContain('withholdMedications(patientId, [{ prescriptionId: line.prescription.id, lineRef: lineRefOfMed(line.med) }], reason, user)');
  });
});
