/**
 * The medical report letter: to a named addressee, for a stated purpose,
 * built from the case analysis by an App template (structured, professional
 * prose) or by Claude. Either way the body is plain text the clinician edits
 * before it is exported.
 *
 * The body is written with PLACEHOLDERS ([PATIENT], [HOSPITAL_NO], [AGE_SEX])
 * and substituted on this device. The Claude request therefore never carries
 * the patient's name or number: they are put back only after the reply.
 */
import { aiFailureReason, proxyChat, type ProxyChatArgs } from '../../../../services/aiProxy';
import { REC_GROUPS, type CaseAnalysis } from './types';
import { fmtVal, fmtWhen } from './vitalsTrend';
import { scrubCaseText } from './claudeCase';
import type { Patient } from '../../../../types';

export type ReportType = 'referral' | 'medical_report' | 'fitness' | 'insurance' | 'employer_school' | 'medicolegal';

export const REPORT_TYPES: { id: ReportType; label: string; hint: string }[] = [
  { id: 'referral', label: 'Referral', hint: 'To a colleague or another hospital, asking them to see the patient' },
  { id: 'medical_report', label: 'Medical report — general', hint: 'A summary of the condition and care to date' },
  { id: 'fitness', label: 'Fitness to work / travel', hint: 'Whether the patient may work, travel or fly, and any restrictions' },
  { id: 'insurance', label: 'Insurance / HMO', hint: 'For authorisation of treatment or a claim' },
  { id: 'employer_school', label: 'Employer / school', hint: 'Confirming care, time off and adjustments (minimum clinical detail)' },
  { id: 'medicolegal', label: 'Legal / police (medico-legal)', hint: 'Factual report of injuries and treatment, at a formal request' },
];

export type LetterSection = 'history' | 'examination' | 'investigations' | 'vitals' | 'diagnosis' | 'treatment' | 'prognosis' | 'recommendations';

export const LETTER_SECTIONS: { id: LetterSection; label: string }[] = [
  { id: 'history', label: 'History' },
  { id: 'examination', label: 'Examination / findings' },
  { id: 'vitals', label: 'Vital signs' },
  { id: 'investigations', label: 'Investigations' },
  { id: 'diagnosis', label: 'Diagnosis' },
  { id: 'treatment', label: 'Treatment' },
  { id: 'prognosis', label: 'Prognosis' },
  { id: 'recommendations', label: 'Recommendations' },
];

/** Sections included by default for each report type (an employer needs far less than a colleague). */
export const DEFAULT_SECTIONS: Record<ReportType, LetterSection[]> = {
  referral: ['history', 'examination', 'vitals', 'investigations', 'diagnosis', 'treatment', 'recommendations'],
  medical_report: ['history', 'examination', 'investigations', 'diagnosis', 'treatment', 'prognosis', 'recommendations'],
  fitness: ['diagnosis', 'treatment', 'prognosis', 'recommendations'],
  insurance: ['history', 'investigations', 'diagnosis', 'treatment', 'recommendations'],
  employer_school: ['diagnosis', 'prognosis'],
  medicolegal: ['history', 'examination', 'investigations', 'diagnosis', 'treatment', 'prognosis'],
};

export interface Addressee {
  id: string;
  name: string;
  /** Role or title, e.g. "Consultant Nephrologist", "Claims Manager". */
  title: string;
  organisation: string;
  addressLines: string[];
  cityState: string;
  email: string;
  phone: string;
  lastUsedAt?: string;
  useCount?: number;
}

export const emptyAddressee = (): Addressee => ({ id: '', name: '', title: '', organisation: '', addressLines: [], cityState: '', email: '', phone: '' });

const HONORIFIC = /^(dr|prof|professor|mr|mrs|ms|miss|mx|sir|dame|rev|chief|barr|engr|hon)\.?\s+/i;
const DOCTOR_ROLE = /\b(doctor|dr|consultant|surgeon|physician|registrar|medical officer|specialist|paediatrician|pediatrician|nephrologist|cardiologist|radiologist|dermatologist|psychiatrist|oncologist|obstetrician|gynaecologist|haematologist|anaesthetist|neurologist|urologist|gp)\b/i;

