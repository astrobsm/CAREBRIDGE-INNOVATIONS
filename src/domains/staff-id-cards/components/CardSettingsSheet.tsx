/**
 * The ID card settings, shared by every card of the hospital: the practice
 * logo (optional; replaces the drawn logo and lettering), the signatory's
 * signature (optional; a blank line when absent), the signatory's name and
 * title, the tagline, the footer line and how long a card is valid for.
 * The signature can be uploaded (photo or scan) or signed here with a finger
 * or mouse; a drawn signature is cropped and its white made transparent.
 * Only members who may manage home care save them (the server checks too).
 */
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { AsyncButton, Sheet } from '../../../components/motion';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import { previewModel } from '../model';
import { DEFAULT_CARD_SETTINGS, normaliseCardSettings, type IdCardSettings } from '../settings';
import { cardErrorMessage, loadCardSettings, saveCardSettings } from '../service';
import { settingsImageFrom } from '../cardImages';
import { signatureFromPad } from '../signatureInk';
import SignaturePad, { type SignatureValue } from '../../surgery/preop/components/SignaturePad';
import { CardPreview, btn, btnPrimary } from './StaffCardSheet';

const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-base disabled:bg-gray-50';

/** Sign on the screen; "Use this signature" hands back the card-ready PNG. */
function SignHere({ disabled, onUse, onCancel }: { disabled: boolean; onUse: (png: string) => void; onCancel: () => void }) {
  const [pad, setPad] = useState<SignatureValue>({ method: 'signature' });
  const [busy, setBusy] = useState(false);
  const use = async () => {
    if (!pad.imageDataUrl) { toast.error('Sign in the box first.'); return; }
    setBusy(true);
    try { onUse(await signatureFromPad(pad.imageDataUrl)); } catch (err) { toast.error(err instanceof Error ? err.message : 'The signature could not be used.'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-2" data-testid="idcard-sign-here">
      <SignaturePad label="Sign here (finger, stylus or mouse)" value={pad} onChange={setPad} />
      <div className="flex gap-2">
        <button type="button" className={btnPrimary} disabled={disabled || busy || !pad.imageDataUrl} onClick={() => void use()} data-testid="idcard-sign-use">{busy ? 'Preparing…' : 'Use this signature'}</button>
        <button type="button" className={btn} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function ImageField({ label, help, value, onChange, maxW, maxH, disabled, testId }: {
  label: string; help: string; value: string | null; onChange: (v: string | null) => void; maxW: number; maxH: number; disabled: boolean; testId: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-1" data-testid={testId}>
      <p className="text-sm font-medium">{label}</p>
      <div className="flex items-center gap-3">
        <span className="w-28 h-14 rounded border border-gray-200 bg-gray-50 inline-flex items-center justify-center overflow-hidden">
          {value ? <img src={value} alt={label} className="max-w-full max-h-full object-contain" /> : <span className="text-xs text-gray-400">None</span>}
        </span>
        <label className={`${btn} cursor-pointer ${disabled || busy ? 'opacity-50 pointer-events-none' : ''}`}>
          {busy ? 'Preparing…' : value ? 'Change' : 'Upload'}
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={disabled || busy}
            onChange={async e => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setBusy(true);
              try { onChange(await settingsImageFrom(f, maxW, maxH)); } catch (err) { toast.error(err instanceof Error ? err.message : 'That picture could not be used.'); } finally { setBusy(false); }
            }} />
        </label>
        {value && <button type="button" className={btn} disabled={disabled} onClick={() => onChange(null)}>Remove</button>}
      </div>
      <p className="text-xs text-gray-500">{help}</p>
    </div>
  );
}

export default function CardSettingsSheet({ canManage, hospitalId, actorName, onClose }: { canManage: boolean; hospitalId?: string | null; actorName?: string; onClose: () => void }) {
  const online = useOnline();
  const [s, setS] = useState<IdCardSettings>(DEFAULT_CARD_SETTINGS);
  const [loaded, setLoaded] = useState<'no' | 'server' | 'device'>('no');
  const [busy, setBusy] = useState(false);
  const [signing, setSigning] = useState(false);
  useEffect(() => { let live = true; void loadCardSettings(hospitalId).then(r => { if (live) { setS(r.settings); setLoaded(r.fromServer ? 'server' : 'device'); } }); return () => { live = false; }; }, [hospitalId]);

  const set = <K extends keyof IdCardSettings>(k: K, v: IdCardSettings[K]) => setS(p => ({ ...p, [k]: v }));
  const off = !canManage || loaded === 'no';
  const sample = useMemo(() => previewModel(
    { kind: 'team', subjectId: 'sample', name: 'Sample Name', roleLabel: 'Home Care Nurse', phone: '0800 000 0000', band: 'HOME CARE', hospitalId: null, eligible: true },
    { photo: null, settings: normaliseCardSettings(s), staffId: 'AHS-HC-0000' },
  ), [s]);

  const save = async () => {
    setBusy(true);
    try { setS(await saveCardSettings(s, { hospitalId, actorName })); toast.success('Card settings saved'); onClose(); } catch (e) { toast.error(cardErrorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Sheet open onClose={onClose} label="ID card settings" size="lg">
      <div className="p-4 space-y-3" data-testid="idcard-settings">
        <h2 className="text-lg font-bold">ID card settings</h2>
        {!canManage && <p className="text-sm text-gray-600">Only coordinators and administrators change these.</p>}
        {loaded === 'device' && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-sm">Could not read the settings from the server{online ? '' : ' (offline)'}: showing this device's copy. Saving needs the internet.</p>}
        <ImageField label="Practice logo (optional)" testId="idcard-logo" value={s.logo} onChange={v => set('logo', v)} maxW={600} maxH={300} disabled={off}
          help="Use the whole logo with the name in it: it replaces the drawn house logo and the “AstroHealth Services” lettering on both sides. PNG with a transparent background looks best." />
        <ImageField label="Signature of the authorised signatory (optional)" testId="idcard-signature" value={s.signature} onChange={v => set('signature', v)} maxW={600} maxH={200} disabled={off}
          help="Sign here on the screen, or upload a photo or scan of the signature on white paper (or a PNG with a transparent background). Without it the card has a blank line to sign by hand." />
        {!signing && <button type="button" className={btn} disabled={off} onClick={() => setSigning(true)} data-testid="idcard-sign-open">Sign here instead</button>}
        {signing && <SignHere disabled={off} onCancel={() => setSigning(false)} onUse={png => { set('signature', png); setSigning(false); toast.success('Signature captured. Press Save to keep it.'); }} />}
        <div className="grid sm:grid-cols-2 gap-2">
          <label className="block"><span className="text-sm font-medium">Signatory (first line)</span><input className={field} disabled={off} value={s.signatoryName} maxLength={60} onChange={e => set('signatoryName', e.target.value)} /></label>
          <label className="block"><span className="text-sm font-medium">Signatory (second line)</span><input className={field} disabled={off} value={s.signatoryTitle} maxLength={60} onChange={e => set('signatoryTitle', e.target.value)} /></label>
        </div>
        <label className="block"><span className="text-sm font-medium">Tagline</span><input className={field} disabled={off} value={s.tagline} maxLength={120} onChange={e => set('tagline', e.target.value)} /></label>
        <div className="grid sm:grid-cols-3 gap-2">
          <label className="block sm:col-span-2"><span className="text-sm font-medium">Footer line (website)</span><input className={field} disabled={off} value={s.footer} maxLength={60} onChange={e => set('footer', e.target.value)} /></label>
          <label className="block"><span className="text-sm font-medium">Cards valid for (months)</span>
            <input className={field} type="number" min={1} max={60} disabled={off} value={s.validityMonths}
              onChange={e => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 1 && n <= 60) set('validityMonths', n); }} /></label>
        </div>
        <CardPreview model={sample} />
        <p className="text-xs text-gray-500">Changes apply to cards printed from now on (also when an existing card is printed again). Name, role, photo, Staff ID and dates come from each card.</p>
        <div className="flex gap-2">
          {canManage && <AsyncButton type="button" className={btnPrimary} busy={busy} disabled={!online || loaded === 'no'} onClick={() => void save()} data-testid="idcard-settings-save">Save</AsyncButton>}
          <button type="button" className={btn} onClick={onClose}>Close</button>
        </div>
      </div>
    </Sheet>
  );
}
