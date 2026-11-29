import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { canCreateShare, PATIENT_AGREES_LABEL, shareBlocker } from '../shareRules';

// Windows checkouts turn the SQL's line endings into CRLF; compare as LF.
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261130130000_ward_round_shares.sql').replace(/--.*$/gm, '');

describe('the share button', () => {
  it('stays disabled until the patient agreement is ticked (and while offline or busy)', () => {
    expect(canCreateShare({ patientAgreed: false, online: true, busy: false })).toBe(false);
    expect(shareBlocker({ patientAgreed: false, online: true, busy: false })).toMatch(/agrees/);
    expect(canCreateShare({ patientAgreed: true, online: false, busy: false })).toBe(false);
    expect(canCreateShare({ patientAgreed: true, online: true, busy: true })).toBe(false);
    expect(canCreateShare({ patientAgreed: true, online: true, busy: false })).toBe(true);
    expect(PATIENT_AGREES_LABEL).toBe('Patient (or relative) agrees to review by a covering clinician');
  });

  it('the sheet wires the checkbox to the button, and the service sends the flag', () => {
    const sheet = read('src/domains/ward-share/components/WardShareSheet.tsx');
    expect(sheet).toContain('disabled={!canCreateShare({ patientAgreed, online, busy })}');
    expect(sheet).toMatch(/checked=\{patientAgreed\} onChange=\{e => setPatientAgreed\(e\.target\.checked\)\}/);
    const svc = read('src/domains/ward-share/wardShareService.ts');
    expect(svc).toMatch(/if \(input\.patientAgreed !== true\) throw new WardShareError\(PATIENT_AGREEMENT_MESSAGE/);
    expect(svc).toContain('patient_agreed: true,');
    // Never a client timestamp.
    expect(svc).not.toMatch(/patient_agreed_at: (?!string)/);
  });
});

describe('the database rule', () => {
  it('adds the columns idempotently', () => {
    expect(sql).toContain('ALTER TABLE public.ward_round_shares ADD COLUMN IF NOT EXISTS patient_agreed BOOLEAN NOT NULL DEFAULT false;');
    expect(sql).toContain('ALTER TABLE public.ward_round_shares ADD COLUMN IF NOT EXISTS patient_agreed_at TIMESTAMPTZ;');
    expect(sql).toContain('ALTER TABLE public.ward_round_shares ADD COLUMN IF NOT EXISTS patient_agreed_by TEXT;');
  });

  it('the guard refuses a new link without agreement and stamps when and by whom on the server', () => {
    const insert = sql.slice(sql.indexOf("IF TG_OP = 'INSERT' THEN"));
    const ins = insert.slice(0, insert.indexOf('RETURN NEW;'));
    expect(ins).toMatch(/IF NEW\.patient_agreed IS NOT TRUE THEN\s+RAISE EXCEPTION 'Record that the patient \(or a relative\) agrees to review by a covering clinician\.'/);
    expect(ins).toContain('NEW.patient_agreed_at := now();');
    expect(ins).toContain('NEW.patient_agreed_by := coalesce(v_me, NEW.created_by);');
  });

  it('an update can never change the agreement', () => {
    const fn = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.app_ward_shares_guard()'));
    const upd = fn.slice(fn.indexOf('NEW.updated_at := now();\n  IF OLD.revoked_at'), fn.indexOf('END;'));
    for (const c of ['patient_agreed', 'patient_agreed_at', 'patient_agreed_by']) expect(upd).toContain(`NEW.${c} := OLD.${c};`);
  });

  it('members may insert only the flag, and read all three', () => {
    const ins = /GRANT INSERT \(([^)]*)\)\s+ON public\.ward_round_shares TO authenticated/.exec(sql)?.[1] ?? '';
    expect(ins.split(',').map(s => s.trim())).toContain('patient_agreed');
    expect(ins).not.toMatch(/patient_agreed_at|patient_agreed_by/);
    const sel = /GRANT SELECT \(([^)]*)\)\s+ON public\.ward_round_shares TO authenticated/.exec(sql)?.[1] ?? '';
    for (const c of ['patient_agreed', 'patient_agreed_at', 'patient_agreed_by']) expect(sel.split(',').map(s => s.trim())).toContain(c);
    const upd = /GRANT UPDATE \(([^)]*)\) ON public\.ward_round_shares TO authenticated/.exec(sql)?.[1] ?? '';
    expect(upd).not.toMatch(/patient_agreed/);
  });

  it('the owner\'s link list shows it', () => {
    expect(read('src/domains/ward-share/components/WardSharePanel.tsx')).toContain('Patient agreed');
  });
});
