# Video consultations: launch checklist (Phase 5)

Status on 23 December 2026, at the end of Phase 5. "Done" means it was run and
passed. Nothing below has been tried in production.

## 1. The tests the prompt requires (§13)

The SQL was tested in a real local Postgres 16, in both states of the RLS
lockdown (in force and not in force), with all teleconsult migrations applied
in order. These Postgres suites are kept outside the repository (they need a
throwaway database). Their results are listed in the hardening PR.

| # | Test | Status | Where |
|---|---|---|---|
| 1 | Two people reserve the same slot at the same moment | Done | Postgres: parallel connections, exactly one booking |
| 2 | A hold expires, the slot is released, then the first patient pays | Done | Postgres, Phase 2 suite |
| 3 | A receipt is awaiting review when the hold time passes | Done | Postgres, Phase 2 suite |
| 4 | Two staff confirm the same payment at once | Done | Postgres, Phase 2 suite |
| 5 | Wrong amount, reused receipt, oversized file, fake image | Done | Postgres, Phase 2 suite + Vitest |
| 6 | Anonymous user reads or changes every new table directly | Done | Postgres privilege audit (Phase 5): anon may run only the 11 patient functions and cannot touch any table |
| 7 | A patient changes the fee, status or time in the request | Done | Postgres, Phases 1–2 |
| 8 | Join too early, too late, unpaid, cancelled, not admitted, wrong PIN, another booking's link | Done | Postgres, Phase 3 suite + Vitest |
| 9 | A clinician from another hospital tries to open or join | Done **only while the RLS lockdown is in force**. Without it, hospital separation is off for teleconsultation as for the rest of the app. | Postgres, both states |
| 10 | A forged and a repeated webhook | Done | Vitest (signature check, repeated event) |
| 11 | Network drops mid-call, returns within and after 5 minutes | **Partly.** Reconnect rules are unit-tested; a real network drop has not been tried. | Manual test sheet steps |
| 12 | Camera refused, audio-only visit, phone fallback | **Partly.** Unit-tested; not tried on real phones. | Manual test sheet steps |
| 13 | Device in another time zone; a slot near midnight | Done. The near-midnight case found a real fault (the free-times list never finished when hours ran to 23:30 or later). Fixed in its own PR. | Vitest (time zone) + Postgres (midnight) |
| 14 | A child's booking without guardian details is refused | Done | Postgres + Vitest |
| 15 | Clinic booking, home-care payments and staff video still work | Done (automated only) | Full Vitest suite |

Phase 5 also tested:

- **Parallel wrong PINs:** this found a real fault. Several wrong PINs sent at
  once counted as one, so the 5-try lock could be bypassed. Fixed and tested.
- **Staff link tools:** close, new PIN, new link.
- **Receipt pictures:** only the payments roles can open them.
- **The caller's address:** the edge header now wins over a header the sender
  chose.
- **Failure cases:**
  - The transcription service cannot be reached.
  - The database does not answer.
  - The video SQL file is missing.
  - A malformed link.
  - Missing LiveKit or Deepgram keys (tested in the earlier phases).

- **Load testing** (local, 23 Dec 2026; see `TELECONSULT_LOAD_TEST.md`):
  - 400 bookings at once, receipts, a busy clinic minute, deletion while busy,
    and 2,000 free-time reads.
  - It found four faults that made requests pass Supabase's time limits, so
    patients and staff would have seen errors. Fixed in
    `20270116100000_teleconsult_load_fixes.sql`, run after
    `20270114100000` and `20270115100000` (the pilot file; this one keeps its
    invitation deletion).
  - No double booking, double payment or double push in any run.
  - Not tested against Supabase, Vercel or LiveKit themselves.

**Not done:**

- **The Phase 3 completion test:** a real phone on mobile data, calling a
  laptop on another network.

## 2. Security and safety items (§9, §10)

