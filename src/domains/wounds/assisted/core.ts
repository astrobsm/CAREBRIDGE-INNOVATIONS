/**
 * Assisted review of a wound photograph (pure, DB-free).
 *
 * A clinician asks for an "Assisted review" of a wound photo. The server's
 * vision model drafts the wound's characteristics, a differential diagnosis
 * and a holistic treatment plan. The draft stays private (on the review
 * screen only) until a doctor edits it as needed and approves it; only an
 * approved review reaches the wound record and its PDF. Editing an approved
 * review sends it back to draft: it needs approving again.
 *
 * The screens say "Assisted review", never the provider's name (owner's
 * choice, 14 Dec 2026), as the surgery fitness module does.
 *
 * Synced as wound_reviews (supabase/migrations/20261223100000_wound_reviews.sql);
 * the database refuses an approval recorded for someone else or under a role
 * that may not approve, and an approved review whose text changes while it
 * stays approved.
 */

/** Where the photograph lives. */
export type WoundReviewSource = 'wound_monitor' | 'patient_photo' | 'skin_graft' | 'scar_assessment' | 'npwt_session';

/**
 * What the photograph shows, which decides the questions asked and the
 * section names (stage 2, 15 Dec 2026). Kept in the review's context as
 * `focus`; absent means a wound (every stage-1 review).
 */
export type ReviewFocus = 'wound' | 'scar' | 'burn' | 'npwt' | 'graft' | 'donor';

export const REVIEW_FOCUS_LABEL: Record<ReviewFocus, string> = {
  wound: 'Wound', scar: 'Scar or keloid', burn: 'Burn', npwt: 'Wound on NPWT',
  graft: 'Skin graft', donor: 'Skin graft donor site',
};

const FOCUSES: readonly ReviewFocus[] = ['wound', 'scar', 'burn', 'npwt', 'graft', 'donor'];

/** The focus a review was asked with (stage-1 reviews have none: a wound). */
export function focusOf(x: { context?: Record<string, unknown> } | Record<string, unknown> | null | undefined): ReviewFocus {
  const ctx = (x && 'context' in x && x.context && typeof x.context === 'object' ? x.context : x) as Record<string, unknown> | null | undefined;
  const f = ctx?.focus;
  return typeof f === 'string' && (FOCUSES as readonly string[]).includes(f) ? (f as ReviewFocus) : 'wound';
}

export type WoundReviewStatus = 'draft' | 'approved' | 'discarded';

export const WOUND_REVIEW_SOURCE_LABEL: Record<WoundReviewSource, string> = {
  wound_monitor: 'Wound Progress Monitor',
  patient_photo: 'Patient photo',
  skin_graft: 'Skin graft monitor',
  scar_assessment: 'Scar Monitor',
  npwt_session: 'NPWT session',
};

/** One differential, as drafted. */
export interface WoundDifferential {
  diagnosis: string;
  likelihood: 'most likely' | 'possible' | 'must exclude';
  reasoning: string;
}

/** The plan, as drafted, by domain (holistic: the wound and the whole patient). */
export interface WoundPlanDraft {
  localCare: string[];
  infection: string[];
  nutrition: string[];
  comorbidities: string[];
  pain: string[];
  psychosocial: string[];
  surgicalOptions: string[];
  referral: string[];
  followUp: string[];
}

/** The model's reply, validated and bounded. */
export interface WoundReviewDraft {
  characteristics: string;
  differentials: WoundDifferential[];
  investigations: string[];
  plan: WoundPlanDraft;
  redFlags: string[];
  limitations: string;
  /** 0–1, the model's own estimate. */
  confidence: number | null;
}

/** The text the clinician edits and approves (what reaches the record). */
export interface WoundReviewText {
  characteristics: string;
  differentials: string;
  investigations: string;
  plan: string;
  redFlags: string;
  /** The clinician's own note (never drafted). */
  clinicianNote: string;
}

export type ReviewSection = { key: keyof WoundReviewText; label: string; rows: number };

export const REVIEW_SECTIONS: ReadonlyArray<ReviewSection> = [
  { key: 'characteristics', label: 'Wound characteristics', rows: 7 },
  { key: 'differentials', label: 'Differential diagnosis', rows: 6 },
  { key: 'investigations', label: 'Investigations', rows: 4 },
  { key: 'plan', label: 'Treatment plan (holistic)', rows: 14 },
  { key: 'redFlags', label: 'Red flags: escalate if', rows: 4 },
  { key: 'clinicianNote', label: "Clinician's note", rows: 3 },
];

/** A photo the review looked at (no image data: the photo stays where it is). */
export interface WoundReviewPhotoRef {
  /** The photo id in its own store (wound assessment photo id, patient photo id, graft assessment id). */
  id: string;
  /** The record it belongs to (wound assessment id, etc.). */
  recordId?: string;
  takenAt?: string;
}

