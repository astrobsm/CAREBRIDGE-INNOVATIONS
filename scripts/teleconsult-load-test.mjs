#!/usr/bin/env node
/**
 * Teleconsultation load test: LOCAL ONLY.
 *
 *   docker run -d --name tc-load-pg -e POSTGRES_PASSWORD=tcload -p 127.0.0.1:55641:5432 \
 *     postgres:16 -c max_connections=400 -c shared_preload_libraries=pg_stat_statements \
 *     -c pg_stat_statements.track=all
 *   npm install --no-save pg@8
 *   node scripts/teleconsult-load-test.mjs --db postgres://postgres:tcload@127.0.0.1:55641/postgres
 *
 * What it does
 *   Creates a throwaway database on that server (tc_load_<time>), stubs the few
 *   app tables the teleconsultation SQL needs, applies every
 *   supabase/migrations/*teleconsult*.sql in name order, seeds one fictional
 *   hospital, and drives the SECURITY DEFINER functions the way PostgREST does:
 *   one transaction per request, SET LOCAL ROLE anon/authenticated, the JWT
 *   subject and request headers in request.* settings, and Supabase's
 *   statement_timeout for that role (anon 3 s, authenticated 8 s).
 *   The database is dropped at the end unless --keep is given.
 *
 * It refuses any database that is not on this machine (scripts/lib/loadTestTarget.mjs).
 * All names, phone numbers and pictures are fictional.
 *
 * Options
 *   --db URL              the local server (required)
 *   --patients N          burst size for scenario 1 (default 400)
 *   --pool N              database connections (default 100)
 *   --history N           old bookings seeded for scenario 4 (default 20000)
 *   --seconds N           length of scenario 3 (default 60)
 *   --intake-noise N      failed form rows seeded before scenario 1 (default 0)
 *   --scenarios 1,2,3,4,5 which to run (2 needs 1, 3 needs 2)
 *   --scoped              also install hospital scoping (as in production with the lockdown)
 *   --skip-migration F    leave out migrations whose name starts with F (to measure before a fix)
 *   --no-timeouts         do not apply Supabase's per-role statement_timeout
 *   --waits               sample what the busy connections wait on, per scenario
 *   --keep                keep the database afterwards
 *   --json FILE           write every number to FILE as well
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { checkLoadTestTarget, percentile, throwawayDbName } from './lib/loadTestTarget.mjs';

// ── Options ─────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : def; };
const flag = (name) => argv.includes(name);
const target = checkLoadTestTarget(opt('--db', process.env.TC_LOAD_DB_URL));
if (!target.ok) { console.error(`Load test not started. ${target.problem}`); process.exit(2); }
const N_PATIENTS = Number(opt('--patients', 400));
const POOL = Number(opt('--pool', 100));
const HISTORY = Number(opt('--history', 20000));
const SECONDS = Number(opt('--seconds', 60));
const INTAKE_NOISE = Number(opt('--intake-noise', 0));
const SCENARIOS = new Set(String(opt('--scenarios', '1,2,3,4,5')).split(',').map(Number));
const SCOPED = flag('--scoped');
const TIMEOUTS = !flag('--no-timeouts');
const KEEP = flag('--keep');
const WAITS = flag('--waits');
const JSON_OUT = opt('--json', null);

let pg;
try { pg = (await import('pg')).default; } catch {
  console.error('This script needs the "pg" package, which the app does not ship. Run: npm install --no-save pg@8');
  process.exit(2);
}

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = join(repo, 'supabase', 'migrations');
const SKIP = String(opt('--skip-migration', '')).split(',').filter(Boolean);
const files = readdirSync(migrationsDir).filter(f => /teleconsult/.test(f) && f.endsWith('.sql') && !SKIP.some(x => f.startsWith(x))).sort();

// ── Throwaway database ──────────────────────────────────────────────────────
const server = { host: target.url.hostname.replace(/^\[|\]$/g, ''), port: Number(target.url.port || 5432),
  user: decodeURIComponent(target.url.username || 'postgres'), password: decodeURIComponent(target.url.password || '') };
const DB = throwawayDbName();
const admin = new pg.Client({ ...server, database: decodeURIComponent(target.url.pathname.slice(1) || 'postgres') });
await admin.connect();
for (const r of ['anon', 'authenticated', 'service_role']) {
  await admin.query(`DO $$ BEGIN CREATE ROLE ${r}; EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
}
await admin.query(`CREATE DATABASE ${DB}`);
const owner = new pg.Client({ ...server, database: DB });
await owner.connect();
const pool = new pg.Pool({ ...server, database: DB, max: POOL });
pool.on('error', () => undefined);

const results = { db: DB, options: { N_PATIENTS, POOL, HISTORY, SECONDS, INTAKE_NOISE, SCOPED, TIMEOUTS }, scenarios: {} };
let checksPassed = 0, checksFailed = 0;
const check = (label, cond, extra) => {
  cond ? checksPassed++ : checksFailed++;
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${!cond && extra !== undefined ? '  ' + JSON.stringify(extra).slice(0, 300) : ''}`);
  return cond;
};

// ── Stubs: just enough of the app for the teleconsultation SQL ──────────────
const HOSPITAL = 'h-load';
const staff = [];
const addStaff = (id, role, first, last) => { const s = { id, role, auth: randomUUID(), name: `${first} ${last}` }; staff.push(s); return s; };
const clinicians = [1, 2, 3, 4, 5].map(i => addStaff(`u-clin${i}`, i % 2 ? 'consultant' : 'surgeon', 'Test', `Clinician${i}`));
const admins = [1, 2].map(i => addStaff(`u-admin${i}`, 'hospital_admin', 'Test', `Admin${i}`));
const accountants = [1, 2, 3].map(i => addStaff(`u-acct${i}`, 'accountant', 'Test', `Accounts${i}`));
const others = [
  ...[1, 2, 3, 4].map(i => addStaff(`u-cons${i}`, 'consultant', 'Test', `Consultant${i}`)),
  ...[1, 2].map(i => addStaff(`u-surg${i}`, 'plastic_surgeon', 'Test', `Surgeon${i}`)),
  ...[1, 2, 3, 4].map(i => addStaff(`u-nurse${i}`, 'nurse', 'Test', `Nurse${i}`)),
];
const devices = [...clinicians, ...admins, ...accountants, ...others]; // 20 staff devices

await owner.query(`
  CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  CREATE TABLE public.users (id TEXT PRIMARY KEY, auth_user_id UUID, email TEXT, first_name TEXT, last_name TEXT, role TEXT, hospital_id TEXT, is_active BOOLEAN DEFAULT true);
  CREATE TABLE public.hospitals (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE public.patients (id TEXT PRIMARY KEY, registered_hospital_id TEXT, first_name TEXT, last_name TEXT);
  CREATE TABLE public.appointments (id TEXT PRIMARY KEY, patient_id TEXT, hospital_id TEXT, appointment_date TIMESTAMPTZ, appointment_time TEXT, end_time TEXT,
    type TEXT, status TEXT, clinician_id TEXT, created_at TIMESTAMPTZ DEFAULT now());
  CREATE FUNCTION public.is_app_member() RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (SELECT 1 FROM public.users u WHERE u.auth_user_id = auth.uid() AND u.is_active) $$;
  GRANT EXECUTE ON FUNCTION public.is_app_member() TO anon, authenticated;
  GRANT SELECT ON public.users, public.patients, public.hospitals, public.appointments TO authenticated;
  INSERT INTO public.hospitals VALUES ('${HOSPITAL}', 'Load Test Hospital');
  INSERT INTO public.patients VALUES ('p-load-1', '${HOSPITAL}', 'Test', 'Patient');
`);
for (const s of staff) {
  const [first, last] = s.name.split(' ');
  await owner.query(`INSERT INTO public.users VALUES ($1, $2, $3, $4, $5, $6, $7, true)`,
    [s.id, s.auth, `${s.id}@test.invalid`, first, last, s.role, HOSPITAL]);
}
if (SCOPED) {
  await owner.query(`
    CREATE SCHEMA app_private;
    CREATE TABLE app_private.access_policy_state (hospital_scoped BOOLEAN);
    INSERT INTO app_private.access_policy_state VALUES (true);
    CREATE TABLE app_private.hospital_scoping_classes (tablename TEXT PRIMARY KEY, class TEXT, patient_col TEXT, hospital_col TEXT, parent_col TEXT, parent_table TEXT);
    CREATE FUNCTION public.app_user_hospital_ids() RETURNS TEXT[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
      SELECT coalesce(array_agg(u.hospital_id), '{}') FROM public.users u WHERE u.auth_user_id = auth.uid() AND u.is_active $$;
    CREATE FUNCTION public.app_can_access_hospital(p TEXT) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
      SELECT public.is_app_member() AND (p IS NULL OR p = ANY (public.app_user_hospital_ids())) $$;
    CREATE FUNCTION public.app_can_access_patient(p TEXT, h TEXT DEFAULT NULL) RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
    DECLARE v TEXT; BEGIN
      IF NOT public.is_app_member() THEN RETURN false; END IF;
      IF p IS NULL THEN RETURN h IS NULL OR h = ANY (public.app_user_hospital_ids()); END IF;
      SELECT registered_hospital_id INTO v FROM public.patients WHERE id = p;
      IF NOT FOUND THEN RETURN h IS NULL OR h = ANY (public.app_user_hospital_ids()); END IF;
      RETURN v = ANY (public.app_user_hospital_ids()); END $$;
    GRANT EXECUTE ON FUNCTION public.app_can_access_hospital(TEXT), public.app_can_access_patient(TEXT, TEXT), public.app_user_hospital_ids() TO authenticated;
  `);
}
console.log(`Throwaway database ${DB}${SCOPED ? ' (hospital scoping on)' : ''}; applying ${files.length} teleconsultation migrations${SKIP.length ? ` (left out: ${SKIP.join(', ')})` : ''}`);
for (const f of files) await owner.query(readFileSync(join(migrationsDir, f), 'utf8'));
await owner.query('SELECT pg_stat_statements_reset()');

// ── One request, the way PostgREST runs it ──────────────────────────────────
const TIMEOUT = { anon: '3s', authenticated: '8s' };
const stats = new Map(); // label -> { ms: [], wait: [], outcomes: {} }
function record(label, r, outcome) {
  let s = stats.get(label);
  if (!s) { s = { ms: [], wait: [], outcomes: {} }; stats.set(label, s); }
  s.ms.push(r.ms); s.wait.push(r.wait);
  s.outcomes[outcome] = (s.outcomes[outcome] || 0) + 1;
}
async function call(label, role, sub, ip, sql, params = []) {
  const t0 = performance.now();
  const c = await pool.connect();
  const t1 = performance.now();
  let r;
  try {
    await c.query('BEGIN');
    await c.query(`SET LOCAL ROLE ${role}`);
    await c.query(`SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.headers', $2, true),
                          set_config('statement_timeout', $3, true)`,
      [sub ?? '', JSON.stringify({ 'cf-connecting-ip': ip ?? '10.0.0.1', 'user-agent': 'load-test' }), TIMEOUTS ? TIMEOUT[role] : '0']);
    const q = await c.query(sql, params);
    await c.query('COMMIT');
    r = { ok: true, value: q.rows[0] ? Object.values(q.rows[0])[0] : null, rows: q.rows };
  } catch (e) {
    await c.query('ROLLBACK').catch(() => undefined);
    r = { ok: false, code: e.code, message: e.message };
  } finally {
    c.release();
  }
  r.wait = t1 - t0; r.ms = performance.now() - t1;
  const outcome = !r.ok ? `EXCEPTION ${r.code}` : r.value && typeof r.value === 'object' && 'ok' in r.value
    ? (r.value.ok ? 'ok' : `refused: ${r.value.error}`) : 'ok';
  record(label, r, outcome);
  return r;
}
const asStaff = (label, s, sql, params) => call(label, 'authenticated', s.auth, '10.1.0.1', sql, params);
const asPatient = (label, ip, sql, params) => call(label, 'anon', null, ip, sql, params);
const q1 = async (sql, params) => (await owner.query(sql, params)).rows;
const n1 = async (sql, params) => Number(Object.values((await owner.query(sql, params)).rows[0])[0]);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pick = a => a[Math.floor(Math.random() * a.length)];
const jpeg = (bytes) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(bytes - 4)]).toString('base64');
const lagosToday = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10);

function summarise(labels) {
  const out = {};
  for (const l of labels) {
    const s = stats.get(l); if (!s) continue;
    const row = { calls: s.ms.length, p50: percentile(s.ms, 50), p95: percentile(s.ms, 95), p99: percentile(s.ms, 99),
      max: Math.max(...s.ms), waitP95: percentile(s.wait, 95), outcomes: s.outcomes };
    for (const k of ['p50', 'p95', 'p99', 'max', 'waitP95']) row[k] = Math.round(row[k] * 10) / 10;
    out[l] = row;
    console.log(`  ${l.padEnd(26)} ${String(row.calls).padStart(6)} calls   p50 ${row.p50} ms   p95 ${row.p95} ms   p99 ${row.p99} ms   max ${row.max} ms   (queue p95 ${row.waitP95} ms)`);
    console.log(`  ${''.padEnd(26)} ${JSON.stringify(s.outcomes)}`);
  }
  return out;
}
// What the busy connections are waiting on (every 250 ms, from a separate connection).
async function sampleWaits() {
  if (!WAITS) return { stop: async () => null };
  const c = new pg.Client({ ...server, database: DB });
  await c.connect();
  const seen = {};
  let samples = 0, live = true;
  const loop = (async () => {
    while (live) {
      const r = await c.query(`SELECT coalesce(wait_event_type || ':' || wait_event, 'running') w, count(*)::int n
          FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid() GROUP BY 1`);
      samples++;
      for (const x of r.rows) seen[x.w] = (seen[x.w] || 0) + x.n;
      await sleep(250);
    }
  })();
  return {
    stop: async () => {
      live = false; await loop; await c.end();
      const avg = Object.fromEntries(Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => [k, Math.round(v / samples * 10) / 10]));
      console.log(`   busy connections on average, by what they wait on: ${JSON.stringify(avg)}`);
      return avg;
    },
  };
}
const exceptions = (labels) => labels.flatMap(l => Object.entries(stats.get(l)?.outcomes ?? {}).filter(([k]) => k.startsWith('EXCEPTION')));

// ── Seed: settings, five clinicians, availability ──────────────────────────
const [adm] = admins;
const must = (r, what) => { if (!r.ok || (r.value && r.value.ok === false)) { throw new Error(`${what}: ${JSON.stringify(r.value ?? r.message)}`); } return r.value; };
must(await asStaff('seed', adm, `SELECT public.app_teleconsult_save_settings($1::jsonb)`,
  [JSON.stringify({ hospitalId: HOSPITAL, bankName: 'Test Bank', accountName: 'Test Practice Ltd', accountNumber: '0123456789', enabled: true })]), 'settings');
for (const [i, c] of clinicians.entries()) {
  must(await asStaff('seed', adm, `SELECT public.app_teleconsult_save_clinician($1::jsonb)`,
    [JSON.stringify({ hospitalId: HOSPITAL, userId: c.id, displayName: `Dr Test Clinician${i + 1}`, mdcnNumber: `MDCN-TEST-${i + 1}`, feeNew: '15000', feeFollowUp: '10000' })]), 'clinician');
  for (let wd = 0; wd < 7; wd++) {
    must(await asStaff('seed', c, `SELECT public.app_teleconsult_save_availability($1::jsonb)`,
      [JSON.stringify({ hospitalId: HOSPITAL, clinicianId: c.id, kind: 'weekly', weekday: wd, startTime: '08:00', endTime: '17:00' })]), 'availability');
  }
}
const options = must(await asPatient('public_options', '10.0.0.1', `SELECT public.app_teleconsult_public_options(NULL)`), 'options');
const pubIds = options.clinicians.map(c => c.id);
const pubToUser = new Map((await q1(`SELECT public_id::text p, user_id u FROM teleconsult_clinicians`)).map(r => [r.p, r.u]));
const slotsByPub = new Map();
for (const p of pubIds) {
  const all = new Set();
  for (let d = 0; d <= 28; d += 7) {
    const r = must(await asPatient('public_slots', '10.0.0.1', `SELECT public.app_teleconsult_public_slots($1, $2, ($3::date + $4::int))`, [HOSPITAL, p, options.today, d]), 'slots');
    r.slots.forEach(s => all.add(s));
  }
  slotsByPub.set(p, [...all]);
}
const slotCount = [...slotsByPub.values()].reduce((a, s) => a + s.length, 0);
console.log(`Seeded 1 hospital, ${clinicians.length} clinicians (08:00-17:00 every day), ${staff.length} staff; ${slotCount} bookable slots over the next 4 weeks\n`);
results.seed = { clinicians: clinicians.length, staff: staff.length, slots: slotCount };

const payload = (o) => ({
  v: 1, hospitalId: HOSPITAL, clinicianId: o.pub, visitKind: 'new', startsAt: o.slot,
  patient: { fullName: 'Test Patient', dateOfBirth: '1980-05-01', sex: 'female', phone: o.phone, email: '', hospitalNumber: '' },
  reason: 'Review of a healing wound', safetyConfirmed: true,
  consent: { accepted: true, version: 'tc-consent-v1-draft', hash: 'a'.repeat(64) },
  pin: '2580', website: '', fillSeconds: 40,
});
let ipSeq = 1;
const freshIp = () => { const n = ipSeq++; return `10.${20 + Math.floor(n / 62500)}.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`; };
let phoneSeq = 1;
const freshPhone = () => `0803${String(phoneSeq++).padStart(7, '0')}`;
const booked = []; // { ref, token, ip, pub, slot, id }

async function reserve(label, req) {
  const r = await asPatient(label, req.ip, `SELECT public.app_teleconsult_reserve($1::jsonb)`, [JSON.stringify(payload(req))]);
  if (r.ok && r.value?.ok) booked.push({ ...req, ref: r.value.reference, token: r.value.token });
  return r;
}

// ── 1. Burst booking ────────────────────────────────────────────────────────
if (SCENARIOS.has(1)) {
  console.log(`1. Burst booking: ${N_PATIENTS} patients press "Book" at the same moment (${POOL} connections)`);
  if (INTAKE_NOISE > 0) {
    await owner.query(`INSERT INTO teleconsult_intake_log (form, ok, reason, ip, user_agent, at)
      SELECT 'reserve', false, 'bad_payload', '172.16.' || (g / 250 % 250) || '.' || (g % 250), 'noise', now() - (random() * interval '23 hours')
        FROM generate_series(1, $1) g`, [INTAKE_NOISE]);
    console.log(`   (first seeded ${INTAKE_NOISE} failed form rows from many addresses in the last day, as after an attack)`);
  }
  const hot = pubIds.map(p => slotsByPub.get(p)[Math.min(10, slotsByPub.get(p).length - 1)]);
  const repeatPhones = Array.from({ length: 10 }, freshPhone);
  const SHARED_IP = '10.250.250.250';
  const reqs = [];
  for (let i = 0; i < N_PATIENTS; i++) {
    const hotOne = i % 4 === 0;
    const pub = hotOne ? pubIds[i % pubIds.length] : pick(pubIds);
    const slot = hotOne ? hot[pubIds.indexOf(pub)] : pick(slotsByPub.get(pub));
    const phone = i % 7 === 1 ? repeatPhones[i % repeatPhones.length] : freshPhone();
    const ip = i % 10 === 3 ? SHARED_IP : freshIp();
    reqs.push({ pub, slot, phone, ip, hot: hotOne });
  }
  const t0 = performance.now();
  const w1 = await sampleWaits();
  await Promise.all(reqs.map(r => reserve('reserve (burst)', r)));
  const waits1 = await w1.stop();
  const wall = performance.now() - t0;
  const okCount = stats.get('reserve (burst)').outcomes.ok ?? 0;
  console.log(`   ${N_PATIENTS} requests finished in ${(wall / 1000).toFixed(1)} s (${(N_PATIENTS / (wall / 1000)).toFixed(0)} per second); ${okCount} held a slot`);
  const s1 = summarise(['reserve (burst)']);

  const double = await n1(`SELECT count(*) FROM teleconsult_bookings a JOIN teleconsult_bookings b
      ON a.clinician_id = b.clinician_id AND a.id < b.id AND tstzrange(a.starts_at, a.ends_at) && tstzrange(b.starts_at, b.ends_at)
     WHERE a.booking_status IN ('held', 'confirmed') AND b.booking_status IN ('held', 'confirmed')`);
  check('no double booking: no two active bookings of one clinician overlap', double === 0, double);
  const hotHeld = await q1(`SELECT starts_at, clinician_id, count(*)::int n FROM teleconsult_bookings
     WHERE booking_status IN ('held', 'confirmed') AND (clinician_id, starts_at) IN (SELECT * FROM unnest($1::text[], $2::timestamptz[]))
     GROUP BY 1, 2`, [pubIds.map(p => pubToUser.get(p)), hot]);
  check(`no contested slot went to two patients (${Math.ceil(N_PATIENTS / 4)} attempts on ${hot.length} slots)`, hotHeld.every(r => r.n === 1), hotHeld);
  check(`each of the ${hot.length} contested slots went to someone`, hotHeld.length === hot.length, hotHeld.length);
  const perPhone = await n1(`SELECT coalesce(max(n), 0) FROM (SELECT count(*) n FROM teleconsult_bookings
     WHERE booking_status = 'held' AND payment_status = 'unpaid' GROUP BY phone_key) x`);
  check('no phone number holds more than two unpaid slots', perPhone <= 2, perPhone);
  const sharedOk = await n1(`SELECT count(*) FROM teleconsult_intake_log WHERE form = 'reserve' AND ok AND ip = $1`, [SHARED_IP]);
  check('one address books at most 5 in an hour', sharedOk <= 5, sharedOk);
  const rows = await n1(`SELECT count(*) FROM teleconsult_bookings`);
  const reservedEv = await n1(`SELECT count(*) FROM teleconsult_events WHERE event = 'reserved'`);
  check('every "held" answer is one booking and one history row', rows === okCount && reservedEv === okCount, { okCount, rows, reservedEv });
  check('at most 300 bookings a day across the practice (the global cap)', okCount <= 300, okCount);
  const allowed = new Set(['ok', 'refused: slot_taken', 'refused: too_many_holds', 'refused: rate_limited']);
  const odd = Object.entries(stats.get('reserve (burst)').outcomes).filter(([k]) => !allowed.has(k));
  check('no other outcome (no errors, timeouts or deadlocks)', odd.length === 0, odd);
  results.scenarios.burst = { wallSeconds: wall / 1000, held: okCount, double, perPhoneMax: perPhone, sharedIpOk: sharedOk, latency: s1, waits: waits1 };
  console.log('');
}

// ── 2. Receipts and checking ────────────────────────────────────────────────
if (SCENARIOS.has(2) && booked.length) {
  await owner.query(`DELETE FROM teleconsult_intake_log`); // each scenario starts with fresh rate limits
  const senders = booked.slice();
  const twice = new Set(senders.filter((_, i) => i % 10 === 0).map(b => b.ref));
  console.log(`2. Receipts: ${senders.length} patients send a ~120 KB receipt picture at once (${twice.size} send two at the same time); 3 accountants and an admin check the queue together`);
  let sending = true;
  const confirmOk = new Map();
  const giveUp = Date.now() + 300000;
  const checker = async (s) => {
    while (Date.now() < giveUp) {
      const r = await asStaff('payments queue', s, `SELECT coalesce(json_agg(id ORDER BY created_at), '[]') FROM (SELECT id, created_at FROM teleconsult_payment_proofs WHERE status = 'pending' ORDER BY created_at LIMIT 25) x`);
      const ids = r.ok ? r.value : [];
      if (!ids.length) { if (!sending) return; await sleep(200); continue; }
      for (const id of ids) {
        const c = await asStaff('confirm_payment', s, `SELECT public.app_teleconsult_confirm_payment($1)`, [id]);
        if (c.ok && c.value?.ok) confirmOk.set(id, (confirmOk.get(id) || 0) + 1);
        // A second receipt for a booking already paid: staff reject it, as the payments screen offers.
        if (c.ok && c.value?.error === 'already_paid') {
          await asStaff('reject_payment', s, `SELECT public.app_teleconsult_reject_payment($1, 'Second receipt for a booking already paid')`, [id]);
        }
      }
    }
  };
  const w2 = await sampleWaits();
  const checkers = [...accountants, adm].map(checker);
  const t0 = performance.now();
  await Promise.all(senders.flatMap(b => {
    const one = () => asPatient('submit_proof', b.ip, `SELECT public.app_teleconsult_submit_proof($1, '2580', $2::jsonb)`,
      [b.token, JSON.stringify({ v: 1, payerName: 'Test Payer', amount: 15000, paidOn: lagosToday(), reference: 'TRF-LOAD', mime: 'image/jpeg', data: jpeg(120000) })]);
    return twice.has(b.ref) ? [one(), one()] : [one()];
  }));
  sending = false;
  await Promise.all(checkers);
  const waits2 = await w2.stop();
  const wall = performance.now() - t0;
  console.log(`   all sent and checked in ${(wall / 1000).toFixed(1)} s`);
  const s2 = summarise(['submit_proof', 'payments queue', 'confirm_payment', 'reject_payment']);
  const twoAccepted = await n1(`SELECT count(*) FROM (SELECT booking_id FROM teleconsult_payment_proofs WHERE status = 'accepted' GROUP BY 1 HAVING count(*) > 1) x`);
  check('no booking has two accepted receipts (one fee, paid once)', twoAccepted === 0, twoAccepted);
  const proofs = await n1(`SELECT count(*) FROM teleconsult_payment_proofs`);
  const sentOk = stats.get('submit_proof').outcomes.ok ?? 0;
  check('every receipt the patient was told was sent is stored once', proofs === sentOk, { proofs, sentOk });
  const twiceAccepted = [...confirmOk.values()].filter(n => n > 1).length;
  check('no receipt was accepted twice when two staff pressed Accept together', twiceAccepted === 0, twiceAccepted);
  const accepted = await n1(`SELECT count(*) FROM teleconsult_payment_proofs WHERE status = 'accepted'`);
  check('the accepted count matches the staff who were told "accepted"', accepted === confirmOk.size, { accepted, told: confirmOk.size });
  const pending = await n1(`SELECT count(*) FROM teleconsult_payment_proofs WHERE status = 'pending'`);
  const stuck = await q1(`SELECT b.payment_status, b.booking_status, count(*)::int n FROM teleconsult_bookings b
     WHERE EXISTS (SELECT 1 FROM teleconsult_payment_proofs p WHERE p.booking_id = b.id AND p.status = 'accepted') GROUP BY 1, 2`);
  check('every booking with an accepted receipt is paid and confirmed',
    stuck.every(r => r.payment_status === 'confirmed' && r.booking_status === 'confirmed'), stuck);
  const money = await n1(`SELECT count(*) FROM teleconsult_bookings b WHERE b.amount_received IS DISTINCT FROM
      (SELECT sum(p.decided_amount) FROM teleconsult_payment_proofs p WHERE p.booking_id = b.id AND p.status = 'accepted')
      AND EXISTS (SELECT 1 FROM teleconsult_payment_proofs p WHERE p.booking_id = b.id AND p.status = 'accepted')`);
  check('the amount received equals the accepted receipts, booking by booking', money === 0, money);
  check('no receipt left waiting', pending === 0, pending);
  const l2 = ['submit_proof', 'payments queue', 'confirm_payment', 'reject_payment'];
  check('no errors, timeouts or deadlocks', exceptions(l2).length === 0, exceptions(l2));
  results.scenarios.receipts = { wallSeconds: wall / 1000, proofs, accepted, outcomesByBooking: stuck, latency: s2, waits: waits2 };
  console.log('');
}

// ── 3. Waiting room, call pages and staff alerts ────────────────────────────
if (SCENARIOS.has(3)) {
  const today = await q1(`SELECT b.id, b.reference, b.clinician_id FROM teleconsult_bookings b
     WHERE b.booking_status = 'confirmed' ORDER BY b.reference LIMIT 40`);
  // Move them to "now" (owner, triggers off): starts a few minutes ago, distinct per clinician.
  await owner.query('ALTER TABLE teleconsult_bookings DISABLE TRIGGER USER');
  const perClin = new Map();
  for (const b of today) {
    const k = (perClin.get(b.clinician_id) || 0) + 1; perClin.set(b.clinician_id, k);
    await owner.query(`UPDATE teleconsult_bookings SET starts_at = date_trunc('minute', now()) - make_interval(mins => $2::int),
        ends_at = date_trunc('minute', now()) - make_interval(mins => $2::int) + interval '20 minutes', patient_id = 'p-load-1' WHERE id = $1`, [b.id, k]);
  }
  await owner.query('ALTER TABLE teleconsult_bookings ENABLE TRIGGER USER');
  const visits = today.map(b => ({ ...b, ...booked.find(x => x.ref === b.reference) }));
  console.log(`3. ${SECONDS} s of clinic: ${visits.length} patients in the waiting room (polling every 5 s), their clinicians on the call page (every 5 s),`);
  console.log(`   ${devices.length} staff devices polling alerts every 2 s (30 times the app's 60 s) and racing to claim each one, while new bookings, receipts and cancellations arrive`);
  await owner.query(`DELETE FROM teleconsult_intake_log`);
  const claimsOk = new Map();
  const seenAlert = new Set();
  const until = Date.now() + SECONDS * 1000;
  const startedId = await n1(`SELECT coalesce(max(id), 0) FROM teleconsult_events`);
  const device = async (s) => {
    let after = startedId;
    await sleep(Math.random() * 2000);
    while (Date.now() < until) {
      const r = await asStaff('alerts poll', s, `SELECT public.app_teleconsult_alerts($1)`, [after]);
      const items = r.ok && r.value?.ok ? r.value.items : [];
      for (const it of items) {
        after = Math.max(after, it.id);
        seenAlert.add(it.id);
        const c = await asStaff('claim_alert', s, `SELECT public.app_teleconsult_claim_alert($1)`, [it.id]);
        if (c.ok && c.value?.ok) claimsOk.set(it.id, (claimsOk.get(it.id) || 0) + 1);
      }
      await sleep(2000);
    }
  };
  const patient = async (v) => {
    await sleep(Math.random() * 5000);
    while (Date.now() < until) {
      await asPatient('patient_join (waiting)', v.ip, `SELECT public.app_teleconsult_patient_join($1, '2580')`, [v.token]);
      await sleep(5000);
    }
  };
  const clinicianPage = async (v) => {
    const c = clinicians.find(x => x.id === v.clinician_id);
    await sleep(Math.random() * 5000);
    await asStaff('staff_join', c, `SELECT public.app_teleconsult_staff_join($1)`, [v.id]);
    while (Date.now() < until) {
      await asStaff('staff_call_state', c, `SELECT public.app_teleconsult_staff_call_state($1)`, [v.id]);
      await asStaff('clinical_state', c, `SELECT public.app_teleconsult_clinical_state($1)`, [v.id]);
      await sleep(5000);
    }
  };
  const arrivals = async () => {
    const mine = [];
    for (let i = 0; i < 30 && Date.now() < until - 5000; i++) {
      const pub = pick(pubIds);
      const req = { pub, slot: pick(slotsByPub.get(pub)), phone: freshPhone(), ip: freshIp() };
      const r = await reserve('reserve (trickle)', req);
      if (r.ok && r.value?.ok) mine.push(booked[booked.length - 1]);
      if (i % 3 === 1 && mine.length) {
        const b = mine.shift();
        await asPatient('patient_cancel', b.ip, `SELECT public.app_teleconsult_patient_cancel($1, '2580')`, [b.token]);
      } else if (i % 3 === 2 && mine.length) {
        const b = mine.shift();
        await asPatient('submit_proof (trickle)', b.ip, `SELECT public.app_teleconsult_submit_proof($1, '2580', $2::jsonb)`,
          [b.token, JSON.stringify({ v: 1, payerName: 'Test Payer', amount: 15000, paidOn: lagosToday(), reference: 'TRF-LOAD', mime: 'image/jpeg', data: jpeg(60000) })]);
      }
      await sleep((SECONDS * 1000) / 35);
    }
  };
  await Promise.all([...devices.map(device), ...visits.map(patient), ...visits.map(clinicianPage), arrivals()]);
  await sleep(500);
  const labels = ['alerts poll', 'claim_alert', 'patient_join (waiting)', 'staff_join', 'staff_call_state', 'clinical_state', 'reserve (trickle)', 'patient_cancel', 'submit_proof (trickle)'];
  const s3 = summarise(labels);
  const alertEvents = await q1(`SELECT id::bigint id, event FROM teleconsult_events WHERE id > $1 AND actor_kind = 'patient'
      AND event IN ('reserved', 'proof_submitted', 'cancelled_by_patient', 'rescheduled_by_patient', 'patient_waiting')`, [startedId]);
  const pushes = await n1(`SELECT count(*) FROM teleconsult_alert_pushes`);
  const multi = [...claimsOk.values()].filter(n => n > 1).length;
  check(`each alert was claimed (pushed) once, never twice, with ${devices.length} devices racing`, multi === 0 && pushes === claimsOk.size, { multi, pushes, claimed: claimsOk.size });
  const unclaimed = alertEvents.filter(e => !claimsOk.has(Number(e.id)));
  check(`every one of the ${alertEvents.length} alerts raised was seen and claimed by a device`, unclaimed.length === 0, unclaimed.slice(0, 5));
  const byKind = alertEvents.reduce((a, e) => ({ ...a, [e.event]: (a[e.event] || 0) + 1 }), {});
  check('no errors, timeouts or deadlocks', exceptions(labels).length === 0, exceptions(labels));
  results.scenarios.clinic = { alerts: alertEvents.length, byKind, pushes, latency: s3 };
  console.log(`   alerts raised: ${JSON.stringify(byKind)}\n`);
}

// ── 4. Automatic deletion while the clinic is busy ──────────────────────────
if (SCENARIOS.has(4)) {
  console.log(`4. Automatic deletion: ${HISTORY} old bookings (with history, receipts and transcripts) are seeded; the deletion runs`);
  console.log('   from a staff alert poll (as in production without pg_cron) while patients book and 20 devices poll');
  // Copy a plain unpaid hold (no payment or call details) where there is one.
  const template = (await q1(`SELECT id FROM teleconsult_bookings ORDER BY (booking_status = 'held' AND payment_status = 'unpaid') DESC, created_at LIMIT 1`))[0];
  const proofTemplate = (await q1(`SELECT id FROM teleconsult_payment_proofs ORDER BY created_at LIMIT 1`))[0];
  if (!template || !proofTemplate) throw new Error('Scenario 4 needs scenarios 1 and 2 first (it copies a booking and a receipt).');
  const t0 = performance.now();
  for (const t of ['teleconsult_bookings', 'teleconsult_events', 'teleconsult_payment_proofs', 'teleconsult_transcript_parts']) {
    await owner.query(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
  }
  // Category by g % 20: 0-9 never became a visit and are over a year old (deleted); 10 owes a refund (kept);
  // 11-14 completed long ago (kept; transcripts and pictures deleted); 15-16 cancelled under a year ago (kept);
  // 17-19 signed in the last month (kept, with their transcripts and pictures).
  await owner.query(`
    CREATE TEMP TABLE hist AS
    SELECT g, CASE WHEN g % 20 <= 9 THEN 'del' WHEN g % 20 = 10 THEN 'refund' WHEN g % 20 <= 14 THEN 'old_visit'
                   WHEN g % 20 <= 16 THEN 'recent_cancel' ELSE 'recent_visit' END AS cat,
           CASE WHEN g % 20 <= 10 THEN now() - make_interval(days => 380 + (g % 300))
                WHEN g % 20 <= 14 THEN now() - make_interval(days => 120 + (g % 500))
                WHEN g % 20 <= 16 THEN now() - make_interval(days => 100 + (g % 200))
                ELSE now() - make_interval(days => 3 + (g % 22)) END + make_interval(mins => g % 1440) AS st,
           (SELECT string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + ((g::bigint + 300000000) / (32::bigint ^ k)::bigint % 32)::int, 1), '' ORDER BY k DESC)
              FROM generate_series(0, 5) k) AS ref
      FROM generate_series(1, ${HISTORY}) g;
    DELETE FROM hist h WHERE EXISTS (SELECT 1 FROM teleconsult_bookings b WHERE b.reference = 'TC-' || h.ref);
    INSERT INTO teleconsult_bookings
    SELECT r.* FROM hist h, (SELECT * FROM teleconsult_bookings WHERE id = '${template.id}') t,
    LATERAL jsonb_populate_record(NULL::teleconsult_bookings, to_jsonb(t) || jsonb_build_object(
        'id', 'hist-' || h.g, 'reference', 'TC-' || h.ref,
        'token_hash', encode(sha256(convert_to('hist-' || h.g, 'UTF8')), 'hex'),
        'patient_name', 'Load History ' || h.cat, 'phone_key', '9' || lpad(h.g::text, 9, '0'), 'room_name', NULL, 'patient_id', NULL,
        'starts_at', h.st, 'ends_at', h.st + interval '20 minutes', 'updated_at', h.st + interval '20 minutes',
        'created_at', h.st - interval '2 days', 'hold_expires_at', h.st - interval '2 days' + interval '1 hour',
        'booking_status', CASE h.cat WHEN 'del' THEN (ARRAY['cancelled', 'cancelled', 'expired', 'no_show_patient'])[1 + h.g % 4]
                                     WHEN 'refund' THEN 'cancelled' WHEN 'recent_cancel' THEN 'cancelled' ELSE 'completed' END,
        'payment_status', CASE WHEN h.cat = 'refund' THEN 'refund_due'
                               WHEN h.cat IN ('old_visit', 'recent_visit') OR (h.cat = 'del' AND h.g % 4 = 3) THEN 'waived' ELSE 'unpaid' END,
        'amount_received', CASE WHEN h.cat = 'refund' THEN 15000 ELSE 0 END,
        'payment_confirmed_at', NULL, 'payment_confirmed_by', NULL, 'payment_confirmed_by_name', NULL,
        'waive_reason', CASE WHEN h.cat IN ('old_visit', 'recent_visit') OR (h.cat = 'del' AND h.g % 4 = 3) THEN 'Test waiver' END,
        'call_status', 'not_started',
        'signed_at', CASE WHEN h.cat IN ('old_visit', 'recent_visit') THEN h.st + interval '1 hour' END,
        'encounter_id', CASE WHEN h.cat IN ('old_visit', 'recent_visit') THEN 'enc-hist-' || h.g END)) r;
    INSERT INTO teleconsult_events (booking_id, actor_kind, event, at)
    SELECT 'hist-' || h.g, CASE WHEN k = 1 THEN 'patient' ELSE 'system' END, CASE WHEN k = 1 THEN 'reserved' ELSE 'hold_expired' END,
           h.st - interval '2 days' + make_interval(mins => k)
      FROM hist h, generate_series(1, 5) k;
    INSERT INTO teleconsult_payment_proofs
    SELECT r.* FROM hist h, (SELECT * FROM teleconsult_payment_proofs WHERE id = '${proofTemplate.id}') p,
    LATERAL jsonb_populate_record(NULL::teleconsult_payment_proofs, to_jsonb(p) || jsonb_build_object(
        'id', 'hist-proof-' || h.g, 'booking_id', 'hist-' || h.g, 'status', 'accepted', 'decided_amount', 15000,
        'data', repeat('QUFB', 1000), 'bytes', 3000, 'image_deleted_at', NULL,
        'decided_at', h.st - interval '1 day', 'created_at', h.st - interval '2 days', 'updated_at', h.st - interval '1 day')) r
     WHERE h.cat IN ('old_visit', 'recent_visit') OR (h.cat = 'del' AND h.g % 5 = 0);
    INSERT INTO teleconsult_transcript_parts (booking_id, seq, seconds, utterances)
    SELECT 'hist-' || h.g, k, 60, '[{"who":"clinician","start":0,"text":"Fictional words for the load test."}]'::jsonb
      FROM hist h, generate_series(0, 3) k
     WHERE h.cat IN ('old_visit', 'recent_visit') OR (h.cat = 'del' AND h.g % 10 = 1);
  `);
  // A clinic morning: lapsed unpaid holds that the purge, the bookings and the patients' own pages all try to close.
  await owner.query(`
    INSERT INTO teleconsult_bookings
    SELECT r.* FROM generate_series(1, 300) g, (SELECT * FROM teleconsult_bookings WHERE id = '${template.id}') t,
    LATERAL jsonb_populate_record(NULL::teleconsult_bookings, to_jsonb(t) || jsonb_build_object(
        'id', 'lapsed-' || g, 'reference', 'TC-' || (SELECT string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + ((g::bigint + 600000000) / (32::bigint ^ k)::bigint % 32)::int, 1), '' ORDER BY k DESC) FROM generate_series(0, 5) k),
        'token_hash', encode(sha256(convert_to('lapsed-' || g, 'UTF8')), 'hex'), 'phone_key', '8' || lpad(g::text, 9, '0'),
        'patient_name', 'Load Lapsed hold', 'room_name', NULL, 'clinician_id', (ARRAY[${clinicians.map(c => `'${c.id}'`).join(',')}])[1 + g % 5],
        'starts_at', now() + interval '400 days' + make_interval(mins => 30 * g), 'ends_at', now() + interval '400 days' + make_interval(mins => 30 * g + 20),
        'booking_status', 'held', 'payment_status', 'unpaid', 'hold_expires_at', now() - interval '1 minute')) r;
  `);
  // Pilot invitations (20270115100000), when that file is in place: more old ones than one run deletes.
  // Deleted 1 year after used / revoked / ran out (whichever is set first in that order); younger ones kept.
  const hasInvites = await n1(`SELECT count(*) FROM pg_class WHERE oid = to_regclass('public.teleconsult_invitations')`) > 0;
  if (hasInvites) {
    await owner.query(`
      INSERT INTO teleconsult_invitations (id, hospital_id, token_hash, phone, phone_key, patient_name, created_by, created_at, expires_at, revoked_at)
      SELECT 'inv-' || k || '-' || g, 'h-load', encode(sha256(convert_to('inv-' || k || '-' || g, 'UTF8')), 'hex'),
             '0807' || lpad(g::text, 7, '0'), '7' || lpad(g::text, 9, '0'), 'Load Invite ' || k, 'u-admin1', c, c + interval '14 days', r
        FROM (VALUES ('old_expired', 2500, now() - interval '400 days', NULL::timestamptz),
                     ('old_revoked', 300, now() - interval '370 days', now() - interval '369 days'),
                     ('young_expired', 200, now() - interval '200 days', NULL),
                     ('young_revoked', 100, now() - interval '420 days', now() - interval '10 days')) v(k, n, c, r),
             generate_series(1, n) g;
    `);
  }
  for (const t of ['teleconsult_bookings', 'teleconsult_events', 'teleconsult_payment_proofs', 'teleconsult_transcript_parts']) {
    await owner.query(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
  }
  await owner.query('ANALYZE');
  const seeded = await q1(`SELECT (SELECT count(*) FROM teleconsult_bookings)::int bookings, (SELECT count(*) FROM teleconsult_events)::int events,
      (SELECT count(*) FROM teleconsult_payment_proofs)::int proofs, (SELECT count(*) FROM teleconsult_transcript_parts)::int parts`);
  console.log(`   seeded in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${JSON.stringify(seeded[0])}`);
  const before = Object.fromEntries((await q1(`SELECT substr(patient_name, 14) cat, count(*)::int n FROM teleconsult_bookings WHERE id LIKE 'hist-%' GROUP BY 1`)).map(r => [r.cat, r.n]));
  const expectParts = await n1(`SELECT count(*) FROM teleconsult_transcript_parts t JOIN teleconsult_bookings b ON b.id = t.booking_id WHERE b.patient_name = 'Load History old_visit' AND b.signed_at < now() - interval '30 days'`);
  const expectPics = await n1(`SELECT count(*) FROM teleconsult_payment_proofs p JOIN teleconsult_bookings b ON b.id = p.booking_id WHERE b.patient_name = 'Load History old_visit' AND p.decided_at < now() - interval '90 days'`);

  await owner.query(`DELETE FROM teleconsult_purge_log`); // the next alert poll runs the deletion
  await owner.query(`DELETE FROM teleconsult_intake_log`);
  const busyUntil = Date.now() + 20000;
  const tPurge = performance.now();
  const poller = async (s, i) => {
    await sleep(i * 50);
    while (Date.now() < busyUntil) { await asStaff('alerts poll (purge)', s, `SELECT public.app_teleconsult_alerts(0)`, []); await sleep(1000); }
  };
  const bookers = async () => {
    const out = [];
    for (let i = 0; i < 150; i++) {
      const pub = pick(pubIds);
      out.push(reserve('reserve (during purge)', { pub, slot: pick(slotsByPub.get(pub)), phone: freshPhone(), ip: freshIp() }));
      await sleep(100);
    }
    await Promise.all(out);
  };
  await Promise.all([...devices.map(poller), bookers()]);
  const firstRuns = await n1(`SELECT count(*) FROM teleconsult_purge_log`);
  // Catching up: where a run stops at its batch limit, the next poll a minute later runs it again.
  // Time is moved on by back-dating the last run, and one staff device polls.
  const batched = await n1(`SELECT count(*) FROM pg_proc WHERE proname = 'app_teleconsult_purge_batch'`) > 0;
  if (batched && firstRuns > 0) {
    const cap = Object.fromEntries((await q1(`SELECT w, public.app_teleconsult_purge_batch(w) n FROM unnest(ARRAY['receipt_picture', 'transcript', 'unfinished', 'alert', 'invitation']) w`)).map(r => [r.w, r.n]));
    for (let i = 0; i < 1000; i++) {
      const last = (await q1(`SELECT * FROM teleconsult_purge_log ORDER BY at DESC, id DESC LIMIT 1`))[0];
      const capped = last.receipt_pictures >= cap.receipt_picture || last.transcripts >= cap.transcript
        || last.bookings >= cap.unfinished || last.alerts >= cap.alert
        || (cap.invitation != null && (last.invitations ?? 0) >= cap.invitation);
      if (!capped) break;
      await owner.query(`UPDATE teleconsult_purge_log SET at = at - interval '2 minutes' WHERE id = $1`, [last.id]);
      await asStaff('alerts poll (catching up)', pick(devices), `SELECT public.app_teleconsult_alerts(0)`, []);
    }
  }
  const log = await q1(`SELECT * FROM teleconsult_purge_log ORDER BY id`);
  const s4 = summarise(['alerts poll (purge)', 'reserve (during purge)', 'alerts poll (catching up)']);
  check('the deletion ran from the alert poll and finished', log.length >= 1, log);
  if (log.length) {
    const sum = k => log.reduce((a, r) => a + r[k], 0);
    console.log(`   deletion: ${log.length} run(s) (${firstRuns} while busy, the rest one a "minute" apart); in all ${JSON.stringify({ receipt_pictures: sum('receipt_pictures'), transcripts: sum('transcripts'), bookings: sum('bookings') })}`);
  }
  const after = Object.fromEntries((await q1(`SELECT substr(patient_name, 14) cat, count(*)::int n FROM teleconsult_bookings WHERE id LIKE 'hist-%' GROUP BY 1`)).map(r => [r.cat, r.n]));
  check(`all ${before.del} unfinished bookings over a year old were deleted`, !after.del, after.del);
  for (const k of ['refund', 'old_visit', 'recent_cancel', 'recent_visit']) check(`kept: every "${k}" booking (${before[k]})`, after[k] === before[k], { before: before[k], after: after[k] });
  const orphan = await n1(`SELECT (SELECT count(*) FROM teleconsult_events e WHERE NOT EXISTS (SELECT 1 FROM teleconsult_bookings b WHERE b.id = e.booking_id))
      + (SELECT count(*) FROM teleconsult_payment_proofs p WHERE NOT EXISTS (SELECT 1 FROM teleconsult_bookings b WHERE b.id = p.booking_id))
      + (SELECT count(*) FROM teleconsult_transcript_parts t WHERE NOT EXISTS (SELECT 1 FROM teleconsult_bookings b WHERE b.id = t.booking_id))`);
  check('nothing left behind from deleted bookings', orphan === 0, orphan);
  const partsLeft = await n1(`SELECT count(*) FROM teleconsult_transcript_parts t JOIN teleconsult_bookings b ON b.id = t.booking_id WHERE b.patient_name = 'Load History old_visit'`);
  const recentParts = await n1(`SELECT count(*) FROM teleconsult_transcript_parts t JOIN teleconsult_bookings b ON b.id = t.booking_id WHERE b.patient_name = 'Load History recent_visit'`);
  check(`transcripts signed over 30 days ago deleted (${expectParts} parts); recent ones kept (${recentParts})`, partsLeft === 0 && recentParts === before.recent_visit * 4, { partsLeft, recentParts });
  const picsLeft = await n1(`SELECT count(*) FROM teleconsult_payment_proofs p JOIN teleconsult_bookings b ON b.id = p.booking_id WHERE b.patient_name = 'Load History old_visit' AND p.data <> ''`);
  const recentPics = await n1(`SELECT count(*) FROM teleconsult_payment_proofs p JOIN teleconsult_bookings b ON b.id = p.booking_id WHERE b.patient_name = 'Load History recent_visit' AND p.data <> '' AND p.image_deleted_at IS NULL`);
  check(`receipt pictures decided over 90 days ago removed (${expectPics}); recent ones kept (${recentPics})`, picsLeft === 0 && recentPics === before.recent_visit, { picsLeft, recentPics });
  const lapsed = await n1(`SELECT count(*) FROM teleconsult_bookings WHERE id LIKE 'lapsed-%' AND booking_status <> 'expired'`);
  check('all 300 lapsed holds were closed', lapsed === 0, lapsed);
  if (hasInvites) {
    const inv = Object.fromEntries((await q1(`SELECT substr(patient_name, 13) k, count(*)::int n FROM teleconsult_invitations WHERE id LIKE 'inv-%' GROUP BY 1`)).map(r => [r.k, r.n]));
    const logged = log.reduce((a, r) => a + (r.invitations ?? 0), 0);
    check('pilot invitations over a year past use/revoke/expiry deleted (2,800), younger kept (300), all counted in the log',
      !inv.old_expired && !inv.old_revoked && inv.young_expired === 200 && inv.young_revoked === 100 && logged === 2800, { inv, logged });
  }
  const exc = exceptions(['alerts poll (purge)', 'reserve (during purge)', 'alerts poll (catching up)']);
  check('no deadlocks, timeouts or errors while it ran', exc.length === 0, exc);
  const okDuring = stats.get('reserve (during purge)').outcomes.ok ?? 0;
  const odd4 = Object.entries(stats.get('reserve (during purge)').outcomes).filter(([k]) => !['ok', 'refused: slot_taken'].includes(k));
  check('patients could still book while it ran', okDuring > 0 && odd4.length === 0, stats.get('reserve (during purge)').outcomes);
  results.scenarios.deletion = { seeded: seeded[0], purgeLog: log, wallSeconds: (performance.now() - tPurge) / 1000, latency: s4 };
  console.log('');
}

// ── 5. Reading the diary ────────────────────────────────────────────────────
if (SCENARIOS.has(5)) {
  const N = 2000;
  console.log(`5. Reading: ${N} anonymous "show me free times" requests (a week each), ${POOL} at a time, with all the bookings above in place`);
  await Promise.all(Array.from({ length: N }, (_, i) => {
    const p = pick(pubIds);
    const d = Math.floor(Math.random() * 28);
    return i % 10 === 0
      ? asPatient('public_options', freshIp(), `SELECT public.app_teleconsult_public_options(NULL)`)
      : asPatient('public_slots', freshIp(), `SELECT public.app_teleconsult_public_slots($1, $2, ($3::date + $4::int))`, [HOSPITAL, p, options.today, d]);
  }));
  const s5 = summarise(['public_slots', 'public_options']);
  check('no errors or timeouts', exceptions(['public_slots', 'public_options']).length === 0, exceptions(['public_slots', 'public_options']));
  results.scenarios.reading = { latency: s5 };
  console.log('');
}

// ── Where the time went ─────────────────────────────────────────────────────
console.log('Slowest statements inside the functions (pg_stat_statements, by total time):');
const top = await q1(`SELECT calls::int, round(total_exec_time)::int total_ms, round(mean_exec_time::numeric, 2)::float mean_ms,
    round(max_exec_time::numeric, 1)::float max_ms, regexp_replace(left(query, 110), '\\s+', ' ', 'g') q
    FROM pg_stat_statements WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
     AND query !~* '^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT set_config|ALTER TABLE|INSERT INTO teleconsult_bookings\\s+SELECT|CREATE TEMP)'
   ORDER BY total_exec_time DESC LIMIT 15`).catch(() => []);
for (const r of top) console.log(`  ${String(r.total_ms).padStart(7)} ms  ${String(r.calls).padStart(6)} calls  mean ${r.mean_ms} ms  max ${r.max_ms} ms  ${r.q}`);
results.topStatements = top;

console.log(`\n${checksPassed} checks passed, ${checksFailed} failed`);
results.checks = { passed: checksPassed, failed: checksFailed };
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
await pool.end();
await owner.end();
if (!KEEP) await admin.query(`DROP DATABASE ${DB} WITH (FORCE)`);
else console.log(`Kept database ${DB}`);
await admin.end();
process.exit(checksFailed ? 1 : 0);
