/**
 * "Team briefing" on a team link: the slideshow, read-only (no download). It
 * shows the copy staff devices last published and checks for a newer one
 * every minute while open.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Presentation } from 'lucide-react';
import { BriefingDeck } from '../components/BriefingDeck';
import type { Briefing } from '../types';
import { fetchLinkBriefing, type LinkKind } from './linkBriefingApi';

export const LINK_REFRESH_MS = 60_000;

const when = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export function LinkBriefingButton({ kind, token, pin, patientId }: { kind: LinkKind; token: string; pin: () => string; patientId?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [deck, setDeck] = useState<{ briefing: Briefing; publishedAt: string | null } | null>(null);
  const pinOf = useRef(pin);
  pinOf.current = pin;

  const load = useCallback(async (quiet: boolean) => {
    if (!quiet) { setBusy(true); setMessage(null); }
    const r = await fetchLinkBriefing(kind, token, pinOf.current(), patientId);
    if (!quiet) setBusy(false);
    if (!r.ok) { if (!quiet) { setMessage(r.message); setOpen(false); } return; }
    if (!r.briefing) { if (!quiet) { setMessage('No briefing has been shared for this patient yet. Ask the coordinator to open the patient in the app.'); setOpen(false); } return; }
    setDeck({ briefing: r.briefing, publishedAt: r.publishedAt });
    if (!quiet) setOpen(true);
  }, [kind, token, patientId]);

  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => { void load(true); }, LINK_REFRESH_MS);
    return () => clearInterval(t);
  }, [open, load]);

  return (
    <>
      <button type="button" className="w-full min-h-[48px] rounded-xl border-2 border-sky-300 bg-sky-50 px-3 py-2 font-semibold text-sky-900 inline-flex items-center justify-center gap-2"
        onClick={() => void load(false)} disabled={busy} data-testid="link-briefing-open">
        <Presentation size={20} /> {busy ? 'Opening the briefing…' : 'Team briefing'}
      </button>
      {message && <p className="text-sm text-gray-700" data-testid="link-briefing-message">{message}</p>}
      {open && deck && (
        <BriefingDeck briefing={deck.briefing} onClose={() => setOpen(false)}
          note={deck.publishedAt ? `shared ${when(deck.publishedAt)} · read-only` : 'read-only'} />
      )}
    </>
  );
}
