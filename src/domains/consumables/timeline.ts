/**
 * Consumable requests on the patient timeline: one item per request, with
 * what was asked for, who asked, and how far the pharmacy has got. Pure.
 */
import { requestSummary } from './requests';
import type { ConsumableRequest } from './types';

const STATUS_TEXT: Record<ConsumableRequest['status'], string> = {
  pending: 'awaiting pharmacy', partially_dispensed: 'partly dispensed', dispensed: 'dispensed', cancelled: 'cancelled',
};

export function consumableTimelineItems(patientId: string, requests: ConsumableRequest[] = []) {
  return requests.map(r => {
    const outside = r.lines.filter(l => l.sourcing === 'outside').length;
    const allOutside = outside === r.lines.length;
    return {
      id: `consumables:${r.id}`,
      kind: 'consumables' as const,
      at: new Date(r.createdAt),
      title: `Consumables requested: ${requestSummary(r)}`,
      detail: [
        r.requestedByName && `By ${r.requestedByName}`,
        outside > 0 && (allOutside ? 'patient buying all outside' : `${outside} item${outside === 1 ? '' : 's'} bought outside`),
        r.notes,
        r.status === 'cancelled' && r.cancelledReason && `Cancelled: ${r.cancelledReason}`,
      ].filter(Boolean).join(' · ') || undefined,
      status: r.status === 'dispensed' && allOutside ? 'buying outside' : STATUS_TEXT[r.status],
      href: `/patients/${encodeURIComponent(patientId)}?tab=medications`,
    };
  });
}
