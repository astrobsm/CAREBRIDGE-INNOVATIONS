/**
 * The booking form's own checks, in plain English. The server checks all of
 * this again (app_teleconsult_reserve_problem); these only save a round trip.
 * The PIN is never part of the draft (the draft is kept in the tab).
 */

export interface BookingDraft {
  safety: '' | 'none' | 'some';
  hospitalId: string;
  clinicianId: string;
  visitKind: '' | 'new' | 'follow_up';
  startsAt: string;
  fullName: string;
  dateOfBirth: string;
  sex: '' | 'male' | 'female';
  phone: string;
  email: string;
  hospitalNumber: string;
  reason: string;
  guardianName: string;
  guardianRelationship: string;
  guardianPhone: string;
  consent: boolean;
}

/** The server's rule: a Nigerian mobile number in any usual format. */
export function isNigerianMobile(phone: string): boolean {
  return /^(\+234|234|0)?[789][01]\d{8}$/.test((phone || '').replace(/[\s().-]/g, ''));
}

/** Under 18 on the (Lagos) date of the appointment? */
export function isMinorOn(dateOfBirth: string, startsAt: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || !startsAt) return false;
  const day = new Date(new Date(startsAt).getTime() + 3600e3).toISOString().slice(0, 10); // Lagos = UTC+1, no DST
  const [y, m, d] = dateOfBirth.split('-').map(Number);
  const [ay, am, ad] = day.split('-').map(Number);
  let age = ay - y;
  if (am < m || (am === m && ad < d)) age -= 1;
  return age < 18;
}

export function pinProblem(pin: string, pin2: string): string | null {
  if (!/^\d{4}$/.test(pin)) return 'Choose a 4-digit PIN.';
  if (/^(\d)\1{3}$/.test(pin) || ['1234', '4321', '0123', '9876'].includes(pin)) return 'Choose a PIN that is harder to guess (not 1111 or 1234).';
  if (pin !== pin2) return 'The two PINs are not the same.';
  return null;
}

export function bookingProblem(d: BookingDraft, opts: { requireConsent?: boolean; today?: string } = {}): string | null {
  const today = opts.today ?? new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
  if (d.safety !== 'none') return 'Answer the safety question first.';
  if (!d.clinicianId || !d.visitKind) return 'Choose the doctor and the kind of consultation.';
  if (!d.startsAt) return 'Choose a day and a time.';
  const name = d.fullName.trim();
  if (name.length < 2 || name.length > 120) return 'Enter the patient\'s full name.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dateOfBirth) || d.dateOfBirth > today || d.dateOfBirth < '1900-01-01') return 'Enter a correct date of birth.';
  if (d.sex !== 'male' && d.sex !== 'female') return 'Choose the patient\'s sex.';
  if (!isNigerianMobile(d.phone)) return 'Enter a Nigerian mobile number, for example 0803 123 4567.';
  const email = d.email.trim();
  if (email && (email.length > 120 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) return 'Check the email address, or leave it empty.';
  const reason = d.reason.trim();
  if (reason.length < 3) return 'Say briefly why you want the consultation.';
  if (isMinorOn(d.dateOfBirth, d.startsAt)) {
    if (d.guardianName.trim().length < 2 || d.guardianRelationship.trim().length < 2 || !isNigerianMobile(d.guardianPhone)) {
      return 'For a patient under 18, enter the parent or guardian\'s name, relationship and mobile number.';
    }
  }
  if (opts.requireConsent && !d.consent) return 'Read and accept the consent.';
  return null;
}
