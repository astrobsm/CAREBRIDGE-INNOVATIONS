/**
 * A person's staff ID card: see it (front and back, exactly as printed),
 * issue it the first time (which hands out their Staff ID), print it again,
 * re-issue it (same Staff ID, new QR code; the old card stops working) or
 * revoke it with a reason. Issuing, re-issuing and revoking need the
 * internet; printing a card already seen on this device does not.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { CreditCard, Download, FileDown, RefreshCw, ShieldOff, UserRound } from 'lucide-react';
import { AsyncButton, Sheet } from '../../../components/motion';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import { cardBack, cardFront, type CardModel } from '../draw';
import { modelFromCard, previewModel } from '../model';
import { pdfMeasure, renderCardPdf } from '../pdf';
import {
  KIND_LABEL, NO_PHOTO_TEXT, STATUS_TEXT, cardDate, cardFileName, cardStatus, currentCard, issueProblem,
  type CardStatus, type CardSubject, type StaffCardRow,
} from '../rules';
import { DEFAULT_CARD_SETTINGS, type IdCardSettings } from '../settings';
import { cardPhotoFrom } from '../cardImages';
import { cardErrorMessage, cardToken, cardsFor, issueCard, loadCardSettings, reissueCard, revokeCard } from '../service';
import { teamMemberPhoto } from '../sources';
import CardSvg from './CardSvg';

export const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5';
export const btnPrimary = 'min-h-[44px] px-4 rounded-lg bg-blue-800 text-white text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-1.5';
const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-base';

export const STATUS_TONE: Record<CardStatus, string> = {
  valid: 'bg-green-100 text-green-900', expired: 'bg-amber-100 text-amber-900', revoked: 'bg-red-100 text-red-900', replaced: 'bg-gray-100 text-gray-700',
};

const REVOKE_REASONS = ['Left the practice', 'Card lost or stolen', 'Removed from the team', 'Details were wrong'];

/** Front and back side by side (stacked on a narrow phone). */
export function CardPreview({ model, testId }: { model: CardModel; testId?: string }) {
  const front = useMemo(() => cardFront(model, pdfMeasure), [model]);
  const back = useMemo(() => cardBack(model, pdfMeasure), [model]);
  return (
    <div className="grid grid-cols-2 gap-3 max-w-md mx-auto" data-testid={testId}>
      <figure className="space-y-1"><CardSvg ops={front} label={`Front of the ID card of ${model.name}`} className="w-full h-auto" /><figcaption className="text-center text-xs text-gray-500">Front</figcaption></figure>
      <figure className="space-y-1"><CardSvg ops={back} label={`Back of the ID card of ${model.name}`} className="w-full h-auto" /><figcaption className="text-center text-xs text-gray-500">Back</figcaption></figure>
    </div>
  );
}

/** Download the card (true size) or the A4 print sheet. */
export function downloadCard(model: CardModel, card: Pick<StaffCardRow, 'staff_id' | 'name'>, layout: 'card' | 'a4') {
  renderCardPdf(model, layout).save(cardFileName(card, layout));
}

export function CardDownloads({ model, card, disabledReason }: { model: CardModel | null; card: StaffCardRow; disabledReason?: string | null }) {
  const off = !model || !!disabledReason;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={off} onClick={() => model && downloadCard(model, card, 'card')} data-testid="idcard-download"><Download size={16} /> Card PDF (true size)</button>
        <button type="button" className={btn} disabled={off} onClick={() => model && downloadCard(model, card, 'a4')} data-testid="idcard-download-a4"><FileDown size={16} /> A4 print sheet</button>
      </div>
      {disabledReason && <p className="text-xs text-amber-800">{disabledReason}</p>}
      <p className="text-xs text-gray-500">Card PDF: one page each side, 54 x 85.6 mm, for a card printer. A4 sheet: both sides with cut marks; print at 100% (actual size), cut, put back to back and laminate.</p>
    </div>
  );
}

export interface StaffCardSheetProps {
  subject: CardSubject;
  /** Their headshot now (null: none known). */
  photo: string | null;
  canManage: boolean;
  /** The signed-in member's hospital (whose card settings are used). */
  hospitalId?: string | null;
  onClose: () => void;
  onChanged?: () => void;
}

