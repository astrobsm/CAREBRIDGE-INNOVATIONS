/**
 * A finished, cancelled, moved or missed booking's private page no longer
 * shows the cancel / change-the-time rules ("0 changes left").
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { showsChangeRules, type BookingStatus } from '../types';

describe('the cancel and change rules on the patient page', () => {
  it('show only while the booking can still change', () => {
    expect(showsChangeRules('held')).toBe(true);
    expect(showsChangeRules('confirmed')).toBe(true);
    const ended: BookingStatus[] = ['expired', 'completed', 'cancelled', 'rescheduled', 'no_show_patient', 'no_show_clinician', 'technical_failure'];
    for (const s of ended) expect(showsChangeRules(s), s).toBe(false);
  });

  it('the page gates the rules line on it', () => {
    const src = readFileSync('src/domains/teleconsult/public/VisitApp.tsx', 'utf8');
    expect(src).toMatch(/\{showsChangeRules\(view\.booking_status\) && <p [^>]*data-testid="tc-rules"/);
  });
});
