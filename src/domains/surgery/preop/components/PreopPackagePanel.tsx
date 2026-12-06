/**
 * The pre-op package in the Surgical workflow (section 5): investigations,
 * pre-op counselling, fasting, medicines, the post-op care plan, post-op
 * counselling and expectations, and the ONE consent. Every line is editable;
 * a template update is shown as a diff and applied only on request; the
 * investigations are requested only when the clinician presses the button.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import {
  ClipboardList, RefreshCw, Check, Pencil, Trash2, RotateCcw, Plus, FlaskConical, CalendarCheck, ShieldCheck, Printer, Ban, FileText, X, Smartphone,
} from 'lucide-react';
import { db } from '../../../../database';
import { useAuth } from '../../../../contexts/AuthContext';
import { Sheet } from '../../../../components/motion';
import FollowUpPlanner from '../../components/FollowUpPlanner';
import { actorName } from '../../journey/surgeryWrite';
import {
  acceptSection, addItem, editConsentSection, editItem, removeItem, restoreItem, revertItem, templateDiff,
} from '../packageOps';
import { consentState } from '../consentRecord';
import {
  applyPendingTemplate, buildPreopPackage, downloadBlankConsent, requestPackageInvestigations, savePreopPackage,
  signedConsentPdf, withdrawPatientConsent,
} from '../preopPackageService';
import { PACKAGE_SECTIONS, type PackageItem, type PackageSectionId, type PreopPackage } from '../types';
import ConsentSheet from './ConsentSheet';
import ConsentShareSheet from '../../../consent-share/components/ConsentShareSheet';
import { pendingConsentCount } from '../../../consent-share/consentShareService';
import { ImplantsInSituBanner } from '../../../clinical/components/stagedCare/PatientImplantsCard';
import { SurgicalFitnessButton } from '../../fitness/components/SurgicalFitnessButton';

const when = (iso?: string) => (iso ? format(new Date(iso), 'd MMM yyyy HH:mm') : '');

/** Open a stored PDF (data URL) in a new tab, as a blob: browsers refuse to navigate to data: URLs. */
async function openDataUrl(dataUrl: string) {
  const blob = await (await fetch(dataUrl)).blob();
  window.open(URL.createObjectURL(blob), '_blank', 'noopener');
}

