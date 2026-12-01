/**
 * "Admission plan awaiting review" on the patient page and on each admission
 * card: who it waits for and how far the review has got. Doctors get
 * "Review now"; others "View". Once approved it shows a quiet link (cards
 * only). An active admission with no plan (admitted before this feature)
 * offers doctors "Draft admission plan".
 */
import { useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { ClipboardCheck } from 'lucide-react';
import { db } from '../../../../database';
import { useAuth } from '../../../../contexts/AuthContext';
import type { Admission } from '../../../../types';
import { admissionPlanHref, awaitingReview, fmtDay, planForAdmission, reviewProgress } from '../admissionPlan';
import { canReviewAdmissionPlan, ensureAdmissionPlan } from '../service';

interface Props {
  /** The patient page: the plan of the patient's active admission. */
  patientId?: string;
  /** An admission card. */
  admission?: Admission;
  compact?: boolean;
  className?: string;
}

export default function AdmissionPlanBanner({ patientId, admission, compact, className = '' }: Props) {
  const { user } = useAuth();
  const doctor = canReviewAdmissionPlan(user);
  const [busy, setBusy] = useState(false);
  const pid = admission?.patientId ?? patientId;
  const data = useLiveQuery(async () => {
    if (!pid) return null;
    const [plans, admissions] = await Promise.all([
      db.treatmentPlans.where('patientId').equals(pid).toArray(),
      admission ? Promise.resolve([admission]) : db.admissions.where('patientId').equals(pid).toArray(),
    ]);
    const active = admission ?? admissions.find(a => a.status === 'active');
    return { active, plan: active ? planForAdmission(plans, active.id) : undefined };
  }, [pid, admission?.id, admission?.status]);

  if (!data?.active || data.active.status !== 'active') return null;
  const { active, plan } = data;

  if (!plan) {
    if (!compact || !doctor) return null;
    const draft = async (e: MouseEvent) => {
      e.stopPropagation();
      if (!user) return;
      setBusy(true);
      try {
        await ensureAdmissionPlan(active, user);
        toast.success('Admission plan drafted for review');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'The admission plan could not be drafted');
      } finally { setBusy(false); }
    };
    return (
      <div className={className}>
        <button type="button" onClick={draft} disabled={busy} className="text-xs px-2.5 py-1.5 rounded-lg border border-sky-300 text-sky-800 disabled:opacity-50">
          Draft admission plan
        </button>
      </div>
    );
  }

  if (!awaitingReview(plan)) {
    if (!compact) return null;
    const r = plan.admissionReview;
    return (
      <div className={className} onClick={e => e.stopPropagation()}>
        <Link to={admissionPlanHref(plan.id)} className="inline-flex items-center gap-1 text-sm text-emerald-700 hover:text-emerald-800">
          <ClipboardCheck size={14} aria-hidden="true" /> Admission plan approved{r?.approvedByName ? ` by ${r.approvedByName}` : ''}{r?.approvedAt ? `, ${fmtDay(r.approvedAt)}` : ''}
        </Link>
      </div>
    );
  }

  const p = reviewProgress(plan.admissionReview!);
  return (
    <div className={`rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 flex flex-wrap items-center gap-2 ${className}`}
      role="status" data-testid="admission-plan-banner" onClick={e => e.stopPropagation()}>
      <ClipboardCheck size={compact ? 16 : 18} className="text-amber-700 flex-shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className={`${compact ? 'text-xs' : 'text-sm'} font-semibold text-amber-900`}>Admission plan awaiting review</p>
        <p className="text-xs text-amber-800">
          {p.decided} of {p.total} item{p.total === 1 ? '' : 's'} decided · {doctor ? 'continue, modify or stop each, then approve' : 'awaiting the admitting doctor'}
        </p>
      </div>
      <Link to={admissionPlanHref(plan.id)} className={`text-xs px-2.5 py-1.5 rounded-lg whitespace-nowrap ${doctor ? 'bg-amber-600 text-white' : 'border border-amber-500 text-amber-900'}`}>
        {doctor ? 'Review now' : 'View'}
      </Link>
    </div>
  );
}
