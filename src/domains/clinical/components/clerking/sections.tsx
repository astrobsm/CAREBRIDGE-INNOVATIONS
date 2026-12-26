/**
 * Building blocks shared by the initial and follow-up encounter forms:
 * presenting complaints with their dynamic question sets, vital signs with
 * plausibility checks, and the examination sections.
 */
import React, { useState } from 'react';
import type { ComplaintEntry } from '../../clerking/types';
import { COMPLAINT_BY_ID } from '../../clerking/complaints';
import { EXAM_SECTIONS, VITALS, VITALS_CONTEXT } from '../../clerking/examination';
import { COPY_SITE_KEY, examCopyTitle, examInstances, MAX_EXAM_COPIES, nextExamCopyKey, REPEATABLE_EXAMS } from '../../clerking/examCopies';
import { isVisible, questionsForComplaint, sharedSections } from '../../clerking/engine';
import { setComboDismissed, setSharedAnswer, syncShared } from '../../clerking/smart';
import { ComplaintPicker, DurationInput, QuestionField, QuestionGrid, Section } from './fields';
import { analyteForQuestion } from '../../clerking/questionUnits';
import { ClerkingUnitInput } from './ClerkingUnitInput';
import type { PatientContext } from '../../clerking/engine';
import type { DeriveContext } from '../../data/encounterModel';
import { applyDerived } from '../../services/templateEngine';
import { AiFieldsDrafter } from '../../clerkingPlan/components/AiFieldsDrafter';
import { fieldsFromTemplate, savedTemplateFor } from '../../clerkingPlan/savedTemplates';
import { useSavedTemplates } from '../../clerkingPlan/savedTemplateStore';
import { PriorTreatmentEditor } from '../stagedCare/PriorTreatmentEditor';
import { isStatusKey, readStatus, STATUS_PREFIX } from '../../../investigations/fieldStatus';

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const ComplaintsEditor: React.FC<{
  complaints: ComplaintEntry[];
  onChange: (next: ComplaintEntry[]) => void;
  pickerPlaceholder?: string;
  /** Offer "Draft clerking fields with Claude" on free-text complaints. */
  aiDraft?: { ctx: PatientContext; identifiers: string[]; userName: string; userId?: string };
  /** The patient, for attaching an operation note to the treatment history. */
  patient?: { id: string; hospitalId?: string };
  /** Vital signs so far: a temperature of 38 °C or more counts as fever for the combination sections. */
  vitals?: Record<string, unknown>;
}> = ({ complaints, onChange, pickerPlaceholder, aiDraft, patient, vitals }) => {
  const [openUid, setOpenUid] = useState<string | null>(complaints[0]?.uid ?? null);
  // Templates drafted earlier for complaints with no built-in template, shared by the practice.
  const savedTemplates = useSavedTemplates();
  const addEntry = (entry: ComplaintEntry) => {
    // The new complaint inherits the patient-level answers already given.
    onChange(syncShared([...complaints, entry]));
    setOpenUid(entry.uid);
  };
  const setEntry = (u: string, patch: Partial<ComplaintEntry>) => onChange(complaints.map(c => (c.uid === u ? { ...c, ...patch } : c)));
  const move = (i: number, d: number) => {
    const next = [...complaints];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
  };
  // Asked once for all the complaints: patient-level questions and combination sections (clerking/smart.ts).
  const shared = sharedSections(complaints, vitals);
  const dismissedCombos = shared.filter(s => s.dismissed);

  return (
    <div className="space-y-3">
      <ComplaintPicker
        placeholder={pickerPlaceholder}
        exclude={complaints.map(c => c.complaintId).filter(id => id !== 'other')}
        saved={savedTemplates}
        excludeLabels={complaints.filter(c => c.complaintId === 'other').map(c => c.label)}
        onPickSaved={t => addEntry({ uid: uid(), complaintId: 'other', label: t.label, duration: { value: null, unit: 'days' }, answers: {}, aiFields: fieldsFromTemplate(t) })}
        onPick={(complaintId, label) => {
          // Typed as written: a condition with a saved template gets its fields at once.
          const t = complaintId === 'other' ? savedTemplateFor(label, savedTemplates) : undefined;
          addEntry({ uid: uid(), complaintId, label, duration: { value: null, unit: 'days' }, answers: {}, ...(t ? { aiFields: fieldsFromTemplate(t) } : {}) });
        }}
      />
      {complaints.length === 0 && <p className="text-xs text-gray-500">Add each presenting complaint in the patient's order of importance. Questions specific to each complaint appear once it is added.</p>}
      {complaints.map((c, i) => {
        const open = openUid === c.uid;
        const modules = questionsForComplaint(c);
        const visible = modules.flatMap(m => m.questions).filter(q => isVisible(q, c.answers));
        const total = visible.length;
        // "Not available" / "Requested" counts as answered (investigations/fieldStatus).
        const answered = visible.filter(q => { const v = c.answers[q.id]; return (v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)) || readStatus(c.answers, q.id) !== null; }).length;
        return (
          <div key={c.uid} className="border border-gray-200 rounded-xl bg-white">
            <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
              <span className="w-6 h-6 rounded-full bg-green-600 text-white text-xs flex items-center justify-center shrink-0">{i + 1}</span>
              <button type="button" className="flex-1 min-w-[10rem] text-left" onClick={() => setOpenUid(open ? null : c.uid)}>
                <span className="font-medium text-gray-900">{c.label}</span>
                <span className="block text-[11px] text-gray-500">{COMPLAINT_BY_ID[c.complaintId]?.system || 'Free-text complaint'} · {answered}/{total} answered</span>
              </button>
              <DurationInput value={c.duration} onChange={d => setEntry(c.uid, { duration: d })} />
              <span className="flex gap-1">
                {i > 0 && <button type="button" title="Move up" onClick={() => move(i, -1)} className="px-2 py-1 text-xs border rounded">↑</button>}
                {i < complaints.length - 1 && <button type="button" title="Move down" onClick={() => move(i, 1)} className="px-2 py-1 text-xs border rounded">↓</button>}
                <button type="button" title="Remove complaint" onClick={() => { if (answered === 0 || window.confirm(`Remove “${c.label}” and its answers?`)) onChange(syncShared(complaints).filter(x => x.uid !== c.uid)); }}
                  className="px-2 py-1 text-xs border rounded text-red-600">✕</button>
              </span>
            </div>
            {open && (
              <div className="border-t border-gray-100 p-3 space-y-4">
                {aiDraft && c.complaintId === 'other' && (
                  <AiFieldsDrafter entry={c} ctx={aiDraft.ctx} identifiers={aiDraft.identifiers} userName={aiDraft.userName} userId={aiDraft.userId} saved={savedTemplateFor(c.label, savedTemplates)} onChange={aiFields => setEntry(c.uid, { aiFields })} />
                )}
                {modules.map(m => (
                  <div key={m.id ?? m.title} className={m.aiDrafted ? 'rounded-lg border border-purple-300 bg-purple-50 p-2' : undefined}>
                    <h5 className={`text-xs font-semibold uppercase tracking-wide mb-2 ${m.aiDrafted ? 'text-purple-800' : 'text-green-700'}`}>{m.title}</h5>
                    <QuestionGrid questions={m.questions} answers={c.answers}
                      onChange={(id, v) => setEntry(c.uid, { answers: { ...c.answers, [id]: v } })} />
                  </div>
                ))}
                {/* Treatment so far: here / elsewhere, each intervention, implants, outcome, staged pathway. */}
                <PriorTreatmentEditor value={c.priorTreatment} onChange={priorTreatment => setEntry(c.uid, { priorTreatment })}
                  complaintId={c.complaintId} complaintLabel={c.label} patient={patient} />
                <label className="block">
                  <span className="block text-xs font-medium text-gray-600 mb-1">Additional details in the patient's words</span>
                  <textarea rows={2} className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm" value={(c.answers.free_text as string) || ''}
                    onChange={e => setEntry(c.uid, { answers: { ...c.answers, free_text: e.target.value || undefined } as any })} />
                </label>
              </div>
            )}
          </div>
        );
      })}
      {shared.filter(s => !s.dismissed).map(s => (s.id === 'patient' ? (
        <div key={s.id} className="rounded-xl border border-sky-200 bg-sky-50/50 p-3">
          <h5 className="text-xs font-semibold uppercase tracking-wide text-sky-800">{complaints.length > 1 ? 'About the patient — asked once for all the complaints' : 'About the patient'}</h5>
          <p className="text-[11px] text-sky-700 mb-2">These describe the patient, not one complaint: answered once, kept with every complaint.</p>
          <QuestionGrid questions={s.questions} answers={s.answers} onChange={(id, v) => onChange(setSharedAnswer(complaints, id, v))} />
        </div>
      ) : (
        <div key={s.id} className="rounded-xl border border-amber-300 bg-amber-50/60 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <span>
              <h5 className="text-xs font-semibold uppercase tracking-wide text-amber-900">{s.title}</h5>
              <span className="block text-[11px] text-amber-800">{s.applies ? `Because ${s.because} ${s.because?.includes('+') ? 'were' : 'was'} selected.` : 'Kept because it was answered earlier.'} {s.why}</span>
            </span>
            {s.applies && (
              <button type="button" onClick={() => onChange(setComboDismissed(complaints, s.id.slice(6), true))}
                className="px-2 py-1 text-xs border border-amber-400 rounded text-amber-900 bg-white" title="Hide this section: not relevant for this patient">Not relevant — hide</button>
            )}
          </div>
          <div className="mt-2">
            <QuestionGrid questions={s.questions} answers={s.answers} onChange={(id, v) => onChange(setSharedAnswer(complaints, id, v))} />
          </div>
        </div>
      )))}
      {dismissedCombos.length > 0 && (
        <p className="text-[11px] text-gray-500">
          Hidden as not relevant:{' '}
          {dismissedCombos.map(s => (
            <button key={s.id} type="button" onClick={() => onChange(setComboDismissed(complaints, s.id.slice(6), false))} className="underline mr-2" title={`Because ${s.because}`}>{s.title} (show)</button>
          ))}
        </p>
      )}
    </div>
  );
};