| Item | Status |
|---|---|
| Rate limits on reserve, open, PIN, upload and token, by address and booking | Done (Phases 1–3). Phase 5 made the address use the edge header (`cf-connecting-ip`) first. **Unverified** whether Supabase passes that header; if it does not, the next header is used, as before. |
| Honeypot and minimum fill time on the booking form | Done (Phase 1) |
| At most two unpaid holds per phone number | Done (Phase 1) |
| Same reply for an unknown and a closed link | Done; tested |
| `/teleconsult/*` headers: no-store, noindex, no-referrer, frame-deny | Done (Phase 1) |
| Staff close and reissue a link, and reset a PIN, all logged | Done (Phase 5) |
| Receipt pictures for payment roles only | Done (Phase 5). Before this, any staff member of the hospital could read them. |
| Pre-call checks: identity, location, call-back, private place, who is present, consent | Done (identity Phase 4; the rest Phase 5); the note cannot be signed without them |
| Emergency button showing location, call-back and 112, logging the time | Done (Phase 5) |
| "In-person review needed" outcome opening the booking form | Done (Phase 5) |
| Controlled drugs blocked | Done (Phase 4) |
| RLS lockdown applied in production | **Not checked by me.** The owner runs `select in_force from app_private.rls_lockdown_state;` (see the runbook). Do not go live if it is not in force. |
| Notifications (§11): staff alerts and push | Done (20270113100000). A bell on every open staff device, pushed once to the staff concerned by the first open device. No new keys. Nothing is sent to patients automatically; their calendar file reminds them the day before and 15 minutes before. Alerts wait if no staff device is open. |
| Feature flag | Online booking is closed for each hospital until opened in Settings (Phase 1). There is no separate global switch. |
| Report tab | Done (20270119100000). Read-only, for the payments roles; appointments by outcome, payment states, money by clinician, week and month, refunds owed by reference, receipt waits, calls, invitations; PDF. Practice bookings are always left out; no patient names or phones. Tested in Postgres against a hand-worked fictional month, both RLS states. |
| Pilot: booking by invitation only | Done (20270115100000). Per hospital, off by default. An invitation is a 64-character link (only its hash is kept), works once, for one phone number, for 14 days, and can be revoked. Tested in Postgres, both RLS states, including two bookings racing for one invitation. The page wording is **DRAFT**. |
| Practice bookings for training and the test sheet | Done (20270117100000). Staff who may book make one from the Bookings tab: made-up patient, any minute, link and PIN shown once. Never takes a real time; never reaches a patient record, invoice, receipt or the diary; marked PRACTICE everywhere; deleted 7 days after its time. Tested in Postgres, both RLS states. |
| Accessibility | Done (see `TELECONSULT_ACCESSIBILITY.md`). axe-core (WCAG 2.1 A and AA) on 62 screen states at 360 and 1280 px: 4 violations before, 0 after. A keyboard-only booking and the call controls work; reaching Continue after choosing a time went from 143 Tab presses to 7. Live captions added (see the row below). **Not done:** a check with a phone screen reader (manual test steps 48 and 63). |
| Live captions on the call | Done (no SQL). Either person turns them on for their own screen, only while the patient's yes to transcription stands, never in a phone call. The server checks the yes and the call before giving the browser a 30-second streaming token; the account key never leaves the server. Captions are not stored. **Cost:** every screen with captions on uses live transcription for as long as they are on (a 20-minute call with captions on both screens adds 40 minutes, on top of the 20 minutes for the notes), at the service's streaming rate. Untested with the real service: manual test steps 57–63. The wording is **DRAFT**. |
| Video consultations in the patient record and the team briefing | Done (no SQL). The Visits tab lists the patient's video consultations (upcoming, past, outcome, payment, in-person review, follow-up) for staff who may see them, online only; the signed note was already a Telemedicine visit note. The team briefing (and its team links, not the family copy) gets a Video consultations slide without money or phone numbers. Practice bookings never appear. |
| Running late | Done (20270123100000). Before the call starts, the doctor, or staff who may book (the front desk passing on the doctor's message), mark a confirmed booking as running 10, 20 or 30 minutes late, or ready now, from the call page or the booking card (**Running late?**), and clear it. The patient's page (every 30 seconds) and waiting room (every 15 seconds) show it until the call starts; nothing is sent by message; every change is in the booking's history. Practice bookings work the same. Tested in Postgres, both RLS states (84 checks). The wording is **DRAFT**. |
| Today's video clinic board | Done (no SQL). The **Today** tab (everyone who can see bookings) lists the clinic day's video consultations (Nigeria time) with payment, call state (waiting since, in the call, ended), **Overdue** (10 minutes past the start and nobody in the call), the running-late notice and whether the note is signed; it refreshes every 30 seconds and when the screen is shown again. Practice bookings are listed with a PRACTICE tag. Tapping a row opens the booking card. |
| Feedback after the call | Done (20270122100000). Once the doctor signs the note, the patient's private page asks three questions once (video and sound 1 to 5, problem dealt with, would use again) and an optional comment of up to 500 characters, with a note not to write medical questions there; the patient can say no thanks, and is not asked again. Offered for 30 days after signing, never for practice bookings. The **Report** tab (payments roles) and its PDF show the counts and the comments with the date and the doctor only. Feedback is deleted 1 year after it is given, by the batched deletion run (every earlier step kept; tested in Postgres, both RLS states). The wording, the 30-day window and the 1-year period are **DRAFT**. |
| Launch day kit | Done (no SQL). Staff quick guide, one A4 page per role, with tick boxes: `docs/TELECONSULT_QUICK_GUIDE.md`, printed from `docs/TELECONSULT_QUICK_GUIDE.html` (`node scripts/teleconsult-print-guide.mjs`; a test checks every bold button name exists in the app and that the HTML is up to date). Patient help page `/teleconsult/help` (same headers as the other patient pages, opens offline from the saved copy), linked as **Help** from the booking, invitation and private pages. All wording **DRAFT**. |
| After-visit summary for the patient | Done (20270121100000). The draft is built by fixed rules from the signed note and the medicines prescribed for the consultation (plain-word doses, the in-person review, when to get help, the clinic's emergency number); the doctor edits it and releases it. Every release is kept with a check code (sha256), version 1, 2, …; the patient sees only the latest; the doctor or a hospital admin can see all versions. The patient prints or saves it as a PDF from their page (the phone's print dialog; no new download code on the patient pages). Tested in Postgres, both RLS states (75 checks). The wording is **DRAFT**. |
| Prescriptions and test requests on the patient's page | Done (20270125100000). During the call the doctor prescribes (**Prescribe (opens a new tab)**) and requests tests (**Request tests (opens a new tab)**, which now saves the call's encounter on the request form). After signing, the doctor ticks the papers found for this consultation and releases them; each release is a frozen copy on the server (the patient's phone cannot read the record), kept with a check code, version 1, 2, …; the doctor can take a paper off the page; the doctor or a hospital admin sees every version. The patient sees each paper with their name, the doctor, the MDCN number and the reference, and prints it alone (the phone's print dialog; no download code added). Practice bookings may release (deleted with the booking after 7 days). Tested in Postgres, both RLS states. The wording is **DRAFT**. Papers written on another device appear only after they sync to the doctor's device. |
| Follow-up stays with the same doctor | Done (20270126100000). A follow-up invitation offers only the doctor who saw the patient, and the server refuses another doctor, while that doctor still takes video consultations; otherwise any doctor. Pilot invitations are unchanged. Tested in Postgres, both RLS states, with the tidy, follow-up and pilot checks re-run. The refusal wording is **DRAFT**. |
| Follow-up by video, invited from the note | Done (20270118200000). After signing, the doctor (or a hospital admin) makes a follow-up invitation from the booking: same phone, name, patient record and doctor, a suggested date 1 to 6 weeks ahead, valid until 14 days after it. One open per booking; never from a practice booking; staff send it themselves. Tested in Postgres, both RLS states. The message and patient-page wording are **DRAFT**. |
| Follow-up fee enforced by the server | Done (20270120100000). A booking made through a follow-up invitation is always a follow-up at that doctor's follow-up fee, even if the page sends "new". Tested in Postgres, both RLS states, and with a short load run. **Unchanged, by policy (plan A5):** without an invitation a patient may still choose a follow-up; staff check it when matching the patient. **Also unchanged:** the patient may pick another doctor on a follow-up link (that doctor's follow-up fee applies). |
| Automatic deletion after the retention period | Done (20270113100000; in batches since 20270116100000, so a backlog never stops it), with the owner's periods: receipt pictures 90 days, transcripts 30 days after signing, unfinished bookings 1 year. **The lawyer has not confirmed them.** |

