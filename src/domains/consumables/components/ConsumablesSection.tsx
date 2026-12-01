/**
 * The Consumables section of the patient's Medications tab: the patient's
 * requests (open ones first) with each line's state — awaiting the pharmacy,
 * dispensed, or bought outside — and "Request consumables" for doctors and
 * nurses. ?consumables=1 (the hub's quick action) opens the request sheet.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { Package, Plus } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { Sheet } from '../../../components/motion';
import { actorOf } from '../../clinical/services/clerkingService';
import { mayRequestConsumables, toDispense } from '../requests';
import { unitText } from '../catalogue';
import { cancelConsumableRequest } from '../service';
import type { ConsumableRequest } from '../types';
import ConsumableRequestForm from './ConsumableRequestForm';

interface Props {
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  requests: ConsumableRequest[];
}

const STATUS_STYLE: Record<ConsumableRequest['status'], string> = {
  pending: 'bg-amber-100 text-amber-800', partially_dispensed: 'bg-sky-100 text-sky-800', dispensed: 'bg-green-100 text-green-800', cancelled: 'bg-gray-100 text-gray-600',
};
const STATUS_LABEL: Record<ConsumableRequest['status'], string> = {
  pending: 'Awaiting pharmacy', partially_dispensed: 'Partly dispensed', dispensed: 'Done', cancelled: 'Cancelled',
};

export default function ConsumablesSection({ patientId, hospitalId, admissionId, requests }: Props) {
  const { user } = useAuth();
  const mayRequest = mayRequestConsumables(user ? actorOf(user) : null);
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState<ConsumableRequest | null>(null);
  const [reason, setReason] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get('consumables') !== '1') return;
    if (mayRequest) setOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('consumables');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, mayRequest]);

  const sorted = [...requests].sort((a, b) => {
    const openA = a.status === 'pending' || a.status === 'partially_dispensed' ? 0 : 1;
    const openB = b.status === 'pending' || b.status === 'partially_dispensed' ? 0 : 1;
    return openA - openB || b.createdAt.localeCompare(a.createdAt);
  });
  const shown = showAll ? sorted : sorted.slice(0, 5);

  const cancel = async () => {
    if (!user || !cancelling) return;
    try {
      await cancelConsumableRequest(cancelling.id, reason, user);
      toast.success('Request cancelled');
      setCancelling(null); setReason('');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not cancel'); }
  };

  return (
    <section className="rounded-xl border border-gray-200" aria-label="Consumables">
      <div className="px-4 pt-3 flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm font-semibold text-gray-900 flex items-center gap-2"><Package size={16} className="text-teal-600" /> Consumables <span className="font-normal text-gray-500">({requests.length})</span></p>
        {mayRequest && <button type="button" onClick={() => setOpen(true)} className="btn btn-secondary text-sm"><Plus size={16} /> Request consumables</button>}
      </div>
      {requests.length === 0 ? <p className="px-4 py-3 text-sm text-gray-500">No consumables requested. Cannulas, giving sets, syringes, NG tubes, dressings… go to the in-hospital pharmacy.</p> : (
        <ul className="divide-y divide-gray-100 mt-2">
          {shown.map(r => {
            const left = toDispense(r).length;
            return (
              <li key={r.id} className={`px-4 py-3 space-y-1 ${r.status === 'cancelled' ? 'opacity-60' : ''}`}>
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                  <span className={`rounded-full px-2 py-0.5 ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}{left > 0 && r.status !== 'pending' ? ` · ${left} left` : ''}</span>
                  <span>{format(new Date(r.createdAt), 'd MMM yyyy, HH:mm')}{r.requestedByName ? ` · ${r.requestedByName}` : ''}</span>
                </div>
                <ul className="text-sm space-y-0.5">
                  {r.lines.map(l => (
                    <li key={l.id} className="flex flex-wrap items-baseline gap-x-2">
                      <span className={r.status === 'cancelled' ? 'line-through text-gray-500' : 'text-gray-900'}>{l.name}{l.variant ? ` ${l.variant}` : ''}</span>
                      <span className="text-gray-600">× {unitText(l.quantity, l.unit)}</span>
                      {l.sourcing === 'outside'
                        ? <span className="text-xs rounded-full px-2 py-0.5 bg-orange-100 text-orange-800">Patient buying outside</span>
                        : l.dispensed ? <span className="text-xs rounded-full px-2 py-0.5 bg-green-100 text-green-800">Dispensed</span> : null}
                      {l.note && <span className="text-xs text-gray-500">({l.note})</span>}
                    </li>
                  ))}
                </ul>
                {r.notes && <p className="text-xs text-gray-600">{r.notes}</p>}
                {r.status === 'cancelled' && r.cancelledReason && <p className="text-xs text-gray-600">Cancelled{r.cancelledByName ? ` by ${r.cancelledByName}` : ''}: {r.cancelledReason}</p>}
                {mayRequest && (r.status === 'pending' || r.status === 'partially_dispensed') && (
                  <button type="button" onClick={() => { setCancelling(r); setReason(''); }} className="text-xs px-2.5 py-1.5 rounded-lg border border-red-300 text-red-700">Cancel request</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {sorted.length > 5 && (
        <button type="button" onClick={() => setShowAll(s => !s)} className="px-4 pb-3 text-sm text-sky-700">{showAll ? 'Show fewer' : `Show all ${sorted.length}`}</button>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} label="Request consumables" size="lg" scroll="content" closeOnBackdrop={false}>
        {() => <ConsumableRequestForm patientId={patientId} hospitalId={hospitalId} admissionId={admissionId} onDone={() => setOpen(false)} onCancel={() => setOpen(false)} />}
      </Sheet>
      <Sheet open={!!cancelling} onClose={() => setCancelling(null)} label="Cancel request" size="md">
        {() => (
          <div className="p-4 sm:p-6 space-y-3">
            <h2 className="text-lg font-bold text-gray-900">Cancel this request?</h2>
            <p className="text-sm text-gray-700">The request is kept, marked cancelled. Items already dispensed stay recorded.</p>
            <input value={reason} onChange={e => setReason(e.target.value)} className="input" placeholder="Reason (required), e.g. requested twice" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCancelling(null)} className="btn btn-ghost">Keep it</button>
              <button type="button" onClick={() => void cancel()} disabled={!reason.trim()} className="btn btn-danger">Cancel request</button>
            </div>
          </div>
        )}
      </Sheet>
    </section>
  );
}
