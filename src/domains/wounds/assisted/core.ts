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
export type WoundReviewSource = 'wound_monitor' | 'patient_photo' | 'skin_graft';

export type WoundReviewStatus = 'draft' | 'approved' | 'discarded';

export const WOUND_REVIEW_SOURCE_LABEL: Record<WoundReviewSource, string> = {
  wound_monitor: 'Wound Progress Monitor',
  patient_photo: 'Patient photo',
  skin_graft: 'Skin graft monitor',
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

export const REVIEW_SECTIONS: ReadonlyArray<{ key: keyof WoundReviewText; label: string; rows: number }> = [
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

export const WOUND_REVIEW_SYSTEM_PROMPT = `You are a consultant plastic and reconstructive surgeon with wound-care expertise, advising a colleague in a private practice in Enugu, Nigeria. Most patients have dark skin (Fitzpatrick V–VI): erythema and early pressure damage are harder to see, so look for warmth, induration, colour change against the surrounding skin, swelling and pain reported in the context. Resources are limited: laboratory and imaging access is intermittent, results take days, and patients pay out of pocket, so prefer practical, affordable steps and say when something is a referral service.

You will see one or more photographs of the same wound, newest first, and a short clinical context (age, sex, conditions, the wound's recorded details and measurements). Review the wound and draft, for a clinician who will edit and approve it:
1. CHARACTERISTICS: site and size (use the recorded measurements; never invent numbers), wound bed tissue (granulation, slough, necrosis, epithelium, exposed structures), exudate, edges (TIME framework: Tissue, Infection/Inflammation, Moisture, Edge), periwound skin, signs of infection, and the change since the earlier photographs if they are sent.
2. DIFFERENTIAL DIAGNOSIS: the most likely cause and the alternatives, each with the features for and against. For a chronic or atypical wound, always consider and say whether to exclude malignant change (Marjolin's ulcer, squamous or basal cell carcinoma, melanoma), and consider in this setting: diabetic foot ulcer, venous, arterial and mixed ulcers, pressure injury, sickle cell leg ulcer, tropical (phagedenic) ulcer, Buruli ulcer (Mycobacterium ulcerans), tuberculous ulcer, pyoderma gangrenosum, vasculitis, osteomyelitis with a sinus, burns and their sequelae, and keloid or hypertrophic scar where relevant.
3. INVESTIGATIONS that would change management, cheapest and most useful first.
4. A HOLISTIC TREATMENT PLAN covering the wound and the whole patient: local care (cleansing, debridement, dressing choice and frequency, with affordable alternatives), infection (when to swab or biopsy, when antibiotics are and are not warranted; name a drug only as a suggestion to be checked against the patient's allergies and renal function), nutrition, comorbidities (glycaemic control, anaemia, vascular status, offloading, oedema control, smoking), pain, psychosocial needs and patient education, surgical options (debridement, skin graft, flap, amputation level) and their timing, referral, and follow-up (when to review and what would count as progress).
5. RED FLAGS: findings that should make the clinician escalate now.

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

/** The clinical context sent with the photos: no names, no hospital number, no images. */
export interface WoundReviewContextInput {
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
    exudateAmount?: string; exudateType?: string; odour?: boolean; painLevel?: number | null; periwound?: string;
    infectionSigns?: string[]; dressing?: string; scaleReliable?: boolean; notes?: string;
  };
  /** Healing trend from the measurements, when there are several. */
  trend?: { status?: string; percentAreaReduction?: number; velocityCm2PerWeek?: number; assessments?: number };
  /** Photo captions / view, for a gallery photo. */
  photo?: { kind?: string; bodySite?: string; view?: string; caption?: string; takenAt?: string };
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

export function buildReviewUserText(context: Record<string, unknown>, photoCount: number): string {
  return [
    `${photoCount} photograph${photoCount === 1 ? '' : 's'} of the same wound, newest first.`,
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

export const PLAN_HEADINGS: ReadonlyArray<[keyof WoundPlanDraft, string]> = [
  ['localCare', 'Local wound care'], ['infection', 'Infection'], ['nutrition', 'Nutrition'],
  ['comorbidities', 'Comorbidities and the whole patient'], ['pain', 'Pain'], ['psychosocial', 'Psychosocial and education'],
  ['surgicalOptions', 'Surgical options'], ['referral', 'Referral'], ['followUp', 'Follow-up'],
];

const bullets = (a: string[]) => a.map(x => `• ${x}`).join('\n');

export function draftToText(d: WoundReviewDraft): WoundReviewText {
  const characteristics = [d.characteristics, d.limitations ? `Limitations: ${d.limitations}` : ''].filter(Boolean).join('\n\n');
  const order = { 'most likely': 0, 'possible': 1, 'must exclude': 2 } as const;
  const differentials = [...d.differentials]
    .sort((a, b) => order[a.likelihood] - order[b.likelihood])
    .map((x, i) => `${i + 1}. ${x.diagnosis} (${x.likelihood})${x.reasoning ? ` — ${x.reasoning}` : ''}`)
    .join('\n');
  const plan = PLAN_HEADINGS.filter(([k]) => d.plan[k].length)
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

/** Plain text of an approved review, for the record and the PDF. */
export function reviewToPlainText(r: WoundReview): string {
  return REVIEW_SECTIONS.filter(s => (r.review[s.key] ?? '').trim())
    .map(s => `${s.label}\n${r.review[s.key].trim()}`).join('\n\n');
}
