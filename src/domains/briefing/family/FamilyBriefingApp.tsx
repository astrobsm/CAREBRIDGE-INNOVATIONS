/**
 * /family-briefing/<token>: the family enters the PIN the clinic gave them and
 * sees the patient's briefing, read-only. Each correct PIN uses one of the
 * link's two openings; while this page stays open they can close and reopen
 * the slideshow without using another.
 */
import { useEffect, useState } from 'react';
import { BriefingDeck } from '../components/BriefingDeck';
import type { Briefing } from '../types';
import { familyBriefingTokenFromPath } from './route';
import { familyStatus, openFamilyBriefing, FAMILY_MESSAGE, type FamilyShareMeta } from './familyApi';

export const FAMILY_PAGE_TITLE = 'Patient briefing for the family';

const fmt = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const moreTimes = (n: number) => `${n} more ${n === 1 ? 'time' : 'times'}`;

type State =
  | { kind: 'checking' }
  | { kind: 'closed'; message: string }
  | { kind: 'pin'; viewsLeft: number; message?: string }
  | { kind: 'open'; briefing: Briefing; share: FamilyShareMeta; showing: boolean };

export default function FamilyBriefingApp({ pathname = typeof window !== 'undefined' ? window.location.pathname : '' }: { pathname?: string }) {
  const token = familyBriefingTokenFromPath(pathname);
  const [state, setState] = useState<State>({ kind: 'checking' });
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) { setState({ kind: 'closed', message: FAMILY_MESSAGE.invalid }); return; }
    let live = true;
    void familyStatus(token).then(r => {
      if (!live) return;
      setState(r.ok ? { kind: 'pin', viewsLeft: r.viewsLeft, message: r.lockedUntil ? FAMILY_MESSAGE.locked : undefined } : { kind: 'closed', message: r.message });
    });
    return () => { live = false; };
  }, [token]);

  const submit = async () => {
    if (!token || busy || state.kind !== 'pin') return;
    setBusy(true);
    const r = await openFamilyBriefing(token, pin.trim());
    setBusy(false);
    if (r.ok) { setPin(''); setState({ kind: 'open', briefing: r.briefing, share: r.share, showing: true }); return; }
    if (r.error === 'invalid' || r.error === 'used_up') { setState({ kind: 'closed', message: r.message }); return; }
    setState({ ...state, message: r.message });
  };

  const shell = (children: React.ReactNode) => (
    <main className="min-h-screen bg-slate-50 px-4 py-8" data-testid="family-briefing">
      <div className="mx-auto max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">AstroHEALTH</p>
        <h1 className="mt-1 text-xl font-bold text-slate-900">{FAMILY_PAGE_TITLE}</h1>
        {children}
      </div>
    </main>
  );

  if (state.kind === 'checking') return shell(<p className="mt-4 text-sm text-slate-600">Checking the link…</p>);
  if (state.kind === 'closed') return shell(<p className="mt-4 text-slate-700" data-testid="family-closed">{state.message}</p>);

  if (state.kind === 'pin') {
    return shell(
      <form className="mt-4 space-y-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <p className="text-sm text-slate-700" data-testid="family-views-left">
          This link can be opened <strong>{moreTimes(state.viewsLeft)}</strong>. Each time you enter the PIN uses one. Keep this page open while you read.
        </p>
        <label className="block">
          <span className="text-sm font-medium text-slate-800">PIN from the clinic</span>
          <input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="one-time-code"
            maxLength={4} pattern="[0-9]{4}" required aria-describedby="family-pin-msg" data-testid="family-pin"
            className="mt-1 block w-full rounded-xl border border-slate-300 px-4 py-3 text-center text-2xl tracking-[0.5em] font-semibold" />
        </label>
        {state.message && <p id="family-pin-msg" className="text-sm text-red-700" role="alert" data-testid="family-pin-message">{state.message}</p>}
        <button type="submit" disabled={busy || pin.length !== 4} data-testid="family-open"
          className="w-full min-h-[48px] rounded-xl bg-sky-700 px-4 font-semibold text-white disabled:opacity-50">
          {busy ? 'Opening…' : 'Open the briefing'}
        </button>
        <p className="text-xs text-slate-500">Confidential. Please do not forward this link.</p>
      </form>,
    );
  }

  const { share } = state;
  const left = Math.max(0, share.maxViews - share.viewNumber);
  if (state.showing) {
    return (
      <BriefingDeck briefing={state.briefing} hideNotes onClose={() => setState({ ...state, showing: false })}
        note={`opening ${share.viewNumber} of ${share.maxViews}${share.deckAt ? ` · as of ${fmt(share.deckAt)}` : ''} · read-only`} />
    );
  }
  return shell(
    <div className="mt-4 space-y-4">
      <p className="text-slate-700" data-testid="family-after">
        You can view the briefing again while this page stays open. {left ? `The link can be opened ${moreTimes(left)} after that.` : 'After you leave this page the link will not open again.'}
      </p>
      {share.sharedBy && <p className="text-sm text-slate-600">Shared by {share.sharedBy}{share.deckAt ? `, ${fmt(share.deckAt)}` : ''}.</p>}
      <button type="button" onClick={() => setState({ ...state, showing: true })} data-testid="family-view-again"
        className="w-full min-h-[48px] rounded-xl bg-sky-700 px-4 font-semibold text-white">View the briefing again</button>
    </div>,
  );
}