## 3. What the owner must do before launch (§14)

None of these can be done in code. All are **not done** until the owner says so.
Settings → Video consultations → **Ready to open?** checks the items marked
(✓ in the app) and says what is missing (file `20270114100000_teleconsult_readiness.sql`).

- [ ] Set the fee, bank account, clinicians and availability. (✓ in the app)
- [ ] Decide who checks payments, and cover evenings and weekends. (The app
  checks that at least one active member of staff can; the rota is yours.)
- [ ] Approve the consent, emergency and refund wording, with legal review. The booking consent is now `tc-consent-2026-12-24-draft2`: it explains the optional sound recording for the notes, the 30-day text deletion, captions, the 12-hour / 2-change rule (a test keeps these equal to the settings defaults) and that the text service may process the sound outside Nigeria. If the free-change hours or changes allowed are altered in Settings, the consent must be updated too.
  This includes the new Phase 5 wording:
  - the new-link message;
  - the safety-check questions;
  - the emergency panel;
  - the link and PIN panel;
  - the staff guide.
- [ ] Choose the video plan and complete the vendors' data processing
  agreements (LiveKit, Deepgram). Answer the lawyer questions in
  `TELECONSULT_DATA_PROTECTION.md`.
- [ ] Confirm professional indemnity cover includes teleconsultation.
- [ ] Add the server secrets in Vercel. The runbook lists each name. (✓ in the
  app, except `ANTHROPIC_API_KEY`)
- [ ] Review and merge the migrations. Run the SQL first, in the runbook's
  order.
- [ ] Confirm the RLS lockdown is in force in production. (✓ in the app)
- [ ] Run the manual test sheet on real phones, including steps 38–47. Use
  practice bookings (Bookings tab → **Practice booking**) for most steps. Print
  `docs/TELECONSULT_MANUAL_TEST_SHEET.html` (tick boxes for each step).
- [ ] Pilot with 10 to 20 known follow-up patients before opening to the public.
  The tools exist (20270115100000): Settings → **Invitation only**, then the
  **Invitations** tab. Turn it off to open to the public.
