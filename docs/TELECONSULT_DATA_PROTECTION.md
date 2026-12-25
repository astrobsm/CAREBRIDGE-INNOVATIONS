# Teleconsultations: data protection

For the practice owner and the practice's lawyer. It lists the personal data the
teleconsultation service holds, why, where, for how long, who can see it, and
which outside companies process it. Section 7 lists the questions the lawyer
needs to answer before launch.

The legal references come from the project brief, which took them from
secondary sources. **The lawyer must confirm every one of them.**

Last updated: Phase 5 (hardening), December 2026.

## 1. In short

- Patients book online, pay by bank transfer, upload a picture of the receipt,
  and see the doctor by video (or sound only, or a phone call).
- **Video is never recorded.** The text chat in the call is not stored.
- **Sound is turned into text only if the patient says yes** on the join screen.
  They can stop it at any time. The sound is sent a minute at a time to a
  transcription company and then discarded. It is never stored by the practice.
  The text is kept.
- **Live captions** use the same yes. When the patient or the doctor turns
  captions on, that person's browser streams the call's sound (both voices)
  straight to the transcription company while captions are on, and shows the
  words on that screen only. The captions are not stored anywhere.
- Only the doctor's **signed** note goes into the patient's record.
- Patients have no account. Each booking has its own private link and a 4-digit
  PIN. The server keeps only a hash of each.
- Old data is deleted automatically (section 2): receipt pictures after 90
  days, transcripts 30 days after signing, bookings that never became a visit
  after a year, patient feedback a year after it is given.
- Staff alerts and pushes carry the booking reference, the doctor and the time,
  never the patient's name or reason.

## 2. The data held

All of it is in the practice's Supabase database unless it says otherwise.

| Data | Why | How long | Who can see it |
|---|---|---|---|
| **Booking:** name, date of birth, sex, phone, email (optional), hospital number (optional), reason for the visit, time, doctor, fee, and the consent version and time | To hold the appointment, check identity, and call back | Visits that took place: kept with the medical record. Bookings that never became a visit (expired, cancelled, no-show, technical failure): **deleted 1 year after the booking time**, with their receipts and history, but not while a refund is owed. | Signed-in staff of the hospital. The booking's own clinician holds the call. |
| **Guardian** (patients under 18): name, relationship, phone | Parental consent and contact | As the booking | As the booking |
| **Pilot invitation:** mobile number, optional name, optional patient record and doctor, who made or revoked it, when it was used | To let only invited patients book during the pilot | **Deleted 1 year after it was used, revoked or ran out.** The booking keeps a line saying it came from an invitation. Only the link's hash is stored. | Staff who may book, at that hospital. The link shows the patient only the name, the doctor and the last 4 digits of the number. |
| **Feedback after the call** (optional): video and sound 1 to 5, problem dealt with (yes / partly / no), would use video again (yes / maybe / no), an optional comment of up to 500 characters, or that the patient said no thanks | To improve the service | **Deleted 1 year after it was given** (DRAFT period). The booking keeps a line saying feedback was given or declined, without the answers. | Staff with the payments roles, in the Report tab: counts, and comments with the date and the doctor only, never the patient's name, phone or booking reference. No direct table access. |
| **Photos from the patient** (optional, at most 10 per booking): the photos, what they show (wound / other), an optional body site, the consent version ticked, the time, network address and browser | So the doctor can see the problem before and during the call | Once the booking is matched to a patient: **in the medical record, as any clinical photo**, marked "to analyse". The booking's own copy keeps no picture after that. A booking never matched: deleted with the booking (an unfinished one 1 year after its time, a practice booking after 7 days). | The patient (link and PIN, thumbnails only, until the call ends); hospital staff through the server; in the record, as any clinical photo. No direct table access. |
| **Link and PIN** | Patient access without an account | As the booking. Only hashes are stored. | Nobody: staff cannot read the hashes. Staff can issue a new link or PIN, which is shown to them once. |
| **Receipt picture**, payer name, amount, date, bank reference | To confirm the payment | **Picture deleted 90 days after the payment is decided.** The payer, amount, date and bank reference are kept. | Picture: **payments roles only**, and each view is logged. Other details: hospital staff. |
| **Network address and browser** of a booking or receipt request | Rate limits and fraud checks | Booking rate-limit log: 30 days. Receipts and the history: as the booking. | Address: not readable by staff on receipts. It is in the booking history, which staff can read (7.6). |
| **History of the booking** (who did what, when). No clinical content. | Accountability and disputes | Kept as long as the booking. Nobody can change or delete it; only the automatic deletion removes it, with the booking. | Hospital staff |
| **Call facts:** room name, random identities, admit/end times, call mode | To run the call | As the booking | Staff cannot read the room name or identities |
| **Recording consent:** yes or no, version, time, every change | Proof of consent | As the booking | Hospital staff |
| **Transcript text** (clinician and patient lines) | To draft the note | **Deleted 30 days after the note is signed.** It cannot be changed before then. | The booking's own clinician only (through the server) |
| **Note draft**, including the pre-call safety checks (where the patient is, call-back number, privacy, who is present) | To write the note | Until signed. Then it is frozen on the booking. | The booking's own clinician |
| **Signed note** (a "Teleconsultation" encounter) | The clinical record | As any medical record | As any medical record |
| **Patient summary** released by the doctor | The patient's after-visit advice | As the booking | The patient (link and PIN) and hospital staff |
| **Sound** | Turned into text only | **Never stored.** Held in memory for one request on the server. | Nobody |
| **Video** | The consultation | **Never recorded.** It passes through LiveKit during the call. | The two people in the call |
| **Chat messages in the call** | Practical messages during the call | **Not stored** | The two people in the call |

