# Teleconsultations: runbook

For the practice owner and whoever looks after the app. It covers how to set
up, switch on, switch off, check, and what to do when something goes wrong.
The staff guide (`TELECONSULT_STAFF_GUIDE.md`) covers daily use.

## 1. Set-up, once

### 1.1 The database (Supabase SQL editor, in this order)

Each file is run by the owner, by hand, in Supabase → SQL Editor. All are safe
to run again.

1. `20270107100000_teleconsult_booking.sql`
2. `20270108100000_teleconsult_payment.sql`
3. `20270109100000_teleconsult_reschedule.sql`
4. `20270110100000_teleconsult_video.sql`
5. `20270111100000_teleconsult_clinical.sql`
6. `20270112090000_teleconsult_free_slots_midnight.sql` (its own small fix)
7. `20270112100000_teleconsult_hardening.sql`
8. `20270113100000_teleconsult_notify_retention.sql` (staff alerts and automatic deletion)
9. `20270114100000_teleconsult_readiness.sql` (the "Ready to open?" list in Settings; changes no data)
10. `20270115100000_teleconsult_pilot_invites.sql` (pilot: booking by invitation only)
11. `20270116100000_teleconsult_load_fixes.sql` (fixes from the load test: busy times and deletion in batches).
    Run it LAST, after `20270114100000_teleconsult_readiness.sql` and
    `20270115100000_teleconsult_pilot_invites.sql`: it replaces the pilot's
    deletion run (keeping its invitations step) and refuses to run before it.
12. `20270117100000_teleconsult_rehearsal.sql` (practice bookings for staff
    training, section 1.4). Run it after file 11: it replaces the deletion run
    again (keeping every step) and refuses to run before file 11.
13. `20270118200000_teleconsult_followup.sql` (invite for a video follow-up
    from the note, section 2.1). Run it after `20270117100000_teleconsult_rehearsal.sql`
    (file 12, practice bookings): it refuses to run before it. Live captions
    need no SQL.
14. `20270119100000_teleconsult_report.sql` (the **Report** tab; read-only, changes no data).
    Run it after `20270117100000_teleconsult_rehearsal.sql` (step 12, practice
    bookings) and the follow-up file (step 13): it refuses to run before the
    practice-bookings file, because the report must leave practice bookings out.
15. `20270120100000_teleconsult_tidy.sql` (the server enforces the follow-up fee:
    a booking made through a follow-up invitation is always a follow-up, at
    that doctor's follow-up fee, whatever the page sent). Run it after file 14:
    it refuses to run before the report and follow-up files. It changes only
    the booking function; no table or data changes.
16. `20270121100000_teleconsult_visit_summary.sql` (every summary released to
    a patient is kept, with a check code, as version 1, 2, ...; the patient
    still sees only the latest). Run it after file 15: it refuses to run
    before the tidy-up file. It adds one table and a trigger and copies in
    the summaries already released; it redefines no existing function.
17. `20270122100000_teleconsult_feedback.sql` (feedback after the call: three
    short questions on the patient's private page once the note is signed,
    shown in the **Report** tab without patient names, and deleted 1 year after
    they are given). Run it after file 16: it refuses to run before the tidy
    and visit-summary files. It adds one table and replaces the deletion run (every earlier step
    is kept) and the report function. The 1-year period is a DRAFT for the owner.
18. `20270123100000_teleconsult_running_late.sql` ("the doctor is running
    late": the doctor, or staff who may book, mark a confirmed booking as
    running 10, 20 or 30 minutes late, or ready now; the patient's page and
    waiting room show it until the call starts; nothing is sent by message).
    Run it after file 17: it refuses to run before the feedback file. It adds
    one table and four functions and replaces none. Today's clinic board
    needs no SQL.
19. `20270125100000_teleconsult_patient_papers.sql` (prescriptions and test
    requests on the patient's private page: the signing doctor releases the
    papers written in the consultation; every version is kept, with a check
    code). Run it after file 18: it refuses to run before the feedback file.
    It adds one table and seven functions; it redefines no existing function.
20. `20270126100000_teleconsult_followup_lock.sql` (a follow-up invitation
    books only with the doctor who saw the patient, while that doctor still
    takes video consultations). Run it after file 19: it refuses to run before
    the feedback file. It changes only the booking function; no table or data
    changes.
21. `20270128100000_teleconsult_patient_photos.sql` (photos the patient sends
    before the visit, from the private page: at most 10 per booking, while it
    is confirmed and paid, until the call ends). Run it after file 20 **and**
    after `20270127100000_patient_photo_analysis.sql` (the photo series
    columns): it refuses to run before either. It adds one table, one trigger
    on the bookings and ten functions; it redefines no existing function
    and changes no existing data. Keeping: once the booking is matched to a
    patient the photos are filed in that patient's record (patient_photos,
    "to analyse") and are never deleted by the automatic deletion; the
    booking's own copy goes only with a booking that the deletion run removes
    (never a visit, or a practice booking), so photos of a booking that was
    never matched go with it, 1 year after. No deletion function is changed.

Then check that the older tables are locked down (master prompt, section 10):

