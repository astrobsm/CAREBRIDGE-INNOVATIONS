# Teleconsultation accessibility audit

Date: 23 December 2026. Covers every teleconsultation screen that patients and staff use.

## 1. What was checked

**Automated check**
- Tool: axe-core 4, rules for WCAG 2.0 and 2.1 levels A and AA, plus the WCAG 2.2 AA target-size rule.
- Browser: Microsoft Edge (Chromium), headless, at 360 px (phone) and 1280 px (desktop).
- Setup: a test build of the app against a local Postgres that had every teleconsultation SQL file applied, the real call endpoint, and a local video server. All data was made up. Production was not touched.
- Coverage: 31 screens or screen states at each width, 62 in total.
- On staff pages, only the teleconsultation parts count towards the totals: the Teleconsultations page, the call page, the note panel, and the bell and its panel. The rest of the app around them was checked too, but is reported separately.

**Screens audited**
- **Patient, booking:**
  - Safety question, including the emergency stop.
  - Doctor and kind of consultation.
  - Free times.
  - Details: an adult, a child (guardian section), and a missing-field error.
  - Consent.
  - PIN.
  - Time held, with bank details.
- **Patient, private page:**
  - PIN entry and wrong PIN.
  - Receipt upload: empty, picture chosen, and sent.
  - Join card.
  - Camera and microphone check.
  - Recording question.
  - Waiting room.
  - In the call.
- **Staff, Teleconsultations page:**
  - Bookings tab, the link and PIN panel, and booking history.
  - Payments tab with a receipt open.
  - Availability tab.
  - Settings tab, including the Keeping section.
- **Staff, other:**
  - The bell and its panel.
  - Call page: safety checks, emergency panel, lobby with the note, camera check, and in the call.

**Keyboard-only pass**
- A full booking using only Tab, Space, Enter, arrow keys and typing.
- Every call control on both sides of a live call.
- Opening and closing the bell.

**Reduced motion**
- With "reduce motion" switched on, the script checked whether anything on the call pages still animates.

## 2. Results

### Automated (axe), violations in teleconsultation screens

| Rule | Before | After |
|---|---|---|
| `aria-prohibited-attr` (serious): the microphone level was an `aria-label` on a plain `div` (camera check, patient and staff) | 4 | 0 |
| `color-contrast` (serious): the "first open after an update" line on the loading screen, `#64748b` on `#eef2ff`, contrast 4.25:1 against the 4.5:1 required | 0 (not caught: see note) | 0 |
| **Total** | **4** | **0** |

Notes:
- The loading-screen contrast problem existed before the fixes. The first run did not catch it because it depends on timing: the check has to run during the half second or so while the loading screen shows. The second run caught it on the patient PIN page at 360 px and on the staff bookings page. The text is fixed in `index.html`.
- The only best-practice finding was `heading-order`: the bell panel's heading was an `h3` directly under the page's `h1`. It is now an `h2`.

**Left for review by a person (axe "incomplete").** These were checked by eye, not by the tool:
- **Colour contrast (474 nodes).** Most are text that axe could not measure because a sticky bar overlapped it, a scroll area covered it, or it sat on a gradient. The gradient is the user's initials circle in the app header, which is outside teleconsultation. Others were empty inputs.
- **Video overlays.** The connection-quality label is white text on black at 60%, which is at least 5.7:1 even over a white picture. The reconnecting banner is dark text on amber.
- **Captions (`video-caption`, 10 nodes).** The video elements of a live call have no caption track. Live captions are now shown beside the video instead (section 4).

### Keyboard

