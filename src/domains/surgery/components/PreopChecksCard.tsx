/**
 * The pre-op readiness card (preopChecks.ts): ready / not ready, each result
 * and safety check with its value and date. Flags only: it never blocks
 * booking or theatre (the theatre gate reads readiness.ts, not this).
 */
import { useState, type ReactElement } from 'react';
import { AlertTriangle, CheckCircle, ChevronDown, ChevronUp, MinusCircle, XCircle, HelpCircle } from 'lucide-react';
import type { PreopCheck, PreopChecks } from '../journey/preopChecks';

const ICON: Record<PreopCheck['status'], ReactElement> = {
  ok: <CheckCircle className="w-4 h-4 text-green-600 flex-shrink-0" aria-hidden />,
  check: <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0" aria-hidden />,
  stop: <XCircle className="w-4 h-4 text-red-600 flex-shrink-0" aria-hidden />,
  not_done: <HelpCircle className="w-4 h-4 text-red-500 flex-shrink-0" aria-hidden />,
  na: <MinusCircle className="w-4 h-4 text-gray-400 flex-shrink-0" aria-hidden />,
};

const STATUS_WORD: Record<PreopCheck['status'], string> = {
  ok: 'OK', check: 'To check', stop: 'Not ready', not_done: 'Not done', na: 'Not needed',
};

export const DraftRulesBadge = () => (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="preop-checks-draft">Draft rules</span>
);

/** One line: "Pre-op checks: ready" or "Pre-op checks: 3 to sort". */
export function preopChecksSummary(c: PreopChecks): string {
  const amber = c.checks.filter(x => x.status === 'check').length;
  return c.ready ? `Pre-op checks: ready${amber ? ` (${amber} to check)` : ''}` : `Pre-op checks: ${c.toSort.length} to sort${amber ? `, ${amber} to check` : ''}`;
}

export function PreopCheckList({ checks }: { checks: PreopCheck[] }) {
  return (
    <ul className="divide-y divide-gray-100" data-testid="preop-check-list">
      {checks.map(c => (
        <li key={c.id} className="flex items-start gap-2 py-1.5" data-testid={`preop-check-${c.id}`} data-status={c.status}>
          {ICON[c.status]}
          <span className="min-w-0">
            <span className="block text-sm font-medium text-gray-800">{c.label} <span className="font-normal text-xs text-gray-500">· {STATUS_WORD[c.status]}</span></span>
            <span className="block text-xs text-gray-600 break-words">{c.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function PreopChecksCard({ checks, title, defaultOpen, className = '' }: {
  checks: PreopChecks | null | undefined;
  /** e.g. the operation name and date. */
  title?: string;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  if (!checks) return null;
  return (
    <div className={`rounded-lg border ${checks.ready ? 'border-green-200 bg-green-50' : 'border-red-200 bg-red-50'} ${className}`} data-testid="preop-checks-card">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left" aria-expanded={open}>
        <span className="flex items-center gap-2 min-w-0">
          {checks.ready ? ICON.ok : ICON.stop}
          <span className="text-sm font-semibold text-gray-900 truncate">
            {title ? `${title} — ` : ''}{preopChecksSummary(checks)}
          </span>
          {checks.draft && <DraftRulesBadge />}
        </span>
        {open ? <ChevronUp className="w-4 h-4 flex-shrink-0" /> : <ChevronDown className="w-4 h-4 flex-shrink-0" />}
      </button>
      {open && (
        <div className="px-3 pb-2 bg-white/70 rounded-b-lg">
          <p className="pt-2 text-xs text-gray-500">Results within {checks.window.days} days ({checks.window.why}). These checks flag only; nothing here blocks theatre.</p>
          <PreopCheckList checks={checks.checks} />
        </div>
      )}
    </div>
  );
}