/** "Dear Dr Okafor," for a named addressee; "Dear Sir/Madam," otherwise. */
export function salutationFor(a: Pick<Addressee, 'name' | 'title'>): string {
  const name = (a.name || '').trim().replace(/,$/, '');
  if (!name) return 'Dear Sir/Madam,';
  const parts = name.split(/\s+/);
  const surname = parts[parts.length - 1];
  const hon = HONORIFIC.exec(name);
  if (hon) {
    const h = hon[1].toLowerCase();
    const title = h === 'professor' ? 'Professor' : h === 'prof' ? 'Professor' : h.charAt(0).toUpperCase() + h.slice(1);
    return parts.length > 1 ? `Dear ${title} ${surname},` : `Dear ${name},`;
  }
  if (DOCTOR_ROLE.test(a.title || '')) return `Dear Dr ${surname},`;
  return `Dear ${name},`;
}

/** British convention: "Dear Sir/Madam" closes "Yours faithfully"; a named salutation closes "Yours sincerely". */
export function closingFor(salutation: string): string {
  return /dear\s+(sir|madam|sir\/madam|sir or madam|colleague|team)\b/i.test(salutation) || /to whom it may concern/i.test(salutation)
    ? 'Yours faithfully,' : 'Yours sincerely,';
}

export interface PatientRef { name: string; hospitalNumber: string; ageText: string; sex: string }

/** "Re: Ada Obi, 58 years, female — Hospital No. AH/2026/014" */
export function reLine(p: PatientRef): string {
  return `Re: ${p.name}${p.ageText ? `, ${p.ageText}` : ''}${p.sex && p.sex !== 'sex not recorded' ? `, ${p.sex}` : ''}${p.hospitalNumber ? ` — Hospital No. ${p.hospitalNumber}` : ''}`;
}

export const PLACEHOLDERS = { patient: '[PATIENT]', hospitalNo: '[HOSPITAL_NO]', ageSex: '[AGE_SEX]' } as const;

/** Put the patient's details back into a body written with placeholders. */
export function substitutePlaceholders(body: string, p: PatientRef): string {
  const ageSex = [p.ageText, p.sex && p.sex !== 'sex not recorded' ? p.sex : ''].filter(Boolean).join(', ');
  return body
    .replace(/\[PATIENT\]/g, p.name || 'the patient')
    .replace(/\[HOSPITAL[_-]NO\]/g, p.hospitalNumber || 'not recorded')
    .replace(/\[AGE_SEX\]/g, ageSex || 'age and sex not recorded');
}

export interface LetterForm {
  type: ReportType;
  addressee: Addressee;
  salutation: string;
  subject: string;
  /** What the report is for, or the questions to answer. */
  purpose: string;
  sections: LetterSection[];
}

const listSentence = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const lc = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const OPINION = (what: string) => `[Clinician to state ${what}]`;

