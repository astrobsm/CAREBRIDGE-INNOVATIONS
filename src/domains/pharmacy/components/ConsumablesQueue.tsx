/**
 * The in-hospital pharmacy's consumables queue: every consumable request,
 * with a "Dispensed" tick per line (the request's status follows). A line a
 * doctor marked "patient buying outside" is flagged and not counted as to
 * dispense. Filters: to dispense / dispensed / cancelled / all.
 */
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { Package, Search, User as UserIcon } from 'lucide-react';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { usePatientMap } from '../../../services/patientHooks';
import { matchesQueueFilter as matchesFilter, toDispense, type QueueFilter as Filter } from '../../consumables/requests';
import { unitText } from '../../consumables/catalogue';
import { dispenseConsumableLine } from '../../consumables/service';
import type { ConsumableRequest } from '../../consumables/types';
import { patientFullName } from '../../../utils/patientName';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'to_dispense', label: 'To dispense' }, { id: 'dispensed', label: 'Dispensed' }, { id: 'cancelled', label: 'Cancelled' }, { id: 'all', label: 'All' },
];

const STATUS_STYLE: Record<ConsumableRequest['status'], string> = {
  pending: 'bg-amber-100 text-amber-800', partially_dispensed: 'bg-sky-100 text-sky-800', dispensed: 'bg-green-100 text-green-800', cancelled: 'bg-gray-100 text-gray-600',
};
const STATUS_LABEL: Record<ConsumableRequest['status'], string> = {
  pending: 'Pending', partially_dispensed: 'Partly dispensed', dispensed: 'Dispensed', cancelled: 'Cancelled',
};

/** `patientId`: only this patient's requests (the Pharmacy page opened from the patient). */
export default function ConsumablesQueue({ patientId }: { patientId?: string } = {}) {
  const { user } = useAuth();
  const patientMap = usePatientMap();
  const requests = useLiveQuery(() => (patientId
    ? db.consumableRequests.where('patientId').equals(patientId).reverse().sortBy('createdAt')
    : db.consumableRequests.orderBy('createdAt').reverse().limit(500).toArray()), [patientId]);
  const [filter, setFilter] = useState<Filter>('to_dispense');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const shown = useMemo(() => (requests ?? []).filter(r => {
    if (patientId && r.patientId !== patientId) return false;
    if (!matchesFilter(r, filter)) return false;
    if (!search.trim()) return true;
    const p = patientMap.get(r.patientId);
    const hay = `${p?.firstName ?? ''} ${p?.lastName ?? ''} ${p?.hospitalNumber ?? ''} ${r.lines.map(l => l.name).join(' ')}`.toLowerCase();
    return hay.includes(search.trim().toLowerCase());
  }), [requests, filter, search, patientMap]);

  const tick = async (r: ConsumableRequest, lineId: string, dispensed: boolean) => {
    if (!user) return;
    setBusy(`${r.id}|${lineId}`);
    try { await dispenseConsumableLine(r.id, lineId, dispensed, user); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not update'); }
    finally { setBusy(null); }
  };

  return (
    <div className="space-y-3">
      <div className="card p-3 sm:p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} className="input pl-10" placeholder="Search patient or item…" />
        </div>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map(f => (
            <button key={f.id} type="button" onClick={() => setFilter(f.id)}
              className={`px-3 py-2 rounded-lg border text-sm ${filter === f.id ? 'border-violet-600 bg-violet-50 text-violet-800' : 'border-gray-200'}`}>{f.label}</button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="card p-8 text-center text-sm text-gray-500"><Package className="w-8 h-8 mx-auto mb-2 text-gray-300" />No consumable requests here.</div>
      ) : shown.map(r => {
        const p = patientMap.get(r.patientId);
        const left = toDispense(r).length;
        const outside = r.lines.filter(l => l.sourcing === 'outside').length;
        return (
          <div key={r.id} className={`card p-3 sm:p-4 space-y-2 ${r.status === 'cancelled' ? 'opacity-60' : ''}`}>
            <div className="flex flex-wrap items-center gap-2">
              <UserIcon className="w-4 h-4 text-gray-400" />
              <p className="font-medium text-gray-900">{p ? patientFullName(p) : 'Unknown patient'}</p>
              {p?.hospitalNumber && <span className="text-xs text-gray-500">{p.hospitalNumber}</span>}
              <span className={`text-xs rounded-full px-2 py-0.5 ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
              {left > 0 && <span className="text-xs rounded-full px-2 py-0.5 bg-amber-50 text-amber-900 border border-amber-200">{left} to dispense</span>}
              {outside > 0 && <span className="text-xs rounded-full px-2 py-0.5 bg-orange-100 text-orange-800">{outside} buying outside</span>}
            </div>
            <p className="text-xs text-gray-600">{format(new Date(r.createdAt), 'd MMM yyyy, HH:mm')}{r.requestedByName ? ` · requested by ${r.requestedByName}` : ''}{r.notes ? ` · ${r.notes}` : ''}</p>
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-100">
              {r.lines.map(l => {
                const out = l.sourcing === 'outside';
                return (
                  <li key={l.id} className={`flex items-center gap-3 px-3 py-2 ${out ? 'bg-orange-50' : ''}`}>
                    <span className="flex-1 min-w-0 text-sm">
                      <span className={out ? 'text-gray-500' : 'text-gray-900 font-medium'}>{l.name}{l.variant ? ` ${l.variant}` : ''}</span>
                      <span className="text-gray-600"> × {unitText(l.quantity, l.unit)}</span>
                      {l.note && <span className="block text-xs text-gray-500">{l.note}</span>}
                      {out && <span className="block text-xs font-semibold text-orange-800">Patient buying outside — do not dispense{l.sourcingMarkedByName ? ` (${l.sourcingMarkedByName})` : ''}</span>}
                      {l.dispensed && <span className="block text-xs text-green-700">Dispensed{l.dispensedAt ? ` ${format(new Date(l.dispensedAt), 'd MMM HH:mm')}` : ''}{l.dispensedByName ? ` by ${l.dispensedByName}` : ''}</span>}
                    </span>
                    {!out && r.status !== 'cancelled' && (
                      <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
                        <input type="checkbox" className="h-5 w-5 rounded border-gray-300" checked={!!l.dispensed} disabled={busy === `${r.id}|${l.id}`}
                          onChange={e => void tick(r, l.id, e.target.checked)} />
                        Dispensed
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
            {r.status === 'cancelled' && r.cancelledReason && <p className="text-xs text-gray-600">Cancelled{r.cancelledByName ? ` by ${r.cancelledByName}` : ''}: {r.cancelledReason}</p>}
          </div>
        );
      })}
    </div>
  );
}