| Check | Before | After |
|---|---|---|
| Tab presses from a chosen time to the Continue button | 143 (one Tab stop per free time) | 7 (one Tab stop per day; arrow keys move between the times in a day) |
| A missing field on the details step: is the error visible? | No. The error appeared at the top of the page, off screen at both widths, and the focus stayed on Continue. | Yes. The error is scrolled into view and takes the focus, so the next Tab goes back into the form. |
| Bell: says whether it is open, Escape closes it | No `aria-expanded`; Escape did nothing | `aria-expanded` and `aria-controls` added; Escape closes the panel and puts the focus back on the bell |
| Whole booking by keyboard only | Possible, but slow (as above) | Possible at both widths |
| Call controls (mute, camera, chat, send a message, leave) | All reachable and work with Space or Enter | Same |
| Focus after each booking step | Moves to the "Step n of 5" line (Phase 5) | Same |
| A visible focus indicator on each control reached by Tab | Yes (the app's focus outline); the date-of-birth field was confirmed separately | Same |

### Reduced motion

On the call pages at both widths, nothing animates when "reduce motion" is on. The microphone-level bar's width transition is now also switched off under reduced motion.

## 3. What was changed

**Teleconsultation**
- `video/DeviceCheck.tsx`
  - The microphone level is now a `role="meter"` with a label and a 0–100 value.
  - The "Your microphone is working" line is announced (`role="status"`).
  - The bar does not animate under reduced motion.
- `video/CallView.tsx`
  - **Buttons:** mute, camera and share keep their changing words ("Mute"/"Unmute") but no longer also set `aria-pressed`. With both, a screen reader read "Unmute, pressed", which is ambiguous.
  - **Grouping:** the controls are a labelled `group`, not a `toolbar`. A toolbar promises arrow-key movement that was not built.
  - **Videos:** both are labelled ("Video of …", "Your camera").
  - **Announcements:** a screen-reader-only status line says when the other person is in the call (or sound only) and how many chat messages arrived while the chat was closed.
  - **Chat:** each message is read with who wrote it ("You:", or the other person's name).
- `public/ui.tsx`: free times are radio buttons, one group per day, labelled by the day heading. The visible look is unchanged, and a focus ring is drawn around the chosen time.
- `public/BookApp.tsx`
  - The error is scrolled into view and focused.
  - The date of birth is marked required.
  - "Sex" says "(required)" to screen readers.
  - The scrolling consent text, which can be focused, is a labelled region.
- `notes/TeleNotePanel.tsx`: the safety-check "private place" radios and the "still agrees" tick were the browser's default 13 px. They are now 20 px, in 44 px rows.

**Shared**

These are small changes outside teleconsultation:
- `components/navigation/Header.tsx`, the bell:
  - `aria-expanded` and `aria-controls`.
  - Escape closes the panel.
  - The panel is a labelled region with an `h2`.
  - The icons are hidden from screen readers.
- `home-care/public/intakeUi.tsx`, used by the teleconsultation and home-care public forms:
  - Required inputs and text areas get `aria-required`.
  - The red star is hidden from screen readers, which read it as "star".
  - Required choice groups say "(required)".
- `index.html`: the loading-screen hint text is darker (`#475569`, about 6.9:1).

**Tests:** `src/domains/teleconsult/__tests__/teleconsultAccessibility.test.tsx` guards each of the above.

## 4. What remains, and why

- **Live captions: added (owner's decision, 23 Dec 2026).** Each person can press **Captions** to see both people's words on their own screen: 18 px text on near-black, labelled with who spoke, the last three lines, between the video and the call buttons (never over the buttons at 360 px). Finished lines are announced politely to a screen reader; words still being heard are shown but not announced. Nothing animates. axe found no violations on the call page with captions on (360 and 1280 px). **Limit:** captions use the same transcription as the notes, so they are only available when the patient has said yes to it. In a call where the patient said no, WCAG 1.2.4 (captions for live audio) is still not met. Captions are automatic and may contain mistakes.
- **Screen reader testing on real devices.** Nobody has run the pages with TalkBack (Android) or VoiceOver (iPhone). The checks above use the accessibility tree and keyboard behaviour in a desktop browser. Step 47 of the manual test sheet is the place to add this.
- **The rest of the app.** The EMR pages around the staff screens were not audited beyond what axe saw on the same pages, which was no violations apart from the loading screen above.
- **The video picture itself** (contrast of what the camera shows, lighting) cannot be checked automatically.

## 5. How to run the audit again

The scripts are not part of the repository. They use a local Postgres, a local LiveKit server and fictional data.
1. Build the app against the fake Supabase URL, as in the other browser checks.
2. Serve it with `vite preview`.
3. Load axe-core into each page with Playwright.
4. Run axe with the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa`.

Ask for the script if the audit needs repeating after a large change to these screens.

## 6. Round 2: the screens added after this audit (24 December 2026)

Same tool, rules, browser and widths as above, against a local Postgres with
every teleconsultation SQL file applied (to `20270120100000`), and fictional
data only.

**Screens audited (18 states at each width, 36 in all)**
- **Patient:** the invitation-only page without a link; the booking page with
  an ordinary invitation, with a follow-up invitation, and its time step; an
  unusable invitation link; the practice-booking banner on the private page.
- **Staff:** the Bookings tab with practice bookings shown (PRACTICE badges);
  the practice booking form and its link-and-PIN panel; the Invitations tab
  and a new invitation; the Report tab; the **Ready to open?** list (hospital
  admin); the note's "Follow-up by video" tick, the **Invite for follow-up**
  card before and after making the link, and the practice-booking version.
- **Call:** the captions box with captions on (patient side, mocked caption
  stream).

**Result**

| Check | Before | After |
|---|---|---|
| axe violations (WCAG 2.0/2.1 A and AA, 2.2 AA) in these screens | 0 | 0 (nothing to fix) |
| axe best-practice findings in these screens | 0 | 0 |

**Keyboard pass (360 and 1280 px):** every control below is reached with Tab,
shows a focus ring and ends up on screen.
- Practice booking: **Show practice bookings**, **Practice booking**, then the
  clinician, minutes, name and **Make the practice booking**.
- Invitations: phone, name, clinician, **Make the invitation link** (Enter
  makes it).
- Report: **This month**, **Last month**, **Choose dates**, clinician,
  **Refresh**, **Download PDF**.
- Ready to open?: **Check again**.
- Follow-up: the weeks come straight after the tick; **Invite for follow-up**
  (Enter makes it), then **WhatsApp (you send it)** and **Copy message**.
- Follow-up booking page: a time with the arrow keys, then **Continue**.
  The page scrolls smoothly, so Continue arrives on screen a moment after it
  takes the focus.

**Still not done:** the phone screen-reader check (manual test steps 48 and 63)
and live captions with the real transcription service (steps 57 to 63).