/** The App template: structured, professional prose from the case analysis, with placeholders. */
export function buildLetterBody(a: CaseAnalysis, form: Pick<LetterForm, 'type' | 'purpose' | 'sections' | 'addressee'>): string {
  const P = PLACEHOLDERS;
  const has = (s: LetterSection) => form.sections.includes(s);
  const out: string[] = [];
  const purpose = form.purpose.trim().replace(/\.$/, '');
  const diag = a.snapshot.diagnoses.length ? listSentence(a.snapshot.diagnoses.slice(0, 3).map(lc)) : (a.symptomsAndSigns.complaints[0] ? lc(a.symptomsAndSigns.complaints[0]) : 'the condition described below');
  const who = `${P.patient} (${P.ageSex}; hospital number ${P.hospitalNo})`;

  switch (form.type) {
    case 'referral':
      out.push(`Thank you for seeing ${who}, who is under my care with ${diag}. ${purpose ? `I would be grateful for your opinion and management regarding ${lc(purpose)}.` : 'I would be grateful for your opinion and further management.'}`);
      break;
    case 'medical_report':
      out.push(`I write to provide a medical report on ${who}, who is under my care with ${diag}.${purpose ? ` This report is provided for the following purpose: ${lc(purpose)}.` : ''}`);
      break;
    case 'fitness':
      out.push(`I write regarding the fitness of ${who}${purpose ? ` for ${lc(purpose)}` : ' to work or travel'}. The patient is under my care with ${diag}.`);
      break;
    case 'insurance':
      out.push(`I write in support of ${who}, who is under my care with ${diag}.${purpose ? ` This report concerns ${lc(purpose)}.` : ''}`);
      break;
    case 'employer_school':
      out.push(`This is to confirm that ${P.patient} is under my care at this practice.${purpose ? ` You asked about ${lc(purpose)}.` : ''} With the patient's consent, I give only the information needed for this purpose.`);
      break;
    case 'medicolegal':
      out.push(`This report on ${who} is prepared${purpose ? ` at the request of ${form.addressee.organisation || form.addressee.name || 'the requesting authority'} regarding ${lc(purpose)}` : ' at a formal request'}. It is a factual account based on my contemporaneous clinical records and contains no opinion on liability.`);
      break;
  }

  if (has('history')) {
    const parts: string[] = [];
    if (a.symptomsAndSigns.complaints.length) parts.push(`The patient presented with ${listSentence(a.symptomsAndSigns.complaints.map(lc))}.`);
    if (a.snapshot.admitted) parts.push(`The patient is currently admitted (${a.snapshot.setting.replace(/^Admitted — /, '')}).`);
    const comorb = a.symptomsAndSigns.present.map(x => x.split(' — ')[0]).filter(x => !a.snapshot.diagnoses.some(d => d.toLowerCase().includes(x.toLowerCase())));
    if (comorb.length) parts.push(`Relevant comorbidities: ${listSentence(comorb.map(lc))}.`);
    if (a.snapshot.allergies && a.snapshot.allergies !== 'Not documented') parts.push(`Allergies: ${a.snapshot.allergies}.`);
    if (parts.length) out.push(`History\n${parts.join(' ')}`);
  }
  if (has('examination')) {
    const parts: string[] = [];
    if (a.snapshot.wounds.length) parts.push(`Wound${a.snapshot.wounds.length > 1 ? 's' : ''}: ${a.snapshot.wounds.join('; ')}.`);
    if (a.symptomsAndSigns.redFlags.length) parts.push(`Documented warning features: ${a.symptomsAndSigns.redFlags.join('; ')}.`);
    if (parts.length) out.push(`Findings\n${parts.join(' ')}`);
  }
  if (has('vitals') && a.vitals.rows.length) {
    const main = a.vitals.rows.filter(r => r.key !== 'weight' || r.count > 0).slice(0, 8)
      .map(r => `${/^[A-Z][a-z]/.test(r.label) ? lc(r.label) : r.label} ${fmtVal(r.key, r.latest)}${r.direction === 'rising' || r.direction === 'falling' ? ` (${r.direction})` : ''}`);
    const news = a.vitals.scores.find(x => /^NEWS2/.test(x.text));
    out.push(`Vital signs\nMost recent observations (${a.vitals.latestAt ? fmtWhen(a.vitals.latestAt) : 'date not recorded'}): ${listSentence(main)}.${news ? ` ${news.text.split(' — ')[0]}.` : ''}`);
  }
  if (has('investigations') && a.labs.rows.length) {
    const abn = a.labs.rows.filter(r => r.flag !== 'normal').slice(0, 10).map(r => `${r.label} ${r.latest}${r.unit ? ` ${r.unit}` : ''} (${r.flag.replace('_', ' ')}; reference ${r.range})`);
    const normal = a.labs.rows.filter(r => r.flag === 'normal').slice(0, 10).map(r => r.label);
    const parts: string[] = [];
    if (abn.length) parts.push(`Abnormal results: ${abn.join('; ')}.`);
    if (normal.length) parts.push(`Within the reference range: ${listSentence(normal)}.`);
    out.push(`Investigations\n${parts.join(' ')}`);
  }
  if (has('diagnosis')) {
    // Documented diagnoses first; what the analysis raised is listed separately as current concerns.
    const raised = (p: CaseAnalysis['problems'][number]) => /identified by the scribe|not yet on the problem list/i.test(p.status);
    const documented = a.problems.filter(p => !raised(p)).map(p => `${p.title}${p.trajectory !== 'unknown' ? ` (${p.trajectory})` : ''}`);
    const dx = documented.length ? documented : a.snapshot.diagnoses;
    out.push(`Diagnosis\n${dx.length ? dx.map((d, i) => `${i + 1}. ${d}`).join('\n') : OPINION('the diagnosis')}`);
    const concerns = a.problems.filter(raised).map(p => p.title);
    if (concerns.length && form.type !== 'employer_school') out.push(`Current clinical concerns\n${concerns.map(c => `- ${c}`).join('\n')}`);
  }
  if (has('treatment')) {
    const parts: string[] = [];
    if (a.snapshot.medications.length) parts.push(`Current medicines: ${a.snapshot.medications.join('; ')}.`);
    const ops = a.sources.find(s => s.label === 'Surgery');
    if (ops) parts.push(`Operations: ${ops.detail}.`);
    out.push(`Treatment\n${parts.length ? parts.join(' ') : OPINION('the treatment given')}`);
  }
  if (has('prognosis')) {
    const worsening = a.problems.some(p => p.trajectory === 'worsening');
    const acute = ['critical', 'life-threatening'].includes(a.overallSeverity);
    out.push(`Prognosis\n${acute ? 'The patient is currently acutely unwell; the outlook depends on the response to the measures under way.' : worsening ? 'Some problems are not yet improving; the outlook depends on the response to the current plan.' : 'On the current record the condition is being treated and monitored.'} ${OPINION('the expected course and any lasting effects')}`);
  }
  if (form.type === 'fitness') out.push(`Opinion on fitness\n${OPINION('whether the patient is fit, with any restrictions and for how long')}`);
  if (form.type === 'employer_school') out.push(`${OPINION('the period of absence or adjustments recommended')}`);
  if (has('recommendations')) {
    const recs = REC_GROUPS.filter(g => g.key !== 'monitoring' || form.type === 'referral').flatMap(g => a.recommendations[g.key].slice(0, 4));
    if (recs.length) out.push(`${form.type === 'referral' ? 'Current plan and suggestions' : 'Recommendations'}\n${recs.slice(0, 10).map(r => `- ${r}`).join('\n')}`);
  }
  out.push(form.type === 'referral'
    ? 'Thank you for your help. Please do not hesitate to contact me if you need any further information.'
    : 'Please do not hesitate to contact me if you need any further information.');
  return out.join('\n\n');
}

