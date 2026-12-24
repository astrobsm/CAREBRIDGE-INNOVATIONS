/**
 * Practice bookings for staff training (20270117100000_teleconsult_rehearsal.sql).
 * The SQL also ran against a real Postgres 16 (both RLS states) with every
 * earlier teleconsult suite and a short load test. Fictional data only.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  BOOKING_COLUMNS, createPractice, explainTeleconsultError, listBookings, practiceNoteId, practiceRefusal, REHEARSAL_MIGRATION_FILE,
} from '../teleconsultService';
import { alertText, alertTitle, pushPayload, type TeleAlert } from '../alerts/alerts';
import { invoiceProblem } from '../staff/invoice';

const ROOT = resolve(__dirname, '../../../..');
const MIG = join(ROOT, 'supabase/migrations');
const read = (f: string) => readFileSync(join(MIG, f), 'utf8').replace(/\r\n/g, '\n');
const SQL = readFileSync(join(ROOT, REHEARSAL_MIGRATION_FILE), 'utf8').replace(/\r\n/g, '\n');
const fnIn = (src: string, name: string) => {
  const parts = src.split('CREATE OR REPLACE FUNCTION ').filter(p => p.startsWith(`public.${name}(`));
  return parts.length ? parts[parts.length - 1].split(/\n\$\$;/)[0] : '';
};
const fn = (name: string) => fnIn(SQL, name);

/** Every line of the old function is still there, in order (only lines are added, or the listed ones changed). */
function keepsEveryLine(oldFn: string, newFn: string, changed: Record<string, string> = {}) {
  const want = oldFn.split('\n').map(l => changed[l.trim()] ?? l.trim()).filter(l => l && !l.startsWith('--'));
  const have = newFn.split('\n').map(l => l.trim());
  let at = 0;
  const missing: string[] = [];
  for (const l of want) {
    const i = have.indexOf(l, at);
    if (i < 0) missing.push(l); else at = i + 1;
  }
  return missing;
}

/** The newest definition of a function among the teleconsult files before this one. */
function previous(name: string): { file: string; body: string } {
  let found = { file: '', body: '' };
  for (const f of readdirSync(MIG).filter(x => /^2027\d+_teleconsult_.+\.sql$/.test(x)).sort()) {
    if (f >= '20270117100000') break;
    const b = fnIn(read(f), name);
    if (b) found = { file: f, body: b };
  }
  return found;
}

