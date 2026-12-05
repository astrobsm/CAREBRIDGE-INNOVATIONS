/**
 * The weekly update to the patient / family: build the draft from the week's
 * records (rules), optionally ask Assisted analysis to improve the wording
 * (de-identified; HIV only when ticked; never sent automatically), edit,
 * approve, then send as a PDF on WhatsApp. Every report is kept.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { FileDown, MessageCircle, Sparkles } from 'lucide-react';
import { db } from '../../../database/db';
import { useAuth } from '../../../contexts/AuthContext';
import { AsyncButton, Sheet } from '../../../components/motion';
import type { Patient } from '../../../types';
import { shareOnWhatsApp } from '../../clinical/scribe/report/reportActions';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import { hivOn } from '../conditions';
import { canHomeCare } from '../permissions';
import type { HomeCareEnrolment, HomeCareSettings } from '../types';
import { btn, btnPrimary } from '../components/ui';
import { dayLabel } from '../visits/schedule';
import { requestReportAssisted } from './assistedClient';
import { gatherWeek } from './gatherWeek';
import { nextPeriod } from './reportDue';
import { renderReportPdf, reportFileName } from './reportPdf';
import { hivConsentFor, hivReleaseProblem } from './hivConsent';
import { approveReport, markReportSent, newReport, saveReportDraft } from './reportService';
import { togglePhoto, weekPhotos } from './reportPhotos';
import { MAX_REPORT_PHOTOS } from '../visits/photoRules';
import { loadPhotoImages, refreshVisitPhotos } from '../visits/visitService';
import { photoLabel, photoSrc, usePhotoImages } from '../visits/components/VisitPhotoGallery';
import type { ReportPdfPhoto } from './reportPdf';
import type { HomeCareReport, ReportContent } from './reportTypes';
import { buildWeeklyDraft, PROGRESS_WORDS, reportText, type WeekData } from './weeklyDraft';

interface Recipient { id: string; label: string; name: string; phone?: string }

const STATUS_WORD: Record<HomeCareReport['status'], string> = { draft: 'Draft', approved: 'Approved — not sent', sent: 'Sent' };

export default function WeeklyReportSheet({ open, onClose, e, patient, settings, actor }: {
  open: boolean; onClose: () => void; e: HomeCareEnrolment; patient: Patient; settings: HomeCareSettings; actor: { id: string; name: string };
}) {
  const { user } = useAuth();
  const canManage = canHomeCare(user?.role, 'manage');
  const online = useOnline();
  const reports = useLiveQuery(() => db.homeCareReports.where('enrolmentId').equals(e.id).toArray(), [e.id]) ?? [];
  const sorted = useMemo(() => [...reports].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)), [reports]);
  const [period, setPeriod] = useState(() => nextPeriod(e, [], new Date()));
  const periodSet = useRef(false);
  useEffect(() => {
    // Once the stored reports have loaded, start from the day after the last sent one.
    if (!periodSet.current && reports.length) { periodSet.current = true; setPeriod(nextPeriod(e, reports, new Date())); }
  }, [reports, e]);

  const recipients = useMemo<Recipient[]>(() => {
    const out: Recipient[] = [{ id: 'patient', label: 'Patient', name: patient.firstName, phone: patient.phone }];
    const k = patient.nextOfKin as { name?: string; relationship?: string; phone?: string } | undefined;
    if (k?.name || k?.phone) out.push({ id: 'kin', label: `Next of kin${k.relationship ? ` (${k.relationship})` : ''}`, name: k.name ?? '', phone: k.phone });
    (e.plan.emergencyContacts ?? []).forEach((c, i) => out.push({ id: `c${i}`, label: `${c.relationship || 'Contact'}`, name: c.name, phone: c.phone }));
    return out;
  }, [patient, e.plan.emergencyContacts]);
  const [to, setTo] = useState('patient');
  const recipient = recipients.find(r => r.id === to) ?? recipients[0];

  const hiv = hivOn(e.plan.conditions);
  const [includeHiv, setIncludeHiv] = useState(false);
  // HIV to anyone but the patient needs the patient's written agreement for that named reader.
  const toPatient = recipient?.id === 'patient';
  const readerName = recipient?.name || recipient?.label || '';
  const [consentOk, setConsentOk] = useState(false);
  const hivAllowed = toPatient || (consentOk && !!recipient?.name?.trim());
  const consentFor = (hivToo: boolean) => (hivToo && !toPatient ? hivConsentFor(readerName, actor.name) : undefined);
  const chooseReader = (id: string) => { setTo(id); setConsentOk(false); setIncludeHiv(false); };
  const [week, setWeek] = useState<WeekData | null>(null);
  const [report, setReport] = useState<HomeCareReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const content = report?.content ?? null;
  const names = useMemo(() => ({
    patient: [patient.firstName, patient.lastName, `${patient.firstName} ${patient.lastName}`].filter(Boolean) as string[],
    reader: recipient?.id === 'patient' ? undefined : recipient?.name || undefined,
    members: e.team.map(m => m.name).filter(Boolean),
    coordinator: e.coordinatorName,
  }), [patient, recipient, e.team, e.coordinatorName]);

  const build = async (hivToo = includeHiv) => {
    if (hivToo && !hivAllowed) { toast.error('HIV information can go only to the patient, or to someone the patient has agreed in writing may know.'); return; }
    setBusy('build');
    try {
      const d = await gatherWeek({ e, patient, period, settings, recipientName: recipient?.id === 'patient' ? undefined : recipient?.name });
      setWeek(d);
      const c: ReportContent = { ...buildWeeklyDraft(d, { includeHiv: hivToo }), hivConsent: consentFor(hivToo) };
      // A rebuilt draft keeps the photos already ticked; a new one starts with none.
      setReport(r => (r && r.status === 'draft' ? { ...r, periodStart: period.start, periodEnd: period.end, content: { ...c, photoIds: r.content.photoIds }, includeHiv: hivToo, assisted: false } : newReport(e, period, c, { includeHiv: hivToo, assisted: false }, actor)));
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not read the week'); } finally { setBusy(null); }
  };

  const assisted = async () => {
    if (!week || !report) return;
    setBusy('assisted');
    try {
      const c = await requestReportAssisted(week, report.content, patient, names, { includeHiv: report.includeHiv });
      setReport({ ...report, content: { ...c, hivConsent: report.content.hivConsent, photoIds: report.content.photoIds }, assisted: true });
      toast.success('Suggested wording added. Read it through before approving.');
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Assisted analysis failed'); } finally { setBusy(null); }
  };

  const editLines = (id: string, text: string) => {
    if (!report || report.status === 'sent') return;
    const sections = report.content.sections.map(s => (s.id === id ? { ...s, lines: text.split('\n').map(l => l.trim()).filter(Boolean) } : s));
    setReport({ ...report, status: 'draft', content: { ...report.content, sections } });
  };

  const run = async (key: string, f: () => Promise<void>) => {
    setBusy(key);
    try { await f(); } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not save'); } finally { setBusy(null); }
  };
  const save = () => run('save', async () => { if (report) { setReport(await saveReportDraft(report)); toast.success('Draft saved'); } });
  const releaseProblem = (r: HomeCareReport) => hivReleaseProblem({ includeHiv: r.includeHiv, recipientIsPatient: toPatient, recipientName: recipient?.name, consent: r.content.hivConsent });
  const approve = () => run('approve', async () => {
    if (!report) return;
    const why = releaseProblem(report);
    if (why) throw new Error(why);
    setReport(await approveReport(report, actor)); toast.success('Approved');
  });
  // The week's visit photos the clinician may tick (none by default); the list refreshed when online.
  useEffect(() => { refreshVisitPhotos({ enrolmentId: e.id }).catch(() => 0); }, [e.id]);
  const photosAll = useLiveQuery(() => db.homeCareVisitPhotos.where('enrolmentId').equals(e.id).toArray(), [e.id]);
  const visitsAll = useLiveQuery(() => db.homeCareVisits.where('enrolmentId').equals(e.id).toArray(), [e.id]);
  const offered = useMemo(() => (report ? weekPhotos(photosAll ?? [], visitsAll ?? [], e.id, { start: report.periodStart, end: report.periodEnd }) : []),
    [photosAll, visitsAll, e.id, report]);
  const chosen = report?.content.photoIds ?? [];
  const shown = report?.status === 'sent' ? (photosAll ?? []).filter(p => chosen.includes(p.id)) : offered;
  const photoError = usePhotoImages(shown);
  const tick = (id: string) => {
    if (!report || report.status === 'sent') return;
    const t = togglePhoto(report.content.photoIds, id, offered.map(p => p.id));
    if (t.refused) { toast.error(t.refused); return; }
    setReport({ ...report, status: 'draft', content: { ...report.content, photoIds: t.ids } });
  };
  /** The ticked photos with their images (fetched when this device lacks them). */
  const pdfPhotos = async (r: HomeCareReport): Promise<ReportPdfPhoto[]> => {
    const ids = r.content.photoIds ?? [];
    if (!ids.length) return [];
    await loadPhotoImages(ids).catch(() => 0);
    const rows = await db.homeCareVisitPhotos.bulkGet(ids);
    const missing = rows.filter(p => !p?.data).length;
    if (missing) toast.error(`${missing} photo${missing === 1 ? ' is' : 's are'} not on this device yet (offline): the PDF goes without ${missing === 1 ? 'it' : 'them'}.`);
    return rows.filter(p => p?.data).map(p => ({ mime: p!.mime, data: p!.data!, width: p!.width, height: p!.height, label: photoLabel(p!) }));
  };
  const pdfOf = async (r: HomeCareReport) => renderReportPdf(r.content, { practiceName: settings.practiceName, patientName: `${patient.firstName} ${patient.lastName}`, period: { start: r.periodStart, end: r.periodEnd } }, await pdfPhotos(r));
  const send = () => run('send', async () => {
    if (!report) return;
    const why = releaseProblem(report);
    if (why) throw new Error(why);
    const doc = await pdfOf(report);
    await shareOnWhatsApp(doc, reportFileName(`${patient.firstName} ${patient.lastName}`, report.periodEnd), recipient?.phone);
    setReport(await markReportSent(report, { body: reportText(report.content), recipientName: recipient?.name, recipientPhone: recipient?.phone }, actor));
    toast.success('Sent and kept with the patient\'s home-care record');
  });

  const sent = report?.status === 'sent';
  return (
    <Sheet open={open} onClose={onClose} label="Weekly update" size="lg">
      <div className="p-4 space-y-4" data-testid="hc-weekly-report">
        <h2 className="text-lg font-bold">Weekly update to the family</h2>

        {!report && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <label className="space-y-1"><span className="block text-gray-700">From</span>
                <input type="date" className="w-full rounded-lg border border-gray-300 px-2 min-h-[40px]" value={period.start} max={period.end} onChange={ev => setPeriod(p => ({ ...p, start: ev.target.value || p.start }))} /></label>
              <label className="space-y-1"><span className="block text-gray-700">To</span>
                <input type="date" className="w-full rounded-lg border border-gray-300 px-2 min-h-[40px]" value={period.end} min={period.start} onChange={ev => setPeriod(p => ({ ...p, end: ev.target.value || p.end }))} /></label>
            </div>
            <label className="block text-sm space-y-1"><span className="block text-gray-700">Send to</span>
              <select className="w-full rounded-lg border border-gray-300 px-2 min-h-[40px]" value={to} onChange={ev => chooseReader(ev.target.value)}>
                {recipients.map(r => <option key={r.id} value={r.id}>{r.label}{r.name ? ` — ${r.name}` : ''}{r.phone ? '' : ' (no phone)'}</option>)}
              </select></label>
            {hiv && !toPatient && (
              <label className="flex gap-2 items-start text-sm" data-testid="hc-hiv-consent">
                <input type="checkbox" className="mt-1" checked={consentOk} disabled={!recipient?.name?.trim()}
                  onChange={ev => { setConsentOk(ev.target.checked); if (!ev.target.checked) setIncludeHiv(false); }} />
                <span>{recipient?.name?.trim()
                  ? `The patient has agreed in writing that ${recipient.name} may know their HIV status.`
                  : 'This reader has no name recorded, so HIV information cannot be included.'}</span>
              </label>
            )}
            {hiv && (
              <label className="flex gap-2 items-start text-sm">
                <input type="checkbox" className="mt-1" checked={includeHiv} disabled={!hivAllowed} onChange={ev => setIncludeHiv(ev.target.checked)} />
                <span>Include HIV information{toPatient ? ' (the reader is the patient)' : ' — only after confirming the patient\'s written agreement above'}.</span>
              </label>
            )}
            <AsyncButton type="button" className={btnPrimary} busy={busy === 'build'} disabled={!!busy} onClick={() => void build()} workingLabel="Reading the week…">Draft the update</AsyncButton>
          </div>
        )}

        {report && content && (
          <div className="space-y-3">
            <p className="text-sm text-gray-700">
              {dayLabel(report.periodStart)} – {dayLabel(report.periodEnd)} · to {recipient?.label}{recipient?.name ? ` (${recipient.name})` : ''} · progress: <b>{PROGRESS_WORDS[content.progress]}</b> · {STATUS_WORD[report.status]}{report.assisted ? ' · assisted wording' : ''}
            </p>
            {content.notices.length > 0 && (
              <ul className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-sm text-amber-900 list-disc pl-6 space-y-1" aria-label="For you, not printed">
                {content.notices.map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            )}
            <p className="text-sm">{content.greeting}</p>
            {content.sections.map(s => (
              <label key={s.id} className="block space-y-1">
                <span className="block font-semibold text-sm">{s.title}</span>
                <textarea className="w-full rounded-lg border border-gray-300 p-2 text-sm" rows={Math.min(10, Math.max(2, s.lines.length + 1))}
                  value={s.lines.join('\n')} readOnly={sent || !canManage || s.id === 'billing'} onChange={ev => editLines(s.id, ev.target.value)} />
              </label>
            ))}
            <p className="text-sm whitespace-pre-line">{content.closing}</p>

            {shown.length > 0 && (
              <fieldset className="space-y-1" data-testid="hc-report-photos">
                <legend className="font-semibold text-sm">{sent ? 'Photos included' : `Visit photos this week — tick up to ${MAX_REPORT_PHOTOS} to include (none by default)`}</legend>
                {!sent && <p className="text-xs text-gray-600">Ticked photos are printed in the PDF and shown with this update on the patient's link.</p>}
                <div className="flex flex-wrap gap-2">
                  {shown.map(p => {
                    const src = photoSrc(p);
                    const on = chosen.includes(p.id);
                    return (
                      <label key={p.id} className={`w-28 rounded-lg border p-1 text-xs ${on ? 'border-teal-600 bg-teal-50' : 'border-gray-200'}`}>
                        {src ? <img src={src} alt={photoLabel(p)} className="h-24 w-full rounded object-cover bg-gray-100" /> : <span className="flex h-24 items-center justify-center bg-gray-100 rounded text-gray-500">{photoError ? 'Offline' : 'Loading…'}</span>}
                        <span className="flex items-start gap-1 mt-1">
                          {!sent && <input type="checkbox" checked={on} disabled={!canManage || !!busy} onChange={() => tick(p.id)} aria-label={`Include photo: ${photoLabel(p)}`} />}
                          <span>{photoLabel(p)}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}

            {!sent && canManage && (
              <div className="flex flex-wrap gap-2">
                {hiv && report.status === 'draft' && (
                  <label className="flex gap-2 items-center text-sm w-full">
                    <input type="checkbox" checked={report.includeHiv} disabled={!!busy || (!report.includeHiv && !hivAllowed)} onChange={ev => { setIncludeHiv(ev.target.checked); void build(ev.target.checked); }} />
                    Include HIV information (rebuilds the draft; your edits are lost)
                  </label>
                )}
                <AsyncButton type="button" className={btn} busy={busy === 'assisted'} disabled={!!busy || !online || !week || report.status !== 'draft'} onClick={() => void assisted()} workingLabel="Asking…">
                  <Sparkles size={16} className="inline" /> Assisted analysis
                </AsyncButton>
                <AsyncButton type="button" className={btn} busy={busy === 'save'} disabled={!!busy} onClick={() => void save()}>Save draft</AsyncButton>
                {report.status === 'draft'
                  ? <AsyncButton type="button" className={btnPrimary} busy={busy === 'approve'} disabled={!!busy} onClick={() => void approve()}>Approve</AsyncButton>
                  : <AsyncButton type="button" className={btnPrimary} busy={busy === 'send'} disabled={!!busy} onClick={() => void send()} workingLabel="Sending…">
                      <MessageCircle size={16} className="inline" /> Send PDF on WhatsApp
                    </AsyncButton>}
              </div>
            )}
            {!online && <p className="text-xs text-gray-600">Offline: Assisted analysis needs the internet. The rules-based draft works offline.</p>}
            {sent && <p className="text-sm text-teal-800">Sent {report.sentAt ? new Date(report.sentAt).toLocaleString('en-GB') : ''}. A sent update cannot be changed.</p>}
            <div className="flex gap-2">
              <button type="button" className={btn} onClick={() => void pdfOf(report).then(d => d.save(reportFileName(`${patient.firstName} ${patient.lastName}`, report.periodEnd)))}><FileDown size={16} className="inline" /> PDF</button>
              <button type="button" className={btn} onClick={() => { setReport(null); setWeek(null); }}>{sent ? 'New update' : 'Start again'}</button>
            </div>
          </div>
        )}

        {sorted.length > 0 && (
          <div className="space-y-1">
            <h3 className="font-semibold text-sm">Earlier updates</h3>
            <ul className="space-y-1 text-sm">
              {sorted.map(r => (
                <li key={r.id} className="flex items-center gap-2 rounded-lg border border-gray-200 p-2">
                  <span className="flex-1">{dayLabel(r.periodStart)} – {dayLabel(r.periodEnd)} · {STATUS_WORD[r.status]}{r.recipientName ? ` · to ${r.recipientName}` : ''}</span>
                  <button type="button" className="underline text-teal-700" onClick={() => setReport(r)}>Open</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Sheet>
  );
}
