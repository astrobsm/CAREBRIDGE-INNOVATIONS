/**
 * /verify-staff/<code>: what anyone sees when they scan the QR code on a
 * staff ID card. No sign-in. Shows only the photo, name, role, Staff ID,
 * band, valid-until date and a big VALID / NOT VALID — never the phone
 * number or anything else about the person.
 */
import { useCallback, useEffect, useState } from 'react';
import { verifyStaffTokenFromPath } from '../route';
import { createVerifyApi, verifyEnvConfig, VerifyApiError, type VerifyResult } from './api';

export const VERIFY_PAGE_TITLE = 'Staff ID check — AstroHealth Services';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "8 Dec 2027" (UTC, as printed on the card). */
export function dayText(iso: string | null | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

const WHY: Record<'expired' | 'revoked' | 'replaced', string> = {
  expired: 'This card has expired.',
  revoked: 'This card has been withdrawn by AstroHealth Services.',
  replaced: 'This card has been replaced by a newer card. Ask to see the new one.',
};

const IMG = /^image\/(jpeg|png)$/;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** The result of a check (pure: rendered by the tests too). */
export function VerifyResultView({ r }: { r: Extract<VerifyResult, { ok: true }> }) {
  const valid = r.status === 'valid';
  const photo = IMG.test(r.photo_mime) && B64.test(r.photo_data) ? `data:${r.photo_mime};base64,${r.photo_data}` : null;
  return (
    <div className="space-y-4" data-testid="verify-result">
      <div className={`rounded-2xl p-4 text-center text-white ${valid ? 'bg-green-700' : 'bg-red-700'}`} role="status" data-testid="verify-verdict">
        <p className="text-4xl font-extrabold tracking-wide">{valid ? 'VALID' : 'NOT VALID'}</p>
        <p className="text-sm mt-1">{valid ? `A current AstroHealth Services staff ID card, valid until ${dayText(r.expires_at)}.` : WHY[r.status as 'expired' | 'revoked' | 'replaced']}</p>
      </div>
      <div className="rounded-2xl border border-gray-200 bg-white p-4 flex gap-4 items-start">
        {photo
          ? <img src={photo} alt={`Photo of ${r.name}`} className="w-28 aspect-[3/4] object-cover rounded-lg border border-gray-200 flex-none" />
          : <span className="w-28 aspect-[3/4] rounded-lg bg-gray-100 flex-none" />}
        <dl className="text-sm space-y-1.5 min-w-0">
          <div><dt className="text-xs text-gray-500">Name</dt><dd className="text-lg font-bold text-[#13287A] break-words">{r.name}</dd></div>
          <div><dt className="text-xs text-gray-500">Role</dt><dd className="font-medium">{r.role_label}</dd></div>
          <div><dt className="text-xs text-gray-500">Staff ID</dt><dd className="font-mono font-semibold">{r.staff_id}</dd></div>
          <div><dt className="text-xs text-gray-500">Team</dt><dd><span className="inline-block rounded-full bg-[#1F3FA6] text-white text-xs font-bold italic px-2.5 py-0.5">{r.band}</span></dd></div>
          <div><dt className="text-xs text-gray-500">Valid until</dt><dd className={valid ? '' : 'text-red-700 font-semibold'}>{dayText(r.expires_at)}</dd></div>
        </dl>
      </div>
      <p className="text-xs text-gray-500 text-center">Checked {new Date(r.checked_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}. Make sure the person in front of you matches the photo.</p>
    </div>
  );
}

type State =
  | { kind: 'loading' }
  | { kind: 'bad_link' }
  | { kind: 'not_found' }
  | { kind: 'rate_limited' }
  | { kind: 'error'; message: string }
  | { kind: 'done'; result: Extract<VerifyResult, { ok: true }> };

export function VerifyMessage({ state, onRetry }: { state: Exclude<State, { kind: 'done' }>; onRetry?: () => void }) {
  if (state.kind === 'loading') return <p className="text-center text-gray-600 py-8">Checking the card…</p>;
  const notValid = state.kind === 'not_found' || state.kind === 'bad_link';
  return (
    <div className="space-y-3" data-testid="verify-message">
      {notValid && (
        <div className="rounded-2xl p-4 text-center text-white bg-red-700" role="status">
          <p className="text-4xl font-extrabold tracking-wide">NOT VALID</p>
          <p className="text-sm mt-1">{state.kind === 'bad_link' ? 'This is not a staff ID card link.' : 'No AstroHealth Services staff card has this code. The card may be fake or the code was copied wrongly.'}</p>
        </div>
      )}
      {state.kind === 'rate_limited' && <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm">Too many checks from this connection. Wait a few minutes and try again.</p>}
      {state.kind === 'error' && <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm">{state.message}</p>}
      {(state.kind === 'error' || state.kind === 'rate_limited') && onRetry && (
        <button type="button" onClick={onRetry} className="w-full min-h-[48px] rounded-xl bg-[#1F3FA6] text-white font-semibold">Try again</button>
      )}
    </div>
  );
}

export default function VerifyStaffApp() {
  const token = verifyStaffTokenFromPath(typeof window !== 'undefined' ? window.location.pathname : '');
  const [state, setState] = useState<State>(token ? { kind: 'loading' } : { kind: 'bad_link' });

  const check = useCallback(async () => {
    if (!token) return;
    setState({ kind: 'loading' });
    try {
      const r = await createVerifyApi(verifyEnvConfig()).verify(token);
      if (r.ok) setState({ kind: 'done', result: r });
      else if (r.error === 'rate_limited') setState({ kind: 'rate_limited' });
      else if (r.error === 'invalid') setState({ kind: 'bad_link' });
      else setState({ kind: 'not_found' });
    } catch (e) {
      setState({ kind: 'error', message: e instanceof VerifyApiError ? e.message : 'The card could not be checked. Try again.' });
    }
  }, [token]);
  useEffect(() => { void check(); }, [check]);

  return (
    <main className="min-h-screen bg-[#EEF3FB] px-4 py-6">
      <div className="max-w-md mx-auto space-y-4">
        <header className="text-center">
          <p className="text-xl font-extrabold italic text-[#1F3FA6]">AstroHealth Services</p>
          <h1 className="text-sm font-semibold text-gray-700">Staff ID check</h1>
        </header>
        {state.kind === 'done' ? <VerifyResultView r={state.result} /> : <VerifyMessage state={state} onRetry={() => void check()} />}
      </div>
    </main>
  );
}
