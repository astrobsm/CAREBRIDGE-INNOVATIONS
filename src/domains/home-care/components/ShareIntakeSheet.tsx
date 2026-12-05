/**
 * Share one of the two open links: copy it, send it on WhatsApp with an
 * invitation, show its QR code, or print a one-page flyer with the QR.
 *
 * The QR image comes from the same free QR service the booking share page
 * already uses (no new dependency); the link itself carries nothing secret.
 */
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, MessageCircle, Printer } from 'lucide-react';
import { Sheet } from '../../../components/motion';
import { copyText } from '../../review-share/components/ShareForReviewSheet';
import { EMERGENCY_NOTICE, FEES_EXCLUSION_NOTICE, WHAT_HAPPENS_NEXT } from '../intake';
import { homeCareApplyLink, homeCareJoinLink } from '../route';
import { loadSettings } from '../settings';
import type { HomeCareSettings } from '../types';
import { applyInviteText, joinInviteText, qrCodeUrl, whatsAppUrl } from '../whatsapp';
import { btn, btnPrimary } from './ui';

export type IntakeLinkKind = 'apply' | 'join';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export const intakeLinkFor = (kind: IntakeLinkKind, origin: string) => (kind === 'apply' ? homeCareApplyLink(origin) : homeCareJoinLink(origin));

export function intakeInviteFor(kind: IntakeLinkKind, link: string, s: Pick<HomeCareSettings, 'practiceName' | 'practicePhone'>): string {
  return kind === 'apply' ? applyInviteText(link, { practiceName: s.practiceName, phone: s.practicePhone }) : joinInviteText(link, { practiceName: s.practiceName });
}

/** The printable flyer, as a whole HTML page. Every piece of text is escaped. */
export function intakeFlyerHtml(kind: IntakeLinkKind, link: string, s: Pick<HomeCareSettings, 'practiceName' | 'practicePhone' | 'practiceEmail' | 'practiceAddress'>): string {
  const apply = kind === 'apply';
  const title = apply ? 'Care at home' : 'Join our home care team';
  const lead = apply
    ? 'Nursing, wound care, physiotherapy and support at home, planned and supervised by our clinical team.'
    : 'Nurses, physiotherapists, carers, dietitians and other professionals: create your profile to be considered for home visits.';
  const steps = apply
    ? WHAT_HAPPENS_NEXT.map(x => `<li>${esc(x)}</li>`).join('')
    : ['Scan the code and fill in your profile (about 10 minutes).', 'We check your registration and may call your referees.', 'When a patient near you needs your skills, we contact you with the details.'].map(x => `<li>${esc(x)}</li>`).join('');
  const notes = apply
    ? `<p class="note">${esc(FEES_EXCLUSION_NOTICE)}</p><p class="note urgent">${esc(EMERGENCY_NOTICE)}</p>`
    : '<p class="note">We never ask for bank or ID details on this form.</p>';
  const contact = [s.practicePhone, s.practiceEmail, s.practiceAddress].filter(Boolean).map(x => esc(x as string)).join(' · ');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} — ${esc(s.practiceName)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
@page { size: A4; margin: 16mm; }
body { font-family: Arial, Helvetica, sans-serif; color: #111; text-align: center; margin: 0; }
h1 { font-size: 34px; margin: 8px 0 4px; color: #0f766e; }
h2 { font-size: 18px; margin: 0 0 12px; font-weight: normal; }
.lead { font-size: 16px; max-width: 520px; margin: 0 auto 16px; }
img { width: 260px; height: 260px; margin: 8px auto; display: block; }
.link { font-size: 15px; word-break: break-all; font-weight: bold; }
ol { text-align: left; max-width: 520px; margin: 16px auto; font-size: 14px; }
.note { font-size: 13px; max-width: 540px; margin: 8px auto; border: 1px solid #ccc; border-radius: 6px; padding: 8px; }
.urgent { border-color: #b91c1c; }
.contact { font-size: 14px; margin-top: 16px; }
</style></head><body>
<h2>${esc(s.practiceName)}</h2>
<h1>${esc(title)}</h1>
<p class="lead">${esc(lead)}</p>
<img src="${esc(qrCodeUrl(link, 520))}" alt="QR code for ${esc(link)}">
<p>Scan with your phone camera, or open:</p>
<p class="link">${esc(link)}</p>
<ol>${steps}</ol>
${notes}
<p class="contact">${contact}</p>
<script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 300); });</script>
</body></html>`;
}

export default function ShareIntakeSheet({ kind, onClose }: { kind: IntakeLinkKind; onClose: () => void }) {
  const settings = useMemo(() => loadSettings(), []);
  const link = intakeLinkFor(kind, window.location.origin);
  const text = intakeInviteFor(kind, link, settings);
  const [showQr, setShowQr] = useState(false);

  const printFlyer = () => {
    const w = window.open('', '_blank');
    if (!w) { toast.error('Allow pop-ups to print the flyer.'); return; }
    w.document.open();
    w.document.write(intakeFlyerHtml(kind, link, settings));
    w.document.close();
  };

  return (
    <Sheet open onClose={onClose} label={kind === 'apply' ? 'Share the application link' : 'Share the team sign-up link'}>
      <div className="p-4 space-y-3" data-testid={`hc-share-${kind}`}>
        <h2 className="text-lg font-bold">{kind === 'apply' ? 'Apply for home care — open link' : 'Join our home care team — open link'}</h2>
        <p className="text-sm text-gray-700">
          {kind === 'apply'
            ? 'Anyone with this link can apply. Nothing happens until a coordinator reviews the application and you do the needs assessment.'
            : 'Anyone with this link can send a profile. Nobody joins the team directory until a coordinator approves them.'}
        </p>
        <p className="rounded-lg bg-gray-50 border border-gray-200 p-2 text-sm break-all font-mono">{link}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${btn} inline-flex items-center gap-1`} onClick={() => void copyText(link).then(ok => (ok ? toast.success('Link copied') : toast.error('Could not copy — select the link and copy it')))}>
            <Copy size={16} /> Copy link
          </button>
          <a className={`${btnPrimary} inline-flex items-center gap-1`} href={whatsAppUrl(text)} target="_blank" rel="noreferrer"><MessageCircle size={16} /> WhatsApp invitation</a>
          <button type="button" className={btn} onClick={() => setShowQr(v => !v)}>{showQr ? 'Hide QR code' : 'Show QR code'}</button>
          <button type="button" className={`${btn} inline-flex items-center gap-1`} onClick={printFlyer}><Printer size={16} /> Print flyer</button>
        </div>
        {showQr && <img src={qrCodeUrl(link, 280)} alt="QR code of the link" className="mx-auto w-56 h-56 border rounded bg-white" />}
        <details className="text-sm">
          <summary className="cursor-pointer text-gray-700">The invitation text</summary>
          <pre className="whitespace-pre-wrap text-xs bg-gray-50 rounded p-2 mt-1">{text}</pre>
        </details>
      </div>
    </Sheet>
  );
}