## 3. Outside companies (processors)

| Company | What they receive | Where | Their terms to check |
|---|---|---|---|
| **Supabase** (database and sign-in) | Everything in section 2 | The region chosen when the project was created: **to confirm in the Supabase dashboard** (7.1) | Data processing agreement |
| **Vercel** (website and server functions) | The traffic for the booking pages and server functions, including the minute of sound in transit | Server functions run in Vercel's default region (United States, Washington DC) because none is set | Data processing agreement |
| **LiveKit Cloud** (video) | The live video and sound, and random room and identity names. No names or patient details. | LiveKit's servers nearest the callers. **Not guaranteed to be in Nigeria.** | Data processing agreement; no recording is switched on |
| **Deepgram** (transcription), only if the patient says yes | One minute of sound at a time; and, while someone has captions on, the live sound of both voices, streamed from that person's browser | United States | Requests are sent with `mip_opt_out=true` ("model improvement opt-out"). Under Deepgram's published policy, the sound is then not kept after the answer and not used for training. **Confirm in the signed agreement.** |
| **Anthropic** (drafting the note), only when the doctor presses "Fill the note from the conversation" | The transcript text, with the patient's name, phone numbers and hospital number removed first | United States | Commercial terms. Check how long requests are kept and whether they are used for training. |
| **WhatsApp (Meta)** | Messages that **staff choose to send** from their own phones: name, booking reference, time, link. **Never the PIN.** | Worldwide | Staff use; the app never sends anything itself |
| **The patient's bank** | The patient's own transfer | Nigeria | Not a processor for the practice |

## 4. Cross-border transfers

LiveKit, Deepgram, Anthropic and Vercel process data outside Nigeria. Supabase
may too, depending on its region. The Nigeria Data Protection Act 2023 sets
conditions on transfers abroad, as noted in the project brief. The lawyer
should confirm which condition applies to each company, such as adequacy,
contract clauses or consent. If consent is used, the booking consent text
(DRAFT) should be updated to name the countries.

The video service sits behind its own interface in the code, so a server hosted
in Nigeria could replace LiveKit Cloud later without changing the rest.

## 5. Security measures in place

- Patients never touch the database tables. They act only through narrow
  server functions that check the link, the PIN, the state and the size of
  every input.
