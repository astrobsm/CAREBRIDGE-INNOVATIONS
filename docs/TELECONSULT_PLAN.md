# Teleconsultation module: plan (Phase 0)

Status: **for the owner's approval. No feature code has been written.**
Written 22 December 2026 against `main` at `dc0005d`.

This plan follows the master prompt (`telemedicine-module-master-prompt.md`). The prompt's section numbers are quoted as "§n". Where the code differs from the prompt, this plan says so and follows the code.

---

## 1. Where the code differs from the prompt (§2, §3)

| # | The prompt says | The code says | What the plan does |
|---|---|---|---|
| D1 | Migrations reach production automatically through `.github/workflows/supabase-migrations.yml`. | The workflow exists, but **every run since September has failed** (the GitHub account is billing-locked; the last run was 19 Oct). In practice, SQL reaches production only when the owner runs it. **Hazard:** if billing is restored, `supabase db push --include-all` with an empty history table replays the whole folder, and older migrations re-create "allow all" policies (`docs/AUTH_ROLLOUT.md:25-28`). | Stage each SQL file for the owner to run by hand, as with every recent module. Recommend disabling that workflow before billing is restored (a separate one-line PR, on request). |
| D2 | Receipts follow the home-care pattern with "upload limits, image checks". | Home-care receipt images are stored **base64 in a TEXT column** (`home_care_payment_proofs.data`, at most 300,000 bytes, checked by its first bytes), not in a storage bucket. | Same: base64 column, the same limits, the same `…_image_magic_ok` check, plus a `sha256` image hash for spotting reuse. |
| D3 | Staff confirmation is "a single idempotent transaction". | Home care confirms with a **direct column UPDATE under RLS** (`proofService.ts:55-79`, `.eq('status','pending')`). It is idempotent, but nothing else happens in the same transaction. | Use a `SECURITY DEFINER` function, `app_teleconsult_confirm_payment`, granted to `authenticated` only. It checks the role on the server, locks the booking row, and changes the proof, payment and booking states in one transaction. A second call returns `already_confirmed`. |
| D4 | "Create one paid `Invoice` through `InvoiceOps`." | `InvoiceOps` has only a bare `create` and `update` (`operations.ts:755-790`); nothing creates a paid invoice. The cloud `invoices` table was created by the old root `supabase-*.sql` files, so its production columns are not described by any migration. | The confirm function **reserves an invoice id** on the booking (`invoice_id`, a uuid generated once). The staff browser then writes the paid invoice with Dexie `put` using that id, and syncs it as usual. Pressing twice, or two staff at once, writes the same id: one invoice. The new helper is `InvoiceOps.createPaid` in `operations.ts`. The SQL never writes to `invoices`. |
| D5 | A receipt based on `receiptCore.ts`. | `receiptCore.ts` makes **acknowledgement** PDFs (`ACK-<reference>`) with no EMR imports, so the patient page can use it. | Reuse `receiptCore.ts` with a new `ackFromTeleconsultFacts`. |
| D6 | `telemedicine` must be added "to every place that lists the types". | There is one registry, `src/domains/clinical/data/encounterTypes.ts`, and a test enforces it (`encounterTypes.test.ts:24,46`). Two lists are hard-coded: `ClinicalEncounterPage.tsx:2186-2190` and `:2263-2266`. `clinical_encounters.type` is TEXT with no CHECK. | Add `'telemedicine'` to the `EncounterType` union and the registry, and fix the two hard-coded spots. No SQL. |
| D7 | Patient pages must not load the EMR. | The pattern is in place: `src/main.tsx` checks an `isPublic…Path` helper and loads a small boot file (`home-care/public/intakeBoot.tsx`), which calls `/rest/v1/rpc/<fn>` with plain `fetch` and no supabase-js. | Same: `src/domains/teleconsult/route.ts` (no imports) and `public/teleconsultBoot.tsx`. |
| D8 | Add the route to `PUBLIC_PAGE_PATHS` in `public/sw.js`. | It is also needed elsewhere. Any **new `/api/*` POST is queued offline by the service worker with a fake 202 reply** unless it is in `LIVE_API_PREFIXES` (`sw.js:121-182`), which would fake a successful join. A test keeps `PUBLIC_PAGE_PATHS` in step with `main.tsx`. | Add `teleconsult` to `PUBLIC_PAGE_PATHS`, and add both new endpoints to `LIVE_API_PREFIXES`, with a test. |
| D9 | No CSP issue is mentioned. | There is **no Content-Security-Policy and no Permissions-Policy** header anywhere, so nothing blocks `wss://…livekit.cloud`. Link routes send `X-Frame-Options: DENY`. | Add a `/teleconsult/(.*)` header block like `/consent-link/`, plus `Permissions-Policy: camera=(self), microphone=(self), display-capture=()`. |
| D10 | Staff push for "receipt uploaded", "patient waiting". | Push is sent by a **Supabase Edge Function** (`send-push-notification`), which the staff client calls through `webPushService.sendPushToHospital`. Patients have no session, so they cannot call it. | Staff pages call push when they see a change. A patient upload cannot push by itself in version 1. Instead, the payment queue shows a count badge and refreshes every 30 s. Listed as an assumption (A6). |
| D11 | A "reviewed file" of controlled drugs. | `bnfMedicationDatabase.ts` already flags 54 entries `controlledDrug: true`. | `teleconsult/controlledDrugs.ts` takes that flag and adds an owner-reviewed extra list. A test fails if the flag and the file disagree. |
| D12 | Phone validation is copied from the public booking page. | `validatePhoneNumber` (`clinicLocations.ts:324`) accepts **Nigerian numbers only**. | Reuse it. A patient abroad must give a Nigerian WhatsApp number in version 1 (assumption A7). |
| D13 | The staff guards are reused "in every new staff endpoint". | `requireAppUser(req,res)` returns `{appUser}` with `role` and `hospital_id`. `guardSameOrigin` returns `true` when it has already answered. | Same. |
| D14 | The clinician's registration details are shown on the booking page. | `User.licenseNumber` exists in TypeScript, but no migration declares a column for it. | Store the public profile (display name, title, MDCN number, fees) in a new `teleconsult_clinicians` table, so the booking page never reads `users`. |

