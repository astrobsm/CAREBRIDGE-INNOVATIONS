# Video consultations: manual test sheet (Phase 3)

Use this sheet to check the video call on real phones and networks before opening bookings to patients.

- Use a **test booking for a fictional patient**, never a real patient.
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
| 19 | Clinician: End consultation → Yes | Both see "ended"; the patient cannot rejoin; the clinician gets "Open the patient's record" | |
| 20 | Bookings → History for the booking | Waiting room, opened the call, let in, switched (phone call / video), ended, joins and leaves; no chat text | |
| 21 | Patient opens the link 31 minutes after the end of a booking that never started | No Join button | |
| 22 | Phone on a weak 3G signal | The video may get blurry but keeps going; "Connection: weak" is shown | |

## Write down

- Phones and browsers used: Android Chrome, iPhone Safari, a laptop browser.
- Any step that failed, with the time it happened, so the logs can be checked.
- How long each step took on mobile data.

## Not part of this phase

- Recording, transcription and AI notes.
- Sending messages: WhatsApp messages are still prepared for staff to send themselves.
- The consultation note template: Phase 4.
