/**
 * Small shared pieces of the substance-use Monitoring and Analytics tabs.
 */
import type { ReactNode } from 'react';
import { AlertTriangle, Lock } from 'lucide-react';
import type { RedFlag, DueStatus } from '../services/monitoringRules';

/** yyyy-MM-ddTHH:mm in local time, for datetime-local inputs. */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fromLocalInput(s: string): Date {
  return s ? new Date(s) : new Date(NaN);
}

/** A number from a text box; undefined when blank or not a number. */
export function numOrUndef(s: string): number | undefined {
  if (s.trim() === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function fmtTime(d: Date | string | undefined): string {
  if (!d) return '';
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? '' : x.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export const severityChip = (s: string) =>
  s === 'severe' ? 'bg-red-100 text-red-800' : s === 'moderate' ? 'bg-amber-100 text-amber-800' : s === 'mild' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700';

export function DueBadge({ status, minutesLate, dueAt }: { status: DueStatus; minutesLate: number; dueAt: Date }) {
  const t = dueAt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (status === 'overdue') return <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-red-600 text-white">Overdue {minutesLate} min</span>;
  if (status === 'due_soon') return <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">Due {t}</span>;
  return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700">Next {t}</span>;
}

export function RedFlagList({ flags, compact = false }: { flags: RedFlag[]; compact?: boolean }) {
  if (!flags.length) return null;
  return (
    <ul className="space-y-1.5">
      {flags.map(f => (
        <li key={f.id} className={`rounded-lg border px-3 py-2 text-sm ${f.severity === 'critical' ? 'border-red-300 bg-red-50 text-red-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
          <div className="flex items-start gap-2">
            <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />
            <div>
              <span className="font-semibold">{f.severity === 'critical' ? 'CRITICAL: ' : 'Red flag: '}{f.label}</span>
              {!compact && <div className="text-xs mt-0.5">{f.action}</div>}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ConfidentialityNotice() {
  return (
    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-start gap-3 text-sm text-slate-700">
      <Lock size={18} className="flex-shrink-0 mt-0.5 text-slate-500" />
      <div>
        <strong>Confidential:</strong> substance-use information is especially sensitive. View it only for this patient's care, do not discuss it
        within earshot of others, and share it only with clinicians involved in their care or with the patient's consent.
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-gray-700">{label}</span>
      {hint && <span className="block text-xs text-gray-500">{hint}</span>}
      <div className="mt-1">{children}</div>
    </label>
  );
}

export const inputCls = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:ring-2 focus:ring-purple-500 focus:border-purple-500';

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="rounded-lg border bg-white p-3">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="text-2xl font-bold text-gray-900">{value}</div>
      {sub && <div className="text-xs text-gray-500">{sub}</div>}
    </div>
  );
}