```sql
select in_force from app_private.rls_lockdown_state;
```

It must say `true`. If it says `false`, or the table does not exist, **do not
open bookings**. Ask the developer. After file 9, the **Ready to open?** list in
Settings shows the same answer.

### 1.2 Server settings (Vercel → Project → Settings → Environment Variables)

Type each value in yourself, then redeploy. Never paste a key in a chat,
an email or a WhatsApp message. None of these has a `VITE_` prefix.

| Name | What for | Without it |
|---|---|---|
| `LIVEKIT_URL` (`wss://….livekit.cloud`), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Video calls | Calls fall back to a phone call |
| `SUPABASE_SERVICE_ROLE_KEY` | The video webhook writes who joined and left | Join and leave times are missing from the history; calls still work |
| `DEEPGRAM_API_KEY` | Turning sound into text, with the patient's yes | The call page says recording is not set up; the doctor types the note |
| `ANTHROPIC_API_KEY` (already set for the rest of the app) | "Fill the note from the conversation" | The doctor types the note |

In the LiveKit Cloud dashboard (Settings → Webhooks), add
`https://carebridge-innovations.vercel.app/api/teleconsult-video-webhook`.

### 1.3 Inside the app (signed in as hospital admin)

Menu → **Video consultations**:

1. **Settings** tab: the bank account patients pay into, fees and slot lengths,
   the emergency number, and each clinician (with their MDCN number and fees).
2. **Availability** tab: each clinician's weekly hours.
   - **End times of 23:50 to 23:59** were a known hang. They are fixed by file 6
     above, but use 23:30 or earlier until that file has been run.
3. **Settings** tab → **Ready to open?** Every line should have a tick. A cross
   says what to do; a question mark means the server could not be asked (run
   file 9, or check the connection). It checks the bank account, a fee, MDCN
   number and bookable times for each clinician, someone who can check
   receipts, the lockdown, and whether the video, transcription and
   call-history keys are set in Vercel (yes or no only; it never shows a key).
4. **Settings** tab → **Open booking**. Booking is closed by default. If any
   line on the ready list is not ticked, the app lists them and asks you to
   tap **Open anyway**. It does not stop you.
5. **For the pilot:** Settings tab → **Invitation only**, then invite each pilot
   patient from the **Invitations** tab (section 2.1).

### 1.4 Rehearse before patients book (practice bookings, file 12)

Staff who may book press **Bookings** tab → **Practice booking**. Choose the
doctor and how many minutes from now it starts (5 by default). The name and
phone are made up already; nothing is ever sent to that phone. The app shows
the patient's private link and PIN once. Open the link on a test phone and go
through everything a patient does: send any picture as the receipt, wait in
the waiting room, have the call. Payments staff confirm the receipt; the
doctor starts the call, then writes and signs the note.

A practice booking:

- works while booking is still closed, at any minute, outside the doctor's
  hours, and never takes or blocks a time a patient could book;
- is marked **PRACTICE** everywhere (the list, Payments, the call page, the
  patient's page and the alerts), and is hidden from the Bookings list unless
  **Show practice bookings** is ticked, and from the diary;
- is never matched to a patient record, never gets an invoice or receipt,
  and its signed note is not put in any record;
- still sends staff alerts and phone notifications (marked "Practice"), so
  they can be tested;
- is deleted automatically 7 days after its time, with its history,
  receipts and transcript. At most 50 can be made a day.

Use practice bookings for the manual test sheet and for training each new
member of staff.

**Printing the test sheet.** Open `docs/TELECONSULT_MANUAL_TEST_SHEET.html` in
a browser and print it (or "Save as PDF"): every step has Pass and Fail boxes,
a device column and room for notes, with the tester's name, the date and the
devices at the top. After editing `TELECONSULT_MANUAL_TEST_SHEET.md`, run
`node scripts/build-teleconsult-test-sheet.mjs` to rebuild the printable copy
(a test fails if it is out of date).

### 1.5 Printables for launch day

Print `docs/TELECONSULT_QUICK_GUIDE.html` (one A4 page each for payments, the
front desk, doctors and the hospital admin; open it in a browser, print at
A4). It is made from `docs/TELECONSULT_QUICK_GUIDE.md`: after changing the
.md, run `node scripts/teleconsult-print-guide.mjs`. Patients have a help page
at `/teleconsult/help`, linked as **Help** from the booking, invitation and
private visit pages. Both are DRAFT wording for the owner.

## 2. Switching off

### 2.1 Pilot: booking by invitation only

Settings tab → **Invitation only** (off by default). While it is on, the
booking page tells anyone without an invitation that booking is by invitation
and to call the clinic. Staff who may book use the **Invitations** tab:

- Enter the patient's mobile number; optionally pick the patient record (the
  booking is then matched to it), a name and a doctor (both filled in for the
  patient).
- **Make the invitation link**, then **WhatsApp (you send it)** or **Copy
  message**. The link is shown only once.
- The link works once, for that phone number, for 14 days. **Revoke** stops an
  unused link. A spent, revoked, expired or wrong-number link gets the same
  answer, so the page never says which.