## 2. Files to add or change

### New domain, `src/domains/teleconsult/`
```
route.ts                   isPublicTeleconsultPath (no imports)
permissions.ts             canTeleconsult(role, action), the same shape as home-care
types.ts                   Booking, Proof, Settings, Availability, the three state unions
states.ts                  allowed transitions (mirrors the SQL, unit-tested)
slots.ts                   slot generation for display (the server decides)
timezone.ts                Africa/Lagos formatting, "Nigeria time (WAT)" label
content/safety.ts          emergency warning signs (DRAFT, owner review)
content/consent.ts         consent text + version + hash (DRAFT: clinical and legal review)
content/messages.ts        wa.me message templates
controlledDrugs.ts         see D11
public/teleconsultBoot.tsx light start-up
public/api.ts              plain-fetch RPC calls (as home-care intakeApi.ts)
public/BookApp.tsx         /teleconsult/book
public/VisitApp.tsx        /teleconsult/visit/<token>: pay, status, join, summary
public/DeviceCheck.tsx     camera, microphone, connection
video/VideoProvider.ts     interface
video/livekitProvider.ts   lazy-imports livekit-client
video/CallView.tsx         shared by the patient and staff (mute, camera, flip, quality, chat)
staff/TeleconsultPage.tsx  tabs: Today, Payments, Bookings, Availability, Settings
staff/PaymentQueue.tsx, ConfirmPaymentDialog.tsx, MatchPatientSheet.tsx,
staff/TodayList.tsx, PreCallChecks.tsx, ClinicianCallPage.tsx, SettingsForm.tsx,
staff/AvailabilityEditor.tsx
services/teleconsultService.ts   staff supabase calls (online only)
services/notifier.ts             Notifier interface; WhatsAppLinkNotifier
__tests__/…
```

