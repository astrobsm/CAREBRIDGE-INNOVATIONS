/**
 * Settings -> Owner sign-off (/settings/sign-off, super administrator only):
 * every item awaiting the owner's confirmation, by section, with progress,
 * search and filters. Answers autosave as drafts; "Submit section" / "Submit
 * all" record who submitted and when. A submitted price or fee is applied to
 * bills and estimates at once; the other answers are recorded for the
 * developer to apply. Download the answers (CSV) or a PDF summary of changes.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { ArrowLeft, Check, ClipboardCheck, Download, FileText, Pencil, RotateCcw, Search, Send, X } from 'lucide-react';
import { db } from '../../../database/db';
import { useAuth } from '../../../contexts/AuthContext';
import { SIGNOFF_ITEMS } from '../data/items';
import {
  answerText, appliesLive, isChange, matchesFilter, matchesSearch, naira, progress, SECTION_LABELS, SignoffAnswerError,
  type SignoffFilter,
} from '../answers';
import { discardSignoffDraft, saveSignoffDraft, submitSignoff } from '../service';
import { downloadAnswersCsv, downloadChangesPdf } from '../pdf';
import type { OwnerSignoffAnswer, SignoffAnswerInput, SignoffItem, SignoffSection } from '../types';

const SECTIONS: SignoffSection[] = ['A', 'B', 'C', 'D', 'E', 'F'];
const PAGE = 40;

const SECTION_HELP: Record<SignoffSection, string> = {
  A: 'Printed on every lab request form. Agree if your lab uses this tube; otherwise write the correct one.',
  B: 'These items stay off bills and estimates until their price is confirmed. Accept the provisional price or type yours.',
  C: "Surgeon's fee only; implants, mesh, staplers and other consumables are billed separately. Many provisional fees were copied from an operation of a similar price level, not a similar operation, so check each one. Mark a procedure the practice does not offer as Not offered: it is taken off the billing and estimate pickers.",
  D: 'Choices written into the diagnosis and management templates that need a consultant\'s decision for this practice.',
  E: 'When a medicine is prescribed the app fills in the dose and frequency for the age or weight (the prescriber can still edit it). These are the points where the sources differ or are silent.',
  F: 'Shown to the nurse or doctor before each dose. For a child under 16 the app shows "child dose by weight — check the BNFc" instead of these adult doses.',
};

export default function OwnerSignoffPage() {
  const { user } = useAuth();
  const rows = useLiveQuery(() => db.ownerSignoffAnswers.toArray(), []);
  const answers = useMemo(() => new Map((rows ?? []).map(a => [a.itemId, a])), [rows]);
  const [section, setSection] = useState<SignoffSection>('B');
  const [filter, setFilter] = useState<SignoffFilter>('all');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  useEffect(() => setShown(PAGE), [section, filter, query]);

  const bySection = useMemo(() => {
    const m = new Map<SignoffSection, SignoffItem[]>();
    for (const s of SECTIONS) m.set(s, SIGNOFF_ITEMS.filter(i => i.section === s));
    return m;
  }, []);
  const sectionItems = bySection.get(section)!;
  const visible = useMemo(
    () => sectionItems.filter(i => matchesFilter(i, answers.get(i.id), filter) && matchesSearch(i, query)),
    [sectionItems, answers, filter, query],
  );
  const all = progress(SIGNOFF_ITEMS, answers);
  const sec = progress(sectionItems, answers);

  if (!user) return null;
  const by = `${user.firstName || ''} ${user.lastName || ''}`.trim();

  const submit = async (items: SignoffItem[], what: string) => {
    setBusy(true);
    try {
      const n = await submitSignoff(items.map(i => i.id), user);
      toast.success(n ? `${what}: ${n} answer${n === 1 ? '' : 's'} submitted` : 'Nothing to submit: no drafts');
    } catch (e) {
      toast.error(e instanceof SignoffAnswerError ? e.message : 'Could not submit');
    } finally {
      setBusy(false);
    }
  };

  let lastGroup = '';
  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to="/settings?tab=signoff" className="text-sm text-violet-700 inline-flex items-center gap-1"><ArrowLeft size={14} /> Settings</Link>
          <h1 className="page-title flex items-center gap-2"><ClipboardCheck className="w-7 h-7 text-violet-600" /> Owner sign-off</h1>
          <p className="text-sm text-gray-600">
            {all.answered} of {all.total} answered · {all.submitted} submitted · {all.drafts} draft{all.drafts === 1 ? '' : 's'} · {all.changed} change{all.changed === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-secondary btn-sm inline-flex items-center gap-1" onClick={() => downloadAnswersCsv(SIGNOFF_ITEMS, answers)} disabled={!all.answered}>
            <Download size={16} /> Download answers (CSV)
          </button>
          <button className="btn btn-secondary btn-sm inline-flex items-center gap-1" onClick={() => downloadChangesPdf(SIGNOFF_ITEMS, answers, by)} disabled={!all.answered}>
            <FileText size={16} /> PDF summary of changes
          </button>
          <button className="btn btn-primary btn-sm inline-flex items-center gap-1" disabled={busy || !all.drafts} onClick={() => submit(SIGNOFF_ITEMS, 'All sections')}>
            <Send size={16} /> Submit all ({all.drafts})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2" role="tablist">
        {SECTIONS.map(s => {
          const p = progress(bySection.get(s)!, answers);
          const pct = p.total ? Math.round((p.answered / p.total) * 100) : 0;
          return (
            <button key={s} role="tab" aria-selected={s === section} onClick={() => setSection(s)} data-section={s}
              className={`text-left rounded-lg border p-2 ${s === section ? 'border-violet-400 bg-violet-50' : 'border-gray-200 bg-white hover:bg-gray-50'}`}>
              <div className="text-xs font-semibold text-gray-900">{s}. {SECTION_LABELS[s]}</div>
              <div className="text-xs text-gray-600 mt-0.5">{p.answered} of {p.total} answered{p.drafts ? ` · ${p.drafts} draft` : ''}</div>
              <div className="h-1.5 bg-gray-200 rounded mt-1"><div className="h-1.5 bg-violet-500 rounded" style={{ width: `${pct}%` }} /></div>
            </button>
          );
        })}
      </div>

      <div className="card card-compact p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-gray-900">{section}. {SECTION_LABELS[section]}
            <span className="ml-2 text-sm font-normal text-gray-600">{sec.answered} of {sec.total} answered</span></h2>
          <button className="btn btn-primary btn-sm inline-flex items-center gap-1" disabled={busy || !sec.drafts} onClick={() => submit(sectionItems, `Section ${section}`)}>
            <Send size={16} /> Submit section ({sec.drafts})
          </button>
        </div>
        <p className="text-sm text-gray-600">{SECTION_HELP[section]}</p>
        <p className={`text-xs font-medium rounded px-2 py-1 inline-block ${appliesLive(section) ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
          {appliesLive(section)
            ? 'Applied in the app when submitted: bills, estimates and the pickers use your price.'
            : 'Recorded for the developer to apply (the app changes after a code update).'}
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <label className="relative flex-1">
            <Search size={16} className="absolute left-2.5 top-2.5 text-gray-400" />
            <input className="input pl-8 w-full" placeholder="Search this section" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search" />
          </label>
          <div className="flex gap-1" role="group" aria-label="Filter">
            {(['all', 'unanswered', 'changed', 'drafts'] as SignoffFilter[]).map(f => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-2 rounded-lg text-sm border ${filter === f ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-gray-700 border-gray-200'}`}>
                {f === 'all' ? 'All' : f === 'unanswered' ? 'Unanswered' : f === 'changed' ? 'Changed' : 'Drafts'}
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-gray-500">{visible.length} item{visible.length === 1 ? '' : 's'} shown</p>
      </div>

      <div className="space-y-2">
        {visible.slice(0, shown).map(item => {
          const head = item.group !== lastGroup ? item.group : '';
          lastGroup = item.group;
          return (
            <div key={item.id}>
              {head && <h3 className="text-sm font-semibold text-gray-700 mt-4 mb-1">{head}</h3>}
              <ItemCard item={item} answer={answers.get(item.id)} />
            </div>
          );
        })}
        {visible.length > shown && (
          <button className="btn btn-secondary w-full" onClick={() => setShown(n => n + PAGE)}>Show more ({visible.length - shown} left)</button>
        )}
        {!visible.length && <p className="text-sm text-gray-500 p-4 text-center">Nothing matches.</p>}
      </div>
    </div>
  );
}

function StatusBadge({ item, answer }: { item: SignoffItem; answer?: OwnerSignoffAnswer }) {
  if (!answer) return <span className="badge bg-gray-100 text-gray-700">Unanswered</span>;
  return (
    <span className="flex gap-1">
      {isChange(item, answer) && <span className="badge bg-amber-100 text-amber-800">Change</span>}
      {answer.status === 'submitted'
        ? <span className="badge bg-emerald-100 text-emerald-800">Submitted</span>
        : <span className="badge bg-sky-100 text-sky-800">Draft</span>}
    </span>
  );
}

function ItemCard({ item, answer }: { item: SignoffItem; answer?: OwnerSignoffAnswer }) {
  const { user } = useAuth();
  const [text, setText] = useState(answer?.kind === 'change' ? answer.text ?? '' : '');
  const [changing, setChanging] = useState(answer?.kind === 'change');
  const [amount, setAmount] = useState(answer?.kind === 'price' && answer.value != null ? String(answer.value) : '');
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>();

  // Follow the stored answer when it changes elsewhere (another device, submit, undo).
  useEffect(() => {
    setText(answer?.kind === 'change' ? answer.text ?? '' : '');
    setChanging(answer?.kind === 'change');
    setAmount(answer?.kind === 'price' && answer.value != null ? String(answer.value) : '');
  }, [answer?.kind, answer?.text, answer?.value, answer?.updatedAt]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const save = async (input: SignoffAnswerInput) => {
    if (!user) return;
    clearTimeout(timer.current);
    try {
      await saveSignoffDraft(item, input, user);
      setError('');
    } catch (e) {
      setError(e instanceof SignoffAnswerError ? e.message : 'Could not save');
    }
  };
  const later = (input: SignoffAnswerInput) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(input), 900);
  };
  const amountValue = () => Number(amount.replace(/[^0-9]/g, ''));
  const last = answer?.history[answer.history.length - 1];

  return (
    <div className={`rounded-lg border bg-white p-3 ${item.flagged ? 'border-amber-300' : 'border-gray-200'}`} data-item={item.id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-medium text-gray-900 break-words">{item.title}</div>
          <div className="text-sm text-gray-800 whitespace-pre-line break-words"><span className="text-gray-500">Now: </span>{item.current}</div>
          {item.detail && <div className="text-xs text-gray-500 mt-0.5 break-words">{item.detail}</div>}
        </div>
        <StatusBadge item={item} answer={answer} />
      </div>

      {item.answerType === 'ok_change' && (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { setChanging(false); void save({ kind: 'agree' }); }}
              className={`btn btn-sm inline-flex items-center gap-1 ${answer?.kind === 'agree' ? 'btn-success' : 'btn-outline'}`}>
              <Check size={14} /> Agree
            </button>
            <button type="button" onClick={() => setChanging(true)}
              className={`btn btn-sm inline-flex items-center gap-1 ${answer?.kind === 'change' || changing ? 'bg-amber-500 text-white' : 'btn-outline'}`}>
              <Pencil size={14} /> Change
            </button>
          </div>
          {changing && (
            <textarea className="input w-full min-h-[70px]" placeholder="What should it be?" value={text} aria-label={`Change for ${item.title}`}
              onChange={e => { setText(e.target.value); if (e.target.value.trim()) later({ kind: 'change', text: e.target.value }); }}
              onBlur={() => { if (text.trim() && !(answer?.kind === 'change' && answer.text === text.trim())) void save({ kind: 'change', text }); }} />
          )}
        </div>
      )}

      {(item.answerType === 'price' || item.answerType === 'fee') && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {item.provisional != null && (
            <button type="button" onClick={() => { setAmount(String(item.provisional)); void save({ kind: 'price', value: item.provisional }); }}
              className={`btn btn-sm inline-flex items-center gap-1 ${answer?.kind === 'price' && answer.value === item.provisional ? 'btn-success' : 'btn-outline'}`}>
              <Check size={14} /> Accept {naira(item.provisional)}
            </button>
          )}
          <label className="inline-flex items-center gap-1">
            <span className="text-sm text-gray-600">{item.answerType === 'fee' ? 'Your fee ₦' : 'Your price ₦'}</span>
            <input className="input w-36" inputMode="numeric" placeholder={item.provisional != null ? String(item.provisional) : ''}
              value={amount} aria-label={`${item.answerType === 'fee' ? 'Fee' : 'Price'} for ${item.title}`}
              onChange={e => { setAmount(e.target.value); const v = Number(e.target.value.replace(/[^0-9]/g, '')); if (v > 0) later({ kind: 'price', value: v }); }}
              onBlur={() => { const v = amountValue(); if (v > 0 && !(answer?.kind === 'price' && answer.value === v)) void save({ kind: 'price', value: v }); }}
              onKeyDown={e => { if (e.key === 'Enter') { const v = amountValue(); if (v > 0) void save({ kind: 'price', value: v }); } }} />
            {item.unit && <span className="text-xs text-gray-500">per {item.unit}</span>}
          </label>
          {item.answerType === 'fee' && (
            <button type="button" onClick={() => { setAmount(''); void save({ kind: 'not_offered' }); }}
              className={`btn btn-sm inline-flex items-center gap-1 ${answer?.kind === 'not_offered' ? 'bg-rose-600 text-white' : 'btn-outline'}`}>
              <X size={14} /> Not offered
            </button>
          )}
        </div>
      )}

      {error && <p className="text-sm text-rose-600 mt-1">{error}</p>}
      {answer && (
        <div className="mt-2 text-xs text-gray-600 space-y-0.5">
          <div>
            Answer: <span className="font-medium text-gray-900">{answerText(answer)}</span>
            {answer.status === 'submitted' && answer.submittedAt && <> · submitted {fmt(answer.submittedAt)}{answer.submittedByName ? ` by ${answer.submittedByName}` : ''}</>}
            {answer.status === 'draft' && <> · draft saved {fmt(answer.answeredAt)}</>}
          </div>
          {answer.status === 'draft' && last && (
            <div className="flex flex-wrap items-center gap-2">
              <span>Still applies until you submit: {answerText(last)} (submitted {fmt(last.submittedAt)})</span>
              <button type="button" className="text-violet-700 inline-flex items-center gap-0.5 underline"
                onClick={() => user && void discardSignoffDraft(item.id, user)}><RotateCcw size={12} /> Undo change</button>
            </div>
          )}
          {answer.history.length > 0 && (
            <details>
              <summary className="cursor-pointer">Earlier answers ({answer.history.length})</summary>
              <ul className="ml-4 list-disc">
                {[...answer.history].reverse().map((h, i) => (
                  <li key={i}>{answerText(h)}, submitted {fmt(h.submittedAt)}{h.submittedByName ? ` by ${h.submittedByName}` : ''}; replaced {fmt(h.replacedAt)}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

const fmt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