- Press **Let everyone book** to end the pilot. Open invitations keep working.
- Invitations are deleted automatically one year after they were used, revoked
  or ran out. The booking keeps its own history line.
- **Follow-up invitations (file 13):** when the doctor ticks **Follow-up by
  video** in the note and signs it, the note offers **Invite for follow-up**.
  The link is made on the server from that booking (the same phone number,
  name, patient record and doctor), with a suggested date 1, 2, 4 or 6 weeks
  ahead. It works until 14 days after that date, once, for that number, and
  appears in the Invitations tab as "Follow-up of <reference>". The patient's
  page offers the follow-up fee only. One open follow-up invitation per
  booking: revoke it to make another. Never made from a practice booking.

### 2.2 Closing booking

Settings tab → **Close booking**. New bookings stop at once. Existing bookings,
private pages and calls keep working. To stop calls too, remove the three
`LIVEKIT_*` settings in Vercel and redeploy: calls then offer a phone call.

## 3. Daily checks

- **Payments** tab: receipts waiting. The payments roles check them against the
  bank statement. Evenings and weekends need someone named (section 14 of the
  master prompt).
- **Bookings** tab: holds waiting for payment, today's calls, and notes not yet
  signed ("The consultation note is not signed yet").
- Refunds due (cancelled after payment), in Payments.
- Once a month, **Report** tab → **Last month** → **Download PDF** for the
  accounts. It counts money on the day a receipt was accepted or a refund paid
  back, and lists refunds still owed by booking reference.

## 4. When something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| "Teleconsultations are not set up on the server yet. An administrator must run *file* in Supabase." | A SQL file has not been run | Run the named file (section 1.1) |
| The booking page says "Loading…" for ever | Before file 6: a clinician's hours end close to midnight | Run file 6, or change the end time to 23:30 or earlier |
| Video: "The call service did not answer" | LiveKit or the server function is down | Press **Continue by phone** on the call page. The call-back number is on the booking and in the safety checks. |
| Call page: "Recording for notes is not set up yet" | No `DEEPGRAM_API_KEY` | Add it (1.2) or type the note |
| "The transcription service is busy / could not be reached" | Deepgram is slow or down | Nothing: each minute is tried again. Minutes that fail for good are missing from the transcript; type what is missing. |
| "Captions are not set up yet" while the notes transcription works | The Deepgram key may not make temporary tokens | In Deepgram's console, make a key with the **Member** role or higher, put it in `DEEPGRAM_API_KEY` and redeploy. Captions are optional: the call works without them. |
| Captions keep saying "reconnecting", then stop | The phone's connection to the captions service drops | Turn captions off and on again, or carry on without them |
| "Your session has expired" | The staff sign-in ran out | Sign in again; the call and the draft note are kept |
| A patient cannot open their page (wrong PIN, locked, lost link) | | Bookings → the booking → **Patient's link and PIN** (staff guide, section 4) |
| A patient says someone else has their link | | **Close the link**, then **New link and PIN** after checking who you are speaking to |
| Two patients say they hold the same time | Should not happen (the database refuses it) | Check both bookings' history and tell the developer |
| Error 500 in the browser console | A server function failed | Read the Vercel logs for the time (`vercel logs`), then tell the developer |

## 5. Suspected data breach

Examples: a link or PIN sent to the wrong person, a staff phone with WhatsApp
messages lost, receipt pictures shared, or a key exposed.

1. **Contain:**
   - Close the affected links (Bookings → Patient's link and PIN → Close the
     link).
   - If a key may be exposed, make a new key in that service (LiveKit, Deepgram,
     Supabase or Anthropic), put it in Vercel, redeploy, and delete the old key.
2. **Record:** what happened, when it was found, which patients, what data, and
   who knew. The booking history shows who opened and changed each booking.
3. **Tell the lawyer the same day.** The project brief notes 72 hours to notify
   the Nigeria Data Protection Commission (to be confirmed by the lawyer), and
   that the patients may need to be told.
4. **Fix the cause**, then write down what changed.

## 6. What is not automatic (version 1)

- **No messages are sent by the app.** Staff prepare WhatsApp messages and send
  them themselves.
- **Staff alerts need an open staff device.** New bookings, receipts,
  cancellations, moved times and a patient waiting appear in the bell at the
  top of the app on every open staff device, within a minute. The first open
  device also pushes each alert to the phones of the staff concerned (push
  must be switched on for them in Settings). If no staff device has the app
  open, nothing is pushed until one opens. No new keys were added for this.
- **Automatic deletion** (owner's choice, 23 Dec 2026; the lawyer has not
  confirmed it): receipt pictures 90 days after the decision, transcripts 30
  days after signing, bookings that never became a visit 1 year after the
  booking time. It runs regularly while a staff device is open (every 6 hours;
  once a minute while it catches up with a backlog, a batch at a time), and every
  night if pg_cron is installed in Supabase. Settings → "What is
  deleted automatically" shows the last run. To change a period, change
  `app_teleconsult_keep` in a new SQL file.
- **No automatic bank confirmation.** Paystack is the optional Phase 6, built
  only when asked.
