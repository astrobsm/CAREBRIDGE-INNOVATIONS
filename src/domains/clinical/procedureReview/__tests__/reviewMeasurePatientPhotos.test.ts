/**
 * "Measure from a photograph" in the wound review also offers the photos the
 * app already holds for this patient, through the WoundProgress Monitor's
 * picker (owner request 27 Dec 2026).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

const measure = readFileSync(join(__dirname, '../../components/procedureReview/ReviewPhotoMeasure.tsx'), 'utf8');
const form = readFileSync(join(__dirname, '../../components/procedureReview/ProcedureReviewForm.tsx'), 'utf8');

describe('review photo measure: from the patient\'s photos', () => {
  it('offers the patient\'s photos beside the camera, through the shared picker and loader', () => {
    expect(measure).toContain('data-testid="review-measure-from-patient-photos"');
    expect(measure).toContain("From this patient's photos");
    expect(measure).toContain("import('../../../wounds/components/PatientPhotoPicker')");
    expect(measure).toContain('loadPatientPhotos = loadPatientPhotoLibrary');
  });
  it('opens the chosen photo in the same tracer as a new one', () => {
    expect(measure).toMatch(/pickLibraryPhoto[\s\S]{0,200}readFile\(await libraryPhotoFile\(p\)\)/);
  });
  it('the review passes the patient, so the button shows', () => {
    expect(form).toMatch(/<ReviewPhotoMeasure[^>]{0,120}patientId=\{patient\.id\}/);
  });
});
