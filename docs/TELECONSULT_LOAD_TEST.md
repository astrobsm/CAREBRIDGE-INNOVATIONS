# Video consultations: load test

Run on 23 December 2026, on one Windows machine, against a throwaway local
Postgres 16. Nothing touched production, Supabase, Vercel, LiveKit or Deepgram.
All patients, staff, phone numbers and pictures were made up.

**Result:** four faults found that would have shown patients and staff an error
when the practice was busy or had a year or more of history. All four are fixed
in `supabase/migrations/20270116100000_teleconsult_load_fixes.sql`, which must
be run in the Supabase SQL editor before the code is merged. With the fix,
every check passes.

**SQL order:** `20270114100000_teleconsult_readiness.sql`, then
`20270115100000_teleconsult_pilot_invites.sql` (pilot invitations), then this
file `20270116100000`. The pilot file also replaces the deletion run; this file
replaces it again in batches and keeps the pilot's step (invitations deleted 1
year after they were used, revoked or ran out, counted in the log). It refuses
to run if the pilot file has not been run first. Merge this change only after
the pilot change.

**Re-check with the pilot file (23 Dec 2026):** all files 14, 15 and 16 loaded
in a fresh Postgres capped at 1.5 GB. A short run (`--patients 60 --pool 20
--history 2000 --seconds 15 --waits`) passed 33 of 33 checks, including a new
one: 2,800 invitations over a year old deleted in 2 batches and counted in the
log, 300 younger ones kept. The pilot's own database checks (143), the staff
alerts and deletion checks (121) and the other suites also passed.

## 1. How it was run

```
docker run -d --name tc-load-pg -e POSTGRES_PASSWORD=<any> -p 127.0.0.1:55641:5432 postgres:16 \
  -c max_connections=400 -c shared_preload_libraries=pg_stat_statements -c pg_stat_statements.track=all
npm install --no-save pg@8
node scripts/teleconsult-load-test.mjs --db postgres://postgres:<any>@127.0.0.1:55641/postgres --pool 50 --waits
```

- The script **refuses any database that is not on this machine** (localhost,
  127.0.0.1 or ::1, no TLS, no hosted-service name in the address). It
  creates its own database (`tc_load_…`) and drops it at the end.
- It applies every `*teleconsult*.sql` migration in order, on top of small
  stand-ins for the app's `users`, `patients`, `hospitals` and `appointments`
  tables. The pilot file (`20270115100000`) must be in the folder (it is once
  that change is merged); without it the fix file stops with "Run
  20270115100000_teleconsult_pilot_invites.sql first".
- When the pilot's invitations table is there, scenario 4 also adds 3,100 pilot
  invitations (2,800 over a year past use, revoke or expiry) and checks that
  exactly those are deleted and counted.
- It calls the database functions the way Supabase's API does:
  - one transaction per request;
  - the role switched to `anon` (patients) or `authenticated` (staff);
  - the signed-in user and the caller's address passed in;
  - Supabase's time limits applied: **3 seconds for patients, 8 seconds for
    staff**. A request over its limit is cancelled and the person sees an error.
- Seed data: 1 hospital, 5 clinicians available 08:00–17:00 every day (1,785
  bookable slots over 4 weeks), and 20 staff (clinicians, admins, accountants,
  consultants, surgeons, nurses).
- `--skip-migration 20270116` runs the same test without the fix, for the
  "before" numbers.

## 2. What was tested

