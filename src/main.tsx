/**
 * Entry point. Picks which app to start before anything else loads.
 *
 * /wound-tool is the public, no-login wound tool. It must not start the EMR:
 * importing the EMR creates the Supabase client (which restores a saved
 * session and refreshes its token), starts cloud sync and seeds demo data,
 * all at module load. So the two apps are separate dynamic imports, and the
 * tool's import graph never reaches the EMR's modules. Every other path starts
 * the EMR exactly as before (src/bootEmr.tsx).
 *
 * /review/<token> is a view-only patient review link, opened by an invited
 * doctor without signing in. Same rule: its own light start-up, which talks
 * to the server only through two anonymous RPCs (src/domains/review-share/viewer).
 *
 * /astrohealth is the public website (src/domains/public-site): the same rule,
 * two anonymous RPCs and the public site-media bucket, nothing of the EMR.
 *
 * /nurse-link/<token> is a nurse's charting link for admitted patients
 * (src/domains/ward-nurse/public): the same rule, four anonymous RPCs.
 *
 * /translation-check/<token> is a fluent speaker's handout check for one
 * language (src/domains/translation-check/public): three anonymous RPCs.
 */

import { isPublicWoundToolPath } from './domains/wounds/public-tool/route';
import { isPublicHomeCareVisitPath } from './domains/home-care/visits/route';
import { isPublicReviewPath } from './domains/review-share/route';
import { isPublicWardReviewPath } from './domains/ward-share/route';
import { isPublicSurgeryLinkPath } from './domains/surgery-share/route';
import { isPublicConsentLinkPath } from './domains/consent-share/route';
import { isPublicHomeCareIntakePath, isPublicHomeCareLinkPath } from './domains/home-care/route';
import { isPublicVerifyStaffPath } from './domains/staff-id-cards/route';
import { isPublicSitePath } from './domains/public-site/route';
import { isPublicNurseLinkPath } from './domains/ward-nurse/route';
import { isPublicTranslationCheckPath } from './domains/translation-check/route';
import { isPublicFamilyBriefingPath } from './domains/briefing/family/route';
import { isPublicTeleconsultPath } from './domains/teleconsult/route';

// /ward-review/<token> is a shared ward-round link (src/domains/ward-share/public):
// the same rule, three anonymous RPCs and nothing of the EMR.
if (isPublicWoundToolPath(window.location.pathname)) {
  void import('./domains/wounds/public-tool/boot');
} else if (isPublicHomeCareVisitPath(window.location.pathname)) {
  // /home-care-visit/<token>: a team member's visit log (arrive, services, leave).
  void import('./domains/home-care/visits/public/boot');
} else if (isPublicWardReviewPath(window.location.pathname)) {
  void import('./domains/ward-share/public/boot');
} else if (isPublicSurgeryLinkPath(window.location.pathname)) {
  // /surgery-link/<token>: an anaesthetist's review or the nurses' pre-op preparation.
  void import('./domains/surgery-share/public/boot');
} else if (isPublicConsentLinkPath(window.location.pathname)) {
  // /consent-link/<token>: the patient reads and signs the surgical consent on their phone.
  void import('./domains/consent-share/public/boot');
} else if (isPublicHomeCareLinkPath(window.location.pathname)) {
  // /home-care-link/<token>: a team member's duty link or the patient's plan and agreement.
  void import('./domains/home-care/public/boot');
} else if (isPublicHomeCareIntakePath(window.location.pathname)) {
  // /home-care-apply and /home-care-join: the two OPEN forms (apply for home care; join the team).
  void import('./domains/home-care/public/intakeBoot');
} else if (isPublicVerifyStaffPath(window.location.pathname)) {
  // /verify-staff/<code>: the QR code on a staff ID card (VALID / NOT VALID, no sign-in).
  void import('./domains/staff-id-cards/public/boot');
} else if (isPublicSitePath(window.location.pathname)) {
  // /astrohealth and below: the public website (AstroHealth Services - Home Care).
  // Normally served from astrohealth.html (vercel.json); this covers index.html
  // answering instead (the EMR's service worker, a local preview).
  void import('./domains/public-site/boot');
} else if (isPublicNurseLinkPath(window.location.pathname)) {
  // /nurse-link/<token>: a nurse charts for the admitted patients staff assigned.
  void import('./domains/ward-nurse/public/boot');
} else if (isPublicTranslationCheckPath(window.location.pathname)) {
  // /translation-check/<token>: a fluent speaker checks one handout language, line by line.
  void import('./domains/translation-check/public/boot');
} else if (isPublicFamilyBriefingPath(window.location.pathname)) {
  // /family-briefing/<token>: the family's PIN-protected briefing, opens twice (two anonymous RPCs).
  void import('./domains/briefing/family/boot');
} else if (isPublicTeleconsultPath(window.location.pathname)) {
  // /teleconsult/book and /teleconsult/visit/<token>: the patient books, pays and (later) joins a video consultation.
  void import('./domains/teleconsult/public/boot');
} else if (isPublicReviewPath(window.location.pathname)) {
  void import('./domains/review-share/viewer/boot');
} else {
  void import('./bootEmr');
}
