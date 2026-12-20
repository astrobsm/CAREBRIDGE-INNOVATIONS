/**
 * A clerking write-up laid out for scanning: a bold caption per section,
 * bold lead-ins, plain labels with bold values, and room between lines.
 * The text itself is never changed — see clerking/readable.ts.
 */
import React, { useMemo, useState } from 'react';
import { readableClerking, type ReadableLine, type Run } from '../../clerking/readable';

const RunsView: React.FC<{ runs: Run[] }> = ({ runs }) => (
  <>{runs.map((r, i) => (r.strong ? <strong key={i} className="font-semibold text-gray-900">{r.text}</strong> : <React.Fragment key={i}>{r.text}</React.Fragment>))}</>
);

const LineView: React.FC<{ line: ReadableLine }> = ({ line }) => {
  const bullet = line.bullet ? 'relative pl-4' : '';
  const dot = line.bullet ? <span className="absolute left-0 text-gray-400" aria-hidden="true">•</span> : null;
  if (line.kind === 'text') return <p className={bullet}>{dot}<RunsView runs={line.runs} /></p>;
  return (
    <p className={bullet}>
      {dot}
      {line.lead && (
        <strong className="font-bold text-emerald-900">{line.lead}{line.fields.length ? <span className="font-normal text-gray-400"> — </span> : null}</strong>
      )}
      {line.fields.map((f, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span className="text-gray-300" aria-hidden="true"> · </span>}
          <span>
            {f.label && <span className="text-gray-600">{f.label}: </span>}
            <RunsView runs={f.value} />
          </span>
        </React.Fragment>
      ))}
    </p>
  );
};

interface Props {
  text?: string | null;
  /** Show the first section only, with a button for the rest. */
  collapsible?: boolean;
  className?: string;
  /** Shown when there is no text. */
  empty?: React.ReactNode;
}

export const ReadableClerking: React.FC<Props> = ({ text, collapsible, className = '', empty = null }) => {
  const sections = useMemo(() => readableClerking(text), [text]);
  const [open, setOpen] = useState(false);
  if (!sections.length) return <>{empty}</>;
  const folded = collapsible && !open && sections.length > 1;
  const shown = folded ? sections.slice(0, 1) : sections;

  return (
    <div className={`text-[13.2px] leading-[1.75] text-gray-700 space-y-3 ${className}`} data-testid="readable-clerking">
      {shown.map((sec, i) => (
        <section key={i} className="space-y-1.5">
          {sec.title && (
            <h4 className="text-[14.5px] font-bold text-emerald-900 border-l-4 border-emerald-500 pl-2 leading-snug">{sec.title}</h4>
          )}
          {sec.lines.map((l, j) => <LineView key={j} line={l} />)}
        </section>
      ))}
      {collapsible && sections.length > 1 && (
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
          className="text-[13px] font-semibold text-emerald-700 hover:text-emerald-900 underline-offset-2 hover:underline">
          {open ? 'Show less' : `Show the full write-up (${sections.length - 1} more section${sections.length === 2 ? '' : 's'})`}
        </button>
      )}
    </div>
  );
};

export default ReadableClerking;