- Rate limits by network address and by booking. A form trap and a minimum
  fill time on the booking form. At most 2 unpaid holds per phone number.
- 5 wrong PINs lock the link for 15 minutes; 15 close it.
  - Phase 5 fixed one function that let parallel guesses count as one.
  - An unknown link and a closed link get exactly the same answer.
- Staff can close a link, issue a new link, or set a new PIN. Each action is
  logged with the staff member's name and the reason. A new PIN is said on a
  phone call, never written in WhatsApp.
- Receipt pictures are for the payments roles only, and each view is logged
  (Phase 5).
- The public pages are not cached and not indexed, send no referrer, and
  cannot be framed.
- The video and transcription keys exist only on the server. A browser
  showing captions gets a 30-second token for opening its stream, and only
  after the server has checked the patient's yes and that the call is on.
- Call tokens last 10 minutes and allow camera and microphone only. Nobody can
  record. Ending the call closes the room.
- The video webhook is signed by LiveKit, and repeated events are recorded once.
- Hospital scoping applies to every table when it is switched on. The database
  check confirms that every table is classified.

## 6. Patients' rights and the practice's duties

- **Children:** a patient under 18 cannot book without a parent or guardian's
  name, relationship and phone. The database refuses it.
- **Withdrawal:** the patient can stop the recording at any time. The unsent
  minute is discarded. They can cancel the booking from their private page.
- **Access and correction:** there is no self-service yet. Staff can read
  everything on the booking. A request is handled by the practice by hand.
- **Breach:** see the runbook (`TELECONSULT_RUNBOOK.md`, "Suspected data
  breach"). The brief notes 72 hours to notify the Commission.

## 7. Open questions for the lawyer

1. **Where is the Supabase project hosted?** The owner can see it in the
   Supabase dashboard (Project Settings → General). Is a transfer abroad
   acceptable for health data, and on which basis?
2. **Cross-border basis** for LiveKit, Deepgram, Anthropic and Vercel. Must
   the consent text name the countries?
3. **Retention.** The owner chose these periods on 23 Dec 2026, and the app
   now deletes automatically: receipt pictures 90 days after the decision;
   bookings that never became a visit 1 year after the booking time. Are these
   periods acceptable? Medical records have their own rules.
4. **Transcripts** are deleted 30 days after the note is signed (owner's
   choice, 23 Dec 2026), so the note can be checked against what was said for a
   month. Is that acceptable?
4a. **Feedback after the call** is kept 1 year after it is given (a DRAFT
   period, not yet the owner's choice). A comment may contain health details
   even though the page asks patients not to write medical questions there.
   Is 1 year acceptable, and is the comment's wording enough?
5. **Impact assessment.** Is a data protection impact assessment required for
   this processing (health data, video, outside processors)? This document can
   be its starting point.
6. **Network addresses** in the booking history are readable by staff. Is that
   acceptable for fraud checks, or should only managers see them?
7. **Registration** as a data controller (or of major importance), and any
   state rules (for example HEFAMAA in Lagos).
8. **MDCN rules on telemedicine and consent:** do the consent text and the
   pre-call checks meet them? Is the doctor's registration number on the
   booking page enough?
9. **Professional indemnity:** does the cover include teleconsultation?
10. **Captions and the recording consent.** The patient's yes (wording
    `rec-v2-draft`; `rec-v1-draft` before 24 Dec 2026, which did not mention
    the 30-day text deletion) speaks of the sound being turned into text for the notes.
    Live captions use the same yes and the same company, but stream the sound
    from the patient's or doctor's browser while the call is on. Does the
    consent text need a sentence about captions?
11. **Photos from the patient** (20270128100000). The tick on the patient's
    page (wording `tc-photo-consent-2026-12-25-draft1`, DRAFT) says the photos
    are kept in the medical record, seen only by staff caring for the patient,
    and used for their care. Is that enough as consent to clinical
    photography sent by the patient themselves, including photos a family
    member takes of a child or an adult who cannot consent?