| # | Scenario | What is checked |
|---|---|---|
| 1 | **Burst booking.** 400 patients press "Book" at the same moment. A quarter of them want the same 5 slots; 10 phone numbers try 6 times each; 40 come from one address. | No two active bookings of a clinician overlap; each contested slot goes to exactly one patient; no phone holds more than 2 unpaid slots; one address books at most 5 an hour; at most 300 bookings a day; every "held" answer is one booking; no errors. |
| 2 | **Receipts.** Every patient who booked sends a ~120 KB receipt picture at the same moment (1 in 10 sends two at once). 3 accountants and an admin work the queue together, often pressing Accept on the same receipt. | Every receipt the patient was told was sent is stored once; no receipt accepted twice; no booking with two accepted receipts; the amount received equals the accepted receipts; every paid booking is confirmed; no errors. |
| 3 | **A minute of clinic.** 40 patients in the waiting room (polling every 5 s, as the page does). Their clinicians are on the call page (two requests every 5 s). 20 staff devices poll the alert bell every 2 s (30 times the app's rate) and race to claim each alert. New bookings, receipts and cancellations keep arriving. | Each alert is pushed once, never twice; every alert raised is seen and claimed; no errors. |
| 4 | **Automatic deletion while busy.** 20,000 old bookings are added, with 100,000 history rows, 9,000 receipts and 32,000 transcript pieces, plus 300 lapsed holds. Deletion then starts from a staff alert poll (as in production without pg_cron) while 150 patients book and 20 devices poll. | Exactly the right rows deleted (unfinished bookings over a year old, transcripts 30 days after signing, pictures 90 days after the decision); everything else kept; nothing left behind; patients can still book; no errors. |
| 5 | **Reading the diary.** 2,000 "show me free times" requests (a week each), with all the bookings above in place. | No errors. |

There was also a run with 50,000 failed form attempts in the rate-limit log
(as after an attack) before the burst.

## 3. Results

50 database connections at once. "p50/p95" means half / 95% of requests were
faster than this. All times include waiting inside the database.

| Scenario | Before the fix | After the fix |
|---|---|---|
| 1. 400 bookings at once | p50 0.76 s, p95 2.2 s, 48 a second. **With 100 connections: 367 of 400 cancelled at 3 s; 26 booked.** | p50 0.18 s, p95 0.62 s, 149 a second. No errors. |
| 2. 235 receipts at once | p95 1.8 s. **With 100 connections: 24 of 29 cancelled at 3 s.** | p95 0.30 s. No errors. |
| 3. Clinic minute | No errors; worst alert claim 2.6 s | No errors; worst alert claim 0.12 s |
| 4. Deletion while busy | One 8.0-second run (just under the 8 s limit). **71 of 150 bookings in that time cancelled at 3 s.** In another run with the same backlog, the deletion itself was cancelled every time, so nothing was ever deleted. | 41 short runs (each under 1.2 s), one a minute, clearing the backlog. All 150 bookings went through (p95 0.62 s). |
| 5. 2,000 free-time reads | p50 2.0 s, **232 cancelled at 3 s** | p50 0.63 s, p95 1.0 s. No errors. |
| Burst after 50,000 junk attempts | not run | p95 0.85 s. No errors. |

In every run, before and after: **no double booking, no receipt accepted
twice, no alert pushed twice, no deadlock.** The rules held; the failures
were all requests that took too long.

## 4. What was wrong, and the fix

1. **Every booking in the practice waited for the one before it.** The
   rate-limit check took one lock for the whole practice and held it until
   the booking was saved, including the slow free-time check. The same lock
   was used for receipt uploads. Now the lock is per address. The
   practice-wide lock is taken only when the day is within 50 bookings of the
   300-a-day cap, so the cap still holds. Double booking is still prevented by
   the per-clinician lock and the unique slot index, which are unchanged.
2. **The diary clash check was slow on a big database.** For every candidate
   slot it looked up the appointments table's columns five times in
   `information_schema`, which is slow when there are many tables, as in
   production. It now reads the same facts from `pg_catalog`. The old and new
   versions gave the same answer in all 6,480 comparisons, across 10 table
   shapes.
3. **Free times got slower with every booking ever made.** Each slot was
   compared with all of the clinician's past bookings. Now each slot looks
   only at bookings starting within 3 hours (plus the gap) of it. No booking
   can be longer than 3 hours (a database rule), so nothing is missed. The old
   and new versions gave the same free times on 150, 400 and 3,000 random
   bookings. One week with 3,000 bookings took 26 ms instead of 190 ms.
4. **Deletion did everything in one go, inside a staff poll.** Supabase stops
   a staff request after 8 seconds. With a large backlog the run was stopped
   and undone every time, so nothing was ever deleted and that device's bell
   failed once a minute. While it ran, it also held the lapsed holds it was
   closing, so bookings for those clinicians waited and failed. Now each run
   does at most 300 pictures, 100 transcripts, 300 bookings and 2,000 alert
   claims, and closes lapsed holds last. When a run reaches a limit, the next
   poll a minute later runs it again. What is deleted, and when, does not
   change.

The earlier Postgres suites still pass with the fix applied: payments and
hardening 84, notify and retention 121, race 24, staff 102, clinical 135,
Phase 5 178.

## 5. Limits: what this does not show

- **One machine.** The database, the test and other work shared one PC.
  Numbers changed between runs by several times. One "after" run, made while
  the machine was also busy with other work, had 171 receipt uploads cancelled.
  The two runs after it had none. Treat the numbers as a comparison, not a
  promise.
- **No Supabase API, Vercel, LiveKit or Deepgram in the loop.** In production,
  Supabase's API also limits how many requests reach the database at once.
  That limit depends on the project's size and was not checked. It probably
  makes a burst queue rather than fail. The 3 s and 8 s limits are Supabase's
  defaults. If the project has changed them, the margins change.
- **Production's database is bigger** (the whole EMR). Fault 2 was found
  because `information_schema` grows with it; other slow spots may exist that
  a small test database cannot show.
- **Video and transcription were not loaded.** Only the database side of
  joining a call was.
- **400 bookings at once is far above what the practice will see.** It was
  chosen to find the breaking points. With the fix, the database handled
  about 150 bookings a second here.

## 6. Possible later improvements (not needed now)

- An index on the rate-limit log's time would make its 30-day clean-up
  cheaper after an attack. It currently adds about 35 ms per booking with
  50,000 junk rows.
- The free-time check still examines each slot separately. It is fast enough
  now (a week in about 0.15 s with 4,000 past bookings per clinician).