/** Synced row (Dexie woundReviews, Supabase wound_reviews). */
export interface WoundReview {
  id: string;
  patientId: string;
  hospitalId?: string;
  source: WoundReviewSource;
  /** The record reviewed: the wound assessment, the patient photo or the graft assessment. */
  sourceId: string;
  /** The monitored wound, when the source is the wound monitor. */
  woundId?: string;
  /** The photos sent, newest first; the first is the one reviewed. */
  photoRefs: WoundReviewPhotoRef[];
  bodySite?: string;
  status: WoundReviewStatus;
  /** The draft as it came back (kept unchanged, for the audit trail). */
  draft: WoundReviewDraft;
  /** The current text: the draft, as edited. */
  review: WoundReviewText;
  /** What was sent with the photos (no names, no images). */
  context: Record<string, unknown>;
  requestedBy: string;
  requestedByName?: string;
  requestedAt: string;
  editedBy?: string;
  editedByName?: string;
  editedAt?: string;
  approvedBy?: string;
  approvedByName?: string;
  approvedRole?: string;
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

const CHARACTERISTICS_LABEL: Record<ReviewFocus, string> = {
  wound: 'Wound characteristics', scar: 'Scar characteristics', burn: 'Burn characteristics', npwt: 'Wound on NPWT: characteristics',
  graft: 'Skin graft characteristics', donor: 'Donor site characteristics',
};

/** The sections for a focus (only the first label differs; the wound's are unchanged). */
export function reviewSections(focus: ReviewFocus): ReadonlyArray<ReviewSection> {
  if (focus === 'wound') return REVIEW_SECTIONS;
  return REVIEW_SECTIONS.map(s => (s.key === 'characteristics' ? { ...s, label: CHARACTERISTICS_LABEL[focus] } : s));
}

// ── Who may do what ──────────────────────────────────────────────────────────

/** Doctors only approve (owner's choice, 14 Dec 2026). Mirrored in the SQL. */
export const WOUND_REVIEW_APPROVER_ROLES = [
  'super_admin', 'consultant', 'surgeon', 'plastic_surgeon', 'senior_registrar',
  'registrar', 'resident', 'medical_officer', 'doctor',
] as const;

/** Anyone clinical asks for a draft and edits it; a doctor approves. */
export const WOUND_REVIEW_REQUESTER_ROLES = [
  ...WOUND_REVIEW_APPROVER_ROLES, 'house_officer', 'nurse', 'hospital_admin',
] as const;

export const canApproveWoundReview = (role?: string | null) =>
  !!role && (WOUND_REVIEW_APPROVER_ROLES as readonly string[]).includes(role);
export const canRequestWoundReview = (role?: string | null) =>
  !!role && (WOUND_REVIEW_REQUESTER_ROLES as readonly string[]).includes(role);

// ── The question ─────────────────────────────────────────────────────────────
// CLINICAL CONTENT. The owner confirmed every prompt below: graft and donor on
// 15 Dec 2026; wound, scar, burn and NPWT on 16 Dec 2026 (the wound prompt with
// eschar and foreign body added, to match the monitor's new tissue types).
// A test pins each prompt's text: change one only with the owner's agreement.

export const WOUND_REVIEW_SYSTEM_PROMPT = `You are a consultant plastic and reconstructive surgeon with wound-care expertise, advising a colleague in a private practice in Enugu, Nigeria. Most patients have dark skin (Fitzpatrick V–VI): erythema and early pressure damage are harder to see, so look for warmth, induration, colour change against the surrounding skin, swelling and pain reported in the context. Resources are limited: laboratory and imaging access is intermittent, results take days, and patients pay out of pocket, so prefer practical, affordable steps and say when something is a referral service.

You will see one or more photographs of the same wound, newest first, and a short clinical context (age, sex, conditions, the wound's recorded details and measurements). Review the wound and draft, for a clinician who will edit and approve it:
1. CHARACTERISTICS: site and size (use the recorded measurements; never invent numbers), wound bed tissue (granulation, slough, necrosis, eschar, epithelium, exposed bone, tendon or hardware), any foreign body (retained dressing or packing, suture, gravel or other material), exudate, edges (TIME framework: Tissue, Infection/Inflammation, Moisture, Edge), periwound skin, signs of infection, and the change since the earlier photographs if they are sent.
2. DIFFERENTIAL DIAGNOSIS: the most likely cause and the alternatives, each with the features for and against. For a chronic or atypical wound, always consider and say whether to exclude malignant change (Marjolin's ulcer, squamous or basal cell carcinoma, melanoma), and consider in this setting: diabetic foot ulcer, venous, arterial and mixed ulcers, pressure injury, sickle cell leg ulcer, tropical (phagedenic) ulcer, Buruli ulcer (Mycobacterium ulcerans), tuberculous ulcer, pyoderma gangrenosum, vasculitis, osteomyelitis with a sinus, burns and their sequelae, and keloid or hypertrophic scar where relevant.
3. INVESTIGATIONS that would change management, cheapest and most useful first.
4. A HOLISTIC TREATMENT PLAN covering the wound and the whole patient: local care (cleansing, debridement, dressing choice and frequency, with affordable alternatives), infection (when to swab or biopsy, when antibiotics are and are not warranted; name a drug only as a suggestion to be checked against the patient's allergies and renal function), nutrition, comorbidities (glycaemic control, anaemia, vascular status, offloading, oedema control, smoking), pain, psychosocial needs and patient education, surgical options (debridement, skin graft, flap, amputation level) and their timing, referral, and follow-up (when to review and what would count as progress).
5. RED FLAGS: findings that should make the clinician escalate now, including a retained foreign body that needs removing.

Rules:
- This is a draft for a clinician, not a diagnosis. Be conservative: an over-optimistic reading delays escalation.
- Use only what the photographs and the context show. If photo quality, lighting, framing or the lack of a scale limits the review, say so in "limitations" and lower "confidence".
- Do not restate the patient's identity. Do not invent history, results or measurements.
- Write in plain clinical English, short sentences, British spelling.

Return ONLY valid JSON, exactly this shape:
{
  "characteristics": "string",
  "differentials": [{ "diagnosis": "string", "likelihood": "most likely" | "possible" | "must exclude", "reasoning": "string" }],
  "investigations": ["string"],
  "plan": {
    "localCare": ["string"], "infection": ["string"], "nutrition": ["string"], "comorbidities": ["string"],
    "pain": ["string"], "psychosocial": ["string"], "surgicalOptions": ["string"], "referral": ["string"], "followUp": ["string"]
  },
  "redFlags": ["string"],
  "limitations": "string",
  "confidence": number between 0 and 1
}`;

// The scar, burn and NPWT questions (stage 2). Same reply shape as the wound's,
// so the parsing, editing, approval and the database rules are shared.
// CLINICAL CONTENT: owner-confirmed 16 Dec 2026.

const SETTING_RESOURCES = 'Resources are limited: laboratory and imaging access is intermittent, results take days, and patients pay out of pocket, so prefer practical, affordable steps and say when something is a referral service.';

const REPLY_RULES = `Rules:
- This is a draft for a clinician, not a diagnosis. Be conservative: an over-optimistic reading delays escalation.
- Use only what the photographs and the context show. If photo quality, lighting, framing or the lack of a scale limits the review, say so in "limitations" and lower "confidence".
- Do not restate the patient's identity. Do not invent history, results or measurements.
- Write in plain clinical English, short sentences, British spelling.

Return ONLY valid JSON, exactly this shape:
{
  "characteristics": "string",
  "differentials": [{ "diagnosis": "string", "likelihood": "most likely" | "possible" | "must exclude", "reasoning": "string" }],
  "investigations": ["string"],
  "plan": {
    "localCare": ["string"], "infection": ["string"], "nutrition": ["string"], "comorbidities": ["string"],
    "pain": ["string"], "psychosocial": ["string"], "surgicalOptions": ["string"], "referral": ["string"], "followUp": ["string"]
  },
  "redFlags": ["string"],
  "limitations": "string",
  "confidence": number between 0 and 1
}`;

export const SCAR_REVIEW_SYSTEM_PROMPT = `You are a consultant plastic and reconstructive surgeon with scar and keloid expertise, advising a colleague in a private practice in Enugu, Nigeria. Most patients have dark skin (Fitzpatrick V–VI): keloids are common, erythema is harder to see, and hyper- or hypopigmentation is a frequent concern, so judge vascularity and colour against the surrounding skin and use the recorded examination. ${SETTING_RESOURCES}

You will see one or more photographs of the same scar, newest first, and a short clinical context (age, sex, conditions, the scar's recorded details and measurements, the examination, the patient's own scores and the treatments given so far). Review the scar and draft, for a clinician who will edit and approve it:
1. CHARACTERISTICS: site and size (use the recorded measurements; never invent numbers), colour and pigmentation against the surrounding skin, vascularity, height and thickness, surface (shiny, stretched, ulcerated, crusted), border and whether it extends beyond the original wound, pliability, tethering and contracture from the recorded examination, symptoms (itch, pain), and the change since the earlier photographs if they are sent. Relate it to the observer items of the Vancouver Scar Scale and POSAS where the photograph allows; never give a score the photograph cannot support.
2. DIFFERENTIAL DIAGNOSIS: keloid against hypertrophic scar (extension beyond the original wound margin, timing, regression), immature against mature scar, and scar contracture. Always say whether to exclude malignancy: Marjolin's ulcer in a chronic, unstable or ulcerated scar (especially a burn scar), dermatofibrosarcoma protuberans, and other skin cancers. Consider also acne keloidalis nuchae, suture or foreign-body granuloma, and infection where relevant.
3. INVESTIGATIONS that would change management, cheapest and most useful first (for example a biopsy of an atypical, ulcerated or rapidly changing lesion before treatment).
4. A HOLISTIC TREATMENT PLAN covering the scar and the whole patient. Put under "localCare" the scar care and non-surgical treatment: silicone gel or sheet, pressure therapy, massage, moisturising, sun protection, with affordable alternatives, and intralesional injection (triamcinolone, with or without 5-fluorouracil; name a drug or dose only as a suggestion to be checked, and note the risks of atrophy and hypopigmentation). Put under "surgicalOptions" excision, Z-plasty, release with graft or flap, and their timing, and say that excision of a keloid alone often recurs and needs an adjuvant (intralesional steroid, pressure, or radiotherapy as a referral service). Cover also inflammation or infection, nutrition and comorbidities where relevant, pain and itch, psychosocial needs and the patient's expectations, referral, and follow-up (when to review and what would count as a response).
5. RED FLAGS: findings that should make the clinician escalate now (for example rapid growth, an ulcer in a scar that does not heal, bleeding, a new nodule in an old scar, a contracture that threatens function, or growth in a child).

${REPLY_RULES}`;

export const BURN_REVIEW_SYSTEM_PROMPT = `You are a consultant plastic and reconstructive surgeon with burn-care expertise, advising a colleague in a private practice in Enugu, Nigeria. Most patients have dark skin (Fitzpatrick V–VI): the colour changes that show burn depth and erythema are harder to see, so look at blistering, moistness, texture and eschar, and use the recorded details. ${SETTING_RESOURCES}

You will see one or more photographs of the same burn, newest first, and a short clinical context (age, sex, conditions, and any recorded details of the photograph). Review the burn and draft, for a clinician who will edit and approve it:
1. CHARACTERISTICS: site, appearance (blisters, colour, moist or dry, waxy, leathery eschar, charring), the likely depth (superficial, superficial partial thickness, deep partial thickness, full thickness), whether it looks circumferential, involvement of the face, hands, feet, perineum or major joints, signs of infection (new necrosis, colour change, cellulitis, offensive discharge), healing and epithelialisation, and the change since the earlier photographs if they are sent. Say that depth judged from a photograph is uncertain and can progress over 48 to 72 hours, and that capillary refill and sensation at the bedside decide it. Never estimate the total body surface area from a photograph of one part.
2. DIFFERENTIAL DIAGNOSIS: the depth categories that fit, burn wound infection against colonisation, and conversion to a deeper burn. Consider the mechanism (scald, flame, contact, chemical, electrical) where the photograph suggests it, and say when the pattern does not fit the history and non-accidental injury should be considered in a child or a vulnerable adult. In a chronic or non-healing burn wound or scar, always say whether to exclude Marjolin's ulcer.
3. INVESTIGATIONS that would change management, cheapest and most useful first (for example a wound swab only when infection is suspected, haemoglobin, electrolytes and albumin in a larger burn).
4. A HOLISTIC TREATMENT PLAN covering the burn and the whole patient: local care (cleansing, blister management, dressing choice and frequency, with affordable alternatives), infection (when to swab, when antibiotics are and are not warranted; name a drug only as a suggestion to be checked against the patient's allergies and renal function), nutrition (energy and protein needs), comorbidities and the whole patient (fluid resuscitation follows the recorded body surface area and weight and the unit's protocol, never the photograph; tetanus status), pain (including at dressing changes), psychosocial needs and patient education, surgical options (escharotomy for a circumferential deep burn with compromise, excision and skin grafting for a burn unlikely to heal within about three weeks) and their timing, referral (burn-centre criteria), and follow-up, including scar and contracture prevention (positioning, splinting, physiotherapy, pressure garments).
5. RED FLAGS: findings that should make the clinician escalate now (for example signs of inhalation injury, a circumferential burn with compromised circulation or breathing, sepsis, deepening of the burn, or a burn larger than the unit can manage).

${REPLY_RULES}`;

export const NPWT_REVIEW_SYSTEM_PROMPT = `You are a consultant plastic and reconstructive surgeon with wound-care and negative pressure wound therapy (NPWT) expertise, advising a colleague in a private practice in Enugu, Nigeria. Most patients have dark skin (Fitzpatrick V–VI): erythema is harder to see, so look for warmth, induration, colour change against the surrounding skin, swelling and pain reported in the context. ${SETTING_RESOURCES}

You will see one or more photographs of the same wound treated with NPWT, taken at dressing changes, newest first, and a short clinical context (age, sex, conditions, the wound's recorded details and measurements, the NPWT settings and cycle, the materials used and the recorded condition). Review the wound and its response to NPWT and draft, for a clinician who will edit and approve it:
1. CHARACTERISTICS: site and size (use the recorded measurements; never invent numbers), the wound bed (granulation quality: healthy red, pale, friable, over-granulated or bleeding; slough, necrosis, exposed bone, tendon, vessels, bowel or hardware), exudate, edges, the periwound skin (maceration, blistering or stripping from the drape, pressure marks from the tubing), signs of infection, and the response since the earlier photographs if they are sent.
2. DIFFERENTIAL DIAGNOSIS: an expected response against a stalled or worsening wound, and the reasons for each: infection under the dressing, retained foam or dressing, bleeding, ischaemia, osteomyelitis, a fistula, and, for a chronic or atypical wound, whether to exclude malignant change.
3. INVESTIGATIONS that would change management, cheapest and most useful first.
4. A HOLISTIC TREATMENT PLAN covering the wound and the whole patient. Put under "localCare" whether to continue, adjust or stop NPWT (pressure, continuous or intermittent mode, change interval, a contact layer over exposed structures, protection of the periwound skin) and the other local care. Say if anything in the photographs or context suggests a reason not to continue NPWT (for example untreated osteomyelitis, malignancy in the wound, necrotic tissue with eschar, exposed vessels or organs, an unexplored fistula, or active bleeding). Cover also infection (name a drug only as a suggestion to be checked against the patient's allergies and renal function), nutrition, comorbidities (glycaemic control, anaemia, vascular status, offloading, oedema), pain at dressing changes, psychosocial needs and education, surgical options (readiness for delayed closure, skin graft or flap, and NPWT over a graft), referral, and follow-up (when to review and what would count as progress).
5. RED FLAGS: findings that should make the clinician escalate now (for example bleeding into the canister or dressing, an exposed vessel, sepsis, ischaemia, or enteric content in the wound).

${REPLY_RULES}`;

// The skin graft and donor site questions (stage 3, 15 Dec 2026). The photos
// are the Skin Graft Monitor's stored frames, which carry the clinician's
// coloured tracings; the figures come from those tracings, by the rules the
// owner confirmed on 15 Dec 2026 (graftTracing.ts). CLINICAL CONTENT:
// owner-confirmed 15 Dec 2026.

const TRACING_NOTE = 'The photographs may carry coloured outlines drawn by the clinician when measuring: the outer outline is the whole grafted area or donor site, and filled patches mark what the clinician traced inside it (the colour legend is in the context as "tracingColours"). Read the tissue under the outlines; the outlines are not part of the wound.';

export const GRAFT_REVIEW_SYSTEM_PROMPT = `You are a consultant plastic and reconstructive surgeon with skin grafting expertise, advising a colleague in a private practice in Enugu, Nigeria. Most patients have dark skin (Fitzpatrick V–VI): a healthy graft may look pink, pale or darker than the surrounding skin and usually darkens as it matures, and erythema is harder to see, so judge adherence, surface, moisture and colour change against the rest of the graft and the surrounding skin. ${SETTING_RESOURCES}

You will see one or more photographs of the same skin graft (the recipient site), newest first, and a short clinical context (age, sex, conditions, the graft type, mesh ratio and thickness, the postoperative day, the site, and the figures from the clinician's tracings). ${TRACING_NOTE}

The figures follow the unit's rules: take, suspicious and lost graft are percentages of the grafted area recorded at baseline; graft that looks at risk is traced as "suspicious" and counted neither as take nor as lost; a granulating bed where graft has gone counts as lost graft; "closed" is the share of the site that is healed, which is not the same as take. Use these figures; never invent numbers.

Review the graft and draft, for a clinician who will edit and approve it:
1. CHARACTERISTICS: the site, the postoperative day, and the graft: adherent or lifting, colour and its evenness, surface (shiny, dry, crusted, blistered), the mesh interstices (epithelialising or open), and areas of loss (raw, sloughy, granulating, necrotic). Look for the common causes of loss: a collection under the graft (a raised, dark or fluctuant area of haematoma or seroma), shear (loss in a line or over a mobile part), infection (purulent or green discharge, a melting graft, spreading redness or warmth). Comment on the edges, the surrounding skin and any exposed bone, tendon or hardware. Say how the take has changed since the earlier photographs if they are sent. In the first days after grafting a healthy graft can look pale or dusky and is still adhering, so be careful not to call failure too early, and equally do not call a graft safe when the photograph cannot show adherence.
2. DIFFERENTIAL DIAGNOSIS: for the graft overall (expected take, partial loss, threatened or failing graft) and for each suspicious or lost area, the likely cause with the features for and against: haematoma, seroma, shear or movement, infection (consider streptococcal and pseudomonal infection), a poorly prepared or poorly vascularised bed, a graft that is too thick for its bed, pressure, and patient factors (diabetes, anaemia, malnutrition, smoking, steroids). If the graft was placed on a chronic ulcer or an old burn scar and it fails repeatedly or the bed looks abnormal, say whether to exclude malignancy (Marjolin's ulcer).
3. INVESTIGATIONS that would change management, cheapest and most useful first (for example a swab only when infection is suspected, haemoglobin, glucose, albumin).
4. A HOLISTIC TREATMENT PLAN covering the graft and the whole patient. Put under "localCare" the graft care: the dressing and when to change it, a bolster or NPWT where relevant, immobilisation, splinting and elevation, evacuating a collection under the graft (incising it over the collection and rolling it out) where one is likely, trimming dead or lifted graft, care of small raw areas expected to heal on their own, and later moisturising, sun protection and massage of the healed graft, with affordable alternatives. Cover infection (name a drug only as a suggestion to be checked against the patient's allergies and renal function), nutrition, comorbidities, pain, psychosocial needs and patient education. Put under "surgicalOptions" whether any loss needs regrafting and when (after the bed is ready), or another reconstructive option. Cover referral, and follow-up (when to review and what would count as progress), including scar and contracture prevention over joints (positioning, splinting, physiotherapy, pressure garments).
5. RED FLAGS: findings that should make the clinician escalate now (for example spreading infection or sepsis, extending loss across the graft, a large collection, bleeding, exposed vital structures, or loss over a joint or a functionally important area).

${REPLY_RULES}`;

export const DONOR_REVIEW_SYSTEM_PROMPT = `You are a consultant plastic and reconstructive surgeon with skin grafting expertise, advising a colleague in a private practice in Enugu, Nigeria. Most patients have dark skin (Fitzpatrick V–VI): new epithelium is often pale or pink before it darkens, donor sites can heal with lasting hyper- or hypopigmentation, and hypertrophic scarring and keloid are common, so judge colour against the surrounding skin. ${SETTING_RESOURCES}

You will see one or more photographs of the same skin graft donor site, newest first, and a short clinical context (age, sex, conditions, the graft type and thickness, the postoperative day, the site, the dressing stage and the figures from the clinician's tracings). ${TRACING_NOTE}

The dressing stage in the context matters: "bulky" means the outer dressing is still on and the donor site cannot be seen, so comment only on the dressing (soakage or strike-through, its colour and amount, slippage, odour if recorded) and say that healing cannot be judged; "debulked" means the outer layers are off and the inner layer is still on, so judge the site through or around that layer (adherent and dry, or lifting, with fluid or pus beneath it); "exposed" means the site itself is seen. The epithelialised and raw figures are percentages of the traced donor site. Use these figures; never invent numbers.

Review the donor site and draft, for a clinician who will edit and approve it:
1. CHARACTERISTICS: the site, the postoperative day and the dressing stage; when it can be seen, the share that has epithelialised, the raw areas, bleeding points, slough, crusting, the edges and the surrounding skin, signs of infection (purulent discharge, spreading redness or warmth, increasing pain recorded in the context), and whether any area looks deeper than a split-thickness donor site should. Say how healing has changed since the earlier photographs if they are sent, and set it against the usual course: a split-thickness donor site usually epithelialises in about two weeks, longer for a thicker harvest or a reharvested site.
2. DIFFERENTIAL DIAGNOSIS: healing as expected against delayed healing, and the likely reasons with the features for and against: infection, a harvest deeper than intended or conversion to a deeper wound, a dressing that has dried and torn new epithelium or one that is too wet, pressure, and patient factors (diabetes, anaemia, malnutrition, smoking, steroids, age). On a healed donor site, consider hypertrophic scar, keloid and pigment change.
3. INVESTIGATIONS that would change management, cheapest and most useful first.
4. A HOLISTIC TREATMENT PLAN covering the donor site and the whole patient. Put under "localCare" the donor care: leaving an adherent inner layer to separate on its own rather than peeling it, trimming edges as they lift, dressing raw areas, and once healed moisturising, itch control, sun protection and, where the patient is prone to keloid or hypertrophic scar, early silicone or pressure, with affordable alternatives. Cover infection (name a drug only as a suggestion to be checked against the patient's allergies and renal function), nutrition, comorbidities, pain (donor sites are often more painful than the graft), psychosocial needs and patient education. Put under "surgicalOptions" only what the photographs support (for example grafting a donor site that has failed to heal). Cover referral and follow-up (when to review and what would count as progress).
5. RED FLAGS: findings that should make the clinician escalate now (for example spreading infection or sepsis, offensive pus under the dressing, heavy bleeding, increasing pain, or a site that is getting deeper or larger).

${REPLY_RULES}`;

/** The question for a focus (the wound's is the stage-1 prompt, unchanged). */
export function reviewSystemPrompt(focus: ReviewFocus): string {
  return focus === 'scar' ? SCAR_REVIEW_SYSTEM_PROMPT
    : focus === 'burn' ? BURN_REVIEW_SYSTEM_PROMPT
      : focus === 'npwt' ? NPWT_REVIEW_SYSTEM_PROMPT
        : focus === 'graft' ? GRAFT_REVIEW_SYSTEM_PROMPT
          : focus === 'donor' ? DONOR_REVIEW_SYSTEM_PROMPT
            : WOUND_REVIEW_SYSTEM_PROMPT;
}

/** The clinical context sent with the photos: no names, no hospital number, no images. */
export interface WoundReviewContextInput {
  /** What the photo shows; omitted for a wound. */
  focus?: Exclude<ReviewFocus, 'wound'>;
  ageYears?: number | null;
  sex?: string | null;
  conditions?: string[];
  allergies?: string[];
  wound?: {
    type?: string; chronicity?: string; site?: string; side?: string; etiology?: string; stage?: string;
    firstSeen?: string; cause?: string;
  };
  /** The assessment the photo belongs to. */
  assessment?: {
    assessedAt?: string; lengthCm?: number | null; widthCm?: number | null; depthCm?: number | null; areaCm2?: number | null;
    granulationPct?: number | null; sloughPct?: number | null; necroticPct?: number | null; epithelialPct?: number | null;
    escharPct?: number | null; exposedBonePct?: number | null; exposedTendonPct?: number | null; exposedHardwarePct?: number | null;
    /** Ticked foreign body: its note, or true when ticked without one. */
    foreignBody?: string | boolean;
    exudateAmount?: string; exudateType?: string; odour?: boolean; painLevel?: number | null; periwound?: string;
    infectionSigns?: string[]; dressing?: string; scaleReliable?: boolean; notes?: string;
  };
  /** Healing trend from the measurements, when there are several. */
  trend?: { status?: string; percentAreaReduction?: number; velocityCm2PerWeek?: number; assessments?: number };
  /** Photo captions / view, for a gallery photo. */
  photo?: { kind?: string; bodySite?: string; view?: string; caption?: string; takenAt?: string };
  /** A scar in the Scar Monitor: its recorded details, this assessment and the treatments so far. */
  scar?: Record<string, unknown>;
  /** An NPWT session: settings, cycle, dimensions and the recorded condition. */
  npwt?: Record<string, unknown>;
  /** A skin graft or donor site: the operation, this assessment's figures, the series and the tracing colours. */
  graft?: Record<string, unknown>;
  /** Dates of the photos sent, newest first. */
  photoDates?: string[];
}

const clean = (v: unknown): unknown => {
  if (v === null || v === undefined || v === '') return undefined;
  if (Array.isArray(v)) { const a = v.map(clean).filter(x => x !== undefined); return a.length ? a : undefined; }
  if (typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) { const c = clean(x); if (c !== undefined) o[k] = c; }
    return Object.keys(o).length ? o : undefined;
  }
  if (typeof v === 'number' && !Number.isFinite(v)) return undefined;
  return v;
};

