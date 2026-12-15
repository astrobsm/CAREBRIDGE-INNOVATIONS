/**
 * Skin Graft Monitor — photographic assessment of graft take and donor healing.
 *
 * The clinician's loop is capture → review → confirm. Areas come from tracing
 * the margin on a calibrated photograph, so every percentage is geometry
 * measured against the printed marker rather than a judgement typed into a box.
 *
 * Three views, matching how a graft is actually followed:
 *   episodes → the operations being monitored, worst take surfaced first
 *   episode  → its recipient and donor sites side by side
 *   site     → the serial timeline, and the button that adds to it
 */

import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowLeft, Camera, ChevronRight, Layers, Plus, RefreshCw, Sparkles,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSearchParams } from 'react-router-dom';
import { db } from '../../../database';
import { Sheet } from '../../../components/motion';
import { useAuth } from '../../../contexts/AuthContext';
import type { Patient } from '../../../types';
import GroupedSelect from '../../../components/common/GroupedSelect';
import { PatientSelector } from '../../../components/patient/PatientSelector';
import { useEncounterHospital } from '../../../components/hospital';
import { ANATOMICAL_SITES } from '../../../data/anatomy';
import { assessCanvasQuality } from '../../../services/imageQualityService';
import { detectCalibrationMarker } from '../../../services/woundMeasurementEngine';
import { prepareScarFrame } from '../../scar/services/capturePhoto';
import { computePlanimetry, type Point, type Trace } from '../../../services/planimetry';
import type { TracerCalibration } from '../../../components/clinical/WoundTracer';
import {
  createEpisode, listEpisodes, createSite, listSites, recordAssessment,
  summariseEpisode, postOpDay, type SiteSummary,
} from '../services/skinGraftService';
import {
  DONOR_DRESSING_STAGES, DONOR_TRACE_KINDS, RECIPIENT_TRACE_KINDS,
  donorFigures, donorStageLabel, recipientFigures,
  type DonorDressingStage, type HealingRate,
} from '../services/graftTracing';
import GraftProgressChart from '../components/GraftProgressChart';
import { HealingPredictionCard, HealingRecommendations } from '../components/HealingOutlook';
import type { GraftSite, GraftType, SkinGraftEpisode, SiteKind } from '../types';
import { patientFullName } from '../../../utils/patientName';
import { AssistedReviewBadge, AssistedReviewSheet, useCurrentReviews, type AssistedReviewTarget } from '../../wounds/assisted/AssistedReviewSheet';
import { graftTarget } from '../../wounds/assisted/targets';

const WoundTracer = lazy(() => import('../../../components/clinical/WoundTracer'));

const GRAFT_TYPES: { value: GraftType; label: string }[] = [
  { value: 'stsg', label: 'Split-thickness (STSG)' },
  { value: 'ftsg', label: 'Full-thickness (FTSG)' },
  { value: 'composite', label: 'Composite' },
  { value: 'allograft', label: 'Allograft' },
  { value: 'xenograft', label: 'Xenograft' },
  { value: 'cultured_epithelium', label: 'Cultured epithelium' },
];

type View =
  | { kind: 'episodes' }
  | { kind: 'episode'; episode: SkinGraftEpisode }
  | { kind: 'site'; episode: SkinGraftEpisode; site: GraftSite };

export default function SkinGraftMonitorPage() {
  const [view, setView] = useState<View>({ kind: 'episodes' });

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto">
      <header className="flex items-center gap-3 mb-6">
        <div className="w-11 h-11 rounded-xl bg-teal-600 flex items-center justify-center shrink-0">
          <Layers className="w-6 h-6 text-white" />
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Skin Graft Monitor</h1>
          <p className="text-sm text-gray-500">
            Graft take and donor healing, measured from traced photographs
          </p>
        </div>
      </header>

      {view.kind === 'episodes' && (
        <EpisodeList onOpen={episode => setView({ kind: 'episode', episode })} />
      )}
      {view.kind === 'episode' && (
        <EpisodeDetail
          episode={view.episode}
          onBack={() => setView({ kind: 'episodes' })}
          onOpenSite={site => setView({ kind: 'site', episode: view.episode, site })}
        />
      )}
      {view.kind === 'site' && (
        <SiteDetail
          episode={view.episode}
          site={view.site}
          onBack={() => setView({ kind: 'episode', episode: view.episode })}
        />
      )}
    </div>
  );
}

// ── Episodes ────────────────────────────────────────────────────────────────

