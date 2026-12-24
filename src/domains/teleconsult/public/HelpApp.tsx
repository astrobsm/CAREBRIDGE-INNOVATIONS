/**
 * /teleconsult/help — plain-words help for patients (no sign-in, no server
 * call). The words are in ../content/help.ts (DRAFT for the owner). Linked
 * from every page that uses PageShell: the booking page, the invitation
 * page (the booking page with ?invite=) and the private visit page.
 * Offline it still opens from this device's saved copy, like the other
 * /teleconsult pages (public/sw.js PUBLIC_PAGE_PATHS).
 */

import { AlertTriangle } from 'lucide-react';
import { HELP_BOOK_LINK, HELP_INTRO, HELP_SECTIONS, HELP_TITLE, helpText, type HelpSection } from '../content/help';
import { TELECONSULT_BOOK_PATH } from '../route';
import { PageShell } from './ui';

export const HELP_PAGE_TITLE = HELP_TITLE;

function Section({ s, emergency }: { s: HelpSection; emergency: string }) {
  const headingId = `tc-help-${s.id}`;
  const List = s.numbered ? 'ol' : 'ul';
  return (
    <section
      aria-labelledby={headingId}
      className={s.urgent ? 'rounded-xl border-2 border-red-600 bg-red-50 p-3 space-y-2 text-red-950' : 'rounded-xl border border-gray-200 p-3 space-y-2'}
      data-testid={headingId}
    >
      <h2 id={headingId} className="flex items-center gap-2 text-lg font-semibold">
        {s.urgent && <AlertTriangle size={20} className="flex-none text-red-700" aria-hidden="true" />}
        {s.title}
      </h2>
      {(s.text ?? []).map((t, i) => <p key={i} className="text-base leading-relaxed">{helpText(t, emergency)}</p>)}
      {s.items && s.items.length > 0 && (
        <List className={`${s.numbered ? 'list-decimal' : 'list-disc'} space-y-1.5 pl-6 text-base leading-relaxed`}>
          {s.items.map((t, i) => <li key={i}>{helpText(t, emergency)}</li>)}
        </List>
      )}
    </section>
  );
}

export default function HelpApp({ emergency = '112' }: { emergency?: string }) {
  return (
    <PageShell title={HELP_TITLE} help={false}>
      <div className="space-y-3" data-testid="tc-help">
        <p className="text-base leading-relaxed">{HELP_INTRO}</p>
        <nav aria-label="On this page" className="rounded-xl bg-gray-50 p-3">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {HELP_SECTIONS.map(s => (
              <li key={s.id}><a className="inline-flex min-h-[44px] items-center text-teal-800 underline" href={`#tc-help-${s.id}`}>{s.title}</a></li>
            ))}
          </ul>
        </nav>
        {HELP_SECTIONS.map(s => <Section key={s.id} s={s} emergency={emergency} />)}
        <a href={TELECONSULT_BOOK_PATH} className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-teal-700 px-4 font-semibold text-white" data-testid="tc-help-book-link">
          {HELP_BOOK_LINK}
        </a>
      </div>
    </PageShell>
  );
}