// ── Claude letter ────────────────────────────────────────────────────────

export const LETTER_SYSTEM_PROMPT = `You are a consultant plastic and reconstructive surgeon in a private practice in Enugu, Nigeria, writing a formal medical letter or report in British English.

You receive de-identified JSON: the report type, the addressee's role and organisation, the purpose or specific questions to answer, the sections to include, and the case analysis (facts, vital signs, results, problems, recommendations). The patient is referred to ONLY by these placeholders, which the app fills in later: [PATIENT] (name), [HOSPITAL_NO] (hospital number), [AGE_SEX] (age and sex). Use them exactly as written.

Write ONLY the body of the letter: no letterhead, no date, no address block, no salutation ("Dear ..."), no "Re:" line, no sign-off ("Yours ...") and no signature — the app adds those.
Rules:
- Formal, factual, concise; clear paragraphs with short plain headings for the requested sections only (e.g. "History", "Investigations"); no markdown symbols other than "- " for lists.
- Answer the stated purpose or questions directly. Where an opinion is required that the data cannot support (fitness, prognosis, causation, time off), write a bracketed prompt for the clinician, e.g. "[Clinician to state ...]" — never invent it.
- Use ONLY facts and values present in the JSON; quote values with units. Never invent a finding, result, diagnosis, date or treatment.
- Match the audience: a colleague gets clinical detail and a clear question; an employer, school or insurer gets the minimum necessary clinical detail; a legal or police report is strictly factual with no opinion on liability.
- End with one courteous closing sentence offering further information.`;