const EpisodeList: React.FC<{ onOpen: (e: SkinGraftEpisode) => void }> = ({ onOpen }) => {
  const [episodes, setEpisodes] = useState<SkinGraftEpisode[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const patients = useLiveQuery(() => db.patients.toArray(), []);
  // Opened for one patient (?patientId=): show that patient's grafts, and
  // start new episodes for them. "Show all" drops the filter.
  const [searchParams] = useSearchParams();
  const [onlyPatientId, setOnlyPatientId] = useState<string | null>(() => searchParams.get('patientId'));
  const shown = onlyPatientId ? episodes.filter(e => e.patientId === onlyPatientId) : episodes;

  const load = useCallback(async () => {
    setLoading(true);
    setEpisodes(await listEpisodes());
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const patientName = (id: string) => {
    const p = patients?.find(x => x.id === id);
    return p ? patientFullName(p).trim() : 'Unknown patient';
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-800">Grafts being monitored</h2>
        <div className="flex items-center gap-2">
          <button onClick={load} className="p-2 rounded-lg hover:bg-gray-100 text-gray-500" title="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setCreating(true)}
            className="flex items-center gap-2 px-3 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm font-medium"
          >
            <Plus className="w-4 h-4" /> New episode
          </button>
        </div>
      </div>

      {onlyPatientId && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-teal-50 border border-teal-200 rounded-lg text-sm text-teal-800">
          <span>Showing grafts for {patientName(onlyPatientId)}</span>
          <button onClick={() => setOnlyPatientId(null)} className="font-medium underline">Show all</button>
        </div>
      )}

      {loading ? (
        <div className="h-32 bg-gray-50 rounded-xl animate-pulse" />
      ) : !shown.length ? (
        <div className="text-center py-12 bg-white rounded-xl border">
          <Layers className="w-10 h-10 text-gray-300 mx-auto mb-3" />
          <p className="text-sm text-gray-500">{onlyPatientId ? 'No grafts are being monitored for this patient yet.' : 'No grafts are being monitored yet.'}</p>
          <p className="text-xs text-gray-400 mt-1">
            Start an episode, add its recipient and donor sites, then photograph each one.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {shown.map(e => (
            <li key={e.id}>
              <button
                onClick={() => onOpen(e)}
                className="w-full text-left bg-white rounded-xl border p-4 hover:border-teal-300 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-medium text-gray-900">
                    {e.label || GRAFT_TYPES.find(t => t.value === e.graftType)?.label || 'Graft episode'}
                  </div>
                  <div className="text-sm text-gray-500">{patientName(e.patientId)}</div>
                  <div className="text-xs text-gray-400 mt-0.5">
                    {e.graftedAt ? `Grafted ${new Date(e.graftedAt).toLocaleDateString()}` : 'Not yet grafted'}
                    {e.meshRatio ? ` · meshed 1:${e.meshRatio}` : ''}
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-gray-300 shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {creating && (
        <NewEpisodeModal
          initialPatientId={onlyPatientId}
          onClose={() => setCreating(false)}
          onCreated={e => { setCreating(false); load(); onOpen(e); }}
        />
      )}
    </div>
  );
};

const NewEpisodeModal: React.FC<{
  initialPatientId?: string | null;
  onClose: () => void;
  onCreated: (e: SkinGraftEpisode) => void;
}> = ({ initialPatientId, onClose, onCreated }) => {
  const { user } = useAuth();
  const [patient, setPatient] = useState<Patient | null>(null);
  useEffect(() => {
    if (!initialPatientId) return;
    void db.patients.get(initialPatientId).then(p => { if (p) setPatient(cur => cur ?? p); });
  }, [initialPatientId]);
  // Defaults to the patient’s registered hospital; overridden when this visit
  // happens somewhere else, and reset whenever the patient changes.
  const encounterHospital = useEncounterHospital(patient);
  const [graftType, setGraftType] = useState<GraftType>('stsg');
  const [meshRatio, setMeshRatio] = useState('1.5');
  const [graftedAt, setGraftedAt] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!patient) { setError('Select a patient.'); return; }
    setSaving(true);
    try {
      const episode = await createEpisode({
        patientId: patient.id,
        // Where the graft is being followed up, not where the patient is
        // registered — these differ whenever review happens elsewhere.
        hospitalId: encounterHospital.hospitalId ?? patient.registeredHospitalId,
        graftType,
        meshRatio: Number(meshRatio) || undefined,
        graftedAt: graftedAt ? new Date(graftedAt).toISOString() : undefined,
        createdBy: user?.id,
        label: `${GRAFT_TYPES.find(t => t.value === graftType)?.label}`,
      });
      onCreated(episode);
    } catch (e: any) {
      setError(e?.message || 'Could not create the episode.');
      setSaving(false);
    }
  };

  return (
    <Modal title="New graft episode" onClose={onClose}>
      <div className="space-y-3">
        {/* The shared selector searches the patient database and can register a
            new patient inline, so a graft can be started for someone who has
            just arrived without leaving this screen. */}
        <PatientSelector
          label="Patient"
          required
          value={patient?.id}
          onChange={(_id, p) => setPatient(p ?? null)}
          placeholder="Search by name or folder number…"
          showEncounterHospital
          encounterHospitalId={encounterHospital.hospitalId}
          onEncounterHospitalChange={encounterHospital.setHospitalId}
          registeredHospital={encounterHospital.registeredHospital}
          isEncounterElsewhere={encounterHospital.isElsewhere}
        />

        <label className="block">
          <span className="text-xs font-medium text-gray-600 mb-1 block">Graft type</span>
          <select value={graftType} onChange={e => setGraftType(e.target.value as GraftType)}
            className="w-full border rounded-lg px-3 py-2 text-sm">
            {GRAFT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-medium text-gray-600 mb-1 block">Mesh expansion (1:x)</span>
            <input value={meshRatio} onChange={e => setMeshRatio(e.target.value)}
              placeholder="1 for unmeshed" className="w-full border rounded-lg px-3 py-2 text-sm" />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-gray-600 mb-1 block">Date grafted</span>
            <input type="date" value={graftedAt} onChange={e => setGraftedAt(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm" />
          </label>
        </div>
        <p className="text-xs text-gray-500">
          Postoperative day is counted from the graft date, so the timeline and healing
          prediction depend on it.
        </p>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 py-2 bg-gray-100 rounded-lg text-sm font-medium">Cancel</button>
          <button onClick={save} disabled={saving}
            className="flex-1 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium">
            Create episode
          </button>
        </div>
      </div>
    </Modal>
  );
};

// ── One episode ─────────────────────────────────────────────────────────────

const EpisodeDetail: React.FC<{
  episode: SkinGraftEpisode;
  onBack: () => void;
  onOpenSite: (s: GraftSite) => void;
}> = ({ episode, onBack, onOpenSite }) => {
  const [summaries, setSummaries] = useState<SiteSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [addingKind, setAddingKind] = useState<SiteKind | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setSummaries(await summariseEpisode(episode.id));
    setLoading(false);
  }, [episode.id]);
  useEffect(() => { load(); }, [load]);

  const recipients = summaries.filter(s => s.site.kind === 'recipient');
  const donors = summaries.filter(s => s.site.kind === 'donor');

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft className="w-4 h-4" /> All episodes
      </button>

      <div>
        <h2 className="text-lg font-semibold text-gray-900">
          {episode.label || 'Graft episode'}
        </h2>
        <p className="text-sm text-gray-500">
          {episode.graftedAt ? `Grafted ${new Date(episode.graftedAt).toLocaleDateString()}` : 'Not yet grafted'}
          {episode.meshRatio ? ` · meshed 1:${episode.meshRatio}` : ''}
        </p>
      </div>

      {loading ? (
        <div className="h-32 bg-gray-50 rounded-xl animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SiteColumn
            title="Recipient sites" kind="recipient" summaries={recipients}
            onAdd={() => setAddingKind('recipient')} onOpen={onOpenSite}
          />
          <SiteColumn
            title="Donor sites" kind="donor" summaries={donors}
            onAdd={() => setAddingKind('donor')} onOpen={onOpenSite}
          />
        </div>
      )}

      {addingKind && (
        <NewSiteModal
          episode={episode} kind={addingKind}
          onClose={() => setAddingKind(null)}
          onCreated={() => { setAddingKind(null); load(); }}
        />
      )}
    </div>
  );
};

const SiteColumn: React.FC<{
  title: string;
  kind: SiteKind;
  summaries: SiteSummary[];
  onAdd: () => void;
  onOpen: (s: GraftSite) => void;
}> = ({ title, kind, summaries, onAdd, onOpen }) => (
  <div className="bg-white rounded-xl border p-4">
    <div className="flex items-center justify-between mb-3">
      <h3 className="text-sm font-semibold text-gray-700">{title}</h3>
      <button onClick={onAdd} className="text-xs text-teal-700 hover:text-teal-900 flex items-center gap-1">
        <Plus className="w-3.5 h-3.5" /> Add
      </button>
    </div>

    {!summaries.length ? (
      <p className="text-sm text-gray-400 py-4">
        No {kind} site recorded yet.
      </p>
    ) : (
      <ul className="space-y-2">
        {summaries.map(s => (
          <li key={s.site.id}>
            <button onClick={() => onOpen(s.site)}
              className="w-full text-left rounded-lg border p-3 hover:border-teal-300">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-gray-800">
                  {[s.site.anatomicalLocation, s.site.bodySide].filter(Boolean).join(' · ') || 'Site'}
                </span>
                <span className="text-base font-semibold tabular-nums text-gray-900">
                  {s.currentPercent === null ? '—' : `${s.currentPercent}%`}
                </span>
              </div>
              <div className="text-xs text-gray-400 mt-0.5">
                {kind === 'recipient' ? 'graft take' : 're-epithelialised'}
                {' · '}
                {s.assessments.length} assessment{s.assessments.length === 1 ? '' : 's'}
                {s.site.baselineAreaCm2 != null ? ` · baseline ${s.site.baselineAreaCm2} cm²` : ''}
              </div>
              {s.prediction?.predictedClosurePodFrom != null && (
                <div className="text-xs text-teal-700 mt-1">
                  Projected closure POD {s.prediction.predictedClosurePodFrom}–{s.prediction.predictedClosurePodTo}
                </div>
              )}
            </button>
          </li>
        ))}
      </ul>
    )}
  </div>
);

const NewSiteModal: React.FC<{
  episode: SkinGraftEpisode;
  kind: SiteKind;
  onClose: () => void;
  onCreated: () => void;
}> = ({ episode, kind, onClose, onCreated }) => {
  const [location, setLocation] = useState('');
  const [side, setSide] = useState('Left');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!location.trim()) { setError('Select the anatomical site.'); return; }
    setSaving(true);
    try {
      await createSite({
        episodeId: episode.id,
        patientId: episode.patientId,
        kind,
        anatomicalLocation: location,
        bodySide: side,
      });
      onCreated();
    } catch (e: any) {
      setError(e?.message || 'Could not add the site.');
      setSaving(false);
    }
  };

  return (
    <Modal title={kind === 'recipient' ? 'Add recipient site' : 'Add donor site'} onClose={onClose}>
      <div className="space-y-3">
        <label className="block">
          <span className="text-xs font-medium text-gray-600 mb-1 block">Anatomical site *</span>
          <GroupedSelect
            value={location} onChange={setLocation} groups={ANATOMICAL_SITES}
            placeholder="Select the site…" otherPlaceholder="Describe the site"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-gray-600 mb-1 block">Body side</span>
          <select value={side} onChange={e => setSide(e.target.value)}
            className="w-full border rounded-lg px-3 py-2 text-sm">
            {['Left', 'Right', 'Midline', 'Bilateral'].map(s => <option key={s}>{s}</option>)}
          </select>
        </label>
        <p className="text-xs text-gray-500">
          The first traced photograph sets this site's baseline area. Every take or
          re-epithelialization figure afterwards is measured against it.
        </p>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 py-2 bg-gray-100 rounded-lg text-sm font-medium">Cancel</button>
          <button onClick={save} disabled={saving}
            className="flex-1 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium">
            Add site
          </button>
        </div>
      </div>
    </Modal>
  );
};

// ── One site ────────────────────────────────────────────────────────────────

const SiteDetail: React.FC<{
  episode: SkinGraftEpisode;
  site: GraftSite;
  onBack: () => void;
}> = ({ episode, site, onBack }) => {
  const [summary, setSummary] = useState<SiteSummary | null>(null);
  const [capturing, setCapturing] = useState(false);
  // Assisted review of an assessment's photo (draft → edited → approved by a doctor).
  const reviewOf = useCurrentReviews(site.patientId);
  const reviewPatient = useLiveQuery(() => db.patients.get(site.patientId), [site.patientId]);
  const [assistTarget, setAssistTarget] = useState<AssistedReviewTarget | null>(null);
  const assistFor = (a: SiteSummary['assessments'][number]) =>
    summary && reviewPatient ? graftTarget(reviewPatient, episode, summary.site, summary.assessments, a, summary.rate) : null;

  const load = useCallback(async () => {
    const sites = await listSites(episode.id);
    const fresh = sites.find(s => s.id === site.id) ?? site;
    // Comorbidities steer the guidance, so they are read from the patient
    // record rather than asked for again here.
    const patient = await db.patients.get(site.patientId);
    const all = await summariseEpisode(episode.id, {
      chronicConditions: patient?.chronicConditions,
    });
    setSummary(all.find(s => s.site.id === fresh.id) ?? null);
  }, [episode.id, site]);
  useEffect(() => { load(); }, [load]);

  const isRecipient = site.kind === 'recipient';

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft className="w-4 h-4" /> {episode.label || 'Episode'}
      </button>

      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">
            {[site.anatomicalLocation, site.bodySide].filter(Boolean).join(' · ') || 'Site'}
          </h2>
          <p className="text-sm text-gray-500">
            {isRecipient ? 'Recipient site — graft take' : 'Donor site — re-epithelialization'}
            {summary?.site.baselineAreaCm2 != null
              ? ` · baseline ${summary.site.baselineAreaCm2} cm²` : ' · no baseline yet'}
          </p>
        </div>
        <button onClick={() => setCapturing(true)}
          className="flex items-center gap-2 px-3 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm font-medium">
          <Camera className="w-4 h-4" /> New assessment
        </button>
      </div>

      {summary && (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <GraftProgressChart
                series={summary.series}
                kind={site.kind}
                prediction={summary.prediction}
                baselineAreaCm2={summary.site.baselineAreaCm2}
                undatedAssessments={summary.undatedAssessments}
              />
            </div>
            <HealingPredictionCard
              prediction={summary.prediction}
              latestPod={summary.latest?.postOpDay ?? null}
            />
          </div>

          <HealingRateCard rate={summary.rate} kind={site.kind} />

          <HealingRecommendations recommendations={summary.recommendations} />
        </>
      )}

      <div className="bg-white rounded-xl border p-4">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">Assessment timeline</h3>
        {!summary?.assessments.length ? (
          <p className="text-sm text-gray-400">
            No assessments yet. Photograph the site with the green marker in frame, then trace it.
          </p>
        ) : (
          <ul className="divide-y">
            {summary.assessments.map(a => {
              const percent = isRecipient ? a.graft?.takePercent : a.donor?.epithelializedPercent;
              const healed = isRecipient ? a.graft?.healedPercent : a.donor?.epithelializedPercent;
              return (
                <li key={a.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-gray-800">
                      {a.postOpDay !== null ? `POD ${a.postOpDay}` : 'Undated'}
                      <span className="ml-2 text-gray-400 font-normal">
                        {new Date(a.capturedAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="text-xs text-gray-400">
                      {a.measurement?.areaCm2 != null ? `${a.measurement.areaCm2} cm² traced` : 'not measured'}
                      {a.imageQuality?.score != null ? ` · image quality ${a.imageQuality.score}%` : ''}
                    </div>
                    {isRecipient && a.graft?.suspiciousPercent ? (
                      <div className="text-xs text-amber-700">{a.graft.suspiciousPercent}% suspicious</div>
                    ) : null}
                    {!isRecipient && a.donor?.dressingStage ? (
                      <div className="text-xs text-gray-500">{donorStageLabel(a.donor.dressingStage)}</div>
                    ) : null}
                    {a.uncertaintyReasons?.length ? (
                      <div className="text-xs text-amber-700 flex items-start gap-1 mt-0.5">
                        <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
                        {a.uncertaintyReasons[0]}
                      </div>
                    ) : null}
                    {assistFor(a) && (
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => { const t = assistFor(a); if (t) setAssistTarget(t); }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                          aria-label={`Assisted review of the photo of ${new Date(a.capturedAt).toLocaleDateString()}`}
                          data-testid={`graft-assisted-review-${a.id}`}
                        >
                          <Sparkles className="w-3.5 h-3.5" /> Assisted review
                        </button>
                        <AssistedReviewBadge review={reviewOf.get(a.id)} />
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-base font-semibold tabular-nums text-gray-900 block">
                      {percent == null ? '—' : `${percent}%`}
                    </span>
                    <span className="text-[11px] text-gray-400 block">
                      {isRecipient
                        ? (healed == null ? 'take' : `take · ${healed}% closed`)
                        : 'epithelialised'}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {capturing && (
        <CaptureModal
          episode={episode} site={site}
          onClose={() => setCapturing(false)}
          onSaved={() => { setCapturing(false); load(); }}
        />
      )}
      {assistTarget && <AssistedReviewSheet target={assistTarget} onClose={() => setAssistTarget(null)} />}
    </div>
  );
};

// ── Capture ─────────────────────────────────────────────────────────────────

const CaptureModal: React.FC<{
  episode: SkinGraftEpisode;
  site: GraftSite;
  onClose: () => void;
  onSaved: () => void;
}> = ({ episode, site, onClose, onSaved }) => {
  const { user } = useAuth();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isRecipient = site.kind === 'recipient';
  const [prepared, setPrepared] = useState<{
    dataUrl: string;
    pxPerCm: number | null;
    quality: ReturnType<typeof assessCanvasQuality>;
  } | null>(null);
  // The scale: the detected marker to begin with, or one set on the canvas
  // by tapping the two ends of a reference (ruler, card, the marker itself).
  const [scale, setScale] = useState<{ pixelsPerCm: number; method: string; label: string; line?: { a: Point; b: Point; cm: number } } | null>(null);
  const [liveTraces, setLiveTraces] = useState<Trace[]>([]);
  // Donor sites: named before tracing.
  const [dressingStage, setDressingStage] = useState<DonorDressingStage | null>(null);
  const todayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const [takenOn, setTakenOn] = useState(todayStr);
  /** Today: now. An earlier day: midday local on that day, so the POD is that day's. */
  const capturedAt = takenOn === todayStr() || !takenOn
    ? new Date().toISOString()
    : new Date(`${takenOn}T12:00:00`).toISOString();
  const pod = postOpDay(episode.graftedAt, capturedAt);
  const [started, setStarted] = useState(isRecipient);

  const prepare = async (file: File) => {
    setBusy(true);
    setError('');
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not read the photograph.');
      ctx.drawImage(bitmap, 0, 0);

      // The gate runs before anything else: a frame that cannot be measured
      // honestly should be re-shot while the patient is still in front of you.
      // Gate and marker run on the FULL frame; the frame is then kept at most
      // 1600 px (JPEG ~0.8, as the scar photos since #134) with pixels-per-cm
      // rescaled to match, so the traced areas are unchanged. The traced copy
      // is saved with the assessment on this device and synced later; a raw
      // camera frame (several MB of base64) could be refused as too large.
      const frame = await prepareScarFrame(canvas, {
        assessQuality: c => assessCanvasQuality(c),
        detectPixelsPerCm: async c => (await detectCalibrationMarker(c))?.pixelsPerCm || null,
        createCanvas: (width, height) => {
          const out = document.createElement('canvas');
          out.width = width;
          out.height = height;
          return out;
        },
      });

      setPrepared({ dataUrl: frame.dataUrl, pxPerCm: frame.pixelsPerCm, quality: frame.quality });
      setScale(frame.pixelsPerCm
        ? { pixelsPerCm: frame.pixelsPerCm, method: 'green_marker', label: 'detected marker' }
        : null);
      setLiveTraces([]);
    } catch (e: any) {
      setError(e?.message || 'Could not read the photograph.');
    } finally {
      setBusy(false);
    }
  };

  const save = async (traces: Trace[], annotated: string) => {
    if (!prepared) return;
    setBusy(true);
    try {
      await recordAssessment({
        episode, site, traces,
        pixelsPerCm: scale?.pixelsPerCm ?? null,
        imageQuality: prepared.quality,
        photo: { imageData: annotated, hasContourOverlay: traces.length > 0 },
        assessedBy: user?.id,
        calibration: scale ? { method: scale.method, label: scale.label, line: scale.line } : undefined,
        capturedAt,
        dressingStage: isRecipient ? undefined : dressingStage ?? undefined,
      });
      onSaved();
    } catch (e: any) {
      setError(e?.message || 'Could not save the assessment.');
      setBusy(false);
    }
  };

  const onCalibrated = (c: TracerCalibration) =>
    setScale({ pixelsPerCm: c.pixelsPerCm, method: c.method, label: c.label, line: c.line });

  // The live figures, from the same functions the save uses.
  const live = useMemo(() => {
    if (!liveTraces.some(t => t.role === 'total')) return null;
    const p = computePlanimetry(liveTraces, scale?.pixelsPerCm ?? null);
    return isRecipient
      ? { kind: 'recipient' as const, f: recipientFigures(p, site.baselineAreaCm2) }
      : { kind: 'donor' as const, f: donorFigures(p) };
  }, [liveTraces, scale, isRecipient, site.baselineAreaCm2]);

  const surfaceKinds = isRecipient ? RECIPIENT_TRACE_KINDS : DONOR_TRACE_KINDS;
  const bulky = !isRecipient && dressingStage === 'bulky';

  return (
    <Modal title={isRecipient ? 'Assess graft' : 'Assess donor site'} onClose={onClose} wide>
      {/* The day first: the photo's date, and the postoperative day it makes. */}
      <div className="mb-3 flex flex-wrap items-end gap-3" data-testid="graft-capture-day">
        <label className="block">
          <span className="text-xs font-medium text-gray-600 mb-1 block">Photo taken on</span>
          <input type="date" value={takenOn} max={todayStr()} onChange={e => setTakenOn(e.target.value || todayStr())}
            data-testid="graft-taken-on" className="border rounded-lg px-3 py-1.5 text-sm" />
        </label>
        <span className="text-sm font-semibold text-gray-800 pb-1.5" data-testid="graft-pod">
          {pod === null ? 'No graft date on the episode, so no postoperative day' : `Postoperative day ${pod}`}
        </span>
      </div>

      {!isRecipient && !started ? (
        <div className="space-y-3" data-testid="donor-stage">
          <p className="text-sm font-medium text-gray-800">Where is the donor site dressing?</p>
          <div className="space-y-2">
            {DONOR_DRESSING_STAGES.map(s => (
              <label key={s.value}
                className={`flex items-start gap-2 rounded-lg border p-3 cursor-pointer ${dressingStage === s.value ? 'border-teal-500 bg-teal-50' : 'border-gray-200'}`}>
                <input type="radio" name="donor-stage" value={s.value} checked={dressingStage === s.value}
                  onChange={() => setDressingStage(s.value)} data-testid={`donor-stage-${s.value}`} className="mt-0.5" />
                <span>
                  <span className="text-sm font-medium text-gray-900 block">{s.label}</span>
                  <span className="text-xs text-gray-500">{s.hint}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <button onClick={onClose} className="flex-1 py-2 bg-gray-100 rounded-lg text-sm font-medium">Cancel</button>
            <button onClick={() => setStarted(true)} disabled={!dressingStage} data-testid="donor-stage-next"
              className="flex-1 py-2 bg-teal-600 text-white rounded-lg text-sm font-medium disabled:opacity-50">
              Next: photograph
            </button>
          </div>
        </div>
      ) : !prepared ? (
        <div>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) prepare(f); }} />
          <button onClick={() => fileRef.current?.click()} disabled={busy}
            className="w-full py-8 border-2 border-dashed border-teal-300 rounded-xl text-teal-700 hover:bg-teal-50 flex flex-col items-center gap-2 disabled:opacity-60">
            <Camera className="w-7 h-7" />
            <span className="text-sm font-medium">{busy ? 'Checking the photograph…' : 'Capture or upload photo'}</span>
            <span className="text-xs text-gray-500">
              {bulky
                ? 'The photo is kept for the record; nothing is traced under the dressing'
                : 'A marker or ruler flat beside the site — it sets the scale everything is measured in'}
            </span>
          </button>
          {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
        </div>
      ) : bulky ? (
        <div className="space-y-3">
          <img src={prepared.dataUrl} alt="Donor site under its dressing" className="w-full rounded-lg border" />
          <p className="text-xs text-gray-500">Saved as a photo only: the site is not measured until the dressing is down.</p>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button onClick={() => setPrepared(null)} className="flex-1 py-2 bg-gray-100 rounded-lg text-sm font-medium">Retake</button>
            <button onClick={() => save([], prepared.dataUrl)} disabled={busy} data-testid="donor-save-photo"
              className="flex-1 py-2 bg-teal-600 text-white rounded-lg text-sm font-medium disabled:opacity-50">
              Save photo
            </button>
          </div>
        </div>
      ) : prepared.quality.verdict === 'recapture' ? (
        <div className="space-y-3">
          <div className="bg-red-50 border border-red-200 rounded-xl p-3">
            <p className="text-sm font-medium text-red-800">
              This photograph cannot be measured reliably ({prepared.quality.score}%)
            </p>
            <ul className="mt-1.5 space-y-1">
              {prepared.quality.problems.map((p, i) => (
                <li key={i} className="text-xs text-red-700">{p}</li>
              ))}
            </ul>
          </div>
          <img src={prepared.dataUrl} alt="Rejected frame" className="w-full rounded-lg border" />
          <div className="flex gap-2">
            <button onClick={onClose} className="flex-1 py-2 bg-gray-100 rounded-lg text-sm font-medium">Cancel</button>
            <button onClick={() => setPrepared(null)}
              className="flex-1 py-2 bg-teal-600 text-white rounded-lg text-sm font-medium">
              Retake
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className={`rounded-lg px-3 py-2 text-xs ${
            prepared.quality.verdict === 'accept'
              ? 'bg-green-50 text-green-800 border border-green-200'
              : 'bg-amber-50 text-amber-800 border border-amber-200'
          }`}>
            Image quality {prepared.quality.score}%
            {prepared.quality.problems.length > 0 && ` — ${prepared.quality.problems[0]}`}
          </div>
          <Suspense fallback={<div className="h-48 bg-gray-50 rounded-xl animate-pulse" />}>
            <WoundTracer
              imageSrc={prepared.dataUrl}
              pixelsPerCm={scale?.pixelsPerCm ?? null}
              calibration={{
                detected: prepared.pxPerCm
                  ? { pixelsPerCm: prepared.pxPerCm, method: 'green_marker', label: 'detected marker' }
                  : null,
                onCalibrated,
              }}
              surfaceKinds={[...surfaceKinds]}
              outlineLabel={isRecipient ? 'Grafted area' : 'Donor site'}
              outlineInstruction={isRecipient
                ? 'Draw around the edge of the whole grafted area. Then trace patches of good take, suspicious graft, and raw or sloughy bed.'
                : 'Draw around the edge of the whole donor site. Then trace each raw patch and each epithelialised patch.'}
              onProgress={({ traces }) => setLiveTraces(traces)}
              onCancel={() => setPrepared(null)}
              onComplete={({ traces, annotatedDataUrl }) => save(traces, annotatedDataUrl)}
            />
          </Suspense>
          {live && <LiveFigures live={live} />}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
      )}
    </Modal>
  );
};

// ── Live figures and rate ───────────────────────────────────────────────────

const pctText = (v: number | null | undefined) => (v == null ? '—' : `${v}%`);
const cm2Text = (v: number | null | undefined) => (v == null ? '—' : `${v} cm²`);

const LiveFigures: React.FC<{
  live:
    | { kind: 'recipient'; f: ReturnType<typeof recipientFigures> }
    | { kind: 'donor'; f: ReturnType<typeof donorFigures> };
}> = ({ live }) => {
  if (live.kind === 'recipient') {
    const f = live.f;
    return (
      <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3" data-testid="graft-live">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <Fig label="Good take" value={pctText(f.takePercent)} sub={cm2Text(f.goodTakeAreaCm2)} testid="graft-live-take" tone="text-green-700" />
          <Fig label="Suspicious" value={pctText(f.suspiciousPercent)} sub={cm2Text(f.suspiciousAreaCm2)} testid="graft-live-suspicious" tone="text-amber-700" />
          <Fig label="Raw / lost" value={pctText(f.lostPercent)} sub={cm2Text(f.lostAreaCm2)} testid="graft-live-lost" tone="text-red-700" />
          <Fig label="Closed" value={pctText(f.healedPercent)} sub={`of ${cm2Text(f.denominatorCm2)}`} testid="graft-live-closed" />
        </div>
        <p className="text-[11px] text-gray-500 mt-2">
          {f.denominatorIsToday
            ? 'No baseline yet: these are over today\'s grafted area, which becomes the baseline when saved.'
            : `Over the baseline grafted area of ${cm2Text(f.denominatorCm2)}.`}
          {f.goodTakeInferred && f.totalAreaCm2 != null ? ' Good take is the grafted area less every other patch traced.' : ''}
        </p>
      </div>
    );
  }
  const f = live.f;
  return (
    <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3" data-testid="graft-live">
      <div className="grid grid-cols-3 gap-3 text-sm">
        <Fig label="Donor site" value={cm2Text(f.totalAreaCm2)} testid="graft-live-total" />
        <Fig label="Epithelialised" value={pctText(f.epithelializedPercent)} sub={cm2Text(f.epithelializedAreaCm2)} testid="graft-live-epi" tone="text-green-700" />
        <Fig label="Raw" value={pctText(f.rawPercent)} sub={cm2Text(f.rawAreaCm2)} testid="graft-live-raw" tone="text-red-700" />
      </div>
      {f.epithelializedInferred && f.totalAreaCm2 != null && (
        <p className="text-[11px] text-gray-500 mt-2">Epithelialised is the donor site less the raw patches traced.</p>
      )}
    </div>
  );
};

const Fig: React.FC<{ label: string; value: string; sub?: string; testid?: string; tone?: string }> = ({ label, value, sub, testid, tone }) => (
  <div data-testid={testid}>
    <div className="text-[11px] text-gray-500">{label}</div>
    <div className={`text-lg font-semibold tabular-nums ${tone ?? 'text-gray-900'}`}>{value}</div>
    {sub && <div className="text-[11px] text-gray-400 tabular-nums">{sub}</div>}
  </div>
);

const signed = (v: number, unit: string) => `${v > 0 ? '+' : ''}${v}${unit}`;

const HealingRateCard: React.FC<{ rate: HealingRate | null; kind: GraftSite['kind'] }> = ({ rate, kind }) => (
  <div className="bg-white rounded-xl border p-4" data-testid="graft-rate">
    <h3 className="text-sm font-semibold text-gray-700 mb-2">Rate of healing</h3>
    {!rate ? (
      <p className="text-sm text-gray-400">Needs two measured assessments on different days.</p>
    ) : (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
        <Fig label={`${kind === 'recipient' ? 'Closed' : 'Epithelialised'}, POD ${rate.fromPod}–${rate.toPod}`}
          value={signed(rate.percentPerDay, ' %/day')} testid="graft-rate-pct" />
        <Fig label="Open area" value={rate.areaCm2PerDay == null ? '—' : `${signed(-rate.areaCm2PerDay, ' cm²/day')}`}
          sub={rate.areaCm2PerDay == null ? undefined : rate.areaCm2PerDay >= 0 ? 'shrinking' : 'growing'} testid="graft-rate-area" />
        <Fig label="Since the last assessment" value={rate.recentPercentPerDay == null ? '—' : signed(rate.recentPercentPerDay, ' %/day')} testid="graft-rate-recent" />
      </div>
    )}
  </div>
);

// ── Shared ──────────────────────────────────────────────────────────────────

const Modal: React.FC<{
  title: string; onClose: () => void; children: React.ReactNode; wide?: boolean;
}> = ({ title, onClose, children, wide }) => (
  <Sheet onClose={onClose} label={title} size={wide ? '3xl' : 'lg'} closeOnBackdrop={false}>
    {close => (<>
      <div className="flex items-center justify-between px-5 py-4 border-b sticky top-0 bg-white">
        <h3 className="font-semibold text-gray-900">{title}</h3>
        <button onClick={close} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500">
          <Activity className="w-4 h-4 rotate-45" />
        </button>
      </div>
      <div className="p-5">{children}</div>
    </>)}
  </Sheet>
);
