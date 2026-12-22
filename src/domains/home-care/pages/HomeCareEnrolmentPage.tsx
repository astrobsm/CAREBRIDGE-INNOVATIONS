/**
 * /home-care/:id — one patient's home-care enrolment: the stepper and the
 * "before care can start" checklist, then Team, Home, Schedule, Plan, Diet
 * and Fees, and the actions (links, payments, start / complete / withdraw,
 * PDFs, WhatsApp summary). Phone-first; every section folds.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useBriefingPublisher } from '../../briefing/useBriefingPublisher';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { ArrowLeft, CheckCircle2, Circle, FileText, Link2, MapPin, MessageCircle, Presentation, Settings, Wallet } from 'lucide-react';
import { db } from '../../../database/db';
import { useAuth } from '../../../contexts/AuthContext';
import { AsyncButton, useActionStatus } from '../../../components/motion';
import { whatsappNumber } from '../../patients/patientTimeline';
import { ageProfile, extraSafetyChecks } from '../ageProfile';
import { feeSummaryText, patientName, type PatientBasics } from '../documents';
import { feeSummary, naira, paidTotal, planOf, planOptionTotals } from '../fees';
import { recordRenewal, renewalState } from '../renewal';
import RenewalSection from '../components/RenewalSection';
import { currentPatientHash, saveEnrolment } from '../homeCareService';
import { STEPS, assessmentState, canComplete, canSendPlan, canStart, canWithdraw, commencementChecklist, isEditable, stepIndex } from '../lifecycle';
import { completeCare, paymentFromProof, recordPayment, startCare, startIfReady, withdrawCare } from '../model';
import { confirmProof } from '../proofService';
import ProofReview, { useProofs } from '../components/ProofReview';
import type { ProofRow } from '../paymentProof';
import { canHomeCare } from '../permissions';
import { prefillAddress, prefillPlan, dietSummary, type RecordFacts } from '../prefill';
import { renderAgreementPdf, renderFeesPdf, renderPlanPdf, renderSignedCopyForStaff, homeCareFileName } from '../pdf';
import { settingsGaps } from '../settings';
import { useSharedSettings } from '../settingsService';
import {
  FEE_BASIS_LABEL, HOME_SAFETY_CHECKS, STATUS_LABEL, type FeeBasis, type HomeCareEnrolment, type ManagementPlan,
} from '../types';
import { whatsAppUrl } from '../whatsapp';
import AssessmentSection from '../components/AssessmentSection';
import AssessmentVisitSection, { useApplicationRow } from '../components/AssessmentVisitSection';
import { visitFeeBlocksCompletion, visitFeeOf } from '../assessmentVisit';
import CapacityNoteSection from '../components/CapacityNoteSection';
import LinksSheet from '../components/LinksSheet';
import PaymentSheet from '../components/PaymentSheet';
import AckButtons from '../components/AckButtons';
import { ackFromPayment } from '../receipt';
import PlanEditor from '../components/PlanEditor';
import SettingsSheet from '../components/SettingsSheet';
import TeamEditor from '../components/TeamEditor';
import DutiesPanel from '../visits/components/DutiesPanel';
import VisitLinksSheet from '../visits/components/VisitLinksSheet';
import FamilyTicksPanel from '../family/FamilyTicksPanel';
import HomeLabsPanel from '../labs/HomeLabsPanel';
import HomeMedicinesPanel from '../components/HomeMedicinesPanel';
import WeeklyReportSheet from '../reports/WeeklyReportSheet';
import { Area, Num, Section, Select, Text, Toggle, btn, btnPrimary, cleanLines } from '../components/ui';

const BASIS = (Object.keys(FEE_BASIS_LABEL) as FeeBasis[]).map(id => ({ id, label: FEE_BASIS_LABEL[id] }));

/** Blank lines left while typing are dropped before saving (and before hashing). */
export function tidy(e: HomeCareEnrolment): HomeCareEnrolment {
  const p: ManagementPlan = e.plan ?? {};
  return {
    ...e,
    plan: {
      ...p,
      problems: cleanLines(p.problems), allergies: cleanLines(p.allergies), goals: cleanLines(p.goals),
      equipment: cleanLines(p.equipment), consumables: cleanLines(p.consumables),
      infectionPrevention: cleanLines(p.infectionPrevention), documentation: cleanLines(p.documentation),
      interventions: (p.interventions ?? []).filter(i => i.text.trim()).map(i => ({ ...i, text: i.text.trim() })),
      ...(p.monitoring ? { monitoring: { ...p.monitoring, record: cleanLines(p.monitoring.record) } } : {}),
    },
  };
}

