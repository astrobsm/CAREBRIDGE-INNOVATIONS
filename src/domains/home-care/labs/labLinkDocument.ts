/**
 * What a lab link shows, built on the coordinator's device and frozen with
 * the link: the minimum the lab person needs to reach the patient and take the
 * samples (the name, the home and access, the lab schedule, who to call). No
 * diagnoses, no HIV. The requests themselves are read live. Pure.
 */

import { hashOf } from '../../surgery/preop/sha256';
import { mentionsHiv } from '../conditions';
import { coordinatorOf, patientName, type PatientBasics } from '../documents';
import type { HomeCareEnrolment, HomeCareSettings } from '../types';
import { labPlanLines } from './labSchedule';
import type { LabLinkDocument, LabLinkSnapshot } from './labLinkTypes';

const clean = (xs: (string | undefined | null)[]) => xs.map(x => (x ?? '').trim()).filter(Boolean);

export function labLinkDocument(e: HomeCareEnrolment, p: PatientBasics, s: HomeCareSettings): LabLinkDocument {
  const gps = e.address?.gps;
  return {
    kind: 'lab_link',
    practice: { name: s.practiceName, phone: s.practicePhone || undefined },
    patient: {
      name: patientName(p),
      address: clean([e.address?.houseAddress, e.address?.lga, e.address?.state]).join(', ') || undefined,
      landmark: clean([e.address?.landmark, e.address?.directions]).join('. ') || undefined,
      accessNotes: e.address?.accessNotes || undefined,
      whoIsHome: e.address?.whoIsHome || undefined,
      home: gps && Number.isFinite(gps.lat) && Number.isFinite(gps.lng) ? { lat: gps.lat, lng: gps.lng } : undefined,
    },
    schedule: labPlanLines(e).filter(x => !mentionsHiv(x)),
    coordinator: coordinatorOf(e),
    emergencyNumber: s.emergencyNumber || '112',
  };
}

const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function labSnapshotOf(doc: LabLinkDocument, now: Date): LabLinkSnapshot {
  const d = plain(doc);
  return { v: 1, kind: 'lab_link', snapshotAt: now.toISOString(), contentHash: hashOf(d), document: d };
}
