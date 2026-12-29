/**
 * Medical Scribe: a critical analysis of one patient's case — symptoms and
 * signs, vital-sign trends and laboratory results read together — with
 * recommendations, a world-class case summary PDF and an addressed medical
 * report letter.
 *
 * Two engines, one output shape:
 *   - App (offline): deterministic rules over the record (analyseCase.ts);
 *     always available and always the fallback;
 *   - Claude: builds on the App analysis through the AI proxy, de-identified
 *     (claudeCase.ts); its critical alerts never drop an App alert.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, Columns2, Cpu, FileDown, FileSignature, RefreshCw, Save, Sparkles } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { useNetworkStatus } from '../../../services/dataHooks';
import { AsyncButton, LongTaskProgress, SkeletonRows, useActionStatus } from '../../../components/motion';
import { preloadPDFLogo } from '../../../utils/pdfUtils';
import { patientFullName } from '../../../utils/patientName';
import { gatherCaseRecord } from '../scribe/report/gather';
import { analyseCase } from '../scribe/report/analyseCase';
import { requestClaudeCaseAnalysis } from '../scribe/report/claudeCase';
import { buildCaseSummaryPdf, caseSummaryFileName, type Letterhead, type PdfAuthor } from '../scribe/report/casePdf';
import { loadLetterProfile } from '../scribe/report/letterStore';
import { saveReportToRecord } from '../scribe/report/reportActions';
import { withEdits, type CaseAnalysis, type CaseRecord } from '../scribe/report/types';
import type { PatientRef } from '../scribe/report/letter';
import { CaseAnalysisView, editsFrom, SeverityChip, type CaseEdits } from '../components/scribe/report/CaseAnalysisView';
import { MedicalReportSheet } from '../components/scribe/report/MedicalReportSheet';
import type { User } from '../../../types';

type Engine = 'app' | 'claude';

const DOCTOR_ROLES = new Set(['surgeon', 'doctor', 'plastic_surgeon', 'anaesthetist', 'consultant', 'resident', 'registrar', 'senior_registrar', 'medical_officer', 'house_officer']);

export function authorFrom(user: User | null, profile: ReturnType<typeof loadLetterProfile>): PdfAuthor {
  if (!user) return { name: 'Clinician' };
  const base = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
  const name = base && DOCTOR_ROLES.has(user.role) && !/^(dr|prof)\b/i.test(base) ? `Dr ${base}` : base || 'Clinician';
  return {
    name, qualifications: profile.qualifications || undefined, mdcn: profile.mdcnNumber || user.licenseNumber || undefined,
    specialty: user.specialization || user.specialty || undefined, phone: user.phone, email: user.email,
    signatureDataUrl: profile.signatureDataUrl || undefined, footer: profile.footer || undefined,
  };
}

export function letterheadFrom(record: CaseRecord): Letterhead {
  const h = record.hospital;
  return h
    ? { name: h.name, address: h.address, city: h.city, state: h.state, phone: h.phone, email: h.email, website: h.website, logo: h.logo }
    : { name: record.patient.hospitalName || 'AstroHEALTH' };
}

export default function MedicalScribePage() {
  const { patientId = '' } = useParams();
  const { user } = useAuth();
  const online = useNetworkStatus();
  const [record, setRecord] = useState<CaseRecord | null | undefined>(undefined);
  const [engine, setEngine] = useState<Engine>('app');
  const [appAnalysis, setAppAnalysis] = useState<CaseAnalysis | null>(null);
  const [claude, setClaude] = useState<CaseAnalysis | null>(null);
  const [claudeBusy, setClaudeBusy] = useState(false);
  const [claudeStage, setClaudeStage] = useState(0);
  const [claudeMsg, setClaudeMsg] = useState('');
  const [compare, setCompare] = useState(false);
  const [edits, setEdits] = useState<Record<Engine, CaseEdits | null>>({ app: null, claude: null });
  const [letterOpen, setLetterOpen] = useState(false);
  const saveStatus = useActionStatus();

  const load = useCallback(async () => {
    setRecord(undefined);
    try {
      const r = await gatherCaseRecord(patientId, { hospitalId: user?.hospitalId });
      setRecord(r);
      if (r) {
        const a = analyseCase(r);
        setAppAnalysis(a);
        setEdits(e => ({ ...e, app: editsFrom(a) }));
      }
    } catch (e) {
      console.error('[MedicalScribe] could not read the record', e);
      toast.error('Could not read this patient’s record on this device');
      setRecord(null);
    }
  }, [patientId, user?.hospitalId]);

  useEffect(() => { void load(); void preloadPDFLogo(); }, [load]);

  const runClaude = async () => {
    if (!record || !appAnalysis) return;
    if (!online) { setClaudeMsg('Offline — assisted drafting needs a connection. The App analysis is complete without it.'); return; }
    setClaudeBusy(true); setClaudeMsg(''); setClaudeStage(0);
    const t1 = setTimeout(() => setClaudeStage(1), 2500);
    const t2 = setTimeout(() => setClaudeStage(2), 20000);
    const r = await requestClaudeCaseAnalysis(record, appAnalysis);
    clearTimeout(t1); clearTimeout(t2);
    setClaudeBusy(false);
    if (r.status === 'ok') {
      setClaude(r.analysis);
      setEdits(e => ({ ...e, claude: editsFrom(r.analysis) }));
      setEngine('claude');
      toast.success(r.dropped ? `The assisted analysis is ready (${r.dropped} malformed item(s) left out)` : "The assisted analysis is ready — review before use");
    } else {
      setClaudeMsg(r.message);
      setEngine('app');
      toast.error(r.message);
    }
  };

  const shown: CaseAnalysis | null = engine === 'claude' && claude ? claude : appAnalysis;
  const shownEdits = shown ? edits[shown.engine] ?? editsFrom(shown) : null;
  const final = shown && shownEdits ? withEdits(shown, shownEdits) : null;

  const patientRef: PatientRef | null = useMemo(() => (record && appAnalysis ? {
    name: patientFullName(record.patient).trim(), hospitalNumber: record.patient.hospitalNumber || '',
    ageText: appAnalysis.snapshot.ageYears == null ? '' : appAnalysis.snapshot.ageText, sex: appAnalysis.snapshot.sex,
  } : null), [record, appAnalysis]);

  const profile = useMemo(() => loadLetterProfile(user?.id), [user?.id, letterOpen]); // re-read after Settings changes
  const author = authorFrom(user, profile);

  const makeCasePdf = () => {
    if (!record || !final || !patientRef || !shownEdits) return null;
    const now = new Date();
    return {
      now,
      doc: buildCaseSummaryPdf({
        analysis: final, now, author, letterhead: letterheadFrom(record), comment: shownEdits.comment,
        patient: { name: patientRef.name, hospitalNumber: patientRef.hospitalNumber, ageYears: final.snapshot.ageYears, ageText: final.snapshot.ageText, sex: final.snapshot.sex },
      }),
    };
  };
  const downloadCase = () => {
    const r = makeCasePdf(); if (!r) return;
    r.doc.save(caseSummaryFileName(patientRef!.hospitalNumber, r.now));
    toast.success('Case summary downloaded');
  };
  const saveCase = async () => {
    const r = makeCasePdf(); if (!r || !record || !user || !final) return;
    saveStatus.start();
    try {
      const fileName = caseSummaryFileName(patientRef!.hospitalNumber, r.now);
      await saveReportToRecord(r.doc, {
        kind: 'case_summary', title: `Clinical case summary (Medical Scribe, ${final.engine === 'claude' ? 'Assisted' : 'App rules'})`,
        text: [final.headline, ...final.criticalAlerts.map(a => `ALERT: ${a.title}`), ...Object.values(final.recommendations).flat(), shownEdits?.comment ? `Clinician's comment: ${shownEdits.comment}` : ''].filter(Boolean).join('\n'),
        patient: { id: record.patient.id, name: patientRef!.name, hospitalId: record.patient.hospitalId || record.patient.registeredHospitalId },
        user: { id: user.id, name: author.name }, engine: final.engine, fileName, now: r.now,
      });
      saveStatus.done();
      toast.success("Saved to the patient's documents");
    } catch (e) {
      saveStatus.error();
      toast.error(e instanceof Error ? e.message : 'Could not save the case summary');
    }
  };

  if (record === undefined) {
    return <div className="max-w-5xl mx-auto p-4 space-y-3"><p className="text-sm text-gray-500">Reading the record and analysing…</p><SkeletonRows count={6} /></div>;
  }
  if (!record || !appAnalysis || !final || !shownEdits || !patientRef) {
    return <div className="max-w-5xl mx-auto p-4"><p className="text-gray-700">Patient not found on this device.</p><Link to="/patients" className="text-indigo-700 text-sm">Back to patients</Link></div>;
  }

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-4 py-4 space-y-4 pb-28">
      <div className="flex items-center justify-between gap-2">
        <Link to={`/patients/${encodeURIComponent(patientId)}`} className="flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900"><ArrowLeft className="w-4 h-4" /> {patientRef.name || 'Patient'}</Link>
        <Link to={`/patients/${encodeURIComponent(patientId)}/clinical-summary`} className="text-sm text-indigo-700">Clinical summary</Link>
      </div>

      <header className="rounded-xl border bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold text-gray-900">Medical Scribe</h1>
            <p className="text-xs text-gray-500">{patientRef.name} · {patientRef.hospitalNumber || 'no hospital number'} · critical analysis of signs, vital-sign trends and results</p>
          </div>
          <SeverityChip s={final.overallSeverity} />
        </div>

        <div role="radiogroup" aria-label="Engine" className="grid grid-cols-2 gap-2 max-w-md">
          <button type="button" role="radio" aria-checked={engine === 'app'} onClick={() => setEngine('app')}
            className={`flex items-center gap-2 rounded-lg border p-2.5 text-left text-sm ${engine === 'app' ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200'}`}>
            <Cpu className="w-4 h-4" /><span><span className="font-medium block">App (offline)</span><span className="text-[11px] text-gray-500">Deterministic rules</span></span>
          </button>
          <button type="button" role="radio" aria-checked={engine === 'claude'} onClick={() => (claude ? setEngine('claude') : void runClaude())} disabled={!online && !claude}
            title={!online && !claude ? 'Offline — assisted drafting needs a connection' : undefined}
            className={`flex items-center gap-2 rounded-lg border p-2.5 text-left text-sm disabled:opacity-50 ${engine === 'claude' ? 'border-purple-500 bg-purple-50' : 'border-gray-200'}`}>
            <Sparkles className="w-4 h-4 text-purple-600" /><span><span className="font-medium block">Assisted</span><span className="text-[11px] text-gray-500">{!online && !claude ? 'Unavailable offline' : claude ? 'Ready' : 'Builds on the App analysis'}</span></span>
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void load()} className="btn btn-secondary text-sm"><RefreshCw className="w-4 h-4" /> Regenerate (App)</button>
          <button type="button" onClick={() => void runClaude()} disabled={claudeBusy || !online} className="btn btn-secondary text-sm disabled:opacity-50"><Sparkles className="w-4 h-4 text-purple-600" /> {claude ? 'Regenerate assisted analysis' : 'Generate assisted analysis'}</button>
          {claude && <button type="button" onClick={() => setCompare(c => !c)} className={`btn text-sm ${compare ? 'btn-primary' : 'btn-secondary'}`}><Columns2 className="w-4 h-4" /> Compare</button>}
        </div>
        {!online && <p className="text-xs text-gray-500">Offline: the App analysis is complete without the assisted analysis.</p>}
        {claudeBusy && (
          <LongTaskProgress tone="purple" label="Analysing the case…" hint="This usually takes 20–60 seconds"
            stages={['Preparing the de-identified case', 'Reading the signs, trends and results', 'Checking the reply against the App alerts']} current={claudeStage} />
        )}
        {claudeMsg && <p className="text-sm text-red-700" role="status">{claudeMsg}</p>}
      </header>

      {compare && claude && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-3" aria-label="Compare App and assisted analysis">
          {[appAnalysis, claude].map(a => (
            <div key={a.engine} className={`rounded-xl border p-3 text-sm ${a.engine === 'claude' ? 'border-purple-200 bg-purple-50/50' : 'border-gray-200 bg-white'}`}>
              <p className="text-xs font-semibold uppercase text-gray-500">{a.engine === 'claude' ? 'Assisted' : 'App rules'} <SeverityChip s={a.overallSeverity} /></p>
              <p className="font-medium mt-1">{a.headline}</p>
              <p className="mt-2 text-xs font-semibold text-red-700">Critical alerts ({a.criticalAlerts.length})</p>
              <ul className="list-disc pl-5 text-xs">{a.criticalAlerts.map((x, i) => <li key={i}>{x.title}{x.origin === 'from App rules' ? ' (from App rules)' : ''}</li>)}</ul>
              <p className="mt-2 text-xs font-semibold text-gray-700">Immediate</p>
              <ul className="list-disc pl-5 text-xs">{a.recommendations.immediate.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <p className="mt-2 text-xs font-semibold text-gray-700">Investigations</p>
              <ul className="list-disc pl-5 text-xs">{a.recommendations.investigations.slice(0, 6).map((x, i) => <li key={i}>{x}</li>)}</ul>
            </div>
          ))}
        </section>
      )}

      <CaseAnalysisView analysis={shown!} edits={shownEdits} onEdits={e => setEdits(prev => ({ ...prev, [shown!.engine]: e }))} ageYears={final.snapshot.ageYears} />

      <div className="sticky bottom-2 z-10 rounded-xl border bg-white/95 backdrop-blur p-3 shadow-lg flex flex-wrap gap-2">
        <button type="button" onClick={downloadCase} className="btn btn-primary text-sm"><FileDown className="w-4 h-4" /> Case summary PDF</button>
        <AsyncButton type="button" status={saveStatus.status} onClick={() => void saveCase()} className="btn btn-secondary text-sm" workingLabel="Saving…" doneLabel="Saved">
          <Save className="w-4 h-4" /> Save to record
        </AsyncButton>
        <button type="button" onClick={() => setLetterOpen(true)} className="btn btn-secondary text-sm"><FileSignature className="w-4 h-4" /> Medical report letter</button>
        <span className="text-[11px] text-gray-500 self-center">{final.engine === 'claude' ? 'Assisted analysis — review before use.' : 'App rules analysis.'} Signature, qualifications and MDCN number: Settings → Letters &amp; reports.</span>
      </div>

      {letterOpen && (
        <MedicalReportSheet open={letterOpen} onClose={() => setLetterOpen(false)} analysis={final} patient={record.patient} patientRef={patientRef}
          letterhead={letterheadFrom(record)} author={author} user={{ id: user?.id ?? 'unknown', name: author.name }} online={online} />
      )}
    </div>
  );
}
