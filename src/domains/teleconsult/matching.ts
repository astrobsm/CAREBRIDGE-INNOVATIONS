/**
 * Suggest existing patient records for a teleconsultation booking. Staff
 * choose; nothing is ever linked automatically. A match on the phone number
 * and the date of birth together is the strongest; either alone, or the
 * name, is only a hint.
 */

import type { Patient } from '../../types';

export interface MatchSuggestion {
  patient: Patient;
  score: number;
  reasons: string[];
}

export function phoneKey(phone: string | null | undefined): string | null {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  return digits.slice(-10);
}

function dayOf(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return null;
  // Dates of birth are stored as a local midnight; read them back in local time.
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

const words = (s: string) => (s || '').toLowerCase().replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter(w => w.length > 1);

export function suggestPatients(
  booking: { patient_name: string; date_of_birth: string; phone: string; guardian_phone?: string | null; hospital_number?: string | null },
  patients: Patient[],
  limit = 5,
): MatchSuggestion[] {
  const pk = phoneKey(booking.phone);
  const gk = phoneKey(booking.guardian_phone);
  const dob = booking.date_of_birth?.slice(0, 10) ?? null;
  const nameWords = new Set(words(booking.patient_name));
  const hosp = (booking.hospital_number || '').trim().toLowerCase();
  const out: MatchSuggestion[] = [];
  for (const p of patients) {
    if ((p as Patient & { isDeleted?: boolean }).isDeleted) continue;
    const reasons: string[] = [];
    let score = 0;
    const phones = [p.phone, p.alternatePhone, (p as Patient & { emergencyContactPhone?: string }).emergencyContactPhone].map(phoneKey).filter(Boolean);
    if (pk && phones.includes(pk)) { score += 3; reasons.push('same phone'); }
    else if (gk && phones.includes(gk)) { score += 2; reasons.push("guardian's phone"); }
    if (dob && dayOf(p.dateOfBirth) === dob) { score += 3; reasons.push('same date of birth'); }
    const pw = words(`${p.firstName ?? ''} ${p.lastName ?? ''}`);
    const shared = pw.filter(w => nameWords.has(w)).length;
    if (shared >= 2) { score += 2; reasons.push('same name'); } else if (shared === 1) { score += 1; reasons.push('similar name'); }
    if (hosp && (p.hospitalNumber || '').trim().toLowerCase() === hosp) { score += 4; reasons.push('same hospital number'); }
    if (score >= 3) out.push({ patient: p, score, reasons });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