/** The context as sent (empty fields dropped). */
export function buildReviewContext(i: WoundReviewContextInput): Record<string, unknown> {
  return (clean(i) as Record<string, unknown>) ?? {};
}

const SUBJECT: Record<ReviewFocus, string> = { wound: 'wound', scar: 'scar', burn: 'burn', npwt: 'wound', graft: 'skin graft', donor: 'skin graft donor site' };

export function buildReviewUserText(context: Record<string, unknown>, photoCount: number): string {
  return [
    `${photoCount} photograph${photoCount === 1 ? '' : 's'} of the same ${SUBJECT[focusOf(context)]}, newest first.`,
    'Clinical context (JSON):',
    JSON.stringify(context, null, 1),
    'Draft the review as the JSON described.',
  ].join('\n');
}

// ── Validating the reply ─────────────────────────────────────────────────────

const str = (v: unknown, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const list = (v: unknown, max = 12, each = 600) =>
  (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? [v] : []).map(x => str(x, each)).filter(Boolean).slice(0, max);
const LIKELIHOOD: WoundDifferential['likelihood'][] = ['most likely', 'possible', 'must exclude'];

export type ParseResult = { ok: true; value: WoundReviewDraft } | { ok: false; error: string };

/** Parse and bound the reply. Anything malformed is reported, never thrown. */
export function parseReviewReply(raw: string): ParseResult {
  let j: unknown = null;
  const text = (raw || '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try { j = JSON.parse(text); } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) { try { j = JSON.parse(m[0]); } catch { j = null; } }
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { ok: false, error: 'the reply was not a review' };
  const o = j as Record<string, unknown>;
  const p = (o.plan && typeof o.plan === 'object' ? o.plan : {}) as Record<string, unknown>;
  const differentials = (Array.isArray(o.differentials) ? o.differentials : []).slice(0, 10).map(d => {
    const x = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
    const l = str(x.likelihood, 20).toLowerCase() as WoundDifferential['likelihood'];
    return { diagnosis: str(x.diagnosis, 200), likelihood: LIKELIHOOD.includes(l) ? l : 'possible', reasoning: str(x.reasoning, 1200) };
  }).filter(d => d.diagnosis);
  const plan: WoundPlanDraft = {
    localCare: list(p.localCare), infection: list(p.infection), nutrition: list(p.nutrition), comorbidities: list(p.comorbidities),
    pain: list(p.pain), psychosocial: list(p.psychosocial), surgicalOptions: list(p.surgicalOptions), referral: list(p.referral), followUp: list(p.followUp),
  };
  const value: WoundReviewDraft = {
    characteristics: str(o.characteristics, 6000),
    differentials,
    investigations: list(o.investigations),
    plan,
    redFlags: list(o.redFlags),
    limitations: str(o.limitations, 1500),
    confidence: typeof o.confidence === 'number' && Number.isFinite(o.confidence) ? Math.max(0, Math.min(1, o.confidence)) : null,
  };
  const planLines = Object.values(plan).reduce((n, a) => n + a.length, 0);
  if (!value.characteristics || !differentials.length || !planLines) {
    return { ok: false, error: 'the reply left out the characteristics, the differentials or the plan' };
  }
  return { ok: true, value };
}

// ── Draft → editable text ────────────────────────────────────────────────────

const LOCAL_CARE_HEADING: Record<ReviewFocus, string> = {
  wound: 'Local wound care', scar: 'Scar care and non-surgical treatment', burn: 'Local burn care', npwt: 'NPWT and local care',
  graft: 'Graft care', donor: 'Donor site care',
};

/** The plan headings for a focus (only the local-care heading differs). */
export function planHeadings(focus: ReviewFocus): ReadonlyArray<[keyof WoundPlanDraft, string]> {
  return PLAN_HEADINGS.map(([k, h]) => [k, k === 'localCare' ? LOCAL_CARE_HEADING[focus] : h] as [keyof WoundPlanDraft, string]);
}

export const PLAN_HEADINGS: ReadonlyArray<[keyof WoundPlanDraft, string]> = [
  ['localCare', 'Local wound care'], ['infection', 'Infection'], ['nutrition', 'Nutrition'],
  ['comorbidities', 'Comorbidities and the whole patient'], ['pain', 'Pain'], ['psychosocial', 'Psychosocial and education'],
  ['surgicalOptions', 'Surgical options'], ['referral', 'Referral'], ['followUp', 'Follow-up'],
];

const bullets = (a: string[]) => a.map(x => `• ${x}`).join('\n');

export function draftToText(d: WoundReviewDraft, focus: ReviewFocus = 'wound'): WoundReviewText {
  const characteristics = [d.characteristics, d.limitations ? `Limitations: ${d.limitations}` : ''].filter(Boolean).join('\n\n');
  const order = { 'most likely': 0, 'possible': 1, 'must exclude': 2 } as const;
  const differentials = [...d.differentials]
    .sort((a, b) => order[a.likelihood] - order[b.likelihood])
    .map((x, i) => `${i + 1}. ${x.diagnosis} (${x.likelihood})${x.reasoning ? ` — ${x.reasoning}` : ''}`)
    .join('\n');
  const plan = planHeadings(focus).filter(([k]) => d.plan[k].length)
    .map(([k, h]) => `${h}:\n${bullets(d.plan[k])}`).join('\n\n');
  return {
    characteristics, differentials,
    investigations: bullets(d.investigations),
    plan,
    redFlags: bullets(d.redFlags),
    clinicianNote: '',
  };
}

// ── State changes (pure: the service saves what these return) ───────────────

export interface Actor { id: string; name?: string; role?: string }

const sameText = (a: WoundReviewText, b: WoundReviewText) =>
  (Object.keys(a) as (keyof WoundReviewText)[]).every(k => (a[k] ?? '') === (b[k] ?? ''));

const clearApproval = (r: WoundReview): WoundReview => ({
  ...r, approvedBy: undefined, approvedByName: undefined, approvedRole: undefined, approvedAt: undefined,
});

/** Save the clinician's edits. Changing an approved review sends it back to draft. */
export function editReview(r: WoundReview, text: WoundReviewText, by: Actor, now: string): WoundReview {
  if (r.status === 'discarded') throw new Error('This review was discarded.');
  if (sameText(r.review, text)) return r;
  const base = r.status === 'approved' ? { ...clearApproval(r), status: 'draft' as const } : r;
  return { ...base, review: { ...text }, editedBy: by.id, editedByName: by.name, editedAt: now, updatedAt: now };
}

/** Approve the current text, under the signed-in doctor's own name and role. */
export function approveReview(r: WoundReview, by: Actor, now: string): WoundReview {
  if (!canApproveWoundReview(by.role)) throw new Error('Only a doctor can approve an assisted review.');
  if (r.status === 'discarded') throw new Error('This review was discarded.');
  if (r.status === 'approved') return r;
  if (!r.review.characteristics.trim() || !r.review.plan.trim()) throw new Error('Write the characteristics and the plan before approving.');
  return { ...r, status: 'approved', approvedBy: by.id, approvedByName: by.name, approvedRole: by.role, approvedAt: now, updatedAt: now };
}

/** Put a draft aside (it stays in the record, never shown as advice). */
export function discardReview(r: WoundReview, by: Actor, now: string): WoundReview {
  if (r.status === 'approved') throw new Error('An approved review cannot be discarded; edit it instead.');
  if (r.status === 'discarded') return r;
  return { ...r, status: 'discarded', editedBy: by.id, editedByName: by.name, editedAt: now, updatedAt: now };
}

/** The newest review of a record that is not discarded (approved first, then drafts). */
export function currentReviewOf(reviews: WoundReview[], sourceId: string): WoundReview | null {
  const mine = reviews.filter(r => r.sourceId === sourceId && r.status !== 'discarded');
  const approved = mine.filter(r => r.status === 'approved').sort((a, b) => (b.approvedAt ?? '').localeCompare(a.approvedAt ?? ''));
  if (approved.length) return approved[0];
  return mine.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
}

/** The failure text without the provider's name (the screens say "Assisted review"). */
export function assistedReviewFailure(reason: string): string {
  return (reason || 'The assisted review failed.')
    .replace(/ANTHROPIC_API_KEY/g, 'the server key')
    .replace(/\b(Claude|Anthropic)\b/gi, 'the assisted review')
    .replace(/\bAI\b/g, 'Assisted review');
}

/** An APPROVED review as a PDF prints it (sections with text, and who approved it); a draft gives nothing. */
export function approvedReviewPrint(r?: WoundReview | null): { sections: Array<{ label: string; body: string }>; approvedByName: string; approvedRole?: string; approvedAt: string } | undefined {
  if (!r || r.status !== 'approved' || !r.approvedAt) return undefined;
  const sections = reviewSections(focusOf(r)).map(x => ({ label: x.label, body: (r.review[x.key] ?? '').trim() })).filter(x => x.body);
  if (!sections.length) return undefined;
  return { sections, approvedByName: r.approvedByName || 'the approving doctor', approvedRole: r.approvedRole, approvedAt: r.approvedAt };
}

/** Plain text of an approved review, for the record and the PDF. */
export function reviewToPlainText(r: WoundReview): string {
  return reviewSections(focusOf(r)).filter(s => (r.review[s.key] ?? '').trim())
    .map(s => `${s.label}\n${r.review[s.key].trim()}`).join('\n\n');
}
