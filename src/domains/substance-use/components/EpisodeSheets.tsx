/**
 * The pop-ups of the Monitoring tab: start an episode, record an observation
 * (item-by-item scale, vitals, RASS, hydration, glucose, bedside signs),
 * record a dose GIVEN, close the episode. All use the shared Sheet.
 */
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Sheet } from '../../../components/motion';
import type { CareSettingRecommendation, DetoxMonitoringRecord, SubstanceUseAssessment, User } from '../../../types';
import {
  EPISODE_OUTCOMES, EPISODE_PROTOCOLS, EPISODE_SCALES, EPISODE_SETTINGS, OUTCOME_LABEL, PROTOCOL_LABEL, SETTING_LABEL,
  defaultScaleFor, type DetoxEpisode, type EpisodeOutcome, type EpisodeProtocol, type EpisodeScale, type EpisodeSetting,
} from '../episodeTypes';
import { cowsPulseScore, itemsFor, scoreItems, interpretScale, SCALE_MAX, type ScaleType } from '../services/withdrawalScales';
import { CLINICAL_SIGNS, detectRedFlags, validateObservation, type ObservationDraft } from '../services/monitoringRules';
import { ADVERSE_EFFECTS, NO_AUTONOMOUS_PRESCRIBING, cumulativeDose24h, protocolPrompt, validateDose } from '../services/dosing';
import { closeEpisode, recordDose, recordObservation, startEpisode, validateClose } from '../services/episodeService';
import { primaryCategory } from '../services/analytics';
import { Field, RedFlagList, fromLocalInput, inputCls, numOrUndef, toLocalInput } from './monitoringUi';
import UnitNumberField from '../../../components/common/UnitNumberField';
import type { AnalyteId } from '../../../utils/units';

const SETTING_FROM_CARE: Record<CareSettingRecommendation, EpisodeSetting> = {
  outpatient_detox: 'outpatient_home', supervised_outpatient: 'supervised_outpatient', inpatient_admission: 'inpatient_ward', icu_hdu_alert: 'hdu_icu',
};

function Footer({ onCancel, onSave, saving, label }: { onCancel: () => void; onSave: () => void; saving: boolean; label: string }) {
  return (
    <div className="sticky bottom-0 bg-white border-t px-4 py-3 flex justify-end gap-2">
      <button type="button" onClick={onCancel} className="px-4 py-2 rounded-lg text-gray-700 hover:bg-gray-100">Cancel</button>
      <button type="button" onClick={onSave} disabled={saving} className="px-4 py-2 rounded-lg bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-50">
        {saving ? 'Saving…' : label}
      </button>
    </div>
  );
}

function Errors({ errors }: { errors: string[] }) {
  if (!errors.length) return null;
  return <ul className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 list-disc pl-6">{errors.map(e => <li key={e}>{e}</li>)}</ul>;
}

// ── Start ───────────────────────────────────────────────────────────────────