### New server functions (`api/`)
- `teleconsult-token.js`: issues a video token to a patient (link + PIN, checked in SQL) or to staff (`requireAppUser`, then an assignment check in SQL). It also handles `action: end`, which deletes the room.
- `teleconsult-video-webhook.js`: checks the LiveKit signature against the raw body, ignores duplicates, and records join and leave events.
- `_lib/livekit.js`: wraps `livekit-server-sdk`, reading keys from `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. This keeps us at 5 functions, well under Vercel's limit.

### Existing files changed
- `src/main.tsx`, `src/App.tsx` (staff route `/teleconsult` and its menu entry), `public/sw.js`, `vercel.json`.
- `src/types/index.ts` (`EncounterType`), `clinical/data/encounterTypes.ts`, `ClinicalEncounterPage.tsx` (two hard-coded spots).
- `src/database/operations.ts` (`InvoiceOps.createPaid`).
- `appointments/components/AppointmentCalendar.tsx` and `timetable.ts`: teleconsultations shown in the diary with a video icon and payment badge, plus "Create video link" on staff-made `telemedicine` appointments.
- `dashboard/todayAgenda.ts`: shows today's teleconsultations.
- `src/data/clinicLocations.ts`: no change, but a new test checks the SQL mirror (see §4).
- `supabase/manual/20261020100000_hospital_scoping.sql`: classify the new tables.
- `package.json`: `livekit-client@2.26.3`, `livekit-server-sdk@2.21.0` (pinned; checked on npm 22 Dec 2026; the server SDK needs Node ≥ 19).
- **Not touched:** `public_clinic_bookings`, the staff video conference, `rtc_signaling`, home-care payments.

### Docs
`docs/TELECONSULT_DATA_PROTECTION.md`, `docs/TELECONSULT_RUNBOOK.md`, `docs/TELECONSULT_STAFF_GUIDE.md` (Phase 5), `docs/TELECONSULT_MANUAL_TEST_SHEET.md` (Phase 3).

## 3. Final schema

One migration per phase, named after the newest file at the time (the newest is now `20270106100000_…`, so Phase 1 is `20270107100000_teleconsult_booking.sql`). Every file is additive and idempotent, passes `npm run db:check`, builds RLS for both the scoped and unscoped state (the pattern at `20261128130000_patient_review_shares.sql:223-276`), and registers its tables in `app_private.hospital_scoping_classes`.

**`anon` gets no table grants at all.** Patients act only through the `SECURITY DEFINER` functions marked † below, each with `SET search_path = public, pg_temp`. `authenticated` gets SELECT on the tables plus EXECUTE on the staff functions. Staff writes go through functions, not table UPDATEs, because every change needs a role check, a state check and an event row.

| Table | Key columns | Scoping class |
|---|---|---|
| `teleconsult_settings` | hospital_id PK, enabled (default false), bank_name, account_name, account_number, slot_minutes 20, gap_minutes 10, min_lead_hours 12, max_days_ahead 30, pay_window_minutes 60, review_target_minutes 120, join_before_minutes 15, join_after_minutes 30, no_show_minutes 15, free_change_hours 12, max_reschedules 1, emergency_number '112', updated_by, updated_at | `hospital` |
| `teleconsult_clinicians` | user_id + hospital_id PK, display_name, title, mdcn_number, fee_new, fee_follow_up (NULL means not offered), active | `hospital` |
| `teleconsult_availability` | id, hospital_id, clinician_id, kind (`weekly` / `opening` / `block`), weekday, start_time, end_time, date_from, date_to, note | `hospital` |
| `teleconsult_fixed_sessions` | mirror of `WEEKLY_SESSIONS`: id, weekday, start_time, end_time, kind, hospital_code. Seeded by the migration and kept in step by a test. | `service_only` |
| `teleconsult_bookings` | id, reference `TC-XXXXXX` UNIQUE, hospital_id, clinician_id, patient_id NULL, appointment_id NULL, visit_kind (new / follow_up), contact (name, dob, sex, phone, email, hospital_number), guardian (name, relationship, phone), reason, starts_at / ends_at TIMESTAMPTZ, fee_quoted, token_hash UNIQUE, pin_salt, pin_hash, failed_pin_attempts, pin_failures_total, locked_until, revoked_reason, hold_expires_at, consent_version, consent_hash, consent_at, **booking_status**, **payment_status**, **call_status**, room_name (random), admitted_at, ended_at, call_mode (video / audio / phone), reschedule_count, encounter_id, invoice_id, waive_reason, refund_note, created_ip, created_at, updated_at | `patient` (patient_id is NULL until matched; see R4) |
| `teleconsult_payment_proofs` | the home-care columns + booking_id, image_sha256, amount_claimed, decided_amount, decision (pending / confirmed / rejected / underpaid) | `parent` → bookings |
| `teleconsult_events` | id, booking_id, at, actor_kind (patient / staff / system / provider), actor_id, event, detail JSONB (no patient data), ip. **Append-only:** a trigger rejects UPDATE and DELETE. | `parent` → bookings |
| `teleconsult_intake_log` | ip, form, at, ok. Rows older than 30 days are deleted on each insert. | `service_only` |

**Indexes and constraints**
- Partial UNIQUE on `(clinician_id, starts_at)` WHERE booking_status IN ('held','confirmed') — the database backstop against double booking.
- CHECK `booking_status <> 'confirmed' OR payment_status IN ('confirmed','waived')`, plus a trigger that applies the transition table in §4.
- CHECKs on every text length; `fee_quoted` between 1 and 10,000,000; `ends_at > starts_at`.
- Guardian fields NOT NULL when the patient is under 18 on the booking date (trigger).
- Unique `image_sha256` is *not* enforced, because a reused receipt must still reach the queue with a warning.

**Patient functions (†, granted to anon)**
- `app_teleconsult_public_options(p_hospital)`: is booking open; the clinicians (display name, title, MDCN number, fees); the time zone.
- `app_teleconsult_public_slots(p_clinician, p_from, p_to)`: free slots only, never another patient's data.
- `app_teleconsult_reserve(p_payload JSONB)`: honeypot and fill time, rate limit, at most 2 unpaid holds per phone number. Takes `pg_advisory_xact_lock(hashtext('tc:'||clinician))`, expires stale holds, then checks availability, fixed sessions, other bookings and active `appointments` (see R2). The fee comes from `teleconsult_clinicians`, never from the request. Makes the token and PIN hash on the server and inserts. Returns the token, reference, amount, bank details and `hold_expires_at`.
- `app_teleconsult_visit(p_token, p_pin)`: the whole private page — states, countdown, rejection reason, join window, summary once released. Uses the consent-share gate: 5 wrong PINs lock the link for 15 minutes; 15 revoke it. An unknown link and a revoked link get the same answer.
- `app_teleconsult_submit_proof(p_token, p_pin, p_proof)`: the home-care proof checks, plus a 5-per-booking cap.
- `app_teleconsult_patient_change(p_token, p_pin, p_action, p_slot)`: cancel or reschedule within the rules.
- `app_teleconsult_patient_status(p_token, p_pin)`: a cheap 5-second poll for the waiting room — is the patient admitted.
- `app_teleconsult_join_check(p_token, p_pin)`: called by `api/teleconsult-token.js` with the service role key, not by anon. Returns room and identity only when every join rule in §4 holds.

**Staff functions (authenticated, role checked inside)**
`confirm_payment`, `reject_payment`, `record_amount`, `mark_refund_due`, `mark_refunded`, `waive`, `confirm_late` (an expired hold paid late, slot still free), `link_patient`, `admit`, `take_over`, `set_outcome` (completed / no-show / technical failure), `revoke_link`, `reset_pin`, `save_settings`, `save_availability`. Each one writes a `teleconsult_events` row.

## 4. State rules (enforced in SQL, mirrored in `states.ts`)

```
booking:  held → confirmed → completed
          held → expired → confirmed           (staff, slot still free)
          held | confirmed → cancelled | rescheduled
          confirmed → no_show_patient | no_show_clinician | technical_failure
