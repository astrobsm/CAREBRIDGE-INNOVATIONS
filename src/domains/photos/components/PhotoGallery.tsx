/**
 * The "Wounds & photos" gallery: every photograph of the patient, grouped by
 * day — their own clinical photos and lab slips, and (read-only) the
 * wound-monitor and skin-graft photos — with filters by problem and kind, a
 * full-screen viewer (swipe or arrow keys) and a side-by-side compare of two
 * dates.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, Columns2, Columns3, Plus, Sparkles, X } from 'lucide-react';
import { db } from '../../../database';
import type { ClinicalProblem } from '../../clinical/clerking/records';
import type { MonitoredWound, WoundAssessment } from '../../wounds/monitorTypes';
import { PHOTO_KINDS, PHOTO_KIND_LABEL, type PatientPhoto, type PhotoKind } from '../records';
import { buildGallery, filterGallery, groupByDay, type GalleryItem } from '../gallery';
import { AddPhotoSheet } from './PhotoCapture';
import { AnalysisHistory, PutBackButton, ToAnalyseList } from './ToAnalyseList';
import { SeriesCompare } from './SeriesCompare';
import { seriesGroups } from '../series';
import { patientFullName } from '../../../utils/patientName';
import { visiblePatientPhotos } from '../../scan-queue/hiddenPages';
import { AssistedReviewBadge, AssistedReviewSheet, useCurrentReviews, type AssistedReviewTarget } from '../../wounds/assisted/AssistedReviewSheet';
import { galleryTarget, gallerySourceOf } from '../../wounds/assisted/targets';

/** Kinds an assisted review is offered for (a lab slip or a document is not a wound). */
const REVIEWABLE: ReadonlyArray<PhotoKind> = ['wound', 'clinical'];

const fmtDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtTime = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

interface Props {
  patientId: string;
  hospitalId?: string;
  problems: ClinicalProblem[];
  woundAssessments?: WoundAssessment[];
  monitoredWounds?: MonitoredWound[];
}

