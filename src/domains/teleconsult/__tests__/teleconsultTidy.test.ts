/**
 * Tidy-up (20270120100000_teleconsult_tidy.sql): the server enforces the
 * follow-up kind and fee for a booking made through a follow-up invitation.
 * The SQL also ran against a real Postgres (both RLS states, every earlier
 * teleconsultation file) before release, including a booking where the page
 * sent "new" with a follow-up link. Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PILOT_MIGRATION_FILE, TIDY_MIGRATION_FILE } from '../teleconsultService';

const ROOT = resolve(__dirname, '../../../..');
const MIG = join(ROOT, 'supabase/migrations');
const SQL = readFileSync(join(ROOT, TIDY_MIGRATION_FILE), 'utf8').replace(/\r\n/g, '\n');
const PILOT = readFileSync(join(ROOT, PILOT_MIGRATION_FILE), 'utf8').replace(/\r\n/g, '\n');
const fnIn = (src: string, name: string) => src.split('CREATE OR REPLACE FUNCTION ').find(p => p.startsWith(`public.${name}(`))?.split(/\n\$\$;/)[0] ?? '';
const code = (src: string) => src.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('--'));

describe('the tidy-up migration', () => {
  const OLD = fnIn(PILOT, 'app_teleconsult_reserve');
  const NEW = fnIn(SQL, 'app_teleconsult_reserve');

  it('refuses to run before the report and follow-up files', () => {
    expect(SQL).toContain("RAISE EXCEPTION 'Run 20270119100000_teleconsult_report.sql first (then this file).'");
    expect(SQL).toContain("RAISE EXCEPTION 'Run 20270118200000_teleconsult_followup.sql first (then this file).'");
    expect(SQL.indexOf('RAISE EXCEPTION')).toBeLessThan(SQL.indexOf('CREATE OR REPLACE FUNCTION'));
  });

  it('runs after the report file', () => {
    const all = readdirSync(MIG).filter(x => /^2027\d+_teleconsult_.+\.sql$/.test(x)).sort();
    expect(all.indexOf('20270120100000_teleconsult_tidy.sql')).toBeGreaterThan(all.indexOf('20270119100000_teleconsult_report.sql'));
  });

  it('redefines only reserve, with no table or data change', () => {
    const fns = [...SQL.matchAll(/CREATE OR REPLACE FUNCTION (public\.[a-z_]+)\(/g)].map(m => m[1]);
    expect(fns).toEqual(['public.app_teleconsult_reserve']);
    const outside = SQL.replace(fnIn(SQL, 'app_teleconsult_reserve'), '');
    expect(outside).not.toMatch(/\b(ALTER TABLE|CREATE TABLE|CREATE INDEX|INSERT INTO|UPDATE |DELETE FROM|DROP )/i);
  });

  it('keeps every line of the previous reserve, in order, and only adds the follow-up block', () => {
    const want = code(OLD);
    const have = code(NEW);
    expect(want.length).toBeGreaterThan(100);
    const added: string[] = [];
    let at = 0;
    for (const l of have) {
      if (at < want.length && l === want[at]) at++;
      else added.push(l);
    }
    expect(at).toBe(want.length);
    expect(added).toEqual([
      "IF v_inv.visit_kind IS NOT NULL AND p_payload ->> 'visitKind' IS DISTINCT FROM v_inv.visit_kind THEN",
      "p_payload := jsonb_set(p_payload, '{visitKind}', to_jsonb(v_inv.visit_kind));",
      "v_fee := CASE p_payload ->> 'visitKind' WHEN 'new' THEN cl.fee_new ELSE cl.fee_follow_up END;",
      'IF v_fee IS NULL THEN',
      "RETURN jsonb_build_object('ok', false, 'error', 'not_offered');",
      'END IF;',
      'END IF;',
    ]);
  });

  it('decides the kind after the invitation is checked and before anything is held', () => {
    const fix = NEW.indexOf("p_payload := jsonb_set(p_payload, '{visitKind}'");
    expect(fix).toBeGreaterThan(NEW.indexOf("RETURN jsonb_build_object('ok', false, 'error', 'invite_required');"));
    expect(fix).toBeLessThan(NEW.indexOf('pg_advisory_xact_lock'));
    expect(fix).toBeLessThan(NEW.indexOf('INSERT INTO public.teleconsult_bookings'));
    // The booking row and its history both read the corrected payload.
    expect(NEW).toContain("v_id, v_ref, cfg.hospital_id, cl.user_id, cl.display_name, p_payload ->> 'visitKind',");
    expect(NEW).toContain("jsonb_build_object('reference', v_ref, 'visit_kind', p_payload ->> 'visitKind'), c.ip);");
  });

  it('stays security definer with a fixed search_path, open to the booking page', () => {
    expect(NEW.split('AS $$')[0]).toMatch(/SECURITY DEFINER\nSET search_path = public, pg_temp/);
    expect(SQL).toContain('REVOKE ALL ON FUNCTION public.app_teleconsult_reserve(JSONB) FROM PUBLIC;');
    expect(SQL).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_reserve(JSONB) TO anon, authenticated;');
    expect(SQL.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
    expect(SQL).not.toMatch(/CREATE EXTENSION/i);
  });

  it('leaves the no-invitation choice alone (plan A5)', () => {
    expect(NEW).toContain("v_fee := CASE p_payload ->> 'visitKind' WHEN 'new' THEN cl.fee_new ELSE cl.fee_follow_up END;");
    expect(SQL).toMatch(/Not changed \(owner's policy, plan A5\)/);
  });

});