export const VitalsEditor: React.FC<{ vitals: Record<string, any>; onChange: (next: Record<string, any>) => void }> = ({ vitals, onChange }) => {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const bmi = vitals.weight && vitals.height ? Number(vitals.weight) / ((Number(vitals.height) / 100) ** 2) : null;
  const check = (id: string) => {
    const v = VITALS.find(x => x.id === id)!;
    const n = Number(vitals[id]);
    if (vitals[id] === undefined || vitals[id] === '') { setErrors(e => ({ ...e, [id]: '' })); return; }
    if (!Number.isFinite(n) || n < v.min || n > v.max) {
      setErrors(e => ({ ...e, [id]: `Not possible (${v.min}–${v.max} ${v.unit}) — re-enter` }));
      onChange({ ...vitals, [id]: undefined });
      return;
    }
    if ((n < v.plausibleMin || n > v.plausibleMax) && !window.confirm(`${v.label} ${n} ${v.unit} is very unusual. Keep this value?`)) {
      onChange({ ...vitals, [id]: undefined });
      return;
    }
    setErrors(e => ({ ...e, [id]: '' }));
  };
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {VITALS.map(v => {
          const cls = `w-full rounded-lg border px-2.5 py-2 text-sm ${errors[v.id] ? 'border-red-400 bg-red-50' : vitals[v.id] !== undefined ? 'border-green-300' : 'border-gray-300'}`;
          // Temperature, weight, height and the random glucose: typed in any unit, stored in the unit shown (°C, kg, cm, mmol/L) as before.
          const analyte = analyteForQuestion(v.label, v.unit);
          return (
            <label key={v.id} className="block">
              <span className="block text-xs font-medium text-gray-600 mb-1">{v.label} {!analyte && <span className="text-gray-400">({v.unit})</span>}</span>
              {analyte ? (
                <span className="flex items-center gap-1">
                  <ClerkingUnitInput analyte={analyte} storedUnit={v.unit} value={vitals[v.id]} onBlur={() => check(v.id)} className={cls}
                    onChange={n => onChange({ ...vitals, [v.id]: n })} />
                </span>
              ) : (
                <input type="number" inputMode="decimal" step="any" value={vitals[v.id] ?? ''} onBlur={() => check(v.id)}
                  onChange={e => onChange({ ...vitals, [v.id]: e.target.value === '' ? undefined : Number(e.target.value) })}
                  className={cls} />
              )}
              {errors[v.id] && <span className="block text-[11px] text-red-600 mt-0.5">{errors[v.id]}</span>}
            </label>
          );
        })}
      </div>
      {bmi && <p className="text-xs text-gray-600">BMI: <strong>{bmi.toFixed(1)}</strong> kg/m²</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {VITALS_CONTEXT.map(q => <QuestionField key={q.id} q={q} value={vitals[q.id]} onChange={val => onChange({ ...vitals, [q.id]: val })} />)}
      </div>
    </div>
  );
};

