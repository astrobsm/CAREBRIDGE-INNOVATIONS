/**
 * /translation-check/<token>: a fluent speaker checks one handout language
 * (owner, 30 Dec 2026). PIN, then their name, then the handouts line by line:
 * the English beside the translation; "Correct" or type how it should read.
 * Corrections change nothing until the practice approves them.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { catalogFor, LANGUAGE_LABEL } from '../catalog';
import { translationCheckTokenFromPath } from '../route';
import {
  CheckApiError, checkEnvConfig, createCheckApi, newClientReviewId, refusalText,
  type CheckApi, type CheckLinkMeta, type CheckState,
} from './api';
import { applySent, checkerLines, needsChecking, type CheckerLine } from './checkerLogic';

export const CHECK_PAGE_TITLE = 'Handout translation check';

const nameKey = (token: string) => `tcl-name:${token.slice(0, 16)}`;
const store = (): Pick<Storage, 'getItem' | 'setItem'> | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

const STATUS_TEXT: Record<CheckerLine['status'], string> = {
  unchecked: 'Not checked yet',
  ticked: 'Ticked correct',
  approved: 'Correction approved by the clinic',
  waiting: 'Your correction is waiting for the clinic',
  rejected: 'The clinic kept the original; check it again',
};

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50';
const btnPrimary = 'min-h-[44px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-50';

function LineCard({ line, onSend, busy }: { line: CheckerLine; busy: boolean; onSend: (verdict: 'correct' | 'correction', correction?: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(line.shown);
  return (
    <li className="rounded-lg border border-gray-200 bg-white p-3 space-y-2" data-key={line.key}>
      <div className="grid gap-2 sm:grid-cols-2">
        <div><div className="text-[11px] uppercase tracking-wide text-gray-500">English</div><p className="text-sm">{line.english}</p></div>
        <div><div className="text-[11px] uppercase tracking-wide text-gray-500">Translation</div><p className="text-sm font-medium">{line.shown}</p></div>
      </div>
      <p className={`text-xs ${line.status === 'ticked' || line.status === 'approved' ? 'text-teal-800' : line.status === 'waiting' ? 'text-amber-800' : 'text-gray-600'}`}>
        {STATUS_TEXT[line.status]}{line.sentCorrection && line.status !== 'approved' ? `: "${line.sentCorrection}"` : ''}
      </p>
      {!editing ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} disabled={busy} onClick={() => void onSend('correct')}>Correct</button>
          <button type="button" className={btn} disabled={busy} onClick={() => { setText(line.shown); setEditing(true); }}>Type a correction</button>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="block text-sm"><span className="font-medium">How it should read</span>
            <textarea className="mt-1 w-full rounded-lg border p-2 text-base" rows={3} value={text} onChange={e => setText(e.target.value)} maxLength={2000} />
          </label>
          {/\{[a-z]+\}/i.test(line.english) && <p className="text-xs text-gray-600">Keep the words in curly brackets, for example {'{cups}'} or {'{n}'}, exactly as they are: the clinic fills in the number.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={busy || !text.trim() || text.trim() === line.shown.trim()}
              onClick={() => void onSend('correction', text.trim()).then(ok => { if (ok) setEditing(false); })}>Send correction</button>
            <button type="button" className={btn} disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      )}
    </li>
  );
}

export default function CheckerApp({ api: given, pathname }: { api?: CheckApi; pathname?: string } = {}) {
  const api = useMemo(() => given ?? createCheckApi(checkEnvConfig()), [given]);
  const token = translationCheckTokenFromPath(pathname ?? (typeof window !== 'undefined' ? window.location.pathname : ''));
  const [phase, setPhase] = useState<'loading' | 'invalid' | 'pin' | 'open'>('loading');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<CheckLinkMeta | null>(null);
  const [state, setState] = useState<CheckState>({ latest: [], approved: [] });
  const [name, setName] = useState(() => (token ? store()?.getItem(nameKey(token)) ?? '' : ''));
  const [nameSet, setNameSet] = useState(() => !!name.trim());
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!token) { setPhase('invalid'); return; }
    api.status(token).then(s => setPhase(s.expired_or_invalid ? 'invalid' : 'pin'))
      .catch(e => { setError(e instanceof CheckApiError ? e.message : 'The page could not load.'); setPhase('pin'); });
  }, [api, token]);

  const open = useCallback(async () => {
    if (!token) return;
    setError(null);
    try {
      const r = await api.open(token, pin);
      if (!r.ok) { setError(refusalText(r)); if (r.error === 'invalid') setPhase('invalid'); return; }
      setMeta(r.link);
      setState({ latest: r.state?.latest ?? [], approved: r.state?.approved ?? [] });
      setPhase('open');
    } catch (e) { setError(e instanceof CheckApiError ? e.message : 'The page could not open.'); }
  }, [api, token, pin]);

  const groups = useMemo(() => (meta ? catalogFor(meta.language).map(g => ({ ...g, view: checkerLines(g.lines, state) })) : []), [meta, state]);
  const all = groups.flatMap(g => g.view);
  const done = all.filter(l => !needsChecking(l)).length;

  const send = useCallback(async (line: CheckerLine, verdict: 'correct' | 'correction', correction?: string): Promise<boolean> => {
    if (!token) return false;
    setBusyKey(line.key);
    setError(null);
    const payload = { clientReviewId: newClientReviewId(), key: line.key, english: line.english, shown: line.shown, verdict, correction, checkerName: name.trim() };
    try {
      const r = await api.submit(token, pin, payload);
      if (!r.ok) { setError(refusalText(r)); if (r.error === 'invalid') setPhase('invalid'); return false; }
      setState(s => applySent(s, payload, new Date().toISOString()));
      return true;
    } catch (e) {
      setError(e instanceof CheckApiError ? e.message : 'Not sent. Try again.');
      return false;
    } finally { setBusyKey(null); }
  }, [api, token, pin, name]);

  const shell = (children: ReactNode) => (
    <main className="mx-auto max-w-3xl p-4 space-y-4">
      <h1 className="text-xl font-bold">{CHECK_PAGE_TITLE}{meta ? `: ${LANGUAGE_LABEL[meta.language]}` : ''}</h1>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-800">{error}</p>}
      {children}
    </main>
  );

  if (phase === 'loading') return shell(<p className="text-sm text-gray-600">Opening…</p>);
  if (phase === 'invalid') return shell(<p className="text-sm">This link has expired or was withdrawn. Ask the clinic for a new one.</p>);
  if (phase === 'pin') {
    return shell(
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); void open(); }}>
        <label className="block text-sm"><span className="font-medium">PIN</span>
          <input className="mt-1 w-40 rounded-lg border p-2 text-lg tracking-widest" inputMode="numeric" autoComplete="one-time-code" maxLength={4}
            value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} aria-label="PIN" />
        </label>
        <button type="submit" className={btnPrimary} disabled={pin.length !== 4}>Open</button>
      </form>,
    );
  }
  if (!nameSet) {
    return shell(
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (!name.trim() || !token) return; store()?.setItem(nameKey(token), name.trim()); setNameSet(true); }}>
        <p className="text-sm">Your name is saved with every line you check, so the clinic knows who checked it.</p>
        <label className="block text-sm"><span className="font-medium">Your name</span>
          <input className="mt-1 w-full rounded-lg border p-2 text-base" value={name} maxLength={120} onChange={e => setName(e.target.value)} aria-label="Your name" />
        </label>
        <button type="submit" className={btnPrimary} disabled={!name.trim()}>Continue</button>
      </form>,
    );
  }
  return shell(
    <>
      <p className="text-sm text-gray-700">
        Read the English, then the {meta ? LANGUAGE_LABEL[meta.language] : ''} beside it. Press <b>Correct</b> if it says the same thing in words a patient will understand; otherwise type how it should read. Checking as <b>{name.trim()}</b>{' '}
        <button type="button" className="underline text-teal-800" onClick={() => setNameSet(false)}>change</button>.
      </p>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-lg border bg-white p-2 text-sm">
        <span><b>{done}</b> of {all.length} lines done</span>
        <label className="inline-flex items-center gap-2"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} />Show only lines still to check</label>
      </div>
      {groups.map(g => {
        const shown = onlyOpen ? g.view.filter(needsChecking) : g.view;
        const left = g.view.filter(needsChecking).length;
        if (!shown.length) return null;
        return (
          <details key={g.id} className="rounded-lg border border-gray-200 bg-gray-50 p-2" open={left > 0 && left < 60}>
            <summary className="cursor-pointer font-semibold">{g.title} <span className="font-normal text-gray-600">({left} still to check)</span></summary>
            <ul className="mt-2 space-y-2">
              {shown.map(l => <LineCard key={`${l.key}:${l.shown}:${l.status}`} line={l} busy={busyKey === l.key} onSend={(v, c) => send(l, v, c)} />)}
            </ul>
          </details>
        );
      })}
      {done === all.length && all.length > 0 && <p className="rounded-lg border border-teal-200 bg-teal-50 p-2 text-sm text-teal-900">Every line is done. Thank you.</p>}
    </>,
  );
}