export function buildLetterPayload(a: CaseAnalysis, form: LetterForm) {
  return {
    report_type: REPORT_TYPES.find(t => t.id === form.type)?.label ?? form.type,
    addressee: { role: form.addressee.title || null, organisation: form.addressee.organisation || null },
    purpose_or_questions: form.purpose || null,
    sections_to_include: form.sections.map(s => LETTER_SECTIONS.find(x => x.id === s)?.label ?? s),
    case: {
      age_sex: '[AGE_SEX]',
      headline: a.headline,
      setting: a.snapshot.admitted ? 'admitted' : 'outpatient',
      complaints: a.symptomsAndSigns.complaints,
      comorbidities: a.symptomsAndSigns.present.map(x => x.split(' — ')[0]),
      red_flags: a.symptomsAndSigns.redFlags,
      allergies: a.snapshot.allergies,
      problems: a.problems.map(p => ({ title: p.title, status: p.status, trajectory: p.trajectory })),
      wounds: a.snapshot.wounds,
      medicines: a.snapshot.medications,
      operations: a.sources.find(s => s.label === 'Surgery')?.detail ?? null,
      vital_signs: a.vitals.rows.map(r => ({ parameter: r.label, latest: fmtVal(r.key, r.latest), normal: r.range, trend: r.direction })),
      scores: a.vitals.scores.map(x => x.text),
      results: a.labs.rows.slice(0, 30).map(r => ({ test: r.label, value: `${r.latest}${r.unit ? ` ${r.unit}` : ''}`, reference: r.range, flag: r.flag, trend: r.trend })),
      critical_alerts: a.criticalAlerts.map(x => x.title),
      correlations: a.correlations.map(c => ({ title: c.title, narrative: c.narrative })),
      recommendations: a.recommendations,
    },
  };
}

/** The prompt actually sent: placeholders only, then scrubbed of the patient's identifiers. */
export function buildLetterPrompt(a: CaseAnalysis, form: LetterForm, patient?: Partial<Patient> | null): string {
  return scrubCaseText(`LETTER REQUEST (de-identified):\n${JSON.stringify(buildLetterPayload(a, form), null, 1).slice(0, 40000)}`, patient);
}

/** Tidy Claude's body: drop a salutation, Re: line or sign-off it added despite the instruction. */
export function cleanLetterBody(text: string): string {
  let lines = String(text || '').replace(/^```[a-z]*\s*|\s*```$/g, '').replace(/\r\n/g, '\n').split('\n');
  while (lines.length && /^\s*(dear\b|re:|to whom it may concern)/i.test(lines[0])) lines = lines.slice(1);
  const close = lines.findIndex(l => /^\s*(yours (sincerely|faithfully)|kind regards|best regards|sincerely)\b/i.test(l));
  if (close >= 0) lines = lines.slice(0, close);
  return lines.join('\n').replace(/\*\*/g, '').replace(/^#+\s*/gm, '').trim();
}

export type LetterResult = { status: 'ok'; body: string } | { status: 'error'; message: string };

/** Ask Claude for the body (with placeholders); the caller substitutes them locally. */
export async function requestClaudeLetter(
  a: CaseAnalysis, form: LetterForm, patient?: Partial<Patient> | null, chat: (x: ProxyChatArgs) => Promise<string> = proxyChat,
): Promise<LetterResult> {
  let raw: string;
  try {
    raw = await chat({ system: LETTER_SYSTEM_PROMPT, prompt: buildLetterPrompt(a, form, patient), maxTokens: 3000 });
  } catch (e) {
    return { status: 'error', message: `${aiFailureReason(e)} The App template is still available.` };
  }
  const body = cleanLetterBody(raw);
  if (body.length < 40) return { status: 'error', message: 'Claude returned an empty letter. The App template is still available.' };
  return { status: 'ok', body };
}

/** File-name-safe text. */
export const fileSafe = (s: string) => (s || '').trim().replace(/[^\w-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'Recipient';
