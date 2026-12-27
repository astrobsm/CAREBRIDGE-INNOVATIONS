/**
 * Source scan: every place a medicine is prescribed or added to a treatment
 * plan goes through the prescribing safety check (usePrescribingSafety and
 * the gate), and blocks the save until it is ready. A new prescribing entry
 * point must be added here.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = (p: string) => readFileSync(resolve(__dirname, '../../../../..', p), 'utf8');

/** File → what it must contain beyond the hook (the save's own guard). */
const ENTRY_POINTS: Record<string, RegExp[]> = {
  // Prescriptions
  'src/domains/medications/components/PrescribeForm.tsx': [/PrescribingSafetyGate/, /screenFlags\(safety\.result\)/, /safety\.checkProblems/], // Medications tab + admission plan review
  'src/domains/pharmacy/pages/PharmacyPage.tsx': [/PrescribingSafetyGate/, /screenFlags\(rxSafety\.result\)/, /rxSafety\.checkProblems/],
  'src/components/clinical/EnhancedTreatmentPlanCard.tsx': [/safety=\{rxSafety\}/, /!rxSafety\.ready/, /rxSafety\.overridesFor/],
  'src/domains/clinical/pages/EnhancedFollowUpPage.tsx': [/safety=\{rxSafety\}/, /!rxSafety\.ready/, /rxSafety\.overridesFor/],
  'src/domains/surgery/pages/SurgicalWorkflowPage.tsx': [/PrescribingSafetyGate/, /!postOpSafety\.ready/, /postOpSafety\.overridesFor/],
  'src/domains/mdt/components/HarmonisationPanel.tsx': [/PrescribingSafetyGate/, /!safety\.ready/, /overridesByDrug/],
  'src/domains/clinical/components/scribe/ImplementationDialog.tsx': [/PrescribingSafetyGate/, /!rxSafety\.ready/, /rxSafety\.overridesFor/],
  'src/domains/discharge/components/DischargeFormModal.tsx': [/PrescribingSafetyGate/, /!rxSafety\.ready/, /rxSafety\.overridesFor/],
  'src/domains/post-op-care/components/PostOpCarePlanModal.tsx': [/PrescribingSafetyGate/, /!rxSafety\.ready/, /rxSafety\.overridesFor/],
  // Treatment planning
  'src/components/clinical/TreatmentPlanCard.tsx': [/PrescribingSafetyGate/, /!orderSafety\.ready/, /orderSafety\.overridesFor/],
  // The formulary picker of the manual plan builder and the procedure review's "Add medicine" (both render it).
  'src/domains/clinical/clerkingPlan/components/MedicinePicker.tsx': [/PrescribingSafetyGate/, /safetyBlocks/, /safety\.overridesFor/],
  'src/domains/clinical/clerkingPlan/components/ApprovePanel.tsx': [/PrescribingSafetyGate/, /!safety\.ready/, /safety\.overridesFor/],
  'src/domains/clinical/pages/MDTPage.tsx': [/PrescribingSafetyGate/, /!rxSafety\.ready/, /rxSafety\.overridesFor/],
};

describe('prescribing safety wiring', () => {
  for (const [file, needs] of Object.entries(ENTRY_POINTS)) {
    it(`${file} uses the prescribing safety check`, () => {
      const text = src(file);
      expect(text).toMatch(/usePrescribingSafety\(/);
      for (const re of needs) expect(text, `${file}: ${re}`).toMatch(re);
    });
  }

  it('the manual plan builder and the procedure review add medicines through the gated picker', () => {
    expect(src('src/domains/clinical/clerkingPlan/components/ManualPlanBuilder.tsx')).toMatch(/<MedicinePicker /);
    const review = src('src/domains/clinical/components/procedureReview/ReviewPrescriptions.tsx');
    expect(review).toMatch(/<MedicinePicker /);
    expect(review).toMatch(/patientId=\{patientId\}/);
    expect(src('src/domains/clinical/components/procedureReview/ProcedureReviewForm.tsx')).toMatch(/<ReviewPrescriptions [^>]*patientId=\{patient\.id\}/s);
  });

  it('the history review guard carries the check (one step, not two gates)', () => {
    const guard = src('src/components/clinical/PrescriptionHistoryReviewGuard.tsx');
    expect(guard).toMatch(/safety\?: PrescribingSafety/);
    expect(guard).toMatch(/historyAcked && safetyReady/);
    expect(guard).toMatch(/<PrescribingSafetyGate safety=\{safety\}/);
  });

  it('the alerts strip is on the patient page and the Medications tab, and on the printed prescriptions', () => {
    expect(src('src/domains/patients/pages/PatientDetailsPage.tsx')).toMatch(/<PrescribingAlertsStrip/);
    expect(src('src/domains/medications/components/MedicationsTab.tsx')).toMatch(/<PrescribingAlertsStrip/);
    expect(src('src/domains/pharmacy/pages/PharmacyPage.tsx')).toMatch(/prescribingAlerts: prescribingAlertsText\(patient\)/);
    expect(src('src/domains/mdt/service.ts')).toMatch(/prescribingAlerts: prescribingAlertsText\(patient\)/);
    expect(src('src/utils/prescriptionPdfGenerator.ts').match(/addPrescribingAlerts\(doc, yPos, pageWidth, prescribingAlerts\)/g)).toHaveLength(2);
  });

  it('every direct prescription write is a known entry point', () => {
    // Writers of new prescriptions (not status / sourcing / withdrawal updates): each sits behind a gated UI above.
    const writers: Record<string, string> = {
      'src/domains/medications/service.ts': 'savePrescription ← PrescribeForm',
      'src/domains/clinical/scribe/implementationService.ts': 'prescribeForPlanItem ← ImplementationDialog',
      'src/domains/mdt/service.ts': 'approveHarmonisation ← HarmonisationPanel',
    };
    for (const [file, why] of Object.entries(writers)) expect(src(file), why).toMatch(/db\.prescriptions\.put/);
  });
});
