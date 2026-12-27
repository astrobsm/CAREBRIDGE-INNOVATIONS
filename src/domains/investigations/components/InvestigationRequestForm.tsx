/**
 * Investigation Request Form
 * Dynamic checkbox-driven form for ordering investigations.
 * Supports 9 categories from INVESTIGATION_CATALOG.
 * Prints to A4 or 80mm thermal via browser print stylesheet.
 *
 * Routes:
 *   /patients/:patientId/investigations/request/new
 *   /investigation-requests/:bundleId
 */

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { teleconsultEncounterFromSearch } from '../../teleconsult/notes/papers';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { v4 as uuidv4 } from 'uuid';
import {
  ClipboardList,
  Printer,
  Save,
  Send,
  AlertCircle,
  Activity,
  Calculator,
  FileDown,
  Share2,
} from 'lucide-react';
import { db } from '../../../database';
import { PatientOps } from '../../../database/operations';
import { useAuth } from '../../../contexts/AuthContext';
import {
  INVESTIGATION_CATALOG,
  InvestigationRequestOps,
} from '../../../services/investigationRequestService';
import type {
  InvestigationRequestBundle,
  InvestigationRequestItem,
} from '../../../types';
import ThermalReceipt80mm from './ThermalReceipt80mm';
import { buildInvestigationRequestPdf, investigationRequestFileName } from '../requestPdf';
import { preloadPDFLogo } from '../../../utils/pdfUtils';
import { patientFullName } from '../../../utils/patientName';

/** The ticked focus areas, saved comma-joined. */
const focusList = (v: unknown): string[] => (typeof v === 'string' && v ? v.split(', ').filter(Boolean) : []);
/** Tick / untick one focus area, keeping the catalogue's order. */
const toggleFocus = (v: unknown, f: string, order: string[]): string => {
  const cur = new Set(focusList(v));
  if (cur.has(f)) cur.delete(f); else cur.add(f);
  return order.filter((o) => cur.has(o)).join(', ');
};

/** 80 mm slips still use the browser print; A4 is a generated PDF. */
type PrintMode = 'none' | 'thermal';
type Then = 'none' | 'thermal' | 'pdf';

