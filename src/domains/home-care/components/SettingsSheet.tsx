/**
 * The practice's home-care settings, shared by every device of the hospital:
 * payment details, terms and the safeguarding lead. Only members who may
 * manage home care change them (the server refuses anyone else); everyone
 * else reads them. Shows who changed them last and when.
 *
 * Before a shared copy exists, a device that kept its own settings offers
 * "Use this device's settings for everyone", after asking the cloud that
 * nobody has shared settings meanwhile (a device's old copy never silently
 * replaces the shared one).
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { AsyncButton, Sheet } from '../../../components/motion';
import { sameSettings } from '../settings';
import { cloudSharedSettings, saveSharedSettings, useSharedSettings } from '../settingsService';
import { FEE_BASIS_LABEL, type FeeBasis, type HomeCareSettings } from '../types';
import { Area, Num, Select, Text, btn, btnPrimary } from './ui';

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' }) : '');

export default function SettingsSheet({ open, onClose, hospitalId, actor, canManage, onSaved }: {
  open: boolean; onClose: () => void; hospitalId?: string | null; actor: { id: string; name: string }; canManage: boolean;
  onSaved?: (s: HomeCareSettings) => void;
}) {
  const shared = useSharedSettings(hospitalId);
  const [s, setS] = useState(shared.settings);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState<'save' | 'device' | null>(null);
  // Another device's change arriving while the sheet is open replaces an untouched form.
  useEffect(() => { if (!touched) setS(shared.settings); }, [shared.settings, touched]);
  const set = (patch: Partial<HomeCareSettings>) => { setTouched(true); setS(prev => ({ ...prev, ...patch })); };
  const ro = !canManage;

  const save = async (values: HomeCareSettings, key: 'save' | 'device') => {
    setBusy(key);
    try {
      let prev = shared.shared;
      if (!prev) {
        // Nothing shared on this device yet: make sure the cloud has nothing either.
        try { prev = await cloudSharedSettings(shared.id); }
        catch (err) { throw new Error(`Could not check the shared settings: ${err instanceof Error ? err.message : String(err)}`); }
        if (prev) {
          setTouched(false);
          toast('Shared settings already exist (from another device). They are shown now: check them and save again if needed.');
          return;
        }
      }
      const rec = await saveSharedSettings(values, { hospitalId, actor, prev });
      setTouched(false);
      onSaved?.(rec.settings);
      toast.success(key === 'device' ? 'This device\'s settings are now used by everyone' : 'Settings saved for everyone');
      onClose();
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not save the settings'); } finally { setBusy(null); }
  };

  const device = shared.device;
  const offerDevice = !shared.loading && !shared.shared && !!device && canManage;
  return (
    <Sheet open={open} onClose={onClose} label="Home-care settings" size="md">
      <div className="p-4 space-y-3" data-testid="hc-settings">
        <h2 className="text-lg font-bold">Home-care settings</h2>
        <p className="text-xs text-gray-600">Shared by every device of the practice. They appear on the patient's link, the agreement and the PDFs.</p>
        {shared.shared
          ? <p className="text-xs text-gray-700" data-testid="hc-settings-changed">Last changed by {shared.shared.updatedByName || 'a team member'} on {when(shared.shared.updatedAt)}.</p>
          : !shared.loading && <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">Not shared yet: each device still uses its own settings.{canManage ? ' Saving here shares them with everyone.' : ' A coordinator or administrator can share them.'}</p>}
        {offerDevice && device && (
          <div className="rounded-lg border border-teal-200 bg-teal-50 p-2 space-y-2 text-sm" data-testid="hc-settings-use-device">
            <p>This device has its own settings{!sameSettings(device, s) ? ' (different from the form below)' : ''}.</p>
            <AsyncButton type="button" className={btn} busy={busy === 'device'} disabled={!!busy} onClick={() => void save(device, 'device')} workingLabel="Checking…">
              Use this device's settings for everyone
            </AsyncButton>
          </div>
        )}
        {ro && <p className="text-xs text-gray-600">Only a coordinator, clinician or administrator can change these.</p>}
        <fieldset disabled={ro} className="space-y-3">
          <Text label="Practice name" value={s.practiceName} onChange={v => set({ practiceName: v })} />
          <Text label="Address" value={s.practiceAddress} onChange={v => set({ practiceAddress: v })} />
          <div className="grid grid-cols-2 gap-2">
            <Text label="Phone" inputMode="tel" value={s.practicePhone} onChange={v => set({ practicePhone: v })} />
            <Text label="WhatsApp" inputMode="tel" value={s.practiceWhatsApp} onChange={v => set({ practiceWhatsApp: v })} />
          </div>
          <Text label="Email" value={s.practiceEmail} onChange={v => set({ practiceEmail: v })} />
          <p className="text-sm font-semibold pt-2">Payment instructions</p>
          <Text label="Bank" value={s.bankName} onChange={v => set({ bankName: v })} />
          <Text label="Account name" value={s.accountName} onChange={v => set({ accountName: v })} />
          <Text label="Account number" inputMode="numeric" value={s.accountNumber} onChange={v => set({ accountNumber: v })} />
          <Area label="Payment note" value={s.paymentNote} onChange={v => set({ paymentNote: v })} rows={2} />
          <Num label="Home assessment fee (₦)" value={s.assessmentFee} onChange={v => set({ assessmentFee: v ?? 0 })} testId="hc-settings-assessment-fee"
            help="Shown to every family right after they send the online application, with the account above. 0 = no fee." />
          <p className="text-sm font-semibold pt-2">Defaults and terms</p>
          <div className="grid grid-cols-2 gap-2">
            <Num label="Coordination fee (₦)" value={s.defaultCoordinationFee} onChange={v => set({ defaultCoordinationFee: v ?? 0 })} />
            <Select label="Charged" value={s.defaultCoordinationBasis} options={(Object.keys(FEE_BASIS_LABEL) as FeeBasis[]).map(b => ({ id: b, label: FEE_BASIS_LABEL[b] }))} onChange={v => set({ defaultCoordinationBasis: v })} />
            <Num label="Visit cancellation notice (hours)" value={s.visitCancellationHours} onChange={v => set({ visitCancellationHours: v ?? 12 })} />
            <Num label="Notice to end (days)" value={s.terminationNoticeDays} onChange={v => set({ terminationNoticeDays: v ?? 7 })} />
            <Num label="Refund within (days)" value={s.refundDays} onChange={v => set({ refundDays: v ?? 14 })} />
            <Text label="Emergency number" value={s.emergencyNumber} onChange={v => set({ emergencyNumber: v })} />
          </div>
          <Text label="Complaints go to" value={s.complaintsContact} onChange={v => set({ complaintsContact: v })} />
          <Text label="Disputes heard in (city, state)" value={s.disputeVenue} onChange={v => set({ disputeVenue: v })} />
          <p className="text-sm font-semibold pt-2">Safeguarding (children and vulnerable adults)</p>
          <Text label="Named safeguarding lead" value={s.safeguardingLead} onChange={v => set({ safeguardingLead: v })} />
          <Text label="Safeguarding lead's phone" inputMode="tel" value={s.safeguardingPhone} onChange={v => set({ safeguardingPhone: v })} />
        </fieldset>
        {canManage
          ? <AsyncButton type="button" className={btnPrimary} busy={busy === 'save'} disabled={!!busy} onClick={() => void save(s, 'save')} workingLabel="Saving…">Save for everyone</AsyncButton>
          : <button type="button" className={btn} onClick={onClose}>Close</button>}
      </div>
    </Sheet>
  );
}