export function StartEpisodeSheet({ assessments, patientName, user, initialAssessmentId, onClose, onStarted }: {
  assessments: SubstanceUseAssessment[];
  patientName: (id: string) => string;
  user: User;
  initialAssessmentId?: string;
  onClose: () => void;
  onStarted: (e: DetoxEpisode) => void;
}) {
  const [assessmentId, setAssessmentId] = useState(initialAssessmentId ?? assessments[0]?.id ?? '');
  const a = assessments.find(x => x.id === assessmentId);
  const [scale, setScale] = useState<EpisodeScale>(defaultScaleFor(a ? primaryCategory(a) : undefined));
  const [protocol, setProtocol] = useState<EpisodeProtocol>('symptom_triggered');
  const [setting, setSetting] = useState<EpisodeSetting>(a ? SETTING_FROM_CARE[a.clinicianOverride?.overriddenTo ?? a.careSettingDecision?.recommendation] ?? 'inpatient_ward' : 'inpatient_ward');
  const [notes, setNotes] = useState('');
  const [startedAt, setStartedAt] = useState(toLocalInput(new Date()));
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const pick = (id: string) => {
    setAssessmentId(id);
    const x = assessments.find(y => y.id === id);
    if (x) {
      setScale(defaultScaleFor(primaryCategory(x)));
      setSetting(SETTING_FROM_CARE[x.clinicianOverride?.overriddenTo ?? x.careSettingDecision?.recommendation] ?? 'inpatient_ward');
    }
  };

  const save = async () => {
    if (!assessmentId) { setErrors(['Choose the assessment this episode follows.']); return; }
    setSaving(true);
    try {
      const e = await startEpisode({ assessmentId, scale, protocol, protocolNotes: notes, setting, startedAt: fromLocalInput(startedAt) }, user);
      toast.success('Monitoring started');
      onStarted(e);
    } catch (err) {
      setErrors([(err as Error).message]);
    } finally { setSaving(false); }
  };

  return (
    <Sheet onClose={onClose} label="Start withdrawal monitoring" size="lg">
      {(close) => (
        <div>
          <div className="px-4 py-3 border-b"><h2 className="text-lg font-semibold">Start withdrawal monitoring</h2></div>
          <div className="p-4 space-y-4">
            {!assessments.length ? (
              <p className="text-sm text-gray-600">No assessment without an active episode. Complete a substance-use assessment first.</p>
            ) : (
              <>
                <Field label="Assessment">
                  <select className={inputCls} value={assessmentId} onChange={e => pick(e.target.value)} title="Assessment">
                    {assessments.map(x => (
                      <option key={x.id} value={x.id}>{patientName(x.patientId)} · {x.primarySubstance} · {new Date(x.assessmentDate).toLocaleDateString()}</option>
                    ))}
                  </select>
                </Field>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Withdrawal scale" hint="Alcohol: CIWA-Ar · Opioids: COWS · Benzodiazepines: CIWA-B">
                    <select className={inputCls} value={scale} onChange={e => setScale(e.target.value as EpisodeScale)} title="Scale">
                      {EPISODE_SCALES.map(s => <option key={s} value={s}>{s === 'none' ? 'None (vital signs only)' : s}</option>)}
                    </select>
                  </Field>
                  <Field label="Protocol">
                    <select className={inputCls} value={protocol} onChange={e => setProtocol(e.target.value as EpisodeProtocol)} title="Protocol">
                      {EPISODE_PROTOCOLS.map(p => <option key={p} value={p}>{PROTOCOL_LABEL[p]}</option>)}
                    </select>
                  </Field>
                  <Field label="Care setting">
                    <select className={inputCls} value={setting} onChange={e => setSetting(e.target.value as EpisodeSetting)} title="Setting">
                      {EPISODE_SETTINGS.map(p => <option key={p} value={p}>{SETTING_LABEL[p]}</option>)}
                    </select>
                  </Field>
                  <Field label="Start time">
                    <input type="datetime-local" className={inputCls} value={startedAt} onChange={e => setStartedAt(e.target.value)} title="Start time" />
                  </Field>
                </div>
                <Field label="Protocol notes" hint="e.g. the local protocol name / version. Doses are ordered by a prescriber, not here.">
                  <textarea className={inputCls} rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
                </Field>
              </>
            )}
            <Errors errors={errors} />
          </div>
          {assessments.length > 0 && <Footer onCancel={close} onSave={save} saving={saving} label="Start monitoring" />}
        </div>
      )}
    </Sheet>
  );
}

// ── Observation ─────────────────────────────────────────────────────────────

const RASS = [
  [4, '+4 Combative'], [3, '+3 Very agitated'], [2, '+2 Agitated'], [1, '+1 Restless'], [0, '0 Alert and calm'],
  [-1, '-1 Drowsy'], [-2, '-2 Light sedation'], [-3, '-3 Moderate sedation'], [-4, '-4 Deep sedation'], [-5, '-5 Unrousable'],
] as const;