describe('the migration', () => {
  it('needs the load-test fixes first and ends by reloading the schema', () => {
    expect(SQL).toMatch(/to_regprocedure\('public\.app_teleconsult_purge_batch\(text\)'\) IS NULL/);
    expect(SQL).toContain("RAISE EXCEPTION 'Run 20270116100000_teleconsult_load_fixes.sql first (then this file).'");
    expect(SQL.trim().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
    expect(SQL).not.toMatch(/CREATE EXTENSION/i);
    expect(SQL).not.toMatch(/\bDROP TABLE\b|\bTRUNCATE\b/i);
  });
  it('runs after the load fixes, and no later file redefines the functions it changed', () => {
    const all = readdirSync(MIG).filter(x => /^2027\d+_teleconsult_.+\.sql$/.test(x)).sort();
    const mine = all.indexOf('20270117100000_teleconsult_rehearsal.sql');
    expect(mine).toBeGreaterThan(all.indexOf('20270116100000_teleconsult_load_fixes.sql'));
    const changed = [...SQL.matchAll(/CREATE OR REPLACE FUNCTION (public\.app_teleconsult_[a-z_]+)\(/g)].map(m => m[1]);
    // The deletion run may be redefined later (20270122100000 adds a step), but
    // only if the later version still deletes practice bookings 7 days after
    // their start: the key lines of this file's step 5b must be in it.
    const mayRedefine: Record<string, string[]> = {
      'public.app_teleconsult_purge': [
        'WHERE b.is_rehearsal',
        "AND b.starts_at < now() - public.app_teleconsult_keep('practice')",
        "LIMIT public.app_teleconsult_purge_batch('practice')) x;",
        'GET DIAGNOSTICS v_practice = ROW_COUNT;',
        "OR v_practice >= public.app_teleconsult_purge_batch('practice')",
        "'practice', v_practice",
      ],
      'public.app_teleconsult_purge_batch': ["WHEN 'practice'        THEN 300"],
      'public.app_teleconsult_purge_due': ["OR l.practice >= public.app_teleconsult_purge_batch('practice')"],
    };
    expect(Object.keys(mayRedefine).every(fn => changed.includes(fn))).toBe(true);
    // The 7-day period itself stays in app_teleconsult_keep, which no later file may change.
    expect(SQL).toContain("WHEN 'practice'        THEN interval '7 days'");
    for (const later of all.slice(mine + 1)) {
      const text = readFileSync(`${MIG}/${later}`, 'utf8').replace(/\r\n/g, '\n');
      for (const fn of changed) {
        const header = `CREATE OR REPLACE FUNCTION ${fn}(`;
        if (!text.includes(header)) continue;
        expect(mayRedefine[fn], `${later} redefines ${fn}`).toBeDefined();
        const start = text.indexOf(header);
        const body = text.slice(start, text.indexOf('\n$$;', start));
        for (const line of mayRedefine[fn]) expect(body, `${later}: ${fn} must keep the practice-booking step (${line})`).toContain(line);
      }
    }
  });
  it('every function fixes its search_path', () => {
    const fns = SQL.split('CREATE OR REPLACE FUNCTION ').slice(1);
    expect(fns.length).toBe(11);
    for (const f of fns) expect(f.split('AS $$')[0]).toMatch(/SET search_path = public, pg_temp/);
  });
  it('adds the flag (not null, false by default) and lets staff read it', () => {
    expect(SQL).toContain('ADD COLUMN IF NOT EXISTS is_rehearsal BOOLEAN NOT NULL DEFAULT false;');
    expect(SQL).toContain('GRANT SELECT (is_rehearsal) ON public.teleconsult_bookings TO authenticated;');
    expect(SQL).toContain('ADD COLUMN IF NOT EXISTS practice INTEGER NOT NULL DEFAULT 0;');
  });
  it('the one-booking-per-time rule covers real bookings only', () => {
    expect(SQL).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS teleconsult_bookings_one_active_real_slot\s+ON public\.teleconsult_bookings \(clinician_id, starts_at\)\s+WHERE booking_status IN \('held', 'confirmed'\) AND NOT is_rehearsal;/);
    // The new index is made before the old one goes, so there is never a moment without one.
    expect(SQL.indexOf('teleconsult_bookings_one_active_real_slot')).toBeLessThan(SQL.indexOf('DROP INDEX IF EXISTS public.teleconsult_bookings_one_active_slot'));
  });
  it('privileges: staff may make a practice booking; the helpers are closed', () => {
    expect(SQL).toContain('REVOKE ALL ON FUNCTION public.app_teleconsult_create_rehearsal(JSONB) FROM PUBLIC, anon;');
    expect(SQL).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_create_rehearsal(JSONB) TO authenticated;');
    for (const f of ['app_teleconsult_rehearsal_guard()', 'app_teleconsult_purge()', 'app_teleconsult_purge_due()', 'app_teleconsult_keep(TEXT)', 'app_teleconsult_purge_batch(TEXT)']) {
      expect(SQL).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated;`);
    }
    expect(SQL).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.app_teleconsult_(purge|keep|rehearsal_guard)/);
  });
});

describe('the guard', () => {
  const g = fn('app_teleconsult_rehearsal_guard');
  it('fires before every insert and update, for the definer functions too', () => {
    expect(SQL).toMatch(/CREATE TRIGGER teleconsult_bookings_rehearsal_guard\s+BEFORE INSERT OR UPDATE ON public\.teleconsult_bookings\s+FOR EACH ROW/);
    expect(g).not.toMatch(/SECURITY DEFINER/);
  });
  it('a booking never changes between practice and real', () => {
    expect(g).toContain("IF TG_OP = 'UPDATE' AND NEW.is_rehearsal IS DISTINCT FROM OLD.is_rehearsal THEN");
  });
  it('practice: no patient record, no diary appointment, no invoice, only a practice- note', () => {
    expect(g).toContain('IF NEW.patient_id IS NOT NULL OR NEW.appointment_id IS NOT NULL THEN');
    expect(g).toContain("IF NEW.encounter_id IS NOT NULL AND NEW.encounter_id NOT LIKE 'practice-%' THEN");
    expect(g).toContain('NEW.invoice_id := NULL;');
  });
  it('a real booking never carries a practice note', () => {
    expect(g).toContain("ELSIF NEW.encounter_id LIKE 'practice-%' THEN");
  });
});

describe('making a practice booking', () => {
  const f = fn('app_teleconsult_create_rehearsal');
  it('needs the book role in that hospital, and checks every field', () => {
    expect(f).toContain("SELECT * INTO me FROM public.app_teleconsult_require('book', v_hospital);");
    expect(f).toContain("IF k NOT IN ('hospitalId', 'clinicianId', 'visitKind', 'inMinutes', 'patientName', 'phone') THEN");
    expect(f).toContain("(p ->> 'inMinutes')::int NOT BETWEEN 1 AND 240");
    expect(f).toContain('v_key := public.app_teleconsult_phone_key(v_phone);');
  });
  it('skips the patient form limits (no intake gate, no free-time check, no hold limit)', () => {
    expect(f).not.toContain('app_teleconsult_intake_gate');
    expect(f).not.toContain('app_teleconsult_free_slots');
    expect(f).not.toContain('c_holds_per_phone');
    expect(f).not.toContain('app_teleconsult_ready(');
  });
  it('is marked practice, made up, and gives a random link and PIN (hashes kept)', () => {
    expect(f).toMatch(/c\.ip, c\.user_agent, true\);/);
    expect(f).toContain("'Practice Patient'");
    expect(f).toContain("'08000000000'");
    expect(f).toContain('v_pin TEXT := public.app_teleconsult_random_pin();');
    expect(f).toContain("encode(sha256(convert_to(v_token, 'UTF8')), 'hex')");
    expect(f).toContain("'token', v_token, 'pin', v_pin");
  });
  it('at most 50 a day per hospital, and the history says who made it', () => {
    expect(f).toContain('c_per_day CONSTANT INTEGER := 50;');
    expect(f).toContain("'practice_created'");
  });
});

describe('the copied functions keep every earlier line', () => {
  const cases: [string, string, Record<string, string>?][] = [
    ['app_teleconsult_keep', '20270113100000_teleconsult_notify_retention.sql'],
    ['app_teleconsult_purge_batch', '20270116100000_teleconsult_load_fixes.sql'],
    ['app_teleconsult_free_slots', '20270116100000_teleconsult_load_fixes.sql'],
    ['app_teleconsult_staff_join', '20270110100000_teleconsult_video.sql', {
      'IF b.patient_id IS NULL THEN': 'IF b.patient_id IS NULL AND NOT b.is_rehearsal THEN' }],
    ['app_teleconsult_sign', '20270111100000_teleconsult_clinical.sql', {
      'IF b.patient_id IS NULL THEN': 'IF b.patient_id IS NULL AND NOT b.is_rehearsal THEN' }],
    ['app_teleconsult_patient_view', '20270109100000_teleconsult_reschedule.sql'],
    ['app_teleconsult_alerts', '20270113100000_teleconsult_notify_retention.sql', {
      "'for_me', b.clinician_id = me.id) AS item": "'for_me', b.clinician_id = me.id," }],
    ['app_teleconsult_purge', '20270116100000_teleconsult_load_fixes.sql', {
      'INSERT INTO public.teleconsult_purge_log (receipt_pictures, transcripts, bookings, alerts, invitations)': 'INSERT INTO public.teleconsult_purge_log (receipt_pictures, transcripts, bookings, alerts, invitations, practice)',
      'VALUES (v_pictures, v_transcripts, v_bookings, v_alerts, v_invites);': 'VALUES (v_pictures, v_transcripts, v_bookings, v_alerts, v_invites, v_practice);',
      "OR v_invites >= public.app_teleconsult_purge_batch('invitation');": "OR v_invites >= public.app_teleconsult_purge_batch('invitation')",
      "'bookings', v_bookings, 'alerts', v_alerts, 'invitations', v_invites, 'more', v_more);": "'bookings', v_bookings, 'alerts', v_alerts, 'invitations', v_invites, 'practice', v_practice, 'more', v_more);" }],
    ['app_teleconsult_purge_due', '20270116100000_teleconsult_load_fixes.sql', {
      "OR l.invitations >= public.app_teleconsult_purge_batch('invitation'))) THEN": "OR l.invitations >= public.app_teleconsult_purge_batch('invitation')" }],
  ];
  for (const [name, file, changed] of cases) {
    it(`${name}: copied from ${file}, the latest earlier version`, () => {
      const prev = previous(name);
      expect(prev.file).toBe(file);
      expect(prev.body.length).toBeGreaterThan(200);
      expect(fn(name).length).toBeGreaterThan(prev.body.length);
      expect(keepsEveryLine(prev.body, fn(name), changed)).toEqual([]);
    });
  }
  it('the free times leave practice bookings out', () => {
    expect(fn('app_teleconsult_free_slots')).toContain('AND NOT o.is_rehearsal');
  });
  it('signing: a practice note is marked practice-, a real one never', () => {
    expect(fn('app_teleconsult_sign')).toContain("IF b.is_rehearsal <> (p_encounter LIKE 'practice-%') THEN");
  });
  it("the patient's page and the alerts say practice", () => {
    expect(fn('app_teleconsult_patient_view')).toContain("'practice', b.is_rehearsal,");
    expect(fn('app_teleconsult_alerts')).toContain("'practice', b.is_rehearsal) AS item");
  });
});

describe('deletion: practice bookings 7 days after their time', () => {
  const purge = fn('app_teleconsult_purge');
  it('the period and batch live in one place each', () => {
    expect(fn('app_teleconsult_keep')).toMatch(/WHEN 'practice'\s+THEN interval '7 days'/);
    expect(fn('app_teleconsult_purge_batch')).toMatch(/WHEN 'practice'\s+THEN 300/);
  });
  it('picks practice bookings by start time, oldest first, a batch at a time', () => {
    expect(purge).toContain("WHERE b.is_rehearsal\n       AND b.starts_at < now() - public.app_teleconsult_keep('practice')");
    expect(purge).toContain("LIMIT public.app_teleconsult_purge_batch('practice')) x;");
  });
  it('deletes their history, receipts and transcript with them, and counts them', () => {
    const step = purge.slice(purge.indexOf('-- 5b.'), purge.indexOf('-- 6.'));
    for (const t of ['teleconsult_events', 'teleconsult_payment_proofs', 'teleconsult_transcript_parts', 'teleconsult_bookings']) {
      expect(step).toContain(`DELETE FROM public.${t} WHERE`);
    }
    expect(step).toContain('GET DIAGNOSTICS v_practice = ROW_COUNT;');
    expect(fn('app_teleconsult_purge_due')).toContain("OR l.practice >= public.app_teleconsult_purge_batch('practice'))) THEN");
  });
  it('still sets the purge flag once', () => {
    expect([...purge.matchAll(/set_config\('app\.teleconsult_purge', 'on', true\)/g)]).toHaveLength(1);
  });
});

describe('the app', () => {
  it('reads the flag and leaves practice out of lists unless asked', async () => {
    expect(BOOKING_COLUMNS.split(', ')).toContain('is_rehearsal');
    const calls: [string, unknown[]][] = [];
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'gte', 'lte', 'order', 'limit']) q[m] = (...a: unknown[]) => { calls.push([m, a]); return m === 'limit' ? Promise.resolve({ data: [], error: null }) : q; };
    const sb = { from: () => q } as never;
    await listBookings({ hospitalId: 'h1', fromIso: 'a', toIso: 'b' }, { supabase: sb, online: () => true });
    expect(calls).toContainEqual(['eq', ['is_rehearsal', false]]);
    calls.length = 0;
    await listBookings({ hospitalId: 'h1', fromIso: 'a', toIso: 'b', includePractice: true }, { supabase: sb, online: () => true });
    expect(calls.some(([m, a]) => m === 'eq' && a[0] === 'is_rehearsal')).toBe(false);
  });
  it('makes a practice booking with only the fields given', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: true, id: 'b1', reference: 'TC-ABCDEF', token: 'ab'.repeat(32), pin: '1357', starts_at: 'x', ends_at: 'y', amount: 15000 }, error: null });
    const r = await createPractice({ hospitalId: 'h1', clinicianId: 'u-doc', inMinutes: 5, patientName: '  ', phone: '08000000000' }, { supabase: { rpc } as never, online: () => true });
    expect(rpc).toHaveBeenCalledWith('app_teleconsult_create_rehearsal', { p: { hospitalId: 'h1', clinicianId: 'u-doc', inMinutes: 5, phone: '08000000000' } });
    expect(r.ok).toBe(true);
  });
  it('says what to fix when refused', () => {
    expect(practiceRefusal({ ok: false, error: 'not_set_up' })).toMatch(/settings/i);
    expect(practiceRefusal({ ok: false, error: 'too_many' })).toMatch(/Fifty/);
    expect(practiceRefusal({ ok: false, error: 'payload', detail: 'phone' })).toMatch(/Nigerian mobile/);
  });
  it('a missing SQL file is named', () => {
    const e = explainTeleconsultError({ code: '42703', message: 'column teleconsult_bookings.is_rehearsal does not exist' });
    expect(e.message).toContain('20270117100000_teleconsult_rehearsal.sql');
    expect(explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_create_rehearsal' }).message)
      .toContain('20270117100000_teleconsult_rehearsal.sql');
  });
  it('the practice note mark fits the server\'s shape', () => {
    const id = practiceNoteId('3f2b8c1e-0d4a-4b7e-9c1a-2b3c4d5e6f70');
    expect(id).toMatch(/^practice-/);
    expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(practiceNoteId('x'.repeat(80)).length).toBe(64);
  });
  it('no invoice is ever written for a practice booking', () => {
    expect(invoiceProblem({ payment_status: 'confirmed', invoice_id: 'inv-1', patient_id: 'p-1', is_rehearsal: true })).toBe('practice');
    expect(invoiceProblem({ payment_status: 'confirmed', invoice_id: 'inv-1', patient_id: 'p-1' })).toBeNull();
  });
  it('alerts for a practice booking say so (title, text and push)', () => {
    const a: TeleAlert = { id: 9, at: new Date().toISOString(), event: 'proof_submitted', booking_id: 'b1', reference: 'TC-ABCDEF',
      starts_at: '2027-01-20T09:00:00Z', clinician_id: 'u-doc', clinician_name: 'Dr Test', for_me: false, practice: true };
    expect(alertTitle(a)).toBe('Practice: Receipt to check');
    expect(alertText(a)).toMatch(/^Practice booking\. TC-ABCDEF/);
    expect(pushPayload(a).title).toMatch(/^Practice:/);
    expect(alertTitle({ ...a, practice: false })).toBe('Receipt to check');
  });
});
