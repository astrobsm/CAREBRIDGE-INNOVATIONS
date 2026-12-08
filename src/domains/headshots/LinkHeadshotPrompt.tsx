/**
 * On a team member's link (invitation or visit), once the PIN has opened it:
 * ask the server whether the practice has their headshot, and if not, ask
 * for one. "Not now" lasts until the link is next opened. Best effort: if the
 * server cannot answer (offline, or the photo function is not installed yet)
 * nothing is shown.
 */
import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import HeadshotPrompt from './HeadshotPrompt';
import type { CompressHeadshot } from './HeadshotCapture';
import { headshotProblemInWords, shouldAskForHeadshot, type HeadshotPayload } from './headshotRules';

export type HeadshotLinkResult =
  | { ok: true; on_file: boolean }
  | { ok: false; error: string; detail?: string };

export interface HeadshotLinkApi {
  status: () => Promise<HeadshotLinkResult>;
  upload: (photo: HeadshotPayload) => Promise<HeadshotLinkResult>;
}

export const LINK_HEADSHOT_INTRO = 'The practice keeps a photo of everyone on the home-care team, so patients and families know who is coming and for your ID card. It takes a few seconds.';

export default function LinkHeadshotPrompt({ api, compress }: { api: HeadshotLinkApi; compress?: CompressHeadshot }) {
  const [onFile, setOnFile] = useState<boolean | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let live = true;
    api.status().then(r => { if (live && r && r.ok) setOnFile(r.on_file); }).catch(() => { /* not known: do not ask */ });
    return () => { live = false; };
  }, [api]);

  const save = async (p: HeadshotPayload): Promise<string | null> => {
    let r: HeadshotLinkResult;
    try { r = await api.upload(p); } catch { return 'No connection. Try again when you have signal.'; }
    if (r.ok) { setOnFile(true); setSaved(true); return null; }
    return headshotProblemInWords(r.error === 'bad_payload' ? (r.detail ?? '') : r.error);
  };

  if (saved) {
    return (
      <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-sm text-emerald-900" role="status" data-testid="headshot-saved">
        <CheckCircle2 size={18} aria-hidden="true" /> Thank you — your photo was saved.
      </p>
    );
  }
  if (!shouldAskForHeadshot({ onFile, dismissed })) return null;
  return <HeadshotPrompt intro={LINK_HEADSHOT_INTRO} onSave={save} onDismiss={() => setDismissed(true)} compress={compress} />;
}
