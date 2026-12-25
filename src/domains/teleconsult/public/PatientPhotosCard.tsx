/**
 * "Send photos to your doctor" on the patient's private page (20270128100000).
 *
 * Shown only for a confirmed, paid (or free) booking whose call has not ended
 * (showsPatientPhotos), and only if the server says photos are open. Each
 * photo is shrunk on the phone to the photo-series size (long edge 1280 px,
 * about 200 KB) before it is sent; one tick agrees for the whole send.
 * If the server has not got this file yet, or anything fails while asking,
 * nothing is shown: photos must never get in the way of the page.
 * Wording: content/patientPhotos.ts (DRAFT).
 */

import { useEffect, useId, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Camera, CheckCircle2, ImagePlus, X } from 'lucide-react';
import { compressSeriesShot, type SeriesShot } from '../../photos/series';
import { compressOnCanvas } from '../../photos/canvasCompress';
import {
  BODY_SITE_HINT, BODY_SITE_LABEL, BODY_SITE_MAX, KIND_OPTIONS, KIND_QUESTION, NOT_EMERGENCY_TEXT,
  PATIENT_PHOTO_CONSENT_VERSION, PATIENT_PHOTO_HARD_MAX_BYTES, PATIENT_PHOTO_MAX, PHOTO_CARD_INTRO,
  PHOTO_CARD_TITLE, PHOTO_CONSENT_TEXT, PHOTO_TIPS, PICK_LABEL, SEND_LABEL, SENT_TEXT,
  photoErrorText, photoSendProblem, sentCountText, type PatientPhotoKind,
} from '../content/patientPhotos';
import { TeleconsultApiError, type PhotosResult, type SentPhoto, type TeleconsultApi } from './api';
import { btnPlain, btnPrimary } from './ui';

type OpenState = { count: number; max: number; photos: SentPhoto[] };

/** Ask the server whether photos are open. Any failure or "closed": null (hide). */
export async function photosStart(api: Pick<TeleconsultApi, 'photos'>, token: string, pin: string): Promise<OpenState | null> {
  try {
    const r = await api.photos(token, pin);
    return r.ok && r.open ? { count: r.count, max: r.max, photos: r.photos } : null;
  } catch {
    return null;
  }
}

/**
 * Send the shots one by one (one series id for the send), stopping at the
 * first refusal. Returns what the server last said and how many went.
 */
export async function sendShots(
  api: Pick<TeleconsultApi, 'sendPhoto'>, token: string, pin: string, shots: SeriesShot[],
  d: { kind: PatientPhotoKind; bodySite: string }, seriesId: string = uuidv4(),
): Promise<{ sent: number; last: PhotosResult | null; problem: string | null }> {
  let last: PhotosResult | null = null;
  let sent = 0;
  for (const s of shots) {
    if (s.bytes > PATIENT_PHOTO_HARD_MAX_BYTES) return { sent, last, problem: photoErrorText('bad_payload', 'too_big') };
    try {
      last = await api.sendPhoto(token, pin, {
        id: s.id, seriesId, kind: d.kind, ...(d.bodySite.trim() ? { bodySite: d.bodySite.trim() } : {}),
        consent: true, consentVersion: PATIENT_PHOTO_CONSENT_VERSION,
        dataUrl: s.dataUrl, thumbDataUrl: s.thumbDataUrl, width: s.width, height: s.height,
      });
    } catch (err) {
      return { sent, last, problem: err instanceof TeleconsultApiError ? err.message : photoErrorText('x') };
    }
    if (!last.ok) return { sent, last, problem: photoErrorText(last.error, last.detail) };
    sent += 1;
  }
  return { sent, last, problem: null };
}

const readFile = (file: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result || ''));
  r.onerror = () => reject(new Error('The photo could not be read'));
  r.readAsDataURL(file);
});

const optionClass = 'flex min-h-[48px] cursor-pointer items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm has-[:checked]:border-teal-700 has-[:checked]:bg-teal-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-teal-700';

