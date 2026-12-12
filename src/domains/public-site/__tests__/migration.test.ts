/**
 * The public website's SQL (supabase/migrations/20261220100000_public_site.sql),
 * read as text: what anon can reach, the spam limits, the storage bucket and
 * that it touches no existing table. (It was also run on PGlite.)
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ENQUIRY_LIMITS } from '../content/enquiry';
import { RPC_SITE_ENQUIRY, RPC_SITE_PUBLIC } from '../api';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const sql = read('supabase/migrations/20261220100000_public_site.sql');
const NEW_TABLES = ['site_content', 'site_events', 'site_media', 'site_enquiries', 'site_enquiry_log'];

describe('the public website migration', () => {
  it('opens with a plain-English header and ends by reloading the API schema', () => {
    expect(sql.startsWith('-- ============================================================================\r\n-- Public website') || sql.startsWith('-- ============================================================================\n-- Public website')).toBe(true);
    expect(sql).toMatch(/WHAT THIS DOES, IN PLAIN ENGLISH/);
    expect(sql.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
  });

  it('is additive: creates only its own tables, alters and drops none of the existing ones', () => {
    const created = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+)/g)].map(m => m[1]);
    expect(created.sort()).toEqual([...NEW_TABLES].sort());
    for (const m of sql.matchAll(/ALTER TABLE (?:IF EXISTS )?public\.(\w+)/g)) expect(NEW_TABLES, m[0]).toContain(m[1]);
    expect(sql).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM public\.(?!site_enquiry_log)/);
    expect(sql).not.toMatch(/GRANT [^;]* TO anon(?!, authenticated, service_role;)[^;]*ON public\.site_/);
  });

  it('anon gets the two functions and no table', () => {
    const anonGrants = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anonGrants).toEqual([RPC_SITE_ENQUIRY, RPC_SITE_PUBLIC].sort());
    expect(sql).toMatch(/REVOKE ALL ON public\.site_content, public\.site_events, public\.site_media, public\.site_enquiries, public\.site_enquiry_log\r?\n\s*FROM PUBLIC, anon, authenticated;/);
    for (const m of sql.matchAll(/GRANT [^;]+ ON public\.site_\w+ TO ([^;]+);/g)) expect(m[1], m[0]).not.toMatch(/anon/);
  });

  it('the public read returns published content and published events only', () => {
    const fn = sql.slice(sql.indexOf('FUNCTION public.app_site_public()'), sql.indexOf('FUNCTION public.app_site_enquiry_submit'));
    expect(fn).toMatch(/c\.published IS NOT NULL/);
    expect(fn).toMatch(/ev\.published IS TRUE/);
    expect(fn).not.toMatch(/draft|created_by|updated_by/);
  });

  it('the enquiry limits match the form', () => {
    expect(sql).toMatch(new RegExp(`c_min_fill_seconds CONSTANT INTEGER := ${ENQUIRY_LIMITS.minFillSeconds};`));
    expect(sql).toMatch(/c_ip_per_hour CONSTANT INTEGER := 10;/);
    expect(sql).toMatch(/c_phone_per_day CONSTANT INTEGER := 3;/);
    expect(sql).toMatch(/c_all_per_hour CONSTANT INTEGER := 30;/);
    expect(sql).toMatch(new RegExp(`length\\(v_name\\) < ${ENQUIRY_LIMITS.nameMin} OR length\\(v_name\\) > ${ENQUIRY_LIMITS.nameMax}`));
    expect(sql).toMatch(new RegExp(`length\\(v_message\\) < ${ENQUIRY_LIMITS.messageMin} OR length\\(v_message\\) > ${ENQUIRY_LIMITS.messageMax}`));
    expect(sql).toMatch(/NOT BETWEEN 7 AND 15/);
    expect(sql).toMatch(/p_payload ->> 'website'/);
  });

  it('editing is narrowed to the home-care managers by RESTRICTIVE policies (they survive the lockdown)', () => {
    expect(sql).toMatch(/public\.is_app_member\(\) AND public\.app_home_care_can_manage\(\)/);
    for (const cmd of ['INSERT', 'UPDATE', 'DELETE']) expect(sql).toMatch(new RegExp(`app_site_edit_${cmd.toLowerCase()} ON public\\.%I AS RESTRICTIVE FOR ${cmd}`));
    expect(sql).toMatch(/app_site_enquiries_read ON public\.site_enquiries AS RESTRICTIVE FOR SELECT TO authenticated\r?\n\s*USING \(public\.app_site_can_edit\(\)\)/);
  });

  it('the bucket is public-read, editors write, nothing else is touched in storage', () => {
    expect(sql).toMatch(/INSERT INTO storage\.buckets/);
    for (const p of ['app_site_media_read', 'app_site_media_insert', 'app_site_media_update', 'app_site_media_delete']) expect(sql).toContain(`CREATE POLICY ${p} ON storage.objects`);
    for (const m of sql.matchAll(/CREATE POLICY \w+ ON storage\.objects[^;]+;/g)) {
      expect(m[0]).toMatch(/bucket_id = 'site-media' AND public\.app_site_can_edit\(\)/);
      expect(m[0]).toMatch(/TO authenticated/);
    }
  });

  it('the hospital-scoping file classifies the five tables', () => {
    const scoping = read('supabase/manual/20261020100000_hospital_scoping.sql');
    for (const t of NEW_TABLES) expect(scoping).toContain(`('${t}',`);
  });
});
