/** The practice's home-care settings (kept on this device): payment details, terms and the safeguarding lead. */
import { useState } from 'react';
import toast from 'react-hot-toast';
import { Sheet } from '../../../components/motion';
import { saveSettings } from '../settings';
import { FEE_BASIS_LABEL, type FeeBasis, type HomeCareSettings } from '../types';
import { Area, Num, Select, Text, btnPrimary } from './ui';

export default function SettingsSheet({ open, onClose, settings, onSaved }: {
  open: boolean; onClose: () => void; settings: HomeCareSettings; onSaved: (s: HomeCareSettings) => void;
}) {
  const [s, setS] = useState(settings);
  const set = (patch: Partial<HomeCareSettings>) => setS(prev => ({ ...prev, ...patch }));
  return (
    <Sheet open={open} onClose={onClose} label="Home-care settings" size="md">
      <div className="p-4 space-y-3" data-testid="hc-settings">
        <h2 className="text-lg font-bold">Home-care settings</h2>
        <p className="text-xs text-gray-600">Kept on this device. They appear on the patient's link, the agreement and the PDFs.</p>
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
        <p className="text-sm font-semibold pt-2">Defaults and terms</p>
        <div className="grid grid-cols-2 gap-2">
          <Num label="Coordination fee (₦)" value={s.defaultCoordinationFee} onChange={v => set({ defaultCoordinationFee: v ?? 0 })} />
          <Select label="Charged" value={s.defaultCoordinationBasis} options={(Object.keys(FEE_BASIS_LABEL) as FeeBasis[]).map(b => ({ id: b, label: FEE_BASIS_LABEL[b] }))} onChange={v => set({ defaultCoordinationBasis: v })} />
          <Num label="Visit cancellation notice (hours)" value={s.visitCancellationHours} onChange={v => set({ visitCancellationHours: v ?? 24 })} />
          <Num label="Notice to end (days)" value={s.terminationNoticeDays} onChange={v => set({ terminationNoticeDays: v ?? 7 })} />
          <Num label="Refund within (days)" value={s.refundDays} onChange={v => set({ refundDays: v ?? 14 })} />
          <Text label="Emergency number" value={s.emergencyNumber} onChange={v => set({ emergencyNumber: v })} />
        </div>
        <Text label="Complaints go to" value={s.complaintsContact} onChange={v => set({ complaintsContact: v })} />
        <Text label="Disputes heard in (state)" value={s.disputeVenue} onChange={v => set({ disputeVenue: v })} />
        <p className="text-sm font-semibold pt-2">Safeguarding (children and vulnerable adults)</p>
        <Text label="Named safeguarding lead" value={s.safeguardingLead} onChange={v => set({ safeguardingLead: v })} />
        <Text label="Safeguarding lead's phone" inputMode="tel" value={s.safeguardingPhone} onChange={v => set({ safeguardingPhone: v })} />
        <button type="button" className={btnPrimary} onClick={() => { saveSettings(s); onSaved(s); toast.success('Settings saved'); onClose(); }}>Save settings</button>
      </div>
    </Sheet>
  );
}
