/**
 * The saved clerking templates on this device (Dexie clerkingTemplates),
 * mirrored on the existing sync path to clerking_condition_templates so every
 * device and doctor has them. Nothing is deleted.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database/db';
import { syncRecord } from '../../../services/cloudSyncService';
import type { AiDraftedFields } from './types';
import { fieldsFromTemplate, sameFields, templateFromFields, templateId, type SavedClerkingTemplate, type TemplateActor } from './savedTemplates';

const EMPTY: SavedClerkingTemplate[] = [];

/** Every saved template, kept up to date (an empty list until the table is read). */
export function useSavedTemplates(): SavedClerkingTemplate[] {
  return useLiveQuery(() => db.clerkingTemplates.toArray().catch(() => EMPTY), []) ?? EMPTY;
}

export async function getSavedTemplate(label: string): Promise<SavedClerkingTemplate | undefined> {
  try { return await db.clerkingTemplates.get(templateId(label)); } catch { return undefined; }
}

/**
 * Saves these fields as the practice's template for the condition (new, or
 * the existing one updated). Does nothing when the saved copy already asks the
 * same questions with the same status.
 */
export async function saveTemplate(label: string, fields: AiDraftedFields, by: TemplateActor): Promise<SavedClerkingTemplate | null> {
  if (!label.trim() || !fields.modules?.length) return null;
  const existing = await getSavedTemplate(label);
  if (existing && sameFields(fieldsFromTemplate(existing), fields)) return existing;
  const row = templateFromFields(label, fields, by, existing);
  await db.clerkingTemplates.put(row);
  await syncRecord('clerkingTemplates', row as unknown as Record<string, unknown>).catch(() => undefined);
  return row;
}