const InvestigationRequestForm = () => {
  const { patientId, bundleId } = useParams<{ patientId?: string; bundleId?: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sourceModule = (searchParams.get('source') as InvestigationRequestBundle['sourceModule']) || 'general';
  const sourceAssessmentId = searchParams.get('assessmentId') || undefined;
  // ?from=teleconsult&encounter=<id>: requested during a video consultation, so the
  // form can be released to the patient's page with the call's papers.
  const teleEncounter = teleconsultEncounterFromSearch(searchParams);
  const { user } = useAuth();

  // --- Load existing bundle (view/edit) ----------------------------------
  const existingBundle = useLiveQuery(
    () => (bundleId ? db.table<InvestigationRequestBundle>('investigationRequestBundles').get(bundleId) : undefined),
    [bundleId]
  );

  const effectivePatientId = patientId || existingBundle?.patientId;
  const patient = useLiveQuery(
    () => (effectivePatientId ? PatientOps.getById(effectivePatientId) : undefined),
    [effectivePatientId]
  );

  // --- Form state ---------------------------------------------------------
  const [items, setItems] = useState<Record<string, InvestigationRequestItem>>({});
  const [diagnosis, setDiagnosis] = useState('');
  const [affectedSide, setAffectedSide] = useState<'left' | 'right' | 'bilateral' | 'na'>('na');
  const [priority, setPriority] = useState<'routine' | 'urgent' | 'STAT'>('routine');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [clinicianDesignation, setClinicianDesignation] = useState('');
  const [clinicianBleep, setClinicianBleep] = useState('');
  const [crossmatchUnits, setCrossmatchUnits] = useState<number>(2);
  const [printMode, setPrintMode] = useState<PrintMode>('none');
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // The logo is drawn into the PDF from a cache, so load it before the first export.
  useEffect(() => { void preloadPDFLogo(); }, []);

  // Leave print mode once the print dialog closes, so the slip never lingers in the page.
  useEffect(() => {
    const done = () => setPrintMode('none');
    window.addEventListener('afterprint', done);
    return () => window.removeEventListener('afterprint', done);
  }, []);

  // Hydrate state from existing bundle
  useEffect(() => {
    if (!existingBundle) return;
    const map: Record<string, InvestigationRequestItem> = {};
    existingBundle.items.forEach((it) => {
      map[it.code] = it;
    });
    setItems(map);
    setDiagnosis(existingBundle.diagnosis || '');
    setAffectedSide(existingBundle.affectedSide || 'na');
    setPriority(existingBundle.priority === 'stat' ? 'STAT' : existingBundle.priority);
    setClinicalNotes(existingBundle.clinicalNotes || '');
    setClinicianDesignation(existingBundle.clinicianDesignation || '');
    setClinicianBleep(existingBundle.clinicianBleep || '');
    setSubmitted(existingBundle.status !== 'draft');
  }, [existingBundle]);

  // --- Patient age (for eGFR) --------------------------------------------
  const patientAge = useMemo(() => {
    if (!patient?.dateOfBirth) return 0;
    const dob = new Date(patient.dateOfBirth);
    const diff = Date.now() - dob.getTime();
    return Math.floor(diff / (365.25 * 24 * 60 * 60 * 1000));
  }, [patient]);

  // Sex is never assumed (owner 27 Dec 2026): eGFR needs it, so it is left blank when unknown.
  const patientGender: 'male' | 'female' | undefined = patient?.gender === 'female' || patient?.gender === 'male' ? patient.gender : undefined;

  // --- Item toggling ------------------------------------------------------
  const toggleItem = (
    category: InvestigationRequestItem['category'],
    group: string,
    code: string,
    name: string
  ) => {
    if (submitted) return;
    setItems((prev) => {
      const next = { ...prev };
      const current = next[code];
      if (current?.ticked) {
        next[code] = { ...current, ticked: false };
      } else {
        next[code] = current
          ? { ...current, ticked: true }
          : {
              id: uuidv4(),
              category,
              group,
              code,
              name,
              ticked: true,
            };
      }
      return next;
    });
  };

  const setItemModifier = (code: string, key: string, value: string | number) => {
    setItems((prev) => {
      const it = prev[code];
      if (!it) return prev;
      return {
        ...prev,
        [code]: {
          ...it,
          modifiers: { ...(it.modifiers || {}), [key]: value },
        },
      };
    });
  };

  // --- eGFR autocalc (if creatinine + age + gender) ----------------------
  // (Live preview when user ticks renal creatinine; result is informational here;
  // the autocalc is wired in ComorbiditiesStep elsewhere.)
  const renalCreatinineCode = 'creatinine';
  const creatinineTicked = items[renalCreatinineCode]?.ticked;
  // No sample figure: a made-up creatinine gave a made-up eGFR and CKD stage.
  const egfrNeeds = [patientAge ? '' : 'date of birth', patientGender ? '' : 'sex'].filter(Boolean);

  // --- Save / Submit ------------------------------------------------------
  const buildBundle = (status: 'draft' | 'requested'): Omit<InvestigationRequestBundle, 'createdAt' | 'updatedAt'> & { id: string } => {
    const tickedItems = Object.values(items).filter((it) => it.ticked);
    // Persist crossmatch units onto the crossmatch item, if ticked
    const finalItems = tickedItems.map((it) =>
      it.code === 'crossmatch'
        ? { ...it, modifiers: { ...(it.modifiers || {}), units: crossmatchUnits } }
        : it
    );

    return {
      id: existingBundle?.id || uuidv4(),
      patientId: effectivePatientId!,
      hospitalId: patient?.hospitalId || patient?.registeredHospitalId || 'global',
      sourceModule,
      sourceAssessmentId,
      ...(existingBundle?.encounterId ? { encounterId: existingBundle.encounterId } : teleEncounter ? { encounterId: teleEncounter } : {}),
      requestDate: existingBundle?.requestDate || new Date(),
      requestedBy: user?.id || 'unknown',
      requestedByName: user ? `${(user as any).firstName || ''} ${(user as any).lastName || ''}`.trim() || (user as any).name || (user as any).email : undefined,
      clinicianDesignation,
      clinicianBleep,
      diagnosis,
      affectedSide,
      priority: priority === 'STAT' ? 'stat' : priority,
      clinicalNotes,
      items: finalItems,
      status,
    };
  };

  const handleSaveDraft = async () => {
    if (!effectivePatientId) return;
    setSaving(true);
    try {
      const bundle = buildBundle('draft');
      const now = new Date();
      const full: InvestigationRequestBundle = {
        ...bundle,
        createdAt: existingBundle?.createdAt || now,
        updatedAt: now,
      };
      await db.table('investigationRequestBundles').put(full);
      toast.success('Draft saved');
      if (!existingBundle) navigate(`/investigation-requests/${full.id}`, { replace: true });
    } catch (err) {
      console.error(err);
      toast.error('Failed to save draft');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (then: Then = 'none') => {
    if (!effectivePatientId) return;
    const tickedCount = Object.values(items).filter((it) => it.ticked).length;
    if (tickedCount === 0) {
      toast.error('Select at least one investigation');
      return;
    }
    setSaving(true);
    try {
      const bundle = buildBundle('requested');
      await InvestigationRequestOps.submitBundle(bundle as InvestigationRequestBundle);
      setSubmitted(true);
      toast.success(`Submitted ${tickedCount} investigation${tickedCount === 1 ? '' : 's'}`);
      if (then === 'pdf') {
        exportPdf('download', { ...(bundle as InvestigationRequestBundle), createdAt: new Date(), updatedAt: new Date() });
      } else if (then === 'thermal') {
        setPrintMode('thermal');
        setTimeout(() => window.print(), 200);
      }
      if (!existingBundle) navigate(`/investigation-requests/${bundle.id}`, { replace: true });
    } catch (err) {
      console.error(err);
      toast.error('Failed to submit');
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = (mode: PrintMode) => {
    setPrintMode(mode);
    setTimeout(() => window.print(), 200);
  };

  /** Download, open (to print from the PDF viewer) or share the A4 request. */
  const exportPdf = (how: 'download' | 'open' | 'share', b: InvestigationRequestBundle = bundleForPrint()) => {
    if (!patient) return;
    try {
      const doc = buildInvestigationRequestPdf(b, patient);
      const name = investigationRequestFileName(patient, b);
      if (how === 'download') { doc.save(name); return; }
      const blob = doc.output('blob');
      if (how === 'share') {
        const file = new File([blob], name, { type: 'application/pdf' });
        if (navigator.canShare?.({ files: [file] })) {
          navigator.share({ files: [file], title: 'Investigation request' }).catch(() => {});
          return;
        }
        doc.save(name);
        toast('Sharing is not available on this device, so the PDF was downloaded.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const w = window.open(url, '_blank');
      if (!w) { doc.save(name); toast('Pop-ups are blocked, so the PDF was downloaded instead.'); }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      console.error(err);
      toast.error('Could not make the PDF');
    }
  };

  if (!effectivePatientId) {
    return (
      <div className="p-6 text-center text-gray-500">
        <AlertCircle className="w-12 h-12 mx-auto mb-2" />
        No patient selected.
      </div>
    );
  }

  if (!patient) {
    return <div className="p-6 text-center text-gray-500">Loading patient…</div>;
  }

  const tickedItemsArr = Object.values(items).filter((it) => it.ticked);
  const tickedCount = tickedItemsArr.length;

  // For print components
  function bundleForPrint(): InvestigationRequestBundle {
    return {
      ...(buildBundle(submitted ? 'requested' : 'draft') as InvestigationRequestBundle),
      createdAt: existingBundle?.createdAt || new Date(),
      updatedAt: new Date(),
    };
  }

  return (
    <div className="max-w-6xl mx-auto p-4">
      {/* ------- 80 mm SLIP (printed alone: everything else in the page is hidden while printing) ------- */}
      {printMode === 'thermal' && createPortal(
        <div className="ir-print-root" data-testid="ir-print-slip">
          <ThermalReceipt80mm bundle={bundleForPrint()} patient={patient} />
          <style>{`
            .ir-print-root { display: none; }
            @media print {
              body > *:not(.ir-print-root) { display: none !important; }
              .ir-print-root { display: block !important; }
              html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; height: auto !important; min-height: 0 !important; overflow: visible !important; }
            }
            @page { size: 80mm auto; margin: 3mm; }
          `}</style>
        </div>,
        document.body,
      )}

      {/* ------- SCREEN UI ------- */}
      <div className="screen-only">
        <div className="bg-white rounded-lg shadow p-4 mb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ClipboardList className="w-8 h-8 text-primary-600" />
            <div>
              <h1 className="text-xl font-bold">Investigation Request</h1>
              <p className="text-sm text-gray-500">
                {patientFullName(patient)} · {patient.hospitalNumber} · {patientAge}y {patientGender ?? 'sex not recorded'}
              </p>
            </div>
          </div>
          <div className="text-right text-sm">
            <div className="font-semibold">{tickedCount} selected</div>
            <div className="text-gray-500">
              Status:{' '}
              <span className={submitted ? 'text-green-600 font-medium' : 'text-yellow-600 font-medium'}>
                {existingBundle?.status || 'draft'}
              </span>
            </div>
          </div>
        </div>

        {/* Clinical Header */}
        <div className="bg-white rounded-lg shadow p-4 mb-4 grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="block">
            <span className="text-sm font-medium text-gray-700">Working Diagnosis</span>
            <input
              type="text"
              className="mt-1 w-full border rounded px-2 py-1"
              value={diagnosis}
              onChange={(e) => setDiagnosis(e.target.value)}
              disabled={submitted}
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-gray-700">Affected Side</span>
            <select
              className="mt-1 w-full border rounded px-2 py-1"
              value={affectedSide}
              onChange={(e) => setAffectedSide(e.target.value as any)}
              disabled={submitted}
            >
              <option value="na">N/A</option>
              <option value="left">Left</option>
              <option value="right">Right</option>
              <option value="bilateral">Bilateral</option>
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-medium text-gray-700">Priority</span>
            <select
              className="mt-1 w-full border rounded px-2 py-1"
              value={priority}
              onChange={(e) => setPriority(e.target.value as any)}
              disabled={submitted}
            >
              <option value="routine">Routine</option>
              <option value="urgent">Urgent</option>
              <option value="STAT">STAT</option>
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-medium text-gray-700">Clinician Designation</span>
            <input
              type="text"
              className="mt-1 w-full border rounded px-2 py-1"
              value={clinicianDesignation}
              onChange={(e) => setClinicianDesignation(e.target.value)}
              disabled={submitted}
              placeholder="e.g. Surgeon, House Officer"
            />
          </label>
          <label className="block md:col-span-2">
            <span className="text-sm font-medium text-gray-700">Clinical Notes</span>
            <textarea
              className="mt-1 w-full border rounded px-2 py-1"
              rows={2}
              value={clinicalNotes}
              onChange={(e) => setClinicalNotes(e.target.value)}
              disabled={submitted}
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-gray-700">Bleep / Contact</span>
            <input
              type="text"
              className="mt-1 w-full border rounded px-2 py-1"
              value={clinicianBleep}
              onChange={(e) => setClinicianBleep(e.target.value)}
              disabled={submitted}
            />
          </label>
        </div>

        {/* eGFR preview */}
        {creatinineTicked && (
          <div className="bg-blue-50 border border-blue-200 rounded p-3 mb-4 flex items-center gap-2 text-sm">
            <Calculator className="w-4 h-4 text-blue-600" />
            <span>
              eGFR is calculated from the creatinine result (CKD-EPI 2021; bedside Schwartz under 18, which needs height).
              {egfrNeeds.length > 0 && <> Record the patient's {egfrNeeds.join(' and ')} first.</>}
            </span>
          </div>
        )}

        {/* Catalog categories */}
        {INVESTIGATION_CATALOG.map((cat) => (
          <div key={cat.category} className="bg-white rounded-lg shadow p-4 mb-4">
            <h2 className="text-lg font-bold text-primary-700 flex items-center gap-2 mb-3">
              <Activity className="w-5 h-5" />
              {cat.title}
            </h2>
            {cat.groups.map((grp) => (
              <div key={grp.group} className="mb-4 last:mb-0">
                <h3 className="text-sm font-semibold text-gray-600 uppercase tracking-wide mb-2">{grp.group}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {grp.items.map((it) => {
                    const sel = items[it.code]?.ticked || false;
                    return (
                      <div
                        key={it.code}
                        className={`border rounded p-2 transition ${
                          sel ? 'border-primary-500 bg-primary-50' : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <label className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={sel}
                            onChange={() => toggleItem(cat.category as any, grp.group, it.code, it.name)}
                            disabled={submitted}
                            className="mt-0.5"
                          />
                          <span className="text-sm">{it.name}</span>
                        </label>

                        {sel && it.modifierKind === 'side' && (
                          <select
                            title="Anatomical side"
                            aria-label="Anatomical side"
                            className="mt-1 w-full border rounded text-xs px-1 py-0.5"
                            value={(items[it.code]?.modifiers?.side as string) || ''}
                            onChange={(e) => setItemModifier(it.code, 'side', e.target.value)}
                            disabled={submitted}
                          >
                            <option value="">Side…</option>
                            <option value="left">Left</option>
                            <option value="right">Right</option>
                            <option value="bilateral">Bilateral</option>
                          </select>
                        )}
                        {sel && it.modifierKind === 'site' && (
                          <input
                            type="text"
                            placeholder="Site / specimen"
                            className="mt-1 w-full border rounded text-xs px-1 py-0.5"
                            value={(items[it.code]?.modifiers?.site as string) || ''}
                            onChange={(e) => setItemModifier(it.code, 'site', e.target.value)}
                            disabled={submitted}
                          />
                        )}
                        {sel && it.focusOptions && it.focusOptions.length > 0 && (
                          <div className="mt-1.5" data-testid={`ir-focus-${it.code}`}>
                            <p className="text-[11px] font-medium text-gray-600">Focus on (optional)</p>
                            <div className="flex flex-wrap gap-1 mt-0.5">
                              {it.focusOptions.map((f) => {
                                const on = focusList(items[it.code]?.modifiers?.focus).includes(f);
                                return (
                                  <button key={f} type="button" disabled={submitted} aria-pressed={on}
                                    onClick={() => setItemModifier(it.code, 'focus', toggleFocus(items[it.code]?.modifiers?.focus, f, it.focusOptions!))}
                                    className={`text-[11px] px-1.5 py-0.5 rounded-full border ${on ? 'border-primary-600 bg-primary-600 text-white' : 'border-gray-300 text-gray-700 bg-white'}`}>
                                    {f}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                        {sel && (it.askFocus || (it.focusOptions && it.focusOptions.length > 0)) && (
                          <input
                            type="text"
                            placeholder="Focus / clinical question (optional)"
                            aria-label={`Focus or clinical question for ${it.name}`}
                            data-testid={`ir-question-${it.code}`}
                            className="mt-1 w-full border rounded text-xs px-1 py-0.5"
                            value={(items[it.code]?.modifiers?.question as string) || ''}
                            onChange={(e) => setItemModifier(it.code, 'question', e.target.value)}
                            disabled={submitted}
                          />
                        )}
                        {sel && it.modifierKind === 'units' && it.code === 'crossmatch' && (
                          <input
                            type="number"
                            min={1}
                            max={10}
                            placeholder="Units"
                            className="mt-1 w-full border rounded text-xs px-1 py-0.5"
                            value={crossmatchUnits}
                            onChange={(e) => setCrossmatchUnits(parseInt(e.target.value) || 1)}
                            disabled={submitted}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ))}

        {/* Action bar */}
        <div className="sticky bottom-0 bg-white border-t shadow-lg p-3 flex flex-wrap gap-2 justify-end">
          {!submitted && (
            <>
              <button
                onClick={handleSaveDraft}
                disabled={saving}
                className="flex items-center gap-1 px-3 py-2 bg-gray-100 hover:bg-gray-200 rounded text-sm"
              >
                <Save className="w-4 h-4" /> Save Draft
              </button>
              <button
                onClick={() => handleSubmit('pdf')}
                disabled={saving || tickedCount === 0}
                className="flex items-center gap-1 px-3 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white rounded text-sm"
                data-testid="ir-submit-pdf"
              >
                <Send className="w-4 h-4" /> Submit & A4 PDF
              </button>
              <button
                onClick={() => handleSubmit('thermal')}
                disabled={saving || tickedCount === 0}
                className="flex items-center gap-1 px-3 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white rounded text-sm"
              >
                <Printer className="w-4 h-4" /> Submit & Print 80mm
              </button>
            </>
          )}
          {submitted && (
            <>
              <button
                onClick={() => exportPdf('download')}
                className="flex items-center gap-1 px-3 py-2 bg-gray-100 hover:bg-gray-200 rounded text-sm"
                data-testid="ir-pdf-download"
              >
                <FileDown className="w-4 h-4" /> A4 PDF
              </button>
              <button
                onClick={() => exportPdf('open')}
                className="flex items-center gap-1 px-3 py-2 bg-gray-100 hover:bg-gray-200 rounded text-sm"
                data-testid="ir-pdf-open"
              >
                <Printer className="w-4 h-4" /> Print A4
              </button>
              <button
                onClick={() => exportPdf('share')}
                className="flex items-center gap-1 px-3 py-2 bg-gray-100 hover:bg-gray-200 rounded text-sm"
                data-testid="ir-pdf-share"
              >
                <Share2 className="w-4 h-4" /> Share
              </button>
              <button
                onClick={() => handlePrint('thermal')}
                className="flex items-center gap-1 px-3 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded text-sm"
              >
                <Printer className="w-4 h-4" /> Print 80mm Thermal
              </button>
            </>
          )}
        </div>
      </div>

    </div>
  );
};

export default InvestigationRequestForm;