export default function StaffCardSheet({ subject, photo: givenPhoto, canManage, hospitalId, onClose, onChanged }: StaffCardSheetProps) {
  const online = useOnline();
  // A team member without a join-form photo may have sent one from a team link (same phone).
  const [foundPhoto, setFoundPhoto] = useState<string | null>(null);
  useEffect(() => {
    if (givenPhoto || subject.kind !== 'team' || !online) return;
    let live = true;
    void teamMemberPhoto(subject.subjectId, subject.phone).then(p => { if (live) setFoundPhoto(p); });
    return () => { live = false; };
  }, [givenPhoto, subject.kind, subject.subjectId, subject.phone, online]);
  const photo = givenPhoto ?? foundPhoto;
  const [cards, setCards] = useState<StaffCardRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [settings, setSettings] = useState<IdCardSettings>(DEFAULT_CARD_SETTINGS);
  const [token, setToken] = useState<{ id: string; token: string | null; error?: string } | null>(null);
  const [mode, setMode] = useState<'view' | 'reissue' | 'revoke'>('view');
  const [role, setRole] = useState(subject.roleLabel);
  const [months, setMonths] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try { setCards(await cardsFor(subject.kind, subject.subjectId)); setLoadError(null); } catch (e) { setLoadError(cardErrorMessage(e)); setCards(c => c ?? []); }
  }, [subject.kind, subject.subjectId]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { let live = true; void loadCardSettings(hospitalId).then(r => { if (live) setSettings(r.settings); }); return () => { live = false; }; }, [hospitalId]);

  const current = useMemo(() => (cards ? currentCard(cards) : null), [cards]);
  const status = current ? cardStatus(current) : null;
  const validMonths = months ?? settings.validityMonths;

  // The QR code of the card shown (this device's copy, else from the server).
  useEffect(() => {
    if (!current || token?.id === current.id) return;
    let live = true;
    cardToken(current.id).then(t => { if (live) setToken({ id: current.id, token: t }); })
      .catch(e => { if (live) setToken({ id: current.id, token: null, error: cardErrorMessage(e) }); });
    return () => { live = false; };
  }, [current, token?.id]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const model = useMemo<CardModel | null>(() => {
    if (current) return modelFromCard(current, settings, { token: token?.id === current.id ? token.token : null, origin });
    return photo ? previewModel(subject, { photo, roleLabel: role, settings, months: validMonths }) : null;
  }, [current, settings, token, origin, photo, subject, role, validMonths]);

  const problem = issueProblem(subject, photo, online);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try { toast.success(await fn()); setMode('view'); setReason(''); await refresh(); onChanged?.(); } catch (e) { toast.error(cardErrorMessage(e)); } finally { setBusy(false); }
  };

  const issue = () => run(async () => {
    const p = await cardPhotoFrom(photo!);
    const r = await issueCard({ kind: subject.kind, subjectId: subject.subjectId, roleLabel: role, photo: p, validMonths });
    setToken({ id: r.card.id, token: r.token });
    return `Card issued: ${r.card.staff_id}`;
  });
  const reissue = () => run(async () => {
    const src = photo ?? `data:${current!.photo_mime};base64,${current!.photo_data}`;
    const r = await reissueCard(current!.id, { roleLabel: role, photo: await cardPhotoFrom(src), validMonths });
    setToken({ id: r.card.id, token: r.token });
    return `New card issued (${r.card.staff_id}); the old one no longer works`;
  });
  const revoke = () => run(async () => { await revokeCard(current!.id, reason); return 'Card revoked: scanning it now says NOT VALID'; });

  const canIssueNew = canManage && (!current || status !== 'valid');
  const printOff = !current ? null : status !== 'valid' ? 'This card is not valid any more: issue a new one to print.'
    : token?.id !== current.id ? 'Getting the QR code…' : !token.token ? (token.error ?? 'The QR code is not available.') : null;

  return (
    <Sheet open onClose={onClose} label={`ID card of ${subject.name}`} size="lg">
      <div className="p-4 space-y-3" data-testid="idcard-sheet">
        <div className="flex items-start gap-2">
          <CreditCard className="text-blue-800 mt-1" />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold">ID card — {subject.name || 'Unnamed'}</h2>
            <p className="text-xs text-gray-600">{KIND_LABEL[subject.kind]} · band “{subject.band}”{current ? ` · Staff ID ${current.staff_id}` : ''}</p>
          </div>
          {current && status && <span className={`text-xs rounded-full px-2 py-0.5 ${STATUS_TONE[status]}`} data-testid="idcard-status">{STATUS_TEXT[status]}</span>}
        </div>

        {!online && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-sm">You are offline. Issuing, re-issuing and revoking need the internet (the Staff ID and the QR code come from the server). A card already printed on this device can be printed again.</p>}
        {loadError && <p className="rounded-lg bg-red-50 border border-red-200 p-2 text-sm text-red-800">{loadError}</p>}
        {cards === null && <p className="text-sm text-gray-600">Loading…</p>}

        {!photo && !current && cards !== null && (
          <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3 flex gap-3 items-center" data-testid="idcard-no-photo">
            <UserRound className="text-amber-700 flex-none" size={28} />
            <div>
              <p className="font-semibold text-amber-900">{NO_PHOTO_TEXT}</p>
              <p className="text-sm text-amber-900">A card needs a clear headshot. {subject.kind === 'staff' ? 'They can add one in Settings → Profile.' : 'They are asked for one when they open a team link (invitation or visit link).'}</p>
            </div>
          </div>
        )}

        {model && <CardPreview model={model} testId="idcard-preview" />}
        {!current && model && <p className="text-xs text-center text-gray-500">Preview: the Staff ID and the QR code are given when the card is issued.</p>}

        {current && status === 'valid' && <CardDownloads model={model} card={current} disabledReason={printOff} />}
        {current && (
          <p className="text-xs text-gray-600">
            Issued {cardDate(current.issued_at)}{current.issued_by_name ? ` by ${current.issued_by_name}` : ''} · valid until {cardDate(current.expires_at)}
            {current.revoked_at ? ` · ${status === 'replaced' ? 'replaced' : 'revoked'} ${cardDate(current.revoked_at)}${current.revoked_reason && status === 'revoked' ? ` — ${current.revoked_reason}` : ''}` : ''}
          </p>
        )}

        {canManage && mode === 'view' && (
          <div className="space-y-2">
            {canIssueNew && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2">
                <p className="text-sm font-semibold">{current ? 'Issue a new card' : 'Issue the ID card'}</p>
                <RoleAndMonths role={role} setRole={setRole} months={validMonths} setMonths={setMonths} />
                {current && <p className="text-xs text-gray-600">They keep their Staff ID ({current.staff_id}).</p>}
                {!current && <p className="text-xs text-gray-600">Their Staff ID is given now, in order ({subject.kind === 'team' ? 'AHS-HC-…' : 'AHS-ST-…'}), and kept for good.</p>}
                <AsyncButton type="button" className={btnPrimary} busy={busy} disabled={!!problem} onClick={() => void issue()} data-testid="idcard-issue">
                  <CreditCard size={16} /> {current ? 'Issue a new card' : 'Issue ID card'}
                </AsyncButton>
                {problem && <p className="text-sm text-amber-800" data-testid="idcard-problem">{problem}</p>}
              </div>
            )}
            {current && status === 'valid' && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={() => { setRole(current.role_label); setMode('reissue'); }} disabled={!online}><RefreshCw size={16} /> Re-issue…</button>
                <button type="button" className={`${btn} text-red-700`} onClick={() => setMode('revoke')} disabled={!online}><ShieldOff size={16} /> Revoke…</button>
              </div>
            )}
          </div>
        )}

        {mode === 'reissue' && current && (
          <div className="rounded-xl border-2 border-blue-300 p-3 space-y-2">
            <p className="text-sm">A new card with a new QR code. <strong>The card they hold now stops working</strong> (scanning it will say NOT VALID). Their Staff ID stays <strong>{current.staff_id}</strong>. {photo ? 'Their current photo is used.' : 'No newer photo is known: the photo on the current card is used.'}</p>
            <RoleAndMonths role={role} setRole={setRole} months={validMonths} setMonths={setMonths} />
            <div className="flex gap-2">
              <AsyncButton type="button" className={btnPrimary} busy={busy} disabled={!online || !role.trim()} onClick={() => void reissue()} data-testid="idcard-reissue">Re-issue</AsyncButton>
              <button type="button" className={btn} onClick={() => setMode('view')}>Back</button>
            </div>
          </div>
        )}

        {mode === 'revoke' && current && (
          <div className="rounded-xl border-2 border-red-300 p-3 space-y-2">
            <p className="text-sm">Scanning this card will say <strong>NOT VALID</strong>. This cannot be undone (a new card can be issued later, with the same Staff ID).</p>
            <div className="flex flex-wrap gap-1.5">
              {REVOKE_REASONS.map(r => <button key={r} type="button" onClick={() => setReason(r)} className={`text-xs rounded-full border px-2.5 py-1 ${reason === r ? 'bg-red-700 text-white border-red-700' : 'bg-white border-gray-300'}`}>{r}</button>)}
            </div>
            <label className="block"><span className="text-sm font-medium">Reason (kept for the practice; not shown when scanned)</span>
              <input className={field} value={reason} onChange={e => setReason(e.target.value)} maxLength={300} data-testid="idcard-revoke-reason" /></label>
            <div className="flex gap-2">
              <AsyncButton type="button" className={`${btnPrimary} bg-red-700`} busy={busy} disabled={!online || !reason.trim()} onClick={() => void revoke()} data-testid="idcard-revoke">Revoke card</AsyncButton>
              <button type="button" className={btn} onClick={() => setMode('view')}>Back</button>
            </div>
          </div>
        )}

        {cards && cards.length > 1 && (
          <details className="rounded-lg border border-gray-200 p-2 text-sm">
            <summary className="cursor-pointer font-medium">Earlier cards ({cards.length - 1})</summary>
            <ul className="mt-1 space-y-0.5">
              {cards.filter(c => c.id !== current?.id).map(c => (
                <li key={c.id} className="text-xs text-gray-700">{c.staff_id} · issued {cardDate(c.issued_at)} · {STATUS_TEXT[cardStatus(c)]}{c.revoked_reason && c.revoked_reason !== 'replaced' ? ` — ${c.revoked_reason}` : ''}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Sheet>
  );
}

function RoleAndMonths({ role, setRole, months, setMonths }: { role: string; setRole: (v: string) => void; months: number; setMonths: (v: number) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <label className="block col-span-2"><span className="text-sm font-medium">Role on the card</span>
        <input className={field} value={role} maxLength={60} onChange={e => setRole(e.target.value)} data-testid="idcard-role" /></label>
      <label className="block"><span className="text-sm font-medium">Valid (months)</span>
        <input className={field} type="number" min={1} max={60} value={months} onChange={e => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 1 && n <= 60) setMonths(n); }} /></label>
    </div>
  );
}
