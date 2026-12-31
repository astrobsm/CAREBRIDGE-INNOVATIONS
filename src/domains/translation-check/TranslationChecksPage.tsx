/**
 * Settings → Translation checks (owner, 30 Dec 2026): per handout language,
 * the link's state and progress; make or renew the link (PIN shown once,
 * "WhatsApp (you send it)"); withdraw it; approve or reject each correction
 * with the checker's name. An approved correction replaces exactly that line
 * on screen and in the PDF; nothing else changes patient-facing text.
 * Owner only (super_admin; App.tsx). Online only.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, MessageCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { copyText } from '../review-share/components/ShareForReviewSheet';
import { pinText, whatsAppUrl } from '../home-care/whatsapp';
import { btn, btnPrimary } from '../home-care/components/ui';
import { CHECK_LANGUAGES, isLineChecked, samePlaceholders, type CheckLanguage } from './checks';
import { catalogFor, catalogLines, LANGUAGE_LABEL } from './catalog';
import {
  approvalProblem, createTranslationCheckLink, decideCorrection, explainTranslationError, listTranslationLinks, listTranslationReviews,
  refreshTranslationChecks, revokeTranslationLink, translationLinkMessage, translationLinkState,
  type CreatedTranslationLink, type TranslationLinkRow, type TranslationReviewRow,
} from './translationCheckService';
import { useTranslationChecks } from './useTranslationChecks';

const STATE: Record<ReturnType<typeof translationLinkState>, string> = {
  active: 'Open', locked: 'Locked (wrong PINs)', expired: 'Expired', revoked: 'Withdrawn', replaced: 'Replaced', blocked: 'Blocked (too many wrong PINs)',
};
const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Waiting({ r, actor, onDone }: { r: TranslationReviewRow; actor: { id: string; name: string }; onDone: () => void }) {
  const [text, setText] = useState(r.correction_text ?? '');
  const [busy, setBusy] = useState(false);
  const problem = approvalProblem(r, text);
  const line = catalogLines(r.language).get(r.string_key);
  const decide = async (d: 'approved' | 'rejected') => {
    setBusy(true);
    try { await decideCorrection(r, d, text, actor); toast.success(d === 'approved' ? 'Approved: the handouts now print this text.' : 'Rejected: the handouts keep the original.'); onDone(); }
    catch (e) { toast.error(explainTranslationError(e).message); }
    finally { setBusy(false); }
  };
  return (
    <li className="rounded-lg border border-amber-200 bg-white p-3 space-y-2 text-sm">
      <div className="text-xs text-gray-500">{LANGUAGE_LABEL[r.language]} · {r.string_key} · from {r.checker_name}, {fmt(r.created_at)}</div>
      <div><span className="text-gray-500">English: </span>{r.english_text}</div>
      <div><span className="text-gray-500">Printed now: </span>{r.shown_text}</div>
      <label className="block"><span className="text-gray-500">Correction (you may edit before approving)</span>
        <textarea className="mt-1 w-full rounded-lg border p-2 text-base" rows={2} value={text} onChange={e => setText(e.target.value)} maxLength={2000} />
      </label>
      {line && !samePlaceholders(line.english, text) && <p className="text-xs text-red-700">The English has {'{placeholders}'} this text does not keep the same way.</p>}
      {problem && <p className="text-xs text-amber-800">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={busy || !!problem} onClick={() => void decide('approved')}>Approve</button>
        <button type="button" className={btn} disabled={busy} onClick={() => void decide('rejected')}>Reject (keep the original)</button>
      </div>
    </li>
  );
}

export default function TranslationChecksPage() {
  const { user } = useAuth();
  const actor = useMemo(() => (user ? { id: user.id, name: `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email, hospitalId: user.hospitalId ?? null } : null), [user]);
  const version = useTranslationChecks();
  const [links, setLinks] = useState<TranslationLinkRow[]>([]);
  const [reviews, setReviews] = useState<TranslationReviewRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [made, setMade] = useState<(CreatedTranslationLink & { text: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<CheckLanguage>('pcm');

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [l, r] = await Promise.all([listTranslationLinks(), listTranslationReviews()]);
      setLinks(l); setReviews(r); setError(null);
      await refreshTranslationChecks().catch(() => undefined);
    } catch (e) { setError(explainTranslationError(e).message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const progress = useMemo(() => Object.fromEntries(CHECK_LANGUAGES.map(lang => {
    const lines = catalogFor(lang).flatMap(g => g.lines);
    const checked = lines.filter(l => isLineChecked(lang, l.key, l.english, l.translated)).length;
    return [lang, { checked, total: lines.length }];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })) as Record<CheckLanguage, { checked: number; total: number }>, [version]);

  const make = async (language: CheckLanguage) => {
    if (!actor) return;
    setBusy(true);
    try {
      const c = await createTranslationCheckLink({ language, hospitalId: actor.hospitalId, sharedBy: actor });
      setMade({ ...c, text: translationLinkMessage({ language, link: c.link, expiresAt: c.expiresAt }) });
      void reload();
    } catch (e) { toast.error(explainTranslationError(e).message); }
    finally { setBusy(false); }
  };
  const withdraw = async (id: string) => {
    if (!actor) return;
    try { await revokeTranslationLink(id, actor); toast.success('Link withdrawn.'); void reload(); }
    catch (e) { toast.error(explainTranslationError(e).message); }
  };

  if (!actor) return null;
  const langReviews = reviews.filter(r => r.language === tab);
  const waiting = langReviews.filter(r => r.verdict === 'correction' && r.decision === null);
  const ticks = langReviews.filter(r => r.verdict === 'correct').length;
  const decided = langReviews.filter(r => r.verdict === 'correction' && r.decision !== null).slice(-20).reverse();
  const current = links.find(l => l.language === tab && translationLinkState(l) === 'active') ?? links.find(l => l.language === tab);

  return (
    <div className="mx-auto max-w-4xl p-4 space-y-4">
      <header>
        <h1 className="text-2xl font-bold">Translation checks</h1>
        <p className="text-sm text-gray-600">
          A fluent speaker checks the patient handouts in one language through a PIN link: each line ticked correct, or a correction you approve here.
          A language prints without &ldquo;Have a fluent speaker check this before use.&rdquo; once every line its handout uses is ticked or approved.
          The English handouts and the tube-feeding steps are not part of this.
        </p>
      </header>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-800">{error}</p>}

      <section className="grid gap-2 sm:grid-cols-4">
        {CHECK_LANGUAGES.map(lang => {
          const p = progress[lang];
          const l = links.find(x => x.language === lang && translationLinkState(x) === 'active');
          const w = reviews.filter(r => r.language === lang && r.verdict === 'correction' && r.decision === null).length;
          return (
            <button key={lang} type="button" onClick={() => setTab(lang)}
              className={`rounded-lg border p-3 text-left text-sm ${tab === lang ? 'border-teal-600 bg-teal-50' : 'border-gray-200 bg-white'}`}>
              <div className="font-semibold">{LANGUAGE_LABEL[lang]}</div>
              <div>{p.checked} of {p.total} lines checked</div>
              <div className="text-xs text-gray-600">{l ? `Link open until ${fmt(l.expires_at)}` : 'No open link'}</div>
              {w > 0 && <div className="text-xs text-amber-800">{w} correction{w === 1 ? '' : 's'} waiting</div>}
            </button>
          );
        })}
      </section>

      <section className="rounded-lg border p-3 space-y-2">
        <h2 className="font-semibold">{LANGUAGE_LABEL[tab]}: link</h2>
        {current ? (
          <p className="text-sm">
            {STATE[translationLinkState(current)]} · made by {current.created_by_name ?? 'unknown'} {fmt(current.created_at)} · {translationLinkState(current) === 'active' ? `open until ${fmt(current.expires_at)}` : `ended ${fmt(current.revoked_at ?? current.expires_at)}`}
            {' '}· opened {current.access_count} time{current.access_count === 1 ? '' : 's'} · {current.review_count} line{current.review_count === 1 ? '' : 's'} sent
          </p>
        ) : <p className="text-sm text-gray-600">No link made yet.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} disabled={busy || loading} onClick={() => void make(tab)}>
            {current && translationLinkState(current) === 'active' ? 'Renew (new link and PIN, 7 days; the old link stops)' : 'Make link (7 days)'}
          </button>
          {current && translationLinkState(current) === 'active' && <button type="button" className={btn} onClick={() => void withdraw(current.id)}>Withdraw link</button>}
        </div>
        {made && made.language === tab && (
          <div className="rounded-lg border border-teal-200 bg-teal-50 p-3 space-y-2 text-sm">
            <p><b>PIN: <span className="text-lg tracking-widest">{made.pin}</span></b> — shown once. Give it separately from the link (by voice or another message).</p>
            <p className="break-all">{made.link}</p>
            <div className="flex flex-wrap gap-2">
              <a className={btnPrimary + ' inline-flex items-center gap-1'} href={whatsAppUrl(made.text)} target="_blank" rel="noreferrer"><MessageCircle size={16} />WhatsApp (you send it)</a>
              <a className={btn + ' inline-flex items-center gap-1'} href={whatsAppUrl(pinText(made.pin, `${LANGUAGE_LABEL[tab]} handout check`))} target="_blank" rel="noreferrer"><MessageCircle size={16} />PIN on WhatsApp (you send it)</a>
              <button type="button" className={btn + ' inline-flex items-center gap-1'} onClick={() => void copyText(made.text).then(ok => (ok ? toast.success('Copied') : toast.error('Could not copy')))}><Copy size={16} />Copy message</button>
              <button type="button" className={btn} onClick={() => setMade(null)}>Done</button>
            </div>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">{LANGUAGE_LABEL[tab]}: corrections waiting ({waiting.length})</h2>
        <p className="text-xs text-gray-600">{ticks} tick{ticks === 1 ? '' : 's'} received in all for this language.</p>
        {loading && <p className="text-sm text-gray-600">Loading…</p>}
        {!loading && waiting.length === 0 && <p className="text-sm text-gray-600">Nothing waiting.</p>}
        <ul className="space-y-2">{waiting.map(r => <Waiting key={r.id} r={r} actor={actor} onDone={() => void reload()} />)}</ul>
      </section>

      {decided.length > 0 && (
        <section className="space-y-1">
          <h2 className="font-semibold">{LANGUAGE_LABEL[tab]}: decided recently</h2>
          <ul className="space-y-1 text-sm">
            {decided.map(r => (
              <li key={r.id} className="rounded border p-2">
                <span className={r.decision === 'approved' ? 'text-teal-800' : 'text-gray-600'}>{r.decision === 'approved' ? 'Approved' : 'Rejected'}</span>
                {' '}· {r.string_key} · from {r.checker_name} · by {r.decided_by_name ?? 'unknown'} {r.decided_at ? fmt(r.decided_at) : ''}
                {r.decision === 'approved' && <div className="text-gray-700">{r.approved_text}</div>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
