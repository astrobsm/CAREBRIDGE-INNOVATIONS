/**
 * Owner sign-off: the items awaiting the owner's confirmation (lab tubes,
 * consumable prices, procedure fees, clinical questions, dose auto-fill
 * checks, the drug-reaction screen) and the owner's answers to them.
 */

export type SignoffSection = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

/** ok_change: Agree / Change + text. price: a price in ₦. fee: a fee in ₦ or "Not offered". */
export type SignoffAnswerType = 'ok_change' | 'price' | 'fee';

/** One item to sign off (generated: data/items.ts, scripts/build-signoff-items.mjs). */
export interface SignoffItem {
  /** Stable key: price:<catalogue id>, fee:<catalogue id>, dose:<file>:<drug>:<hash>, q:..., rx:..., tube:... */
  id: string;
  section: SignoffSection;
  /** Sub-heading within the section (consumable category, specialty, drug group...). */
  group: string;
  title: string;
  /** What the app uses now. */
  current: string;
  detail?: string;
  /** Flagged for particular attention (ESR tube). */
  flagged?: boolean;
  answerType: SignoffAnswerType;
  /** The provisional price / fee in ₦ (price and fee items). */
  provisional?: number;
  /** The fee range [min, max] in ₦ (fee items). */
  range?: [number, number];
  unit?: string;
  /** The consumable or procedure catalogue id a confirmed price / fee is applied to. */
  catalogueId?: string;
  region?: string;
  /** Where the item came from (file). */
  source: string;
}

/** agree: as the app has it. change: a different value, in text. price: a ₦ amount. not_offered: the practice does not offer the procedure. */
export type SignoffAnswerKind = 'agree' | 'change' | 'price' | 'not_offered';

export interface SignoffAnswerInput {
  kind: SignoffAnswerKind;
  /** ₦, for kind 'price'. */
  value?: number | null;
  /** The change wanted (kind 'change'), or a note. */
  text?: string | null;
}

export type SignoffAnswerStatus = 'draft' | 'submitted';

/** An answer as it was submitted earlier (kept when it is changed). */
export interface SignoffHistoryEntry extends SignoffAnswerInput {
  answeredBy: string;
  answeredByName?: string | null;
  answeredAt: string;
  submittedBy: string;
  submittedByName?: string | null;
  submittedAt: string;
  /** When it was replaced by a new answer. */
  replacedAt: string;
}

/**
 * One record per answered item (Dexie ownerSignoffAnswers, cloud
 * owner_signoff_answers). `kind` / `value` / `text` are the current answer;
 * while it is a draft, the answer that applies is the last one submitted
 * (the newest `history` entry), if any.
 */
export interface OwnerSignoffAnswer extends SignoffAnswerInput {
  /** The item id (one record per item). */
  id: string;
  itemId: string;
  section: SignoffSection;
  status: SignoffAnswerStatus;
  answeredBy: string;
  answeredByName?: string | null;
  answeredAt: string;
  submittedBy?: string | null;
  submittedByName?: string | null;
  submittedAt?: string | null;
  /** Earlier submitted answers, oldest first. */
  history: SignoffHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface SignoffActor {
  id: string;
  name?: string;
}