export default function PatientPhotosCard({ api, token, pin, emergencyNumber }: {
  api: Pick<TeleconsultApi, 'photos' | 'sendPhoto'>; token: string; pin: string; emergencyNumber: string;
}) {
  const [state, setState] = useState<OpenState | null>(null);
  const [shots, setShots] = useState<SeriesShot[]>([]);
  const [kind, setKind] = useState<PatientPhotoKind | null>(null);
  const [bodySite, setBodySite] = useState('');
  const [consent, setConsent] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const id = useId();

  useEffect(() => {
    let live = true;
    void photosStart(api, token, pin).then(s => { if (live) setState(s); });
    return () => { live = false; };
  }, [api, token, pin]);

  if (!state) return null;
  const max = state.max || PATIENT_PHOTO_MAX;
  const room = Math.max(0, max - state.count - shots.length);

  async function choose(files: FileList | null) {
    if (!files || files.length === 0) return;
    setProblem(''); setDone(''); setPreparing(true);
    const picked = Array.from(files).slice(0, room);
    const next: SeriesShot[] = [];
    try {
      for (const f of picked) {
        if (!/^image\//.test(f.type || 'image/')) { setProblem('That file is not a photo.'); continue; }
        next.push(await compressSeriesShot(await readFile(f), compressOnCanvas));
      }
      if (files.length > picked.length) setProblem(`Only ${room} more ${room === 1 ? 'photo' : 'photos'} can be sent for this visit.`);
    } catch {
      setProblem('One photo could not be read. Try taking it again.');
    } finally {
      setShots(s => [...s, ...next]);
      setPreparing(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function send() {
    const p = photoSendProblem({ count: shots.length, already: state!.count, kind, consent, bodySite });
    if (p) { setProblem(p); return; }
    setBusy(true); setProblem(''); setDone('');
    const r = await sendShots(api, token, pin, shots, { kind: kind!, bodySite });
    setBusy(false);
    if (r.last && r.last.ok) setState(r.last.open ? { count: r.last.count, max: r.last.max, photos: r.last.photos } : { ...state!, count: r.last.count, photos: r.last.photos });
    setShots(s => s.slice(r.sent));
    if (r.problem) { setProblem(r.sent ? `${r.sent} sent. ${r.problem}` : r.problem); return; }
    setConsent(false); setBodySite('');
    setDone(SENT_TEXT);
  }

  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-3" data-testid="tc-photos">
      <h2 className="flex items-center gap-2 text-base font-semibold"><Camera size={18} className="text-teal-700" aria-hidden="true" /> {PHOTO_CARD_TITLE}</h2>
      <p className="text-sm text-gray-700">{PHOTO_CARD_INTRO}</p>
      <ul className="list-disc pl-5 text-sm text-gray-700 space-y-0.5">
        {PHOTO_TIPS.map(t => <li key={t}>{t}</li>)}
      </ul>
      <p className="text-sm font-semibold" data-testid="tc-photos-count">{sentCountText(state.count, max)}</p>

      {state.photos.length > 0 && (
        <ul className="grid grid-cols-4 gap-2" aria-label="Photos you have sent" data-testid="tc-photos-sent">
          {state.photos.map(p => (
            <li key={p.id} className="aspect-square overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
              {p.thumb ? <img src={p.thumb} alt={`Photo sent${p.body_site ? `: ${p.body_site}` : ''}`} className="h-full w-full object-cover" /> : <span className="sr-only">Photo sent</span>}
            </li>
          ))}
        </ul>
      )}

      {done && <p className="flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900" role="status" data-testid="tc-photos-done"><CheckCircle2 size={18} aria-hidden="true" /> {done}</p>}

      {state.count < max && (
        <div className="space-y-3">
          <input ref={fileRef} id={`${id}-file`} type="file" accept="image/*" multiple className="sr-only" disabled={preparing || busy || room === 0}
            onChange={e => void choose(e.target.files)} data-testid="tc-photos-file" />
          <label htmlFor={`${id}-file`} className={`${btnPlain} inline-flex w-full cursor-pointer items-center justify-center gap-2 ${room === 0 ? 'opacity-50' : ''}`}>
            <ImagePlus size={18} aria-hidden="true" /> {preparing ? 'Preparing…' : PICK_LABEL}
          </label>

          {shots.length > 0 && (
            <ul className="grid grid-cols-4 gap-2" aria-label="Photos ready to send" data-testid="tc-photos-ready">
              {shots.map((s, i) => (
                <li key={s.id} className="relative aspect-square overflow-hidden rounded-lg border border-gray-300">
                  <img src={s.thumbDataUrl} alt={`Photo ${i + 1} ready to send`} className="h-full w-full object-cover" />
                  <button type="button" className="absolute right-0.5 top-0.5 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow"
                    onClick={() => setShots(x => x.filter(y => y.id !== s.id))} disabled={busy} aria-label={`Remove photo ${i + 1}`}>
                    <X size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {shots.length > 0 && (
            <>
              <fieldset className="space-y-1.5">
                <legend className="text-sm font-semibold text-gray-900">{KIND_QUESTION}</legend>
                <div className="flex flex-wrap gap-2">
                  {KIND_OPTIONS.map(o => (
                    <label key={o.value} className={optionClass}>
                      <input type="radio" name={`${id}-kind`} value={o.value} checked={kind === o.value} onChange={() => { setKind(o.value); setProblem(''); }} className="h-4 w-4 accent-teal-700" />
                      {o.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="space-y-1">
                <label htmlFor={`${id}-site`} className="text-sm font-semibold text-gray-900">{BODY_SITE_LABEL}</label>
                <input id={`${id}-site`} type="text" value={bodySite} maxLength={BODY_SITE_MAX} onChange={e => setBodySite(e.target.value)}
                  className="w-full min-h-[48px] rounded-lg border border-gray-300 px-3 text-base" aria-describedby={`${id}-site-hint`} data-testid="tc-photos-site" />
                <p id={`${id}-site-hint`} className="text-xs text-gray-600">{BODY_SITE_HINT}</p>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={consent} onChange={e => { setConsent(e.target.checked); setProblem(''); }} className="mt-1 h-5 w-5 flex-none accent-teal-700" data-testid="tc-photos-consent" />
                <span>{PHOTO_CONSENT_TEXT}</span>
              </label>
              <button type="button" className={`${btnPrimary} w-full`} onClick={() => void send()} disabled={busy || preparing} data-testid="tc-photos-send">
                {busy ? 'Sending…' : `${SEND_LABEL} (${shots.length})`}
              </button>
            </>
          )}
        </div>
      )}

      {problem && <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert" data-testid="tc-photos-problem">{problem}</p>}
      <p className="text-xs text-gray-600">{NOT_EMERGENCY_TEXT.replace('{emergency}', emergencyNumber)}</p>
    </section>
  );
}