payment:  unpaid → proof_submitted → confirmed
          proof_submitted → rejected | underpaid → proof_submitted
          unpaid → waived (reason)
          confirmed | underpaid → refund_due → refunded
call:     not_started → patient_waiting → in_progress → ended
```

- **Expiry without a scheduled job:** every read and every reserve treats `held AND payment_status='unpaid' AND hold_expires_at < now()` as expired, and writes the change when it next locks the row. A hold whose proof is waiting for a decision (`proof_submitted`) does not expire.
- **Rejection** sets a new `hold_expires_at = now() + pay window`, but only if the slot is still free.
- **Late money:** a proof that arrives on an expired booking is accepted and kept. The booking shows on the queue as "Paid after the hold ended: rebook or refund". `confirm_late` re-checks the slot under the advisory lock and refuses if anyone else holds it.
- **Join**, decided on the server: booking `confirmed`; payment `confirmed` or `waived`; `now()` between `starts_at − 15 min` and `ends_at + 30 min`; call not `ended`; a patient record linked (before the clinician starts); and, for the patient, `admitted_at IS NOT NULL`.
- **Weekly sessions mirror:** `teleconsult_fixed_sessions` is seeded from `WEEKLY_SESSIONS`. A Vitest test parses the seed SQL and compares it to `clinicLocations.ts`, so a change in one without the other fails the suite.

## 5. Video (§8)

- The `VideoProvider` interface has `connect`, `disconnect`, `setMic`, `setCamera`, `switchCamera`, `setAudioOutput`, quality events, chat, and `onReconnecting`/`onReconnected`/`onDisconnected`.
- `livekitProvider` connects with `adaptiveStream`, `dynacast` and simulcast at 360p or lower. `livekit-client` loads through `import()` only after the device check passes, so it is not in the EMR or booking bundles. A build guard asserts this, as the precache guard does.
- Tokens last 10 minutes and carry one random room name, opaque identities (`p-<random>` / `s-<random>`), and publish permission for camera and microphone only; staff also get screen share. Ending a visit calls `deleteRoom`.
- Reconnection: on a drop, the call stays open for 5 minutes, then the screen offers "Continue by phone". The clinician then sees the call-back number and records `call_mode = 'phone'`.
- The text chat is not stored.
- **Changed in Phase 4 (owner's decision, 23 Dec 2026):** the call's sound is transcribed into the note. Video is never recorded. See section 5a.

## 5a. Recording and transcription (Phase 4)

The owner's choices (23 Dec 2026):

- **Consent:** the patient answers yes or no on the join screen. If yes, transcription starts by itself once the clinician lets them in. If no, the call goes ahead without it. The patient can stop it (or allow it) at any time during the call. Every change is logged in the booking history. Phone calls are never transcribed.
- **Transcriber:** Deepgram (`nova-3-medical`), called from the server only (`api/teleconsult-transcribe.js`). The key is `DEEPGRAM_API_KEY` in Vercel. Requests carry `mip_opt_out=true`, so Deepgram keeps the sound only while it processes it and does not use it for model training.
- **No audio is kept:** the clinician's browser cuts the sound into one-minute pieces (two channels: clinician, patient) and sends each one. The server first asks the database whether recording is allowed, then sends the piece to Deepgram, and stores only the text lines. The sound is never written to storage, the database or the device. When the patient presses Stop, the minute in progress is thrown away unsent; minutes already sent stay in the transcript.
- **The note:** the clinician presses "Fill the note from the conversation". The transcript, with the patient's name and identifiers removed, goes to the practice's existing assistant service, which fills only the empty sections. The clinician edits every section and signs. Only the signed note becomes a `telemedicine` encounter in the record. A draft is saved on the booking until it is signed.
- **After signing:** the clinician can release a plain-language summary to the patient's private page. The summary is never shown before release.
- **Controlled drugs** are refused on a prescription opened from a teleconsultation (A9).
- **Outcomes:** patient did not come (15 minutes after the start, if they never joined), clinician did not come (manager only), technical failure (with a note). A booking is completed only by signing its note.
- **Cross-border:** Deepgram processes the sound outside Nigeria. This is added to R5 for the lawyer.

## 6. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | D1: an accidental replay through the migration workflow. | Owner runs SQL by hand; recommend disabling the workflow. After each run, check `select in_force from app_private.rls_lockdown_state`. |
| R2 | `appointments` are offline-first. A staff appointment made on a device that has not synced yet is invisible to the reserve check. | The diary shows a clash warning when a synced appointment overlaps a teleconsultation. Staff are told to sync before opening availability. A database check cannot cover unsynced data. |
| R3 | Clinicians' times in `appointments` are a date + `HH:mm` text, not TIMESTAMPTZ. | Compare as `(appointment_date + appointment_time) AT TIME ZONE 'Africa/Lagos'`. Nigeria has no daylight saving, so this is exact. |
| R4 | With hospital scoping on, a `patient`-class row with NULL patient_id must still be visible to that hospital's staff. | The scoped policy uses `app_can_access_patient(patient_id, hospital_id)`. I will confirm in PGlite that it allows NULL patient_id with a matching hospital; if not, register as `hospital` class. |
| R5 | LiveKit Cloud processes media outside Nigeria, and so does Deepgram for transcription (NDPA cross-border conditions). | Listed for the lawyer in the data protection document; the provider interface allows a self-hosted server later. |
| R6 | The service worker queues unknown `/api` POSTs with a fake 202. | D8, with a test. |
| R7 | One person with many phone numbers could block the diary. | 2 holds per phone, 3 reserves per IP per hour, 60-minute holds. |
| R8 | Push cannot be sent from a patient's action (D10). | Queue badge with polling; push when staff devices see the change. |

## 7. Assumptions (to confirm or correct)

- **A1** SQL is run by the owner in the Supabase SQL editor, one file per phase, after the code PR is approved (D1). It is never merged before the SQL is run, and never run by me.
- **A2** The production RLS lockdown has been in force since 19 Oct 2026 (my notes from that rollout). Before launch, the owner checks with `select in_force from app_private.rls_lockdown_state`.
- **A3** Online booking is per hospital: `/teleconsult/book` lists the hospitals whose settings are complete and enabled, and goes straight to the form when only one is open.
- **A4** The receipt checker roles are the home-care `payments` roles: hospital_admin, accountant, surgeon, plastic_surgeon, consultant, plus super_admin. "Clinicians" who may view are every doctor role plus nurse.
- **A5** A follow-up fee needs the patient to be matched to an existing record by staff. If they are not, staff use "Record a different amount" or waive the difference.
- **A6** Version 1 has no push on "receipt uploaded" (D10); the queue badge is the signal.
  *Update 23 Dec 2026 (20270113100000):* the first open staff device now claims each patient action and pushes it once to the staff concerned through the same Edge Function. No new keys; nothing is pushed while every staff device is closed.
- **A7** Nigerian phone numbers only in version 1 (D12).
- **A8** `teleconsultEnabled` is the `enabled` column of the settings row, off by default. The staff menu entry is visible only to the roles in §6 of the prompt.
- **A9** Prescribing opens the existing prescription screen from the call page. The controlled-drug block is checked when the prescription is saved from a teleconsultation encounter.
- **A10** All patient-facing wording — safety, consent, refund, WhatsApp — is marked **DRAFT** until the owner approves it.

## 8. Questions

**Not blocking Phases 1–2, needed before Phase 3 (video):**
1. **Video account.** LiveKit Cloud (a hosted account the practice signs up for; the free "Build" plan is enough for a pilot) or a self-hosted LiveKit server. I recommend LiveKit Cloud for the pilot. The three keys go into Vercel's environment settings — the owner types them there, never in chat.

**Not blocking, decide any time before launch:**
2. Disable the auto-migration workflow (D1)? Recommended.
3. Push on receipt upload (A6): acceptable to wait for version 2?

## 9. Phase deliverables (unchanged from §12)

| Phase | Ships | SQL? |
|---|---|---|
| 1 Booking | Settings, clinicians, availability, booking page, private page (hold + bank details), staff list, patient matching, diary | yes: `…_teleconsult_booking.sql` |
| 2 Payment | Receipt upload, queue, confirm/reject/amount/refund/waive/late, invoice, receipt PDF | yes: `…_teleconsult_payment.sql` |
| 3 Video | Provider, token + webhook endpoints, device check, waiting room, call, reconnect, audio and phone fallback, manual test sheet | small: join check + events |
| 4 Clinical | Pre-call checks, `telemedicine` encounter, prescribing link, summary release, outcomes, recording consent + transcription into the note (5a) | yes: `…_teleconsult_clinical.sql` |
| 5 Hardening | Security review, accessibility, failure tests, runbook, staff guide, data protection doc, §14 checklist; staff link and PIN tools, pre-call safety checks, emergency panel, in-person review (§9, §10 gaps found in the review) | yes: `20270112100000_teleconsult_hardening.sql` (and the separate fix `20270112090000_teleconsult_free_slots_midnight.sql`, run first) |

Each phase gets: typecheck, `db:check`, full Vitest, build, SQL tested in PGlite (including the race test with two connections), browser checks at 360 and 1280 px, and its own PR. **Nothing is merged without the owner's approval, and no SQL with a PR is merged before the owner has run it.**
