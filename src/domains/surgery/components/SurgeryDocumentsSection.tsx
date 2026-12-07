/**
 * Surgical Workflow, step 6: the investigation results and clinical
 * photographs for this operation.
 *
 *   Upload        stored on the patient's record (surgery/services/surgeryDocuments),
 *                 so it survives a reload and reaches other devices
 *   Choose        an existing document or photo from the patient's record
 *                 (PatientDocumentPicker), attached without copying
 *   List          what is with this operation now, with previews; detaching an
 *                 attached item never deletes it from the record
 *
 * SurgeryLinkedDocuments is the read-only list the conference step shows.
 */
import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera, FolderOpen, Upload, X, Link2 } from 'lucide-react';
import type { Surgery, User } from '../../../types';
import {
  DOCUMENT_KIND_LABEL, INVESTIGATION_KINDS, PHOTO_DOCUMENT_KINDS, type PatientDocument,
} from '../../patient-record/documents';
import { usePatientDocuments } from '../../patient-record/documentsService';
import PatientDocumentPicker, { DocumentThumb, openPdf } from '../../patient-record/components/PatientDocumentPicker';
import { shortDay } from '../../patient-record/summary';
import { readFileAsDataUrl } from '../../photos/photoService';
import {
  attachDocumentsToSurgery, detachDocumentFromSurgery, storeClinicalPhotoUpload, storeInvestigationUpload, withdrawInvestigationUpload, type AttachRole,
} from '../services/surgeryDocuments';

type SurgeryLite = Pick<Surgery, 'id' | 'patientId' | 'hospitalId' | 'procedureName'>;

const messageOf = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

const KINDS: Record<AttachRole, PatientDocument['kind'][]> = {
  investigation: INVESTIGATION_KINDS,
  clinical_photo: PHOTO_DOCUMENT_KINDS,
};

/** What is with the operation for a role: stored under it, or attached to it. */
export function linkedForRole(docs: PatientDocument[] | undefined, role: AttachRole): PatientDocument[] {
  return (docs ?? []).filter(d => d.linkedToSurgery && KINDS[role].includes(d.kind));
}

