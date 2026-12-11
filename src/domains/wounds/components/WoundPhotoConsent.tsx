/**
 * Consent for clinical photography, asked once per patient before the first
 * Wound Monitor photo (auto measure, trace, guided capture, the batch).
 *
 *   const consent = useWoundPhotoConsent(patientId);
 *   <PhotoSourceButtons beforePick={consent.ensure} ... />
 *   {consent.sheet}
 *
 * `ensure(go)` runs `go` at once when consent is known for the patient;
 * otherwise it shows the tick-box sheet, and runs `go` from the Continue
 * click (so a camera or file picker opened by `go` still opens), or never on
 * Cancel. Once confirmed, the photos are saved with consentForPhotography true,
 * which is how it is remembered on other devices (woundPhotoConsent.ts).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, X } from 'lucide-react';
import { Sheet } from '../../../components/motion';
import { consentIsKnown, SOURCE_LABEL, type PhotoConsentStatus } from '../services/woundPhotoConsent';
import { loadPhotoConsentStatus, rememberConsentConfirmed } from '../services/woundPhotoConsentStore';

export interface WoundPhotoConsent {
  /** null while it is being read from the device. */
  status: PhotoConsentStatus | null;
  /** Photos may be saved with consentForPhotography true. */
  granted: boolean;
  /** The same, as it stands now (for code running after an await). */
  grantedNow: () => boolean;
  ensure: (go: () => void) => void;
  /** The sheet, while it is asking. Render it. */
  sheet: React.ReactNode;
}

export function useWoundPhotoConsent(patientId: string | null | undefined): WoundPhotoConsent {
  const [status, setStatus] = useState<PhotoConsentStatus | null>(null);
  const [asking, setAsking] = useState<{ go: () => void } | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;

  useEffect(() => {
    let live = true;
    setStatus(null);
    if (!patientId) return;
    // A confirmation given while it was still reading stands.
    const keepConfirmed = (s: PhotoConsentStatus) => setStatus(prev => (prev?.state === 'known' && prev.source === 'this_session' ? prev : s));
    void loadPhotoConsentStatus(patientId).then(s => { if (live) keepConfirmed(s); }, () => { if (live) keepConfirmed({ state: 'unknown' }); });
    return () => { live = false; };
  }, [patientId]);

  const ensure = useCallback((go: () => void) => {
    if (consentIsKnown(statusRef.current)) { go(); return; }
    setAsking({ go });
  }, []);

  const confirm = () => {
    const go = asking?.go;
    if (patientId) {
      const at = new Date().toISOString();
      rememberConsentConfirmed(patientId, at);
      const known: PhotoConsentStatus = { state: 'known', since: at, source: 'this_session' };
      statusRef.current = known;
      setStatus(known);
    }
    setAsking(null);
    go?.();
  };

  const sheet = asking ? (
    <PhotoConsentSheet status={status} onCancel={() => setAsking(null)} onConfirm={confirm} />
  ) : null;

  const grantedNow = useCallback(() => consentIsKnown(statusRef.current), []);

  return { status, granted: consentIsKnown(status), grantedNow, ensure, sheet };
}

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const PhotoConsentSheet: React.FC<{
  status: PhotoConsentStatus | null;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ status, onCancel, onConfirm }) => {
  const [ticked, setTicked] = useState(false);
  const declined = status?.state === 'declined' ? status : null;
  const declinedOn = declined ? fmtDate(declined.declinedAt) : '';
  return (
    <Sheet onClose={onCancel} label="Consent for clinical photography" size="md" closeOnBackdrop={false} hasUnsavedInput={false} zClassName="z-[70]">
      <div className="p-4 space-y-3" data-testid="wound-photo-consent">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-gray-900 flex items-center gap-2">
            <Camera className="w-4 h-4 text-teal-600" /> Consent for clinical photography
          </h3>
          <button type="button" onClick={onCancel} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        {declined ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 flex gap-2" data-testid="wound-photo-consent-declined">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <p>
              Consent to clinical photography was <strong>declined</strong>
              {declinedOn ? <> on <strong>{declinedOn}</strong></> : null} ({SOURCE_LABEL[declined.source]}).
              Do not photograph the wound unless the patient (or guardian) has now consented.
            </p>
          </div>
        ) : (
          <p className="text-sm text-gray-600">
            The photo is kept in this patient's record. This is asked once for the patient: it is remembered with the photo.
          </p>
        )}
        <label className="flex items-start gap-2 text-sm text-gray-800">
          <input type="checkbox" className="mt-1" checked={ticked} onChange={e => setTicked(e.target.checked)} data-testid="wound-photo-consent-tick" />
          <span>
            {declined
              ? 'New consent to clinical photography was obtained from the patient (or guardian).'
              : 'The patient (or guardian) consented to clinical photography.'}
          </span>
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="px-3 py-2 text-sm rounded-lg border">Cancel</button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!ticked}
            className="px-4 py-2 text-sm rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white"
          >
            Continue
          </button>
        </div>
      </div>
    </Sheet>
  );
};
