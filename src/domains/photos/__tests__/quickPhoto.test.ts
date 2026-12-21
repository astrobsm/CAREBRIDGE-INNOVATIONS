import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PHOTO_OCCASIONS, captionWithOccasion } from '../records';

const src = (p: string) => readFileSync(resolve(__dirname, '../../..', p), 'utf8');

describe('clinical photo quick action: when the lesion was seen', () => {
  it('offers review, ward round, clinic, home visit, theatre and emergency', () => {
    expect([...PHOTO_OCCASIONS]).toEqual(['Review', 'Ward round', 'Clinic consultation', 'Home visit', 'Theatre', 'Emergency']);
  });

  it('puts the occasion at the front of the caption', () => {
    expect(captionWithOccasion('Ward round', '2 cm ulcer, rolled edge')).toBe('Ward round: 2 cm ulcer, rolled edge');
    expect(captionWithOccasion('Home visit', '')).toBe('Home visit');
    expect(captionWithOccasion('', ' nodule ')).toBe('nodule');
    expect(captionWithOccasion(undefined, undefined)).toBe('');
    // Not doubled when the caption already starts with it.
    expect(captionWithOccasion('Review', 'Review: healing well')).toBe('Review: healing well');
  });
});

describe('clinical photo quick action: where the button is', () => {
  it('is in the patient quick actions card and the phone More sheet', () => {
    const page = src('domains/patients/pages/PatientDetailsPage.tsx');
    expect(page).toContain('data-testid="quick-clinical-photo"');
    expect(page).toContain('data-testid="more-clinical-photo"');
    expect(page).toMatch(/<AddPhotoSheet[\s\S]*?askOccasion[\s\S]*?title="Clinical photo"/);
  });

  it('is on the Today home, where the patient is searched for first', () => {
    const today = src('domains/dashboard/components/TodayDashboard.tsx');
    expect(today).toContain('data-testid="today-clinical-photo"');
    expect(today).toMatch(/<AddPhotoSheet askOccasion title="Clinical photo"/);
    const sheet = src('domains/photos/components/PhotoCapture.tsx');
    expect(sheet).toContain("if (!patientId) { setError('Choose the patient first')");
    expect(sheet).toContain('caption: captionWithOccasion(occasion, caption)');
  });
});
