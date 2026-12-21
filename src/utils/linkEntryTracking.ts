import type { EntryTrackingInfo } from '../components/common/EntryTrackingBadge';

/**
 * Rows written by a shared link (the caregiver link, the nurse link) are
 * credited to the link ("family-link:<id>", "nurse-link:<id>"), not to a staff
 * account, so the usual user look-up finds nobody. Name who entered them from
 * the note the server writes ("Entered on the caregiver link by Ada").
 */
export function linkEntryTracking(recordedBy: string | undefined, notes: string | undefined, at?: Date | string): EntryTrackingInfo | undefined {
  const by = (re: RegExp) => re.exec(notes ?? '')?.[1]?.trim();
  if (recordedBy?.startsWith('family-link:')) {
    const name = by(/Entered on the caregiver link by ([^·]+)/);
    return { userName: name ? `${name} (caregiver link)` : 'Caregiver link', userRole: 'caregiver', timestamp: at };
  }
  if (recordedBy?.startsWith('nurse-link:')) {
    const name = by(/Charted on the nurse link by ([^·]+)/);
    return { userName: name ? `${name} (nurse link)` : 'Nurse link', userRole: 'nurse', timestamp: at };
  }
  return undefined;
}