export default function HomeCareEnrolmentPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const saved = useLiveQuery(() => db.homeCareEnrolments.get(id), [id]);
  // Keeps the team links' copy of the briefing current while staff work on the enrolment.
  useBriefingPublisher(saved?.status === 'active' ? { setting: 'home_care', enrolmentId: id } : null);
  const patient = useLiveQuery(() => (saved?.patientId ? db.patients.get(saved.patientId) : undefined), [saved?.patientId]);
  const nutritionPlans = useLiveQuery(() => (saved?.patientId ? db.nutritionPlans.where('patientId').equals(saved.patientId).toArray() : []), [saved?.patientId]) ?? [];
  const [draft, setDraft] = useState<HomeCareEnrolment | null>(null);
  const [dirty, setDirty] = useState(false);
  const { settings } = useSharedSettings(user?.hospitalId);
  const [sheet, setSheet] = useState<'links' | 'pay' | 'settings' | 'visits' | 'report' | null>(null);
  const [params] = useSearchParams();
  useEffect(() => { if (params.get('report') === '1') setSheet('report'); }, [params]);
  const [endNote, setEndNote] = useState('');
  const saveStatus = useActionStatus();
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (saved && (!draft || draft.id !== saved.id || !dirty)) setDraft(saved); }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps

  const actor = useMemo(() => ({ id: user?.id ?? 'unknown', name: [user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Coordinator' }), [user]);
  const canManage = canHomeCare(user?.role, 'manage');
  const canPay = canHomeCare(user?.role, 'payments');
  const canCapacity = canHomeCare(user?.role, 'capacity');
  const basics: PatientBasics | null = patient ? {
    firstName: patient.firstName, lastName: patient.lastName, middleName: patient.middleName, hospitalNumber: patient.hospitalNumber,
    dateOfBirth: patient.dateOfBirth, gender: patient.gender, allergies: patient.allergies,
  } : null;
  const profile = useMemo(() => ageProfile(patient?.dateOfBirth), [patient?.dateOfBirth]);

  const actorRef = useRef(actor);
  actorRef.current = actor;
  const planProofs = useProofs({ enrolmentId: id }, !!saved?.patientLink);
  const application = useApplicationRow(saved?.applicationId);

  if (saved === undefined) return <div className="p-4 text-sm text-gray-600">Loading…</div>;
  if (!saved || !draft) return <div className="p-4 space-y-2"><p>Home-care enrolment not found on this device.</p><Link className="text-teal-700 underline" to="/home-care">Back to home care</Link></div>;

  const e = tidy(draft);
  const editable = canManage && isEditable(e);
  const hash = basics ? currentPatientHash(e, basics, settings) : null;
  const checklist = commencementChecklist(e, hash, profile.group);
  const gate = canStart(e, hash, profile.group);
  const fees = feeSummary(e);
  const planTotals = planOptionTotals(e);
  const renewal = renewalState(e, new Date());
  const gaps = settingsGaps(settings);
  const step = stepIndex(e.status);
  const assessment = assessmentState(e);
  const sendGate = canSendPlan(e);

  const edit = (patch: Partial<HomeCareEnrolment>) => { setDraft(d => (d ? { ...d, ...patch } : d)); setDirty(true); };

  const persist = async (next: HomeCareEnrolment) => {
    let n = tidy(next);
    // Once the fees are paid (and everything else is in place) care begins by itself.
    const started = basics && canManage ? startIfReady(n, actorRef.current, new Date(), currentPatientHash(n, basics, settings), profile.group) : null;
    if (started) n = started;
    const s = await saveEnrolment(n, actorRef.current);
    setDraft(s);
    setDirty(false);
    if (started) { toast.success('Fees paid and everything is in place — home care has started', { duration: 8000 }); setSheet('visits'); }
  };

  /** A receipt from the plan link: confirmed on the server first (once), then recorded as a payment. */
  const confirmPlanReceipt = async (p: ProofRow) => {
    if (dirty) throw new Error('Save your changes first.');
    const paymentId = globalThis.crypto.randomUUID();
    await confirmProof(p.id, actorRef.current, paymentId);
    const pay = paymentFromProof(p, actorRef.current, paymentId, new Date());
    // A receipt while the chosen plan is running pays its renewal.
    const renewing = !!renewalState(e, new Date());
    await persist(renewing ? recordRenewal(e, pay, actorRef.current, new Date()) : recordPayment(e, pay, actorRef.current, new Date()));
    toast.success(renewing ? `${naira(p.amount)} recorded — the plan is renewed` : `${naira(p.amount)} recorded as paid`);
  };

  const save = async () => {
    setBusy(true); saveStatus.start();
    try { await persist(e); saveStatus.done(); } catch (err) { saveStatus.error(); toast.error(err instanceof Error ? err.message : 'Could not save'); } finally { setBusy(false); }
  };

  const act = async (fn: () => HomeCareEnrolment, ok: string): Promise<boolean> => {
    try { await persist(fn()); toast.success(ok); setEndNote(''); return true; } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not do that'); return false; }
  };

  const prefill = async () => {
    if (!patient) return;
    const [problems, prescriptions] = await Promise.all([
      db.clinicalProblems.where('patientId').equals(patient.id).toArray(),
      db.prescriptions.where('patientId').equals(patient.id).toArray(),
    ]);
    const facts: RecordFacts = {
      patient: {
        address: patient.address, city: patient.city, state: patient.state, allergies: patient.allergies, chronicConditions: patient.chronicConditions,
        genotype: patient.genotype, nextOfKin: patient.nextOfKin,
      },
      problems: problems.map(p => ({ label: p.label, status: String(p.status) })),
      prescriptions: prescriptions as unknown as RecordFacts['prescriptions'],
    };
    edit({ plan: prefillPlan(e.plan, facts), address: prefillAddress(e.address, facts) });
    toast.success('Filled from the record — check and save');
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) { toast.error('This device cannot share its location'); return; }
    navigator.geolocation.getCurrentPosition(
      pos => edit({ address: { ...e.address, gps: { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), accuracyM: Math.round(pos.coords.accuracy), at: new Date().toISOString() } } }),
      () => toast.error('Location not available — allow location access and try again'),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const pdf = (kind: 'plan' | 'fees' | 'agreement') => {
    if (!basics) return;
    try {
      if (kind === 'plan') renderPlanPdf(e, basics, settings).save(homeCareFileName('plan', basics));
      else if (kind === 'fees') renderFeesPdf(e, basics, settings).save(homeCareFileName('fees', basics));
      else {
        const r = renderAgreementPdf(e, basics, settings);
        if (r.hashMatches === false) toast('The plan changed after it was signed: the PDF says so.', { icon: '⚠️' });
        r.doc.save(homeCareFileName('agreement', basics));
      }
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not make the PDF'); }
  };

  /** The signer's copy with the signing certificate (the same PDF the signer downloads from the link). */
  const signedCopy = async () => {
    if (!basics) return;
    try {
      const r = await renderSignedCopyForStaff(e, basics, settings);
      if (!r) return;
      if (!r.documentMatches) toast('The plan changed after it was signed: the certificate says so.', { icon: '⚠️' });
      r.doc.save(r.fileName);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not make the PDF'); }
  };

  const safety = [...HOME_SAFETY_CHECKS, ...extraSafetyChecks(profile.group)];
  const linkedDiet = nutritionPlans.find(n => n.id === e.diet.nutritionPlanId);

  return (
    <div className="w-full min-w-0 max-w-3xl mx-auto p-3 sm:p-4 space-y-3 pb-28" data-testid="hc-enrolment">
      <div className="flex items-center gap-2">
        <button type="button" className={btn} onClick={() => navigate('/home-care')} aria-label="Back"><ArrowLeft size={18} /></button>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-bold truncate">{basics ? patientName(basics) : 'Patient'} · home care</h1>
          <p className="text-xs text-gray-600">{profile.ageText}{profile.group === 'child' ? ' · child' : profile.group === 'older' ? ' · older adult' : ''} · {STATUS_LABEL[e.status]}</p>
        </div>
        <button type="button" className={btn + ' inline-flex items-center gap-1'} onClick={() => navigate(`/briefing/home-care/${e.id}`)} aria-label="Team briefing" data-testid="hc-team-briefing"><Presentation size={18} /><span className="hidden sm:inline">Team briefing</span></button>
        <button type="button" className={btn} onClick={() => setSheet('settings')} aria-label="Settings"><Settings size={18} /></button>
      </div>

      {e.applicationId && <p className="text-xs text-gray-600" data-testid="hc-from-application">From an online application{e.assessment?.source === 'application' ? ' (assessment prefilled from it)' : ''}.</p>}

      <ol className="flex gap-1 overflow-x-auto text-[11px]" aria-label="Progress">
        <li className={`flex-none rounded-full px-2 py-1 ${assessment === 'complete' ? 'bg-teal-100 text-teal-900' : assessment === 'not_recorded' ? 'bg-gray-100 text-gray-500' : e.status === 'withdrawn' ? 'bg-gray-100 text-gray-500' : 'bg-amber-500 text-white'}`}
          data-testid="hc-step-assessment">Needs assessment{assessment === 'not_recorded' ? ' (not recorded)' : ''}</li>
        {STEPS.map((s, i) => (
          <li key={s} className={`flex-none rounded-full px-2 py-1 ${e.status === 'withdrawn' ? 'bg-gray-100 text-gray-500' : i < step ? 'bg-teal-100 text-teal-900' : i === step ? 'bg-teal-700 text-white' : 'bg-gray-100 text-gray-500'}`}>{STATUS_LABEL[s]}</li>
        ))}
        {e.status === 'withdrawn' && <li className="flex-none rounded-full px-2 py-1 bg-red-700 text-white">{STATUS_LABEL.withdrawn}</li>}
      </ol>

      {gaps.length > 0 && canManage && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm">Settings to fill before sending the plan: {gaps.join(', ')}. <button type="button" className="underline" onClick={() => setSheet('settings')}>Open settings</button></p>
      )}

      {e.status !== 'active' && e.status !== 'completed' && e.status !== 'withdrawn' && (
        <div className="rounded-xl border border-gray-200 bg-white p-3" data-testid="hc-checklist">
          <p className="font-semibold mb-1">Before care can start</p>
          <ul className="space-y-1">
            {checklist.map(c => (
              <li key={c.id} className="flex gap-2 text-sm">
                {c.done ? <CheckCircle2 size={18} className="text-teal-700 flex-none" /> : <Circle size={18} className="text-gray-400 flex-none" />}
                <span>{c.label}{!c.done && c.hint ? <span className="block text-xs text-gray-600">{c.hint}</span> : null}{c.warning ? <span className="block text-xs text-amber-800">{c.warning}</span> : null}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(e.patientLink || (planProofs.proofs?.length ?? 0) > 0) && e.status !== 'completed' && e.status !== 'withdrawn' && (
        <Section id="receipts" title="Payments from the family" summary={planProofs.proofs ? `${planProofs.proofs.filter(p => p.status === 'pending').length} to check` : 'online'}
          open={(planProofs.proofs ?? []).some(p => p.status === 'pending')} tone={(planProofs.proofs ?? []).some(p => p.status === 'pending') ? 'amber' : undefined}>
          <p className="text-xs text-gray-600">Receipts sent on the patient's plan link. Check the account, then confirm: the amount is recorded as a payment, and care starts by itself once the up-front fees ({naira(fees.requiredUpfront)}) are paid and every other item is done.</p>
          <ProofReview {...planProofs} canDecide={canPay} actor={actor} confirmLabel={renewal ? 'Money received — renew the plan' : 'Money received — record it'} onConfirm={confirmPlanReceipt} empty="No receipt uploaded on the plan link yet." />
        </Section>
      )}

      <CapacityNoteSection e={e} ageGroup={profile.group} canRecord={canCapacity && isEditable(e)} actor={actor} dirty={dirty}
        onAct={(fn, ok) => void act(fn, ok)} />

      {e.status !== 'withdrawn' && (assessment === 'pending' || !!e.assessment?.visit) && (
        <AssessmentVisitSection e={e} editable={editable} canPay={canPay} actor={actor} settings={settings} dirty={dirty}
          patient={patient ? { firstName: patient.firstName, name: [patient.firstName, patient.lastName].filter(Boolean).join(' '), phone: patient.phone, nextOfKin: patient.nextOfKin } : null}
          app={application.row} appError={application.error} onAppChanged={() => void application.reload()}
          onEdit={a => edit({ assessment: a })} persist={persist} />
      )}

      <AssessmentSection e={e} editable={editable} actor={actor}
        blockReason={visitFeeBlocksCompletion(e.assessment, visitFeeOf(e.assessment, settings.assessmentFee, application.row), application.row)}
        onEdit={a => edit({ assessment: a })}
        onAct={(fn, ok) => void act(fn, ok)} />

      {renewal && (
        <RenewalSection e={e} r={renewal} canPay={canPay} canManage={canManage} actor={actor} settings={settings} dirty={dirty}
          patient={patient ? { name: [patient.firstName, patient.lastName].filter(Boolean).join(' '), phone: patient.phone, nextOfKin: patient.nextOfKin } : null}
          persist={persist} />
      )}

      {(e.status === 'active' || e.status === 'completed') && (
        <Section id="duties" title="Duties and visits" summary="done · outstanding · overdue" open={e.status === 'active'}>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn} onClick={() => setSheet('visits')} disabled={dirty}><Link2 size={16} className="inline" /> Visit links</button>
              <button type="button" className={btn} onClick={() => setSheet('report')} disabled={dirty}><FileText size={16} className="inline" /> Weekly update</button>
            </div>
          )}
          <DutiesPanel enrolments={[saved]} canManage={canManage} actor={actor} settings={settings} />
          <FamilyTicksPanel e={saved} ageGroup={profile.group} />
          <HomeMedicinesPanel e={saved} />
          <HomeLabsPanel e={saved} />
        </Section>
      )}

      <Section title="Team" summary={`${e.team.length} member(s)`} open={e.team.length === 0}>
        <TeamEditor e={e} disabled={!editable} ageGroup={profile.group} onChange={team => edit({ team })} />
      </Section>

      <Section title="Home and access" summary={e.address.houseAddress || 'no address'}>
        <fieldset disabled={!editable} className="space-y-2">
          <Area label="House address" value={e.address.houseAddress} onChange={v => edit({ address: { ...e.address, houseAddress: v } })} rows={2} />
          <Text label="Landmark" value={e.address.landmark} onChange={v => edit({ address: { ...e.address, landmark: v } })} placeholder="e.g. Opposite the Total filling station" />
          <Area label="Directions" value={e.address.directions} onChange={v => edit({ address: { ...e.address, directions: v } })} rows={2} />
          <div className="grid grid-cols-2 gap-2">
            <Text label="LGA" value={e.address.lga} onChange={v => edit({ address: { ...e.address, lga: v } })} />
            <Text label="State" value={e.address.state} onChange={v => edit({ address: { ...e.address, state: v } })} />
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className={btn} onClick={useMyLocation}><MapPin size={16} className="inline" /> Use my location</button>
            {e.address.gps && <a className="text-sm text-teal-700 underline" href={`https://maps.google.com/?q=${e.address.gps.lat},${e.address.gps.lng}`} target="_blank" rel="noreferrer">{e.address.gps.lat}, {e.address.gps.lng} (±{e.address.gps.accuracyM ?? '?'} m)</a>}
          </div>
          <Area label="Access notes" value={e.address.accessNotes} onChange={v => edit({ address: { ...e.address, accessNotes: v } })} rows={2} placeholder="Gate, dogs, parking, floor" />
          <Text label="Who is at home during visits" value={e.address.whoIsHome} onChange={v => edit({ address: { ...e.address, whoIsHome: v } })} />
          <p className="text-sm font-semibold pt-1">Home safety{profile.group === 'child' ? ' (child)' : profile.group === 'older' ? ' (falls)' : ''}</p>
          {safety.map(c => (
            <Toggle key={c.id} checked={!!e.address.safety?.[c.id]} onChange={v => edit({ address: { ...e.address, safety: { ...e.address.safety, [c.id]: v } } })}>{c.label}</Toggle>
          ))}
          <Area label="Safety notes" value={e.address.safetyNotes} onChange={v => edit({ address: { ...e.address, safetyNotes: v } })} rows={2} />
        </fieldset>
      </Section>

      <Section title="Schedule" summary={e.schedule.startDate ? `from ${e.schedule.startDate}` : 'no start date'}>
        <fieldset disabled={!editable} className="grid grid-cols-2 gap-2">
          <Text label="Start" type="date" value={e.schedule.startDate} onChange={v => edit({ schedule: { ...e.schedule, startDate: v } })} />
          {e.fees.planOptions ? (
            <p className="text-xs text-gray-600 self-end" data-testid="hc-schedule-plan-note">The length follows the plan the family chooses (2 or 4 weeks); each renewal adds another period.</p>
          ) : (
            <>
              <Text label="End" type="date" value={e.schedule.endDate} onChange={v => edit({ schedule: { ...e.schedule, endDate: v } })} />
              <Num label="Or: weeks" value={e.schedule.durationWeeks} onChange={v => edit({ schedule: { ...e.schedule, durationWeeks: v } })} />
            </>
          )}
          <Text label="First review" type="date" value={e.schedule.reviewDate} onChange={v => edit({ schedule: { ...e.schedule, reviewDate: v } })} />
          <div className="col-span-2"><Area label="Notes" value={e.schedule.notes} onChange={v => edit({ schedule: { ...e.schedule, notes: v } })} rows={2} /></div>
        </fieldset>
      </Section>

      <Section title="Management plan" summary={`${e.plan.problems?.length ?? 0} problem(s) · ${e.plan.escalation?.length ?? 0} red flag(s)`}>
        {/* The raw draft: blank lines being typed must survive until save. */}
        <PlanEditor e={draft} disabled={!editable} profile={profile} onChange={plan => edit({ plan })} onPrefill={editable ? () => void prefill() : undefined} />
      </Section>

      <Section title="Diet" summary={linkedDiet ? 'nutrition plan linked' : 'not linked'}>
        <fieldset disabled={!editable} className="space-y-2">
          <p className="text-xs text-gray-600">The diet comes from the nutrition module — make or update the plan there, then link it here.</p>
          <Select label="Nutrition plan" value={e.diet.nutritionPlanId}
            options={nutritionPlans.map(n => ({ id: n.id, label: `${String(n.planType ?? 'plan').replace(/_/g, ' ')} · ${n.status ?? ''} · ${n.startDate ? new Date(n.startDate as unknown as string).toLocaleDateString('en-GB') : ''}` }))}
            onChange={pid => { const np = nutritionPlans.find(n => n.id === pid); edit({ diet: { ...e.diet, nutritionPlanId: pid || undefined, summary: np ? dietSummary(np as Parameters<typeof dietSummary>[0]) : undefined } }); }} />
          {e.diet.summary && <ul className="list-disc pl-5 text-sm">{e.diet.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>}
          <Area label="Feeding instructions for the team" value={e.diet.instructions} onChange={v => edit({ diet: { ...e.diet, instructions: v } })} rows={2} />
          <Link className="text-sm text-teal-700 underline" to={`/nutrition?patientId=${encodeURIComponent(e.patientId)}`}>Open the nutrition planner</Link>
        </fieldset>
      </Section>

      <Section title="Fees" summary={e.fees.planOptions && !e.fees.planChoice
        ? planTotals.map(o => `${o.label.replace(' plan', '')} ${naira(o.total)}`).join(' · ')
        : `${naira(fees.packageTotal)} · up front ${naira(fees.requiredUpfront)}`}>
        <fieldset disabled={!editable} className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Num label="Coordination fee (₦)" value={e.fees.coordinationFee?.amount} onChange={v => edit({ fees: { ...e.fees, coordinationFee: v != null ? { amount: v, basis: e.fees.coordinationFee?.basis ?? 'one_off' } : undefined } })} />
            <Select label="Charged" value={e.fees.coordinationFee?.basis} options={BASIS} onChange={b => edit({ fees: { ...e.fees, coordinationFee: { amount: e.fees.coordinationFee?.amount ?? 0, basis: b } } })} />
            <Num label="Consumables estimate (₦)" value={e.fees.consumables?.amount} onChange={v => edit({ fees: { ...e.fees, consumables: v != null ? { amount: v, basis: e.fees.consumables?.basis ?? 'per_week' } : undefined } })} />
            <Select label="Charged" value={e.fees.consumables?.basis} options={BASIS} onChange={b => edit({ fees: { ...e.fees, consumables: { amount: e.fees.consumables?.amount ?? 0, basis: b } } })} />
          </div>
          {(e.fees.otherItems ?? []).map((it, i) => (
            <div key={it.id} className="grid grid-cols-3 gap-2 items-end">
              <Text label="Item" value={it.label} onChange={v => edit({ fees: { ...e.fees, otherItems: e.fees.otherItems!.map((x, j) => (j === i ? { ...x, label: v } : x)) } })} />
              <Num label="₦" value={it.amount} onChange={v => edit({ fees: { ...e.fees, otherItems: e.fees.otherItems!.map((x, j) => (j === i ? { ...x, amount: v ?? 0 } : x)) } })} />
              <Select label="Charged" value={it.basis} options={BASIS} onChange={b => edit({ fees: { ...e.fees, otherItems: e.fees.otherItems!.map((x, j) => (j === i ? { ...x, basis: b } : x)) } })} />
            </div>
          ))}
          <button type="button" className={btn} onClick={() => edit({ fees: { ...e.fees, otherItems: [...(e.fees.otherItems ?? []), { id: globalThis.crypto.randomUUID(), label: '', amount: 0, basis: 'one_off' }] } })}>Add a fee item</button>
          <Toggle checked={!!e.fees.planOptions} disabled={!!e.agreement} testId="hc-plan-options"
            onChange={v => edit({ fees: { ...e.fees, planOptions: v || undefined, planChoice: undefined } })}>
            The family chooses a 2-weekly or a monthly plan on the link (each paid in full up front, then renewed)</Toggle>
          {e.fees.planOptions ? (
            <div className="rounded-lg border border-teal-200 bg-teal-50 p-2 text-sm space-y-1" data-testid="hc-plan-totals">
              {planTotals.map(o => (
                <p key={o.id} className={e.fees.planChoice === o.id ? 'font-semibold text-teal-950' : ''}>
                  {o.label} ({o.weeks} weeks): <strong>{naira(o.total)}</strong> up front{o.renewal !== o.total ? `, then ${naira(o.renewal)} each renewal` : ', the same each renewal'}
                  {e.fees.planChoice === o.id ? ' — chosen and signed' : ''}
                </p>
              ))}
              {!e.fees.planChoice && <p className="text-xs text-gray-700">The family sees both on the plan link and signs the one they choose.</p>}
            </div>
          ) : (
            <>
              <Select label="Paid before care starts" value={e.fees.terms ?? 'full_package'} options={[{ id: 'full_package', label: 'The whole package' }, { id: 'first_period', label: 'The first period, then each period in advance' }]} onChange={t => edit({ fees: { ...e.fees, terms: t } })} />
              {e.fees.terms === 'first_period' && <Num label="Weeks in each period" value={e.fees.periodWeeks} onChange={v => edit({ fees: { ...e.fees, periodWeeks: v } })} />}
            </>
          )}
          <table className="w-full text-sm mt-2"><tbody>
            {fees.lines.map((l, i) => <tr key={i} className="border-b"><td className="py-1">{l.label}<span className="block text-xs text-gray-500">{l.note}</span>{l.basis === 'per_visit' && l.total != null && <span className="block text-xs text-gray-700" data-testid="hc-fee-member-total">{naira(l.total)} for {l.weeks} week{l.weeks === 1 ? '' : 's'}</span>}</td><td className="text-right">{naira(l.amount)}</td></tr>)}
            <tr><td>Per week</td><td className="text-right">{naira(fees.perWeek)}</td></tr>
            <tr><td>{e.fees.planOptions ? `${planOf(e.fees)?.label ?? 'Plan'}${e.fees.planChoice ? '' : ' (until the family chooses)'}` : `Package (${fees.weeks} wk${fees.weeksAssumed ? ', assumed' : ''})`}</td><td className="text-right font-semibold">{naira(fees.packageTotal)}</td></tr>
            <tr><td>Up front</td><td className="text-right font-bold">{naira(fees.requiredUpfront)}</td></tr>
            <tr><td>Received</td><td className="text-right">{naira(paidTotal(e.payments))}</td></tr>
          </tbody></table>
          {fees.missingFees.length > 0 && <p className="text-xs text-amber-800">No fee yet: {fees.missingFees.join(', ')}</p>}
        </fieldset>
      </Section>

      <Section title="Documents" summary="PDF and WhatsApp">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => pdf('plan')}><FileText size={16} className="inline" /> Plan PDF</button>
          <button type="button" className={btn} onClick={() => pdf('fees')}><FileText size={16} className="inline" /> Fee summary PDF</button>
          <button type="button" className={btn} onClick={() => pdf('agreement')}><FileText size={16} className="inline" /> {e.agreement ? 'Signed agreement PDF' : 'Agreement PDF'}</button>
          {e.agreement && <button type="button" className={btn} onClick={() => void signedCopy()} data-testid="hc-staff-signed-copy"><FileText size={16} className="inline" /> Signed copy + signing certificate</button>}
          {basics && sendGate.ok && (
            <a className={btn + ' inline-flex items-center gap-1'} target="_blank" rel="noreferrer"
              href={whatsAppUrl(feeSummaryText(e, basics, settings), whatsappNumber(patient?.phone))}><MessageCircle size={16} /> Send summary to patient</a>
          )}
          {basics && !sendGate.ok && (
            <button type="button" className={btn + ' inline-flex items-center gap-1'} disabled title={sendGate.reason}><MessageCircle size={16} /> Send summary to patient</button>
          )}
        </div>
        {basics && (e.payments ?? []).some(p => !p.voidedAt) && (
          <div className="mt-3 space-y-2 border-t pt-2" data-testid="hc-acks">
            <p className="text-sm font-semibold">Acknowledgement of payment</p>
            {(e.payments ?? []).filter(p => !p.voidedAt).map(p => (
              <div key={p.id} className="rounded-lg border p-2 space-y-1">
                <p className="text-sm">{p.date} · {naira(p.amount)}{p.reference ? ` · ref ${p.reference}` : ''}</p>
                <AckButtons testId={`hc-ack-${p.id.slice(0, 8)}`} label="Receipt"
                  make={() => ackFromPayment(e, p.id, basics, settings, new Date(), planProofs.proofs?.find(x => x.payment_id === p.id)?.payer_name)} />
              </div>
            ))}
          </div>
        )}
        {!sendGate.ok && <p className="text-xs text-amber-800 mt-1">{sendGate.reason}</p>}
        {sendGate.warning && <p className="text-xs text-amber-800 mt-1">{sendGate.warning}</p>}
      </Section>

      {canManage && (e.status === 'active' || canWithdraw(e)) && (
        <Section title={e.status === 'active' ? 'Finish home care' : 'Withdraw'} tone="red">
          <Text label={e.status === 'active' ? 'Note (to complete) or reason (to withdraw)' : 'Reason for withdrawal'} value={endNote} onChange={setEndNote} />
          <div className="flex gap-2">
            {canComplete(e) && <button type="button" className={btnPrimary} onClick={() => void act(() => completeCare(e, actor, new Date(), endNote), 'Home care completed')}>Complete</button>}
            <button type="button" className={btn} disabled={!endNote.trim()} onClick={() => void act(() => withdrawCare(e, endNote, actor, new Date()), 'Withdrawn')}>Withdraw</button>
          </div>
        </Section>
      )}

      <div className="fixed bottom-0 inset-x-0 bg-white border-t p-2 flex gap-2 justify-center z-30" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
        {editable && <AsyncButton type="button" className={btnPrimary} busy={busy} status={saveStatus.status} disabled={!dirty} onClick={() => void save()} doneLabel="Saved">Save</AsyncButton>}
        {canManage && <button type="button" className={btn} onClick={() => setSheet('links')} disabled={dirty} title={dirty ? 'Save first' : undefined}><Link2 size={16} className="inline" /> Links</button>}
        {canPay && <button type="button" className={btn} onClick={() => setSheet('pay')} disabled={dirty} title={dirty ? 'Save first' : undefined}><Wallet size={16} className="inline" /> Payment</button>}
        {canManage && e.status !== 'active' && isEditable(e) && (
          <button type="button" className={btnPrimary} disabled={!gate.ok || dirty} title={gate.ok ? undefined : gate.missing.join('; ')}
            onClick={() => void act(() => startCare(e, actor, new Date(), hash, profile.group), 'Home care started').then(ok => { if (ok) setSheet('visits'); })}>Start care</button>
        )}
      </div>

      {sheet === 'links' && basics && (
        <LinksSheet open onClose={() => setSheet(null)} e={e} patient={basics} patientPhone={patient?.phone} settings={settings} actor={actor} onEnrolment={persist} onVisitLinks={() => setSheet('visits')} />
      )}
      {sheet === 'pay' && <PaymentSheet open onClose={() => setSheet(null)} e={e} actor={actor} onEnrolment={persist} />}
      {sheet === 'visits' && basics && <VisitLinksSheet open onClose={() => setSheet(null)} e={saved} patient={basics} settings={settings} actor={actor} />}
      {sheet === 'report' && basics && patient && <WeeklyReportSheet open onClose={() => setSheet(null)} e={saved} patient={patient} settings={settings} actor={actor} />}
      {sheet === 'settings' && <SettingsSheet open onClose={() => setSheet(null)} hospitalId={user?.hospitalId} actor={actor} canManage={canManage} />}
    </div>
  );
}