function Tile({ d, onRemove }: { d: PatientDocument; onRemove?: () => void }) {
  const open = () => {
    if (d.preview.type === 'pdf') openPdf(d.preview.src);
    else if (d.preview.type === 'image') window.open(d.preview.src, '_blank', 'noopener');
  };
  return (
    <li className="relative w-28 sm:w-32 border rounded-lg overflow-hidden bg-white">
      <button type="button" onClick={open} className="block w-full text-left" title={`Open ${d.title}`}>
        <DocumentThumb doc={d} className="w-full h-20" />
        <div className="p-1.5">
          <p className="text-[11px] font-medium text-gray-900 line-clamp-2 break-words">{d.title}</p>
          <p className="text-[10px] text-gray-500">{DOCUMENT_KIND_LABEL[d.kind]} · {shortDay(d.at)}</p>
          <p className="text-[10px] text-gray-500 truncate flex items-center gap-0.5">
            {d.linkVia === 'attached' && <Link2 className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />}{d.module}
          </p>
        </div>
      </button>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Detach ${d.title}`} title="Detach from this operation (it stays on the patient's record)"
          className="absolute top-1 right-1 bg-white/90 border rounded-full p-0.5 text-red-600"><X className="w-3 h-3" /></button>
      )}
    </li>
  );
}

interface Props {
  role: AttachRole;
  surgery: SurgeryLite | undefined;
  patientId: string;
  patientName?: string;
  user: User | null | undefined;
}

export default function SurgeryDocumentsSection({ role, surgery, patientId, patientName, user }: Props) {
  const docs = usePatientDocuments(patientId, { surgeryId: surgery?.id ?? null });
  const linked = linkedForRole(docs, role);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const isPhoto = role === 'clinical_photo';

  const ready = () => {
    if (!surgery || !user) { toast.error('Save planning section first'); return false; }
    return true;
  };

  const onFiles = async (files: FileList | null) => {
    if (!files?.length || !ready()) return;
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        if (isPhoto) {
          await storeClinicalPhotoUpload({ surgery: surgery!, file, consentForPhotography: consent, user: user! });
        } else {
          const data = await readFileAsDataUrl(file);
          await storeInvestigationUpload({ surgery: surgery!, patientName, file: { name: file.name, data }, user: user! });
        }
      }
      toast.success(isPhoto ? 'Photo saved to the patient\'s record' : 'Result saved to the patient\'s documents');
    } catch (e) {
      console.error('Upload failed:', e);
      toast.error(messageOf(e, 'Could not save the file'));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const onPick = async (picked: PatientDocument[]) => {
    if (!ready()) return;
    try {
      const n = await attachDocumentsToSurgery(surgery!.id, picked, role, user!);
      toast.success(n ? `${n} attached from the patient's record` : 'Already with this operation');
    } catch (e) {
      console.error('Attach failed:', e);
      toast.error(messageOf(e, 'Could not attach'));
    }
  };

  const detach = async (d: PatientDocument) => {
    if (!surgery) return;
    if (d.linkVia === 'stored') {
      if (!window.confirm('Withdraw this upload? It stays in the patient\'s documents, marked withdrawn, and is no longer with this operation.')) return;
      await withdrawInvestigationUpload(d.id);
      return;
    }
    if (!window.confirm('Detach from this operation? It stays on the patient\'s record.')) return;
    await detachDocumentFromSurgery(surgery.id, d.ref);
  };

  const btn = 'border-2 border-dashed border-gray-300 rounded-lg px-4 py-3 text-sm text-gray-600 hover:border-blue-400 hover:text-blue-600 flex items-center gap-2 disabled:opacity-50';

  return (
    <div className="mb-6" data-testid={`surgery-docs-${role}`}>
      <h3 className="text-sm font-bold text-gray-800 mb-1">{isPhoto ? 'Clinical Photographs of Lesion' : 'Investigation Results'}</h3>
      <p className="text-xs text-gray-500 mb-2">
        {isPhoto
          ? 'Saved to the patient\'s photos and kept with this operation. Already photographed? Choose it instead of uploading again.'
          : 'Saved to the patient\'s documents under this operation. Already scanned (e.g. on a ward round)? Choose it instead of uploading again.'}
      </p>
      {isPhoto && (
        <label className="flex items-center gap-2 text-sm text-gray-700 mb-2">
          <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
          The patient consented to clinical photography
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <input ref={input} type="file" className="hidden" multiple accept={isPhoto ? 'image/*' : 'image/*,.pdf,application/pdf'}
          onChange={e => { void onFiles(e.target.files); }} />
        <button type="button" disabled={busy} onClick={() => { if (ready()) input.current?.click(); }} className={btn}>
          {isPhoto ? <Camera className="w-4 h-4" /> : <Upload className="w-4 h-4" />}
          {busy ? 'Saving…' : isPhoto ? 'Upload Clinical Photo' : 'Upload Investigation Results'}
        </button>
        <button type="button" onClick={() => { if (ready()) setPicking(true); }} className={btn}>
          <FolderOpen className="w-4 h-4" /> Choose from the patient's documents
        </button>
      </div>
      {linked.length > 0 && (
        <ul className="flex flex-wrap gap-2 mt-2">
          {linked.map(d => <Tile key={d.ref} d={d} onRemove={d.linkVia === 'attached' || (d.source === 'scanned' && d.module === 'Surgery · uploads') ? () => { void detach(d); } : undefined} />)}
        </ul>
      )}
      {picking && (
        <PatientDocumentPicker
          patientId={patientId}
          kinds={KINDS[role]}
          surgeryId={surgery?.id}
          title={isPhoto ? 'Choose photographs from the patient\'s record' : 'Choose results from the patient\'s documents'}
          onPick={docs => { void onPick(docs); }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}

/** Read-only: the results and photographs with this operation (the conference step). */
export function SurgeryLinkedDocuments({ surgeryId, patientId }: { surgeryId: string | undefined; patientId: string }) {
  const docs = usePatientDocuments(patientId, { surgeryId: surgeryId ?? null });
  const photos = linkedForRole(docs, 'clinical_photo');
  const results = linkedForRole(docs, 'investigation');
  if (docs === undefined) return <p className="text-gray-500">Loading…</p>;
  if (!photos.length && !results.length) return <p className="text-gray-500">No clinical photographs or results attached to this operation (step 6)</p>;
  return (
    <div className="space-y-3">
      {photos.length > 0 && <ul className="flex flex-wrap gap-2">{photos.map(d => <Tile key={d.ref} d={d} />)}</ul>}
      {results.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold uppercase text-gray-500 mb-1">Investigation results</h4>
          <ul className="flex flex-wrap gap-2">{results.map(d => <Tile key={d.ref} d={d} />)}</ul>
        </div>
      )}
    </div>
  );
}
