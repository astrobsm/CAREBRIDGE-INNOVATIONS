/**
 * The practice's home-care bank account is built in (owner, 7 Dec 2026):
 * every device shows it even if Settings was never saved, a blank saved
 * value falls back to it, and a different saved account still wins.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, normaliseSettings } from '../settings';

const ACCOUNT = { bankName: 'Moniepoint MFB', accountName: 'Bonnesante Medicals - Astrohealth Services', accountNumber: '4006537219' };

describe('built-in home-care bank account', () => {
  it('is the default', () => {
    expect(DEFAULT_SETTINGS).toMatchObject(ACCOUNT);
    expect(normaliseSettings(undefined)).toMatchObject(ACCOUNT);
  });

  it('fills blank saved payment fields (settings saved before it was built in)', () => {
    expect(normaliseSettings({ bankName: '', accountName: '  ', accountNumber: '', practiceName: 'X' })).toMatchObject({ ...ACCOUNT, practiceName: 'X' });
  });

  it('a different saved account still wins', () => {
    const other = { bankName: 'Other Bank', accountName: 'Other Name', accountNumber: '0123456789' };
    expect(normaliseSettings(other)).toMatchObject(other);
  });
});