export const PhotoGallery: React.FC<Props> = ({ patientId, hospitalId, problems, woundAssessments = [], monitoredWounds = [] }) => {
  // Pages of a discarded scan are hidden here (kept, never deleted): scan-queue/hiddenPages.ts.
  const photos = useLiveQuery(() => visiblePatientPhotos(patientId), [patientId]);
  const grafts = useLiveQuery(() => db.graftPhotoAssessments.where('patientId').equals(patientId).toArray(), [patientId]) || [];
  const [problemId, setProblemId] = useState('');
  const [kind, setKind] = useState<PhotoKind | ''>('');
  const [viewing, setViewing] = useState<number | null>(null);
  const [comparing, setComparing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [seriesComparing, setSeriesComparing] = useState(false);
  const seriesCount = useMemo(() => seriesGroups(photos ?? []).length, [photos]);
  // Assisted review of a wound or clinical photo (draft → edited → approved by a doctor).
  const patient = useLiveQuery(() => db.patients.get(patientId), [patientId]);
  const reviewOf = useCurrentReviews(patientId);
  const [assistTarget, setAssistTarget] = useState<AssistedReviewTarget | null>(null);
  const openAssisted = (item: GalleryItem) => {
    if (!patient) return;
    const own = item.source === 'patient' ? (photos ?? []).find(p => p.id === item.id) : undefined;
    const t = galleryTarget(patient, item, { bodySite: own?.bodySite, view: own?.view });
    if (t) setAssistTarget(t);
  };
  const reviewFor = (item: GalleryItem) => reviewOf.get(gallerySourceOf(item).sourceId);

  const all = useMemo(() => buildGallery({ photos: photos ?? [], woundAssessments, monitoredWounds, graftAssessments: grafts }),
    [photos, woundAssessments, monitoredWounds, grafts]);
  const items = useMemo(() => filterGallery(all, { problemId, kind }), [all, problemId, kind]);
  const days = useMemo(() => groupByDay(items), [items]);
  const problemLabel = new Map(problems.map(p => [p.id, p.label]));
  const select = 'text-xs rounded border border-gray-300 px-2 py-1';

  return (
    <div className="rounded-xl border border-gray-200" data-testid="photo-gallery">
      <div className="px-3 py-2 border-b bg-gray-50 flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold text-gray-700 mr-auto">Photographs <span className="font-normal text-gray-500">· {all.length}</span></h4>
        {problems.length > 0 && (
          <select aria-label="Filter by problem" className={select} value={problemId} onChange={e => setProblemId(e.target.value)}>
            <option value="">All problems</option>
            {problems.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        )}
        <select aria-label="Filter by kind" className={select} value={kind} onChange={e => setKind(e.target.value as PhotoKind | '')}>
          <option value="">All kinds</option>
          {PHOTO_KINDS.map(k => <option key={k} value={k}>{PHOTO_KIND_LABEL[k]}</option>)}
        </select>
        <button type="button" disabled={days.length < 2} onClick={() => setComparing(true)} className="px-2 py-1 text-xs rounded border border-gray-300 inline-flex items-center gap-1 disabled:opacity-40">
          <Columns2 size={14} /> Compare dates
        </button>
        {seriesCount >= 2 && (
          <button type="button" onClick={() => setSeriesComparing(true)} data-testid="compare-series"
            className="px-2 py-1 text-xs rounded border border-gray-300 inline-flex items-center gap-1">
            <Columns3 size={14} /> Compare series
          </button>
        )}
        <button type="button" onClick={() => setAdding(true)} className="px-2.5 py-1 text-xs rounded border border-sky-600 text-sky-700 inline-flex items-center gap-1">
          <Plus size={14} /> Add photo
        </button>
      </div>
      {photos && (
        <ToAnalyseList patientId={patientId} photos={photos}
          onAssisted={patient ? p => { const item = all.find(i => i.source === 'patient' && i.id === p.id); if (item) openAssisted(item); } : undefined} />
      )}
      {photos === undefined && <p className="px-3 py-4 text-xs text-gray-500">Loading photos…</p>}
      {photos !== undefined && days.length === 0 && <p className="px-3 py-6 text-center text-sm text-gray-500">{all.length ? 'No photos match the filter.' : 'No photographs yet.'}</p>}
      <div className="divide-y divide-gray-100">
        {days.map(d => (
          <section key={d.day} className="px-3 py-2.5">
            <h5 className="text-xs font-semibold text-gray-600 mb-2">{fmtDay(d.day)} <span className="font-normal text-gray-400">· {d.items.length}</span></h5>
            <ul className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
              {d.items.map(i => (
                <li key={i.id}>
                  <button type="button" onClick={() => setViewing(items.indexOf(i))} className="block w-full text-left group">
                    <img src={i.thumb} alt={i.caption || i.label || PHOTO_KIND_LABEL[i.kind]} loading="lazy" className="aspect-square w-full rounded-lg object-cover border group-hover:ring-2 ring-sky-400" />
                    <span className="block mt-0.5 text-[10px] text-gray-500 truncate">
                      {PHOTO_KIND_LABEL[i.kind]}{i.readOnly ? ` · ${i.source === 'skin_graft' ? 'graft' : 'monitor'}` : ''}{i.problemId && problemLabel.get(i.problemId) ? ` · ${problemLabel.get(i.problemId)}` : ''}
                    </span>
                    <AssistedReviewBadge review={reviewFor(i)} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {viewing != null && items[viewing] && (
        <PhotoViewer items={items} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} problemLabel={problemLabel}
          onAssisted={patient ? openAssisted : undefined} reviewStatus={reviewFor}
          ownPhoto={i => i.source === 'patient' ? (photos ?? []).find(p => p.id === i.id) : undefined} />
      )}
      {assistTarget && <AssistedReviewSheet target={assistTarget} onClose={() => setAssistTarget(null)} zClassName="z-[80]" />}
      {comparing && <PhotoCompare days={days} onClose={() => setComparing(false)} />}
      {seriesComparing && photos && (
        <SeriesCompare photos={photos} patientName={patientFullName(patient, 'Patient')} hospitalNumber={patient?.hospitalNumber}
          onClose={() => setSeriesComparing(false)} />
      )}
      {adding && <AddPhotoSheet patientId={patientId} hospitalId={hospitalId} problems={problems} defaultProblemId={problemId || undefined} onClose={() => setAdding(false)} />}
    </div>
  );
};

/** Full-screen viewer: swipe left/right on a phone, arrow keys or the buttons elsewhere. */
export const PhotoViewer: React.FC<{
  items: GalleryItem[]; index: number; onIndex: (i: number) => void; onClose: () => void; problemLabel?: Map<string, string>;
  /** Offer "Assisted review" for wound and clinical photos. */
  onAssisted?: (item: GalleryItem) => void;
  reviewStatus?: (item: GalleryItem) => import('../../wounds/assisted/core').WoundReview | undefined;
  /** The patient's own photo row behind an item (for its "To analyse" history and "Put back on list"). */
  ownPhoto?: (item: GalleryItem) => PatientPhoto | undefined;
}> = ({ items, index, onIndex, onClose, problemLabel, onAssisted, reviewStatus, ownPhoto }) => {
  const own = ownPhoto?.(items[index]);
  const touch = useRef<number | null>(null);
  const item = items[index];
  const go = (d: number) => onIndex((index + d + items.length) % items.length);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  return (
    <div role="dialog" aria-modal="true" aria-label="Photo viewer" className="fixed inset-0 z-[70] bg-black/95 flex flex-col"
      onTouchStart={e => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={e => {
        if (touch.current == null) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        touch.current = null;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
      }}>
      <div className="flex items-center justify-between px-3 py-2 text-white text-sm">
        <span>{index + 1} / {items.length}</span>
        <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-full hover:bg-white/10"><X size={22} /></button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center relative">
        <img src={item.src} alt={item.caption || item.label || 'Photo'} className="max-h-full max-w-full object-contain select-none" draggable={false} />
        {items.length > 1 && (<>
          <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className="hidden sm:block absolute left-2 p-2 rounded-full bg-white/10 text-white"><ChevronLeft size={28} /></button>
          <button type="button" onClick={() => go(1)} aria-label="Next photo" className="hidden sm:block absolute right-2 p-2 rounded-full bg-white/10 text-white"><ChevronRight size={28} /></button>
        </>)}
      </div>
      <div className="px-4 py-3 text-white/90 text-sm space-y-0.5">
        <p className="font-medium">{fmtTime(item.takenAt)} · {PHOTO_KIND_LABEL[item.kind]}{item.readOnly ? ' (from the wound monitor / graft module)' : ''}</p>
        {item.label && <p className="text-white/70">{item.label}</p>}
        {item.problemId && problemLabel?.get(item.problemId) && <p className="text-white/70">Problem: {problemLabel.get(item.problemId)}</p>}
        {item.caption && <p>{item.caption}</p>}
        {own?.analysisStatus && (
          <div className="pt-1 flex flex-wrap items-center gap-2">
            <span className="text-xs text-white/80">{own.analysisStatus === 'to_analyse' ? 'To analyse' : 'Analysed'}</span>
            <AnalysisHistory photo={own} className="text-xs text-white/60" />
            <PutBackButton photo={own} className="px-2 py-1 text-xs rounded border border-amber-300 text-amber-100 inline-flex items-center gap-1 disabled:opacity-50" />
          </div>
        )}
        {onAssisted && REVIEWABLE.includes(item.kind) && (
          <div className="pt-2 flex items-center gap-2">
            <button type="button" onClick={() => onAssisted(item)} data-testid="photo-assisted-review"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-sm hover:bg-indigo-500">
              <Sparkles size={15} /> Assisted review
            </button>
            <AssistedReviewBadge review={reviewStatus?.(item)} />
          </div>
        )}
      </div>
    </div>
  );
};

/** Two dates side by side; each side can step through that day's photos. */
const PhotoCompare: React.FC<{ days: Array<{ day: string; items: GalleryItem[] }>; onClose: () => void }> = ({ days, onClose }) => {
  const [a, setA] = useState(days[days.length - 1]?.day ?? '');
  const [b, setB] = useState(days[0]?.day ?? '');
  const [ia, setIa] = useState(0);
  const [ib, setIb] = useState(0);
  const side = (day: string, setDay: (d: string) => void, i: number, setI: (n: number) => void, label: string) => {
    const list = days.find(d => d.day === day)?.items ?? [];
    const item = list[Math.min(i, list.length - 1)];
    return (
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <select aria-label={label} className="rounded bg-white/10 text-white text-sm px-2 py-1" value={day} onChange={e => { setDay(e.target.value); setI(0); }}>
          {days.map(d => <option key={d.day} value={d.day} className="text-gray-900">{fmtDay(d.day)} ({d.items.length})</option>)}
        </select>
        <div className="flex-1 min-h-0 flex items-center justify-center bg-black/40 rounded">
          {item ? <img src={item.src} alt={item.caption || item.label || 'Photo'} className="max-h-full max-w-full object-contain" /> : <span className="text-white/60 text-sm">No photo</span>}
        </div>
        {list.length > 1 && (
          <div className="flex items-center justify-center gap-3 text-white text-xs">
            <button type="button" aria-label="Previous" onClick={() => setI((i - 1 + list.length) % list.length)} className="p-1 rounded bg-white/10"><ChevronLeft size={16} /></button>
            <span>{Math.min(i, list.length - 1) + 1} / {list.length}</span>
            <button type="button" aria-label="Next" onClick={() => setI((i + 1) % list.length)} className="p-1 rounded bg-white/10"><ChevronRight size={16} /></button>
          </div>
        )}
        {item && <p className="text-white/80 text-xs truncate">{[PHOTO_KIND_LABEL[item.kind], item.label, item.caption].filter(Boolean).join(' · ')}</p>}
      </div>
    );
  };
  return (
    <div role="dialog" aria-modal="true" aria-label="Compare photos" className="fixed inset-0 z-[70] bg-black/95 flex flex-col p-3">
      <div className="flex items-center justify-between text-white text-sm pb-2">
        <span className="font-medium">Compare two dates</span>
        <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-full hover:bg-white/10"><X size={22} /></button>
      </div>
      <div className="flex-1 min-h-0 flex flex-col sm:flex-row gap-3">
        {side(a, setA, ia, setIa, 'Earlier date')}
        {side(b, setB, ib, setIb, 'Later date')}
      </div>
    </div>
  );
};

export default PhotoGallery;