export default function PreopPackagePanel({ surgeryId }: { surgeryId: string }) {
  const { user } = useAuth();
  const surgery = useLiveQuery(() => db.surgeries.get(surgeryId), [surgeryId]);
  const pkg = surgery?.preopPackage;
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [adding, setAdding] = useState<Record<string, string>>({});
  const [consentOpen, setConsentOpen] = useState(false);
  const [followUpsOpen, setFollowUpsOpen] = useState(false);
  const [editConsent, setEditConsent] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  // Consents the patient signed through a link, waiting for the surgeon's countersignature (cloud; 0 offline).
  const [linkPending, setLinkPending] = useState(0);
  const hasConsent = !!pkg?.consent;
  useEffect(() => {
    if (!hasConsent) return;
    let live = true;
    void pendingConsentCount(surgeryId).then(n => { if (live) setLinkPending(n); });
    return () => { live = false; };
  }, [surgeryId, hasConsent, shareOpen]);
  const diff = useMemo(() => (pkg?.pendingTemplate ? templateDiff(pkg, pkg.pendingTemplate) : null), [pkg]);
  const cs = consentState(pkg);
  const actor = user ? { id: user.id, name: actorName(user) } : null;

  const run = async (f: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await f(); if (ok) toast.success(ok); } catch (e) { console.error(e); toast.error(e instanceof Error ? e.message : 'Something went wrong'); } finally { setBusy(false); }
  };
  const save = (next: PreopPackage) => run(() => savePreopPackage(surgeryId, next));

  if (!surgery) return null;
  if (!pkg) {
    return (
      <div className="border rounded-lg p-4 bg-white" data-testid="preop-package">
        <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2"><ClipboardList className="w-4 h-4 text-blue-600" />Pre-op package</h3>
        <p className="text-xs text-gray-500 mt-1">Built automatically when the operation is booked. Build it now to see the investigations, counselling, post-op plan and consent.</p>
        <button type="button" disabled={busy} onClick={() => run(() => buildPreopPackage(surgeryId, { user }), 'Pre-op package built')}
          className="mt-3 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm disabled:opacity-50">Build the pre-op package</button>
      </div>
    );
  }

  const itemRow = (section: PackageSectionId, i: PackageItem) => {
    const key = `${section}|${i.id}`;
    const edited = i.source === 'template' && i.text !== i.templateText;
    return (
      <li key={i.id} className={`flex items-start gap-2 py-1 ${i.removed ? 'opacity-50 line-through' : ''}`}>
        <div className="flex-1 min-w-0">
          {editing === key ? (
            <div className="flex gap-2">
              <textarea value={draftText} onChange={e => setDraftText(e.target.value)} rows={2} className="flex-1 border rounded px-2 py-1 text-sm" />
              <button type="button" aria-label="Save line" onClick={() => { void save(editItem(pkg, section, i.id, draftText)); setEditing(null); }}><Check className="w-4 h-4 text-green-600" /></button>
              <button type="button" aria-label="Cancel" onClick={() => setEditing(null)}><X className="w-4 h-4" /></button>
            </div>
          ) : (
            <span className="text-sm text-gray-800">{i.text}</span>
          )}
          <div className="text-[11px] text-gray-500">
            {i.investigation?.requirement && <span className="mr-2 uppercase">{i.investigation.requirement.replace('_', ' ')}</span>}
            {i.why}{edited && <span className="ml-2 text-amber-700">edited</span>}{i.source === 'clinician' && <span className="ml-2 text-blue-700">added</span>}
          </div>
        </div>
        {editing !== key && !i.removed && (
          <button type="button" aria-label="Edit line" onClick={() => { setEditing(key); setDraftText(i.text); }}><Pencil className="w-3.5 h-3.5 text-gray-500" /></button>
        )}
        {edited && !i.removed && <button type="button" aria-label="Back to the template wording" onClick={() => save(revertItem(pkg, section, i.id))}><RotateCcw className="w-3.5 h-3.5 text-gray-500" /></button>}
        {i.removed
          ? <button type="button" aria-label="Restore line" onClick={() => save(restoreItem(pkg, section, i.id))}><RotateCcw className="w-3.5 h-3.5 text-gray-500" /></button>
          : <button type="button" aria-label="Remove line" onClick={() => save(removeItem(pkg, section, i.id))}><Trash2 className="w-3.5 h-3.5 text-red-500" /></button>}
      </li>
    );
  };

  return (
    <div className="border rounded-lg p-4 bg-white space-y-4" data-testid="preop-package">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2"><ClipboardList className="w-4 h-4 text-blue-600" />Pre-op package</h3>
          <p className="text-xs text-gray-500">
            Built {when(pkg.builtAt)}{pkg.builtByName ? ` by ${pkg.builtByName}` : ''}
            {pkg.moduleName ? ` from the ${pkg.moduleName} template` : ' from the general surgical template (no procedure template linked)'}
            {pkg.source.kind === 'clerking_plan' ? ' (booked from the clerking plan)' : ''}. Decision support: every line is editable.
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => run(async () => {
          const r = await buildPreopPackage(surgeryId, { user });
          toast(r.pending ? 'The template has changed: review the update below' : 'Up to date');
        })} className="text-xs border rounded px-2 py-1 flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" />Check for template updates</button>
      </div>

      {/* Surgical fitness: the investigations above, read against the planned procedure and anaesthesia. */}
      <SurgicalFitnessButton variant="compact" patientId={surgery.patientId} surgeryId={surgeryId} label="Surgical fitness assessment" />

      {/* Implants in situ (the patient's implant register): plan around a spacer, nail or expander. */}
      <ImplantsInSituBanner patientId={surgery.patientId} />

      {diff && pkg.pendingTemplate && (
        <div className="border border-amber-300 bg-amber-50 rounded p-3 text-sm space-y-2">
          <p className="font-semibold text-amber-900">The template has changed since this package was built. Your edits are kept.</p>
          {diff.added.length > 0 && <div><span className="text-xs font-semibold">New lines ({diff.added.length}):</span><ul className="list-disc pl-5 text-xs">{diff.added.map(a => <li key={a.item.id}>{a.item.text}</li>)}</ul></div>}
          {diff.removed.length > 0 && <div><span className="text-xs font-semibold">No longer suggested ({diff.removed.length}):</span><ul className="list-disc pl-5 text-xs">{diff.removed.map(a => <li key={a.item.id}>{a.item.text}</li>)}</ul></div>}
          {diff.editedKept.length > 0 && <p className="text-xs">Kept as you edited them: {diff.editedKept.length} line(s).</p>}
          {diff.consentChanged && <p className="text-xs">The consent text in the template changed{diff.consentHeld ? ' — your consent is edited or signed, so it is not replaced automatically.' : '.'}</p>}
          <div className="flex flex-wrap gap-2">
            {(diff.added.length > 0 || diff.removed.length > 0 || (diff.consentChanged && !diff.consentHeld)) && (
              <button type="button" disabled={busy} onClick={() => run(() => applyPendingTemplate(surgeryId), 'Updated from the template')} className="bg-amber-600 text-white rounded px-3 py-1 text-xs">Update from template</button>
            )}
            {diff.consentHeld && (
              <button type="button" disabled={busy} onClick={() => { if (window.confirm('Replace the consent with the template wording? A signed consent will need a new version signed.')) void run(() => applyPendingTemplate(surgeryId, { replaceConsent: true }), 'Consent replaced'); }}
                className="border border-amber-600 text-amber-800 rounded px-3 py-1 text-xs">Replace consent with the template</button>
            )}
          </div>
        </div>
      )}

      {PACKAGE_SECTIONS.map(meta => {
        const section = pkg.sections.find(s => s.id === meta.id) ?? { id: meta.id, items: [] };
        const groups = [...new Set(section.items.map(i => i.group ?? ''))];
        return (
          <section key={meta.id} className="border rounded-lg p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-gray-800">{meta.title} <span className="text-[11px] font-normal text-gray-500">({meta.audience === 'patient' ? 'for the patient' : 'for the team'})</span></h4>
              {section.accepted
                ? <span className="text-xs text-green-700 flex items-center gap-1"><Check className="w-3.5 h-3.5" />Accepted {when(section.accepted.at)}{section.accepted.byName ? ` by ${section.accepted.byName}` : ''}</span>
                : actor && <button type="button" onClick={() => save(acceptSection(pkg, meta.id, actor, new Date().toISOString()))} className="text-xs border border-green-600 text-green-700 rounded px-2 py-0.5">Accept</button>}
            </div>
            {groups.map(g => (
              <div key={g} className="mt-1">
                {g && <div className="text-xs font-semibold text-gray-600 mt-2">{g}</div>}
                <ul>{section.items.filter(i => (i.group ?? '') === g).map(i => itemRow(meta.id, i))}</ul>
              </div>
            ))}
            <div className="flex gap-2 mt-2">
              <input value={adding[meta.id] ?? ''} onChange={e => setAdding(a => ({ ...a, [meta.id]: e.target.value }))} placeholder="Add a line" className="flex-1 border rounded px-2 py-1 text-sm" />
              <button type="button" aria-label="Add line" onClick={() => { void save(addItem(pkg, meta.id, adding[meta.id] ?? '')); setAdding(a => ({ ...a, [meta.id]: '' })); }}><Plus className="w-4 h-4 text-blue-600" /></button>
            </div>
            {meta.id === 'investigations' && user && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" disabled={busy} onClick={() => run(async () => {
                  const r = await requestPackageInvestigations(surgeryId, user);
                  toast.success(r.requested ? `${r.requested} investigation(s) requested${r.skipped.length ? `; ${r.skipped.length} already requested` : ''}` : 'All of these are already requested');
                })} className="bg-blue-600 text-white rounded px-3 py-1 text-xs flex items-center gap-1 disabled:opacity-50"><FlaskConical className="w-3.5 h-3.5" />Request these investigations</button>
                {pkg.investigationRequest && <span className="text-xs text-gray-500">Requested {when(pkg.investigationRequest.at)} ({pkg.investigationRequest.codes.length} tests)</span>}
              </div>
            )}
            {meta.id === 'postop_counselling' && (
              <button type="button" onClick={() => setFollowUpsOpen(true)} className="mt-2 border border-green-600 text-green-700 rounded px-3 py-1 text-xs flex items-center gap-1"><CalendarCheck className="w-3.5 h-3.5" />Book follow-ups</button>
            )}
          </section>
        );
      })}

      <section className="border-2 border-blue-200 rounded-lg p-3" data-testid="preop-consent">
        <h4 className="text-sm font-semibold text-gray-800 flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-blue-600" />Written informed consent</h4>
        {!pkg.consent ? <p className="text-xs text-gray-500">No consent drafted for this operation.</p> : (
          <>
            <p className="text-xs text-gray-500">From the procedure review: {pkg.consent.procedureName}; {pkg.consent.patientRisks.length} risk(s) for this patient. One consent per operation.</p>
            {cs.current && (
              <p className="text-xs text-green-800 mt-1">Version {cs.current.version} signed {when(cs.current.signedAt)} — SHA-256 {cs.current.contentHash.slice(0, 16)}…</p>
            )}
            {cs.changedSinceSigning && <p className="text-xs text-red-700 mt-1">The consent changed after it was signed: the patient must sign a new version.</p>}
            {cs.withdrawnAt && !cs.current && <p className="text-xs text-red-700 mt-1">Consent withdrawn {when(cs.withdrawnAt)}: a new consent must be signed before surgery.</p>}
            <ul className="text-xs text-gray-600 mt-1">
              {pkg.consents.map(c => (
                <li key={c.id} className="flex items-center gap-2">
                  v{c.version} {c.status} {when(c.signedAt)}{c.withdrawal ? ` — withdrawn: ${c.withdrawal.reason}` : ''}
                  {c.documentId && <button type="button" className="text-blue-600 underline flex items-center gap-0.5" onClick={async () => { const d = await signedConsentPdf(c.documentId!); if (d) openDataUrl(d); }}><FileText className="w-3 h-3" />PDF</button>}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2 mt-2">
              <button type="button" onClick={() => setConsentOpen(true)} className="bg-green-600 text-white rounded px-3 py-1.5 text-xs flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" />{cs.current ? 'Sign a new version' : 'Sign on screen'}</button>
              <button type="button" onClick={() => run(() => downloadBlankConsent(surgeryId))} className="border rounded px-3 py-1.5 text-xs flex items-center gap-1"><Printer className="w-3.5 h-3.5" />Print blank copy for paper signing</button>
              <button type="button" onClick={() => setShareOpen(true)} className="border border-indigo-600 text-indigo-700 rounded px-3 py-1.5 text-xs flex items-center gap-1" data-testid="consent-send-to-patient"><Smartphone className="w-3.5 h-3.5" />Send to patient to sign{linkPending > 0 ? ` (${linkPending} to countersign)` : ''}</button>
              <button type="button" onClick={() => setEditConsent(e => !e)} className="border rounded px-3 py-1.5 text-xs flex items-center gap-1"><Pencil className="w-3.5 h-3.5" />{editConsent ? 'Done editing' : 'Edit the consent text'}</button>
              {(cs.current || pkg.consents.length > 0) && user && (
                <button type="button" onClick={() => {
                  const reason = window.prompt('Why is consent withdrawn? (recorded on the patient\'s record)');
                  if (reason?.trim()) void run(() => withdrawPatientConsent(surgeryId, reason, user), 'Withdrawal recorded');
                }} className="border border-red-500 text-red-600 rounded px-3 py-1.5 text-xs flex items-center gap-1"><Ban className="w-3.5 h-3.5" />Record withdrawal of consent</button>
              )}
            </div>
            {linkPending > 0 && <p className="text-xs text-indigo-800 font-semibold mt-1">The patient signed through the link: open "Send to patient to sign" to read their answers and countersign.</p>}
            <p className="text-[11px] text-gray-500 mt-1">Signed on paper? Upload the signed copy under Uploads: an uploaded signed consent also satisfies readiness.</p>
            {editConsent && (
              <div className="mt-2 space-y-2">
                {cs.current && <p className="text-xs text-amber-800">Version {cs.current.version} is signed: any change here needs a new version signed.</p>}
                {pkg.consent.sections.map((s, idx) => (
                  <label key={idx} className="block text-xs">
                    <span className="font-semibold">{s.title}</span>
                    {s.body !== undefined && (
                      <textarea defaultValue={s.body} rows={2} className="w-full border rounded px-2 py-1 text-sm"
                        onBlur={e => { if (e.target.value !== s.body) void save(editConsentSection(pkg, idx, { body: e.target.value })); }} />
                    )}
                    {s.bullets && (
                      <textarea defaultValue={s.bullets.join('\n')} rows={Math.min(8, s.bullets.length + 1)} className="w-full border rounded px-2 py-1 text-sm"
                        onBlur={e => { if (e.target.value !== s.bullets!.join('\n')) void save(editConsentSection(pkg, idx, { bullets: e.target.value.split('\n') })); }} />
                    )}
                  </label>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      <ConsentSheet surgeryId={surgeryId} open={consentOpen} onClose={() => setConsentOpen(false)} />
      {shareOpen && <ConsentShareSheet surgeryId={surgeryId} open={shareOpen} onClose={() => setShareOpen(false)} />}
      <Sheet open={followUpsOpen} onClose={() => setFollowUpsOpen(false)} label="Follow-up visits" size="lg" closeOnBackdrop={false}>
        {() => (
          <div className="p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-lg font-bold text-gray-900">Follow-up visits</h2>
              <button type="button" onClick={() => setFollowUpsOpen(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <FollowUpPlanner surgeryId={surgeryId} onDone={() => setFollowUpsOpen(false)} />
          </div>
        )}
      </Sheet>
    </div>
  );
}