const NOT_DONE = ['Asleep — not woken (CIWA guidance)', 'Too sedated to assess', 'Declined', 'Other'];

export function ObservationSheet({ episode, user, onClose }: { episode: DetoxEpisode; user: User; onClose: () => void }) {
  const items = episode.scale !== 'none' ? itemsFor(episode.scale as ScaleType) : null;
  const [answers, setAnswers] = useState<Record<string, number | undefined>>({});
  const [ciwaB, setCiwaB] = useState('');
  const [notDone, setNotDone] = useState('');
  const [time, setTime] = useState(toLocalInput(new Date()));
  const [v, setV] = useState({ pulse: '', bp: '', temp: '', rr: '', spo2: '', glucose: '', pain: '' });
  const [rass, setRass] = useState<string>('');
  const [hydration, setHydration] = useState<'' | NonNullable<DetoxMonitoringRecord['hydration']>>('');
  const [signs, setSigns] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const scored = useMemo(() => {
    if (episode.scale === 'none') return null;
    if (episode.scale === 'CIWA-B') {
      const n = numOrUndef(ciwaB);
      return n === undefined ? interpretScale('CIWA-B', null, false) : { ...interpretScale('CIWA-B', n), total: n };
    }
    return scoreItems(episode.scale as ScaleType, answers);
  }, [episode.scale, answers, ciwaB]);

  const draft: ObservationDraft = {
    recordedAt: fromLocalInput(time),
    scaleType: episode.scale,
    scaleTotal: notDone ? null : scored?.total ?? null,
    scaleItems: items ? Object.fromEntries(Object.entries(answers).filter(([, x]) => typeof x === 'number')) as Record<string, number> : undefined,
    scaleNotDoneReason: notDone || undefined,
    pulse: numOrUndef(v.pulse), bloodPressure: v.bp.trim() || undefined, temperature: numOrUndef(v.temp),
    respiratoryRate: numOrUndef(v.rr), oxygenSaturation: numOrUndef(v.spo2), glucose: numOrUndef(v.glucose),
    rass: rass === '' ? undefined : Number(rass), hydration: hydration || undefined, clinicalSigns: signs,
  };
  const flags = detectRedFlags(draft, episode.substanceCategory);
  const prompt = protocolPrompt({ scale: episode.scale, total: draft.scaleTotal, rass: draft.rass, respiratoryRate: draft.respiratoryRate, oxygenSaturation: draft.oxygenSaturation });

  const setPulse = (s: string) => {
    setV(x => ({ ...x, pulse: s }));
    // COWS scores the resting pulse: fill the item from the heart rate unless already chosen.
    if (episode.scale === 'COWS' && answers.pulse === undefined) {
      const p = cowsPulseScore(numOrUndef(s));
      if (p != null) setAnswers(a => ({ ...a, pulse: p }));
    }
  };

  const save = async () => {
    const complete = episode.scale === 'CIWA-B' || !!scored?.complete;
    const errs = validateObservation(draft, episode, new Date(), complete);
    if (errs.length) { setErrors(errs); return; }
    setSaving(true);
    try {
      await recordObservation(episode, draft, user, { notes, painScore: numOrUndef(v.pain) }, complete);
      toast.success(flags.length ? 'Observation saved: red flags — escalate now' : 'Observation saved');
      onClose();
    } catch (err) { setErrors([(err as Error).message]); } finally { setSaving(false); }
  };

  const num = (k: keyof typeof v, label: string, placeholder?: string, onChange?: (s: string) => void) => (
    <Field label={label}>
      <input inputMode="decimal" className={inputCls} value={v[k]} placeholder={placeholder}
        onChange={e => (onChange ? onChange(e.target.value) : setV(x => ({ ...x, [k]: e.target.value })))} />
    </Field>
  );
  // A box with a unit selector: the text is still kept in `stored` (°C, mmol/L), exactly as typed in that unit.
  const numUnit = (k: keyof typeof v, label: string, analyte: AnalyteId, stored: string, placeholder?: string) => (
    <Field label={label}>
      <UnitNumberField textInput analyte={analyte} storedUnit={stored} className={inputCls} value={v[k]} placeholder={placeholder}
        onChange={t => setV(x => ({ ...x, [k]: t }))} />
    </Field>
  );

  return (
    <Sheet onClose={onClose} label="Record observation" size="3xl">
      {(close) => (
        <div>
          <div className="px-4 py-3 border-b sticky top-0 bg-white z-10 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Observation · {episode.scale === 'none' ? 'vital signs' : episode.scale}</h2>
            {scored && (
              <div className="text-sm">
                <span className="font-bold text-lg">{notDone ? '—' : scored.total ?? '—'}</span>
                <span className="text-gray-500">/{episode.scale !== 'none' ? SCALE_MAX[episode.scale as ScaleType] : ''}</span>
                <span className="ml-2 text-gray-700">{notDone ? 'Not scored' : scored.band}{!notDone && items && !scored.complete ? ' (incomplete)' : ''}</span>
              </div>
            )}
          </div>
          <div className="p-4 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Observation time"><input type="datetime-local" className={inputCls} value={time} onChange={e => setTime(e.target.value)} title="Observation time" /></Field>
              {episode.scale !== 'none' && (
                <Field label="Scale not done?" hint="Leave blank when scored">
                  <select className={inputCls} value={notDone} onChange={e => setNotDone(e.target.value)} title="Reason not scored">
                    <option value="">Scored</option>
                    {NOT_DONE.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </Field>
              )}
            </div>

            {!notDone && items && (
              <section className="space-y-3">
                <h3 className="font-semibold text-gray-900">{episode.scale} items</h3>
                {items.map(it => (
                  <fieldset key={it.id} className="rounded-lg border p-3">
                    <legend className="px-1 text-sm font-medium text-gray-800">{it.label}{answers[it.id] !== undefined && <span className="ml-2 text-purple-700">{answers[it.id]}</span>}</legend>
                    <div className="flex flex-wrap gap-1.5">
                      {it.options.map(o => (
                        <button key={o.score} type="button" title={o.text}
                          onClick={() => setAnswers(a => ({ ...a, [it.id]: o.score }))}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs text-left ${answers[it.id] === o.score ? 'border-purple-600 bg-purple-600 text-white' : 'border-gray-300 hover:bg-gray-50'}`}>
                          <span className="font-semibold">{o.score}</span>{o.text ? <span className="ml-1">{o.text}</span> : null}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </section>
            )}
            {!notDone && episode.scale === 'CIWA-B' && (
              <Field label="CIWA-B total (0–80)" hint="20 items scored 0–4 on the paper form; enter the total">
                <input inputMode="numeric" className={inputCls} value={ciwaB} onChange={e => setCiwaB(e.target.value)} />
              </Field>
            )}

            <section>
              <h3 className="font-semibold text-gray-900 mb-2">Vital signs</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {num('pulse', 'Heart rate /min', '', setPulse)}
                {num('bp', 'BP (sys/dia)', '130/85')}
                {numUnit('temp', 'Temp', 'temperature', '°C')}
                {num('rr', 'Resp. rate /min')}
                {num('spo2', 'SpO₂ %')}
                {numUnit('glucose', 'Glucose', 'glucose', 'mmol/L', 'if checked')}
                {num('pain', 'Pain 0–10')}
                <Field label="RASS">
                  <select className={inputCls} value={rass} onChange={e => setRass(e.target.value)} title="RASS">
                    <option value="">Not assessed</option>
                    {RASS.map(([n, l]) => <option key={n} value={n}>{l}</option>)}
                  </select>
                </Field>
                <Field label="Hydration">
                  <select className={inputCls} value={hydration} onChange={e => setHydration(e.target.value as typeof hydration)} title="Hydration">
                    <option value="">Not assessed</option>
                    <option value="adequate">Adequate</option>
                    <option value="mild_dehydration">Mild dehydration</option>
                    <option value="severe_dehydration">Severe dehydration</option>
                  </select>
                </Field>
              </div>
            </section>

            <section>
              <h3 className="font-semibold text-gray-900 mb-2">Bedside signs</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {CLINICAL_SIGNS.map(s => (
                  <label key={s.id} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-0.5" checked={signs.includes(s.id)}
                      onChange={e => setSigns(x => (e.target.checked ? [...x, s.id] : x.filter(y => y !== s.id)))} />
                    {s.label}
                  </label>
                ))}
              </div>
            </section>

            <RedFlagList flags={flags} />
            <div className={`rounded-lg border p-3 text-sm ${prompt.level === 'hold' ? 'border-red-300 bg-red-50 text-red-900' : prompt.level === 'consider_urgent' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>
              <div className="font-medium">Protocol threshold</div>
              <div>{prompt.text}</div>
              <div className="text-xs mt-1 opacity-80">{NO_AUTONOMOUS_PRESCRIBING}</div>
            </div>
            <Field label="Notes"><textarea className={inputCls} rows={2} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
            <Errors errors={errors} />
          </div>
          <Footer onCancel={close} onSave={save} saving={saving} label="Save observation" />
        </div>
      )}
    </Sheet>
  );
}

// ── Dose given ──────────────────────────────────────────────────────────────

const ROUTES = ['Oral', 'IV', 'IM', 'SC', 'Sublingual', 'Rectal', 'Other'];
const UNITS = ['mg', 'mcg', 'g', 'mL', 'units'];

export function DoseSheet({ episode, records, user, suggestedIndication, onClose }: {
  episode: DetoxEpisode; records: DetoxMonitoringRecord[]; user: User; suggestedIndication?: string; onClose: () => void;
}) {
  const [medication, setMedication] = useState('');
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('mg');
  const [route, setRoute] = useState('Oral');
  const [time, setTime] = useState(toLocalInput(new Date()));
  const [indication, setIndication] = useState(suggestedIndication ?? '');
  const [adverse, setAdverse] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const totals = cumulativeDose24h(records, new Date());
  const same = totals.find(t => t.medication.toLowerCase() === medication.trim().toLowerCase() && t.unit.toLowerCase() === unit.toLowerCase());

  const save = async () => {
    const draft = { medication, amount: numOrUndef(amount) ?? null, unit, route, givenAt: fromLocalInput(time) };
    const errs = validateDose(draft, episode.startedAt);
    if (errs.length) { setErrors(errs); return; }
    setSaving(true);
    try {
      await recordDose(episode, draft, user, { indication, adverseEffects: adverse, notes });
      toast.success('Dose recorded');
      onClose();
    } catch (err) { setErrors([(err as Error).message]); } finally { setSaving(false); }
  };

  return (
    <Sheet onClose={onClose} label="Record dose given" size="lg">
      {(close) => (
        <div>
          <div className="px-4 py-3 border-b"><h2 className="text-lg font-semibold">Record a dose GIVEN</h2></div>
          <div className="p-4 space-y-4">
            <p className="text-xs rounded-lg bg-amber-50 border border-amber-200 p-2 text-amber-900">{NO_AUTONOMOUS_PRESCRIBING} Record a dose only after it has been given, as ordered.</p>
            <Field label="Medication (as ordered)"><input className={inputCls} value={medication} onChange={e => setMedication(e.target.value)} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Amount"><input inputMode="decimal" className={inputCls} value={amount} onChange={e => setAmount(e.target.value)} /></Field>
              <Field label="Unit"><select className={inputCls} value={unit} onChange={e => setUnit(e.target.value)} title="Unit">{UNITS.map(u => <option key={u}>{u}</option>)}</select></Field>
              <Field label="Route"><select className={inputCls} value={route} onChange={e => setRoute(e.target.value)} title="Route">{ROUTES.map(u => <option key={u}>{u}</option>)}</select></Field>
            </div>
            <Field label="Time given"><input type="datetime-local" className={inputCls} value={time} onChange={e => setTime(e.target.value)} title="Time given" /></Field>
            <Field label="Indication" hint="e.g. symptom-triggered, CIWA-Ar 14"><input className={inputCls} value={indication} onChange={e => setIndication(e.target.value)} /></Field>
            <fieldset>
              <legend className="text-sm font-medium text-gray-700">Adverse effects observed</legend>
              <div className="grid grid-cols-2 gap-1.5 mt-1">
                {ADVERSE_EFFECTS.map(a => (
                  <label key={a.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={adverse.includes(a.id)} onChange={e => setAdverse(x => (e.target.checked ? [...x, a.id] : x.filter(y => y !== a.id)))} />
                    {a.label}
                  </label>
                ))}
              </div>
            </fieldset>
            {same && (
              <p className="text-sm text-gray-700">Already given in the last 24 h: <strong>{same.total ?? '?'} {same.unit}</strong> of {same.medication} in {same.doses} dose(s).</p>
            )}
            <Field label="Notes"><textarea className={inputCls} rows={2} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
            <p className="text-xs text-gray-500">Given by: {user.firstName} {user.lastName}</p>
            <Errors errors={errors} />
          </div>
          <Footer onCancel={close} onSave={save} saving={saving} label="Record dose" />
        </div>
      )}
    </Sheet>
  );
}

// ── Close ───────────────────────────────────────────────────────────────────

export function CloseEpisodeSheet({ episode, user, defaultSummary, onClose }: { episode: DetoxEpisode; user: User; defaultSummary: string; onClose: () => void }) {
  const [outcome, setOutcome] = useState<EpisodeOutcome>('completed');
  const [referredTo, setReferredTo] = useState('');
  const [summary, setSummary] = useState(defaultSummary);
  const [time, setTime] = useState(toLocalInput(new Date()));
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const input = { outcome, referredTo, summary, closedAt: fromLocalInput(time) };
    const errs = validateClose(episode, input);
    if (errs.length) { setErrors(errs); return; }
    setSaving(true);
    try { await closeEpisode(episode, input, user); toast.success('Episode closed'); onClose(); }
    catch (err) { setErrors([(err as Error).message]); } finally { setSaving(false); }
  };
  return (
    <Sheet onClose={onClose} label="Close monitoring episode" size="lg">
      {(close) => (
        <div>
          <div className="px-4 py-3 border-b"><h2 className="text-lg font-semibold">Close monitoring episode</h2></div>
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Outcome">
                <select className={inputCls} value={outcome} onChange={e => setOutcome(e.target.value as EpisodeOutcome)} title="Outcome">
                  {EPISODE_OUTCOMES.map(o => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}
                </select>
              </Field>
              <Field label="Closed at"><input type="datetime-local" className={inputCls} value={time} onChange={e => setTime(e.target.value)} title="Closed at" /></Field>
            </div>
            {(outcome === 'transferred' || outcome === 'referred') && (
              <Field label={outcome === 'transferred' ? 'Transferred to' : 'Referred to'}><input className={inputCls} value={referredTo} onChange={e => setReferredTo(e.target.value)} /></Field>
            )}
            <Field label="Summary"><textarea className={inputCls} rows={5} value={summary} onChange={e => setSummary(e.target.value)} /></Field>
            <Errors errors={errors} />
          </div>
          <Footer onCancel={close} onSave={save} saving={saving} label="Close episode" />
        </div>
      )}
    </Sheet>
  );
}
