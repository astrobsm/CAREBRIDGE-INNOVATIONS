# Video consultations: manual test sheet (Phases 3, 4 and 5)

Use this sheet to check the video call on real phones and networks before opening bookings to patients.

- Use a **test booking for a fictional patient**, never a real patient. The
  easiest is a **practice booking** (Bookings tab → **Practice booking**, file
  20270117100000): it starts a few minutes from now, needs no free time and no
  patient record, and is deleted after 7 days. It suits steps 1 to 47 (the
  signed note goes to no record, so check the record steps with a real
  test booking matched to a test patient). Steps 49 to 56 (invitations) use
  the public booking page, so they need real test bookings.
- You need two devices: one for the "patient" (a phone on mobile data) and one for the clinician (a laptop or phone, signed in to the app).

## Before you start (one-time set-up)

1. LiveKit Cloud (https://cloud.livekit.io): create a project and copy its **URL**, **API key** and **API secret**.
2. Add these in Vercel → Project → Settings → Environment Variables, for Production. Type them in yourself; never paste them into a chat.
   - `LIVEKIT_URL` (starts with `wss://`)
   - `LIVEKIT_API_KEY`
   - `LIVEKIT_API_SECRET`
3. Add a webhook in LiveKit Cloud → Settings → Webhooks: `https://carebridge-innovations.vercel.app/api/teleconsult-video-webhook`.
4. In Vercel, check that `SUPABASE_SERVICE_ROLE_KEY` is set. The webhook needs it to write the call history.
5. Redeploy, so the functions pick up the new settings.
6. Run `20270110100000_teleconsult_video.sql` in the Supabase SQL editor. Run it after the booking, payment and reschedule files.
6a. Phase 4: run `20270111100000_teleconsult_clinical.sql` after the video file.
6b. Deepgram (https://console.deepgram.com): create an API key. Add it in Vercel as `DEEPGRAM_API_KEY` (type it yourself; never paste it into a chat), then redeploy.

## Set up the test booking

7. Book a test consultation for "Test Patient" with the clinician who will test, at a time about 20 minutes from now.
8. Waive the fee, or confirm a test payment.
9. Match the booking to a test patient record. The clinician cannot start the call until this is done.

| # | Step | Expected | ✓ |
|---|------|----------|---|
| 1 | Patient opens the private link more than 15 minutes before the start | "You can join from HH:MM", no Join button | |
| 2 | Patient opens it 15 minutes before or later | The "Join now" button | |
| 3 | Patient presses Join, then **Block** when asked for the camera | A clear "not allowed" message with what to tap; "Try again" works after allowing | |
| 4 | Patient allows the camera | Sees themself; the microphone bar moves when they speak | |
| 5 | Patient ticks "sound only" | The preview says "Sound only" | |
| 6 | Patient presses "I am ready" | The waiting room: "… will let you in when they are ready" | |
| 7 | Clinician: Video consultations → Bookings | The card says "Patient in the waiting room"; the button says "Start the video call" (only the booked clinician sees it) | |
| 8 | Another staff member opens the same booking | No Start button; opening the call page directly says "Only Dr … can hold this video consultation" | |
| 9 | Clinician: Start the call → camera check → I am ready | Connected; the patient's page now says the doctor is online | |
| 10 | Clinician: Let the patient in | Both see and hear each other within a few seconds | |
| 11 | Each side: Mute / Camera off / Flip (phone) | The other side stops hearing or seeing them; Flip switches to the back camera | |
| 12 | Clinician: Share screen (computer only) | The patient sees the clinician's screen | |
| 13 | Chat both ways | Messages arrive; the note says they are not saved | |
| 14 | Patient: turn mobile data off for 20 seconds, then back on | "Reconnecting…" banner, then the call continues by itself | |
| 15 | Patient: data off for more than 5 minutes | "The video connection could not be restored" and the phone message; the clinician sees "Continue by phone" with the number | |
| 16 | Patient: Leave, then Join again | Back in the call without waiting to be let in again | |
| 17 | Clinician: Phone instead | The patient's page says the doctor will phone; the clinician's page shows the Call button with the patient's number | |
| 18 | Clinician: Back to video → Start the call | The patient's page returns to the video by itself (within about 10 seconds) | |
| 19 | Clinician: End consultation → Yes | Both see "ended"; the patient cannot rejoin; the clinician is asked to finish and sign the note | |
| 20 | Bookings → History for the booking | Waiting room, opened the call, let in, switched (phone call / video), ended, joins and leaves; no chat text | |
| 21 | Patient opens the link 31 minutes after the end of a booking that never started | No Join button | |
| 22 | Phone on a weak 3G signal | The video may get blurry but keeps going; "Connection: weak" is shown | |

## Phase 4: recording, the note and the summary

Use a new test booking. Speak made-up symptoms only.

| # | Step | Expected | ✓ |
|---|------|----------|---|
| 23 | Patient: Join → camera check → I am ready | The recording question appears before the waiting room | |
| 24 | Patient: **Yes, record the sound for my notes** | The waiting room; the history shows "Patient agreed to recording for the note" | |
| 25 | Clinician: start and let the patient in | The call page says "Recording the sound for the note"; the patient sees a Stop recording button | |
| 26 | Talk for 2–3 minutes | "Read the transcript" shows lines about a minute after they are spoken, marked clinician / patient | |
| 27 | Patient: **Stop recording** | Within about 10 seconds the clinician's page says "Not recording"; no new lines appear | |
| 28 | Patient: **Allow recording** | It starts again | |
| 29 | Clinician: **They match: identity confirmed** | The identity check shows the time | |
| 30 | End the call → **Fill the note from the conversation** | Empty sections fill; anything already typed stays; nothing that was not said appears | |
| 31 | Edit a section, reload the page | The edit is still there (draft saved) | |
| 32 | Prescribe → add a controlled drug (e.g. morphine) | Refused: controlled drugs cannot be prescribed from a teleconsultation | |
| 33 | Sign the note (the safety checks must be saved first, see 38) | "Signed"; the encounter appears in the patient's record as a Teleconsult; the booking is completed | |
| 34 | Release the summary | The patient's private page shows the summary with a Print button | |
| 35 | New booking: patient answers **No** | The call works; nothing is transcribed; the clinician types the note | |
| 36 | New booking: the patient never joins; 15 minutes after the start, Bookings → Did not happen? → Patient did not come | The booking shows "patient did not come" | |
| 37 | Check Deepgram's usage page | Minutes match the test calls; no stored audio | |

## Phase 5: link and PIN, safety checks, emergency, receipts

| # | Do this | You should see | OK? |
|---|---|---|---|
| 38 | Clinician, in the call: fill **Safety checks** (location, call-back, private place, who is present, consent tick) → **Save the safety checks** | "Safety checks saved" with the time; the history shows "Safety checks done on the call" | |
| 39 | Try to sign before 38 on a new booking | Refused: "Complete and save the safety checks." | |
| 40 | Press the red **Emergency** button | The patient's location, the call-back number (tap to call) and "Call 112"; the history shows "Emergency details opened during the call" with the time | |
| 41 | Tick **In-person review needed**, sign | A **Book the in-person review** button opens the appointment form for this patient; the signed note says "In-person review needed." | |
| 42 | Bookings → **Patient's link and PIN** → New PIN, same link (give a reason) | A new 4-digit PIN shown once; the old PIN no longer opens the page; the new one does | |
| 43 | Enter 5 wrong PINs on the patient page, then **New PIN, same link** | The lock is cleared; the new PIN opens the page | |
| 44 | **New link and PIN** | The old link says the link is not valid (the same words as a made-up link); the new link works with the new PIN; the WhatsApp message has the link and no PIN | |
| 45 | **Close the link** | The link stops working; **New PIN, same link** is refused until a new link is issued | |
| 46 | Sign in as a nurse; then as the accountant → Payments tab → open a receipt picture | The nurse has no Payments tab; the accountant's picture opens, and the history shows "Receipt picture viewed" (the server refusal for other roles is tested in Postgres) | |
| 47 | Keyboard only, patient booking page: Tab through all 5 steps | Each step's heading is announced; every field has a name; on the times, Tab moves day to day and the arrow keys move between the times of a day; pressing Continue with a field missing shows the error on screen | |
| 48 | Phone screen reader (TalkBack on Android, VoiceOver on iPhone): book, open the private page, join a test call | Every button and field is read with a name; "required" is read on required fields; in the call, "… is in the call" and new chat messages are read out | |

## Pilot: booking by invitation only (20270115100000)

| # | Do | Expect | OK? |
|---|---|---|---|
| 49 | Settings → **Invitation only**. On a phone, open the booking page without a link | "Video consultations are by invitation only…"; no form | |
| 50 | Invitations tab: invite a test phone you hold, with a test patient record and a doctor → **WhatsApp (you send it)** | WhatsApp opens with the message and the link; nothing is sent until you press send | |
| 51 | Open the link on that phone | "The clinic invited you… number ending ….", the doctor and name filled in | |
| 52 | Book with a **different** phone number | Refused: the link cannot be used; nothing is booked | |
| 53 | Book with the invited number | Held as usual; the Invitations tab shows **Booked** with the reference; the booking is matched to the record | |
| 54 | Open the same link again | The invitation-only message with "This invitation link cannot be used…" | |
| 55 | Invite again, then **Revoke**; open that link | The same "cannot be used" message | |
| 56 | Settings → **Let everyone book**; open the booking page without a link | The normal booking form | |

## Live captions

Needs `DEEPGRAM_API_KEY` in Vercel, and a key that may make temporary tokens (runbook, section 4).

| # | Do | Expect | OK? |
|---|---|---|---|
| 57 | Patient (phone on mobile data) says **yes** to recording, joins; presses **Captions** | Within a few seconds the doctor's words appear as "Doctor: …" and the patient's own as "You: …", in large text, above the call buttons; the buttons stay usable | |
| 58 | Clinician presses **Captions** too | The clinician's screen shows the patient's first name and "You" | |
| 59 | Patient presses **Stop recording** | Captions close on the patient's screen at once, with a short reason; on the clinician's screen within about 5 seconds | |
| 60 | New call where the patient said **no**; either side presses **Captions** | A short reason; no captions | |
| 61 | With captions on, the clinician presses **Phone instead** | Captions stop | |
| 62 | Captions on for 10 minutes on mobile data | The call stays usable; note the data used: captions add about 15 MB an hour on most phones; a browser that cannot record Opus sound (some older iPhones) sends raw sound, about 230 MB an hour | |
| 63 | TalkBack or VoiceOver with captions on | Finished lines are read out; words still being heard are not | |

## Follow-up by video, from the note (20270118200000)

Use a real test booking matched to a test patient: a practice booking never makes an invitation.

| # | Do | Expect | OK? |
|---|---|---|---|
| 64 | In the note, tick **Follow-up by video**, choose **in about 2 weeks**, then sign | The signed note shows **Invite for follow-up**; the summary for the patient says "Video follow-up: in about 2 weeks" (DRAFT wording) | |
| 65 | Press **Invite for follow-up** → **WhatsApp (you send it)** | WhatsApp opens with the message, the suggested date and the link; nothing is sent until you press send | |
| 66 | Press **Invite for follow-up** again (reload the page first) | "An invitation for this follow-up is already open…"; no second link | |
| 67 | Invitations tab | The invitation shows "Follow-up of <reference>, suggested around <date>" | |
| 68 | Open the link on the test phone | "Your doctor invited you to book a follow-up, around <date>…"; the doctor is chosen; only the follow-up kind and fee are offered | |
| 69 | Book with that phone number | Held at the follow-up fee; matched to the same test patient record; the Invitations tab shows **Booked** | |
| 70 | On a practice booking, tick **Follow-up by video** and sign | "Practice booking: no follow-up invitation is made." | |

## Report tab (20270119100000)

| # | Do | Expect | OK? |
|---|---|---|---|
| 71 | Sign in as a nurse | No **Report** tab | |
| 72 | Sign in as the accountant → **Report** | This month's report loads; the money matches the Payments tab for the receipts you accepted | |
| 73 | **Last month**, then **Choose dates** with the end before the start | Last month loads; the wrong dates say "Choose a start date on or before the end date" and nothing loads | |
| 74 | Make a practice booking, pay and accept its receipt; reload the report | Nothing changes: practice bookings are never counted | |
| 75 | Choose one clinician | Only their appointments and money | |
| 76 | **Download PDF**, on a phone and on a laptop | The same numbers; "NGN" for naira; no patient names or phone numbers; page numbers at the foot | |
| 77 | On a phone (360 px wide) | The tables show as cards; nothing runs off the screen | |

## Video consultations in the patient record

Use a test patient with a matched, signed video consultation and one upcoming.

| # | Do | Expect | OK? |
|---|---|---|---|
| 78 | Open the test patient → **Visits** | **Video consultations** lists the upcoming one first, then the signed one ("Note signed by …"); the signed note is also with the visit notes as Telemedicine | |
| 79 | **Open the booking** on a row | The Teleconsultations page opens on that booking | |
| 80 | Turn the phone's data off, reload the Visits tab | "Needs internet: video consultations are kept online…"; the rest of the record still shows | |
| 81 | Make a practice booking and match nothing; reload the Visits tab | The practice booking never appears | |
| 82 | Open the patient's team briefing → all slides | A **Video consultations** slide with the next visit and the recent ones; no money, phone number or reference | |

## The after-visit summary (needs 20270121100000)

Use a matched test booking. During the call, prescribe two medicines with **Prescribe (opens a new tab)** and save the prescription.

| # | Do | Expect | OK? |
|---|---|---|---|
| 83 | Sign the note, look at the summary box | The draft lists both medicines in plain words ("every 8 hours (3 times a day)"), the plan, when to get help urgently and "In an emergency, call 112…" (DRAFT wording) | |
| 84 | Open the patient's private page before releasing | No summary is shown | |
| 85 | Edit one sentence, **Release to the patient**; reload the patient's page | The edited summary shows; **Print or save as PDF** prints only the summary (one page, with the reference) | |
| 86 | Change a word, **Send the corrected summary**; open **Versions released to the patient** | Version 2 (what the patient sees now) and version 1, each with the time, who released it and a check code; the patient's page shows only version 2 | |
| 87 | As a hospital admin, open the booking in the Bookings tab → **Versions released to the patient** | The same two versions | |
| 88 | As a nurse or accountant, open the same booking | No versions button | |
| 89 | Tick **In-person review needed** on another test call, sign | The draft says the doctor needs to see the patient in person | |

## Feedback after the call

Needs 20270122100000. Use one real test booking whose note is signed, and one practice booking.

| # | Do | Expect | OK? |
|---|---|---|---|
| 90 | Before the note is signed, open the patient's private page | No feedback questions | |
| 91 | Sign the note, then reload the private page with the PIN | **How was your video consultation?** with three questions, a comment box and **No thanks** | |
| 92 | Press **Send** without answering | "Choose how good the video and sound were." Nothing is sent | |
| 93 | Answer all three, type a comment, press **Send** | "Thank you. Your answers have been sent." Reloading the page does not ask again | |
| 94 | On a second signed booking, press **No thanks** | "No problem. We will not ask again for this consultation." Not asked again after reloading | |
| 95 | Sign a practice booking's note and open its private page | No feedback questions | |
| 96 | As an accountant, open **Report** for this month, then **Download PDF** | **Patient feedback** counts and the comment with the date and the doctor only; no patient name, phone or reference, on screen and in the PDF | |
| 97 | With a screen reader, go through the questions | Each group is read with its question; the comment box reads the hint and the characters left | |

## Finished bookings

| # | Do | Expect | OK? |
|---|---|---|---|
| 98 | Open the private page of a completed booking, then of a cancelled one | No cancel or change-the-time rules and no "changes left" at the bottom; the emergency note is still shown | |

## Running late, and today's clinic board

Needs 20270123100000. Use a confirmed test booking for today (or a practice booking starting in 15 minutes), the patient's page open on a phone, and a second member of staff.

| # | Do | Expect | OK? |
|---|---|---|---|
| 99 | As the doctor, open the booking's call page before starting; under **Tell the patient** press **Running 20 min late** | "The patient sees: Running 20 min late" with the time and your name | |
| 100 | Look at the patient's private page (wait up to 30 seconds) | "… is running about 20 minutes late …" with the time it was set (DRAFT wording) | |
| 101 | The patient presses Join and waits; the front desk opens the booking card → **Running late?** → **Ready now** | Within 15 seconds the waiting room says the doctor is ready now; no WhatsApp or SMS is sent | |
| 102 | As an accountant (view only), open the booking card | No **Running late?** button | |
| 103 | Start the call and let the patient in | The notice is gone from the patient's screen; **Running late?** is gone from the card | |
| 104 | Open the booking's **History** | Each change with who made it: running late, ready now (and cleared, if you cleared it) | |
| 105 | Open the **Today** tab at 360 px wide (phone) and on a laptop | Every video consultation of today by time: patient, doctor, payment, call state, notices; practice bookings tagged PRACTICE; nothing cut off | |
| 106 | Leave a confirmed booking unstarted 10 minutes past its time | Within 30 seconds its row is marked **Overdue** and the count at the top says so | |
| 107 | Tap a row (also a practice one) | The Bookings tab opens with that booking's card highlighted | |
| 108 | With a screen reader, go through the board and the **Tell the patient** buttons | Each row reads as one link with its time, patient and states; the buttons say whether they are pressed | |

## Prescriptions and test requests on the patient's page

Needs 20270125100000. Use a matched test booking.

| # | Do | Expect | OK? |
|---|---|---|---|
| 109 | During the call, **Prescribe (opens a new tab)** two medicines and save; then **Request tests (opens a new tab)**, tick one test and submit | Both save as usual | |
| 110 | Sign the note; look at **Prescriptions and test requests for the patient's page** | The prescription and the test request are listed, ticked, "Not on the patient's page yet" | |
| 111 | Open the patient's private page before releasing | No papers shown | |
| 112 | **Release to the patient**, reload the patient's page | Both papers, each with the patient's name, the doctor, the MDCN number and the reference; **Print or save as PDF** prints only that paper | |
| 113 | Press **Release to the patient** again with nothing changed | "Those papers are already on the patient's page, unchanged." | |
| 114 | **Take off the patient's page** for the test request; reload the patient's page; open **Versions of the papers** | The test request is gone from the patient's page; the versions list shows it taken off | |
| 115 | As a hospital admin, open the booking in **Bookings** → **Versions of the papers** | The same versions; no release button | |
| 116 | As a nurse or accountant, open the same booking | No versions button | |

## A follow-up stays with the same doctor

Needs 20270126100000. Use a signed test booking and two doctors taking video consultations.

| # | Do | Expect | OK? |
|---|---|---|---|
| 117 | Make a follow-up invitation and open its link | Only the doctor who saw the patient is offered | |
| 118 | Untick that doctor's **Taking bookings**, reload the link; then tick it again | While unticked, every doctor is offered | |

## Photos from the patient before the visit

Needs 20270128100000. Use a test booking with a made-up patient, and photos of a made-up wound (for example a drawing on paper). Never use a real patient's photo.

| # | Do | Expect | OK? |
|---|---|---|---|
| 119 | Open the patient's private page while the booking is held and unpaid | No **Send photos to your doctor** card | |
| 120 | Confirm the payment, reload the page | The card shows, with "You can send up to 10 photos." | |
| 121 | Choose 3 photos from the phone's gallery, take 1 with the camera; remove one | 3 thumbnails ready; the send button says "(3)" | |
| 122 | Press send without saying what they show, then without the tick | "Say what the photos show." then "Tick the box to agree before sending." | |
| 123 | Choose **A wound or ulcer**, type a body site, tick, send | "Sent. Your doctor will see them."; "3 photos sent. You can send 7 more." | |
| 124 | Try to send 8 more | "You can send 7 more photos for this visit. Remove some first." | |
| 125 | As staff, open **Bookings** before matching the patient | **Photos from the patient 3** on the booking; "Match the patient to put them in their record." | |
| 126 | Open the photos; tap one | Thumbnails with kind, body site and time; the full photo opens; "Waiting with the booking" | |
| 127 | **Match patient** to the test patient; open the patient's **Wounds & photos** after the device syncs | The 3 photos are in **To analyse**, captioned "Sent by patient before video visit" and the date, without the patient's name | |
| 128 | In the wound monitor, add an assessment and pick a photo | The patient's photos are offered, marked "To analyse" | |
| 129 | Start the call as the doctor | **Photos from the patient (3)** above the note | |
| 130 | End the call, reload the patient's page | The photo card is gone | |

## Write down

- Phones and browsers used: Android Chrome, iPhone Safari, a laptop browser.
- Any step that failed, with the time it happened, so the logs can be checked.
- How long each step took on mobile data.

## Not part of this phase

- Sending messages: WhatsApp messages are still prepared for staff to send themselves.
- Push notifications (§11): built later in 20270113100000 (staff alerts and automatic deletion); test them on real phones.
- Load testing: done locally on 23 Dec 2026 (`TELECONSULT_LOAD_TEST.md`).
