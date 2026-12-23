/** Reads the patient photo library from this device (EMR only; see photoLibrary.ts). */
import { db } from '../../database/db';
import { libraryFrom, type LibraryPhoto } from './photoLibrary';

type Row = Record<string, unknown>;

/** All the patient's photos on this device. A table that cannot be read is skipped. */
export async function loadPatientPhotoLibrary(patientId: string): Promise<LibraryPhoto[]> {
  const read = async (name: string): Promise<Row[]> => {
    try { return (await db.table(name).where('patientId').equals(patientId).toArray()) as Row[]; } catch { return []; }
  };
  const [photos, assessments, encounters, visitPhotos] = await Promise.all([
    read('patientPhotos'), read('woundAssessments'), read('clinicalEncounters'), read('homeCareVisitPhotos'),
  ]);
  return libraryFrom({ photos, assessments, encounters, visitPhotos });
}
