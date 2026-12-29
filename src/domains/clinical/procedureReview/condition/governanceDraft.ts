/**
 * The on-screen DRAFT wording for review governance lists that await the
 * owner's sign-off (`ReviewGovernance.draft`, stage 4: condition/governanceNine.ts).
 * Kept out of governance.ts, which is owner-confirmed and must carry no
 * DRAFT wording (conditionOwnerSignoff.test).
 */
export const draftMustNotMissTitle = 'Must not miss (DRAFT)';
export const draftMustNotMissIntent = ' The list is DRAFT, awaiting the owner\'s sign-off.';
export const draftWhySuffix = '; DRAFT';
/** The note shown on the "Before signing" panel while a review's lists are DRAFT. */
export const GOVERNANCE_DRAFT_NOTE = 'This review\'s must-review and must-not-miss lists are DRAFT, awaiting the owner\'s sign-off.';