export const ExamEditor: React.FC<{
  sectionIds: string[];
  exam: Record<string, Record<string, any>>;
  onChange: (next: Record<string, Record<string, any>>) => void;
  focusedIds?: string[];
  /** The patient's age, sex and height, for answers derived from others (eGFR from creatinine). */
  deriveCtx?: DeriveContext;
}> = ({ sectionIds, exam, onChange, focusedIds = [], deriveCtx }) => (
  <div className="space-y-3">
    {sectionIds.flatMap(sid => {
      const s = EXAM_SECTIONS[sid];
      if (!s) return [];
      const focused = focusedIds.includes(sid);
      // A wound section is examined once per wound (examCopies.ts): the section, then each copy.
      const keys = examInstances(exam, sid);
      const rep = REPEATABLE_EXAMS[sid];
      const removeCopy = (key: string) => {
        const next = { ...exam };
        delete next[key];
        onChange(next);
      };
      const out = keys.map((key, i) => {
        const answers = exam[key] || {};
        // Each question once: its value, or its "Not available" / "Requested" mark (never both counted).
        const has = (v: unknown) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
        const answered = Object.entries(answers).filter(([k, v]) => !isStatusKey(k) && has(v)).length
          + Object.keys(answers).filter(k => isStatusKey(k) && !has(answers[k.slice(STATUS_PREFIX.length)])).length;
        return (
          <div key={key} data-testid={rep ? `exam-copy-${sid}` : undefined}>
            <Section title={examCopyTitle(key, i + 1, answers)} subtitle={focused ? 'Focused examination for the presenting complaint' : undefined}
              defaultOpen={sid === 'general' || focused || i > 0}
              badge={<span className={`text-[11px] px-2 py-0.5 rounded-full ${answered ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{answered ? `${answered}/${s.questions.length}` : 'Not examined'}</span>}>
              {rep?.askSite && (
                <label className="block">
                  <span className="block text-xs font-medium text-gray-600 mb-1">Which {rep.noun} (site and side)</span>
                  <input className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm" placeholder="e.g. left heel" data-testid="exam-copy-site"
                    value={String(answers[COPY_SITE_KEY] ?? '')}
                    onChange={e => onChange({ ...exam, [key]: { ...answers, [COPY_SITE_KEY]: e.target.value || undefined } })} />
                </label>
              )}
              <QuestionGrid questions={s.questions} answers={answers}
                onChange={(id, v) => onChange({ ...exam, [key]: applyDerived(s.questions, answers, { ...answers, [id]: v }, deriveCtx) })} />
              <label className="block">
                <span className="block text-xs font-medium text-gray-600 mb-1">Other findings</span>
                <textarea rows={2} className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm" value={answers.other_findings || ''}
                  onChange={e => onChange({ ...exam, [key]: { ...answers, other_findings: e.target.value || undefined } })} />
              </label>
              {i > 0 && (
                <button type="button" className="text-xs text-red-700 underline" data-testid="exam-copy-remove"
                  onClick={() => { if (!answered || window.confirm(`Remove ${rep?.noun ?? 'this copy'} ${i + 1} and its findings?`)) removeCopy(key); }}>
                  Remove {rep?.noun ?? 'this copy'} {i + 1}
                </button>
              )}
            </Section>
          </div>
        );
      });
      if (rep && keys.length < MAX_EXAM_COPIES) {
        out.push(
          <button key={`${sid}-add`} type="button" data-testid={`exam-copy-add-${sid}`}
            className="w-full rounded-xl border border-dashed border-green-400 bg-green-50 px-4 py-2 text-sm font-medium text-green-800 hover:bg-green-100"
            onClick={() => onChange({ ...exam, [nextExamCopyKey(exam, sid)]: {} })}>
            + Add another {rep.noun} (examined one by one)
          </button>,
        );
      }
      return out;
    })}
  </div>
);
