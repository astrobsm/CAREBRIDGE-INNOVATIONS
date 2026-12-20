/**
 * Several wounds in one complaint (owner request 19 Dec 2026): a patient often
 * comes with more than one ulcer, each at its own stage and clinical phase.
 *
 * The clerking keeps answers as strings, so each wound is one readable string
 * in the `wound_sites_detail` answer (a list), for example
 *   "Heel (left): Stage 2 — partial-thickness skin loss, repair phase"
 * The narrative and the summary print the wounds at the sites still chosen,
 * one after another ("; "), through woundRowsForPrint; the form reads each
 * back with parseWoundRow against the sites the complaint offers.
 *
 * `wound_site` (now multi-answer) still holds the sites themselves, so every
 * differential rule keyed on the site keeps working.
 */

/** Clinical phase of an ulcer (the owner's four phases). */
export const ULCER_PHASES = ['Extension', 'Transition', 'Repair', 'Indolent'] as const;
export type UlcerPhase = (typeof ULCER_PHASES)[number];

/** What each phase looks like. Owner signed off 20 Dec 2026 (oralPrepUlcerSignoff.test.ts pins it). */
export const ULCER_PHASE_HINT_CONFIRMED = true;
export const ULCER_PHASE_HINT: Record<UlcerPhase, string> = {
  Extension: 'spreading: sloughy floor, inflamed or undermined edge, getting bigger',
  Transition: 'cleaning up: slough separating, early granulation, edge settling',
  Repair: 'healing: healthy red granulation, new skin growing in from the edge',
  Indolent: 'static: pale flat granulation, thick or callous edge, no change for weeks',
};

/** The phase as one examination answer ("Repair (healing)"). */
export const ULCER_PHASE_OPTIONS = ['Extension (spreading)', 'Transition (cleaning up)', 'Repair (healing)', 'Indolent (static, not healing)'];

/** Pressure injuries: NPIAP / EPUAP stages. */
export const PRESSURE_STAGES = [
  'Stage 1 — intact skin, non-blanching redness',
  'Stage 2 — partial-thickness skin loss',
  'Stage 3 — full-thickness skin loss (fat visible)',
  'Stage 4 — full-thickness tissue loss (muscle, tendon or bone)',
  'Unstageable — base hidden by slough or eschar',
  'Deep tissue pressure injury',
];

/** Diabetic foot and gangrene: Wagner grades. */
export const WAGNER_GRADES = [
  'Wagner 0 — intact skin (pre-ulcer)',
  'Wagner 1 — superficial ulcer',
  'Wagner 2 — deep to tendon, capsule or bone',
  'Wagner 3 — deep with abscess or osteomyelitis',
  'Wagner 4 — gangrene of the toes or forefoot',
  'Wagner 5 — gangrene of the whole foot',
];

/** Every other wound: depth. */
export const DEPTH_STAGES = [
  'Superficial (skin only)',
  'Partial thickness',
  'Full thickness (fat visible)',
  'Deep (muscle, tendon or bone exposed)',
];

/** One wound: one side (two heels are two wounds). */
export const WOUND_ROW_SIDES = ['Left', 'Right', 'Midline'] as const;

export interface WoundRow {
  site: string;
  side?: string;
  stage?: string;
  phase?: string;
}

const PHASE_SUFFIX = ' phase';

/** The stored text of one wound. */
export function woundRowText(r: WoundRow): string {
  const head = r.side ? `${r.site} (${r.side.toLowerCase()})` : r.site;
  const parts = [r.stage, r.phase ? `${r.phase.toLowerCase()}${PHASE_SUFFIX}` : ''].filter(Boolean);
  return parts.length ? `${head}: ${parts.join(', ')}` : head;
}

/**
 * Read one stored wound back. `sites` are the sites this complaint offers;
 * the longest one the text starts with wins (site names contain brackets,
 * commas and dashes, so the text is never split blindly). Null when the text
 * names none of them.
 */
export function parseWoundRow(text: string, sites: string[]): WoundRow | null {
  const site = [...sites].sort((a, b) => b.length - a.length).find(s => text === s || text.startsWith(`${s} (`) || text.startsWith(`${s}:`));
  if (!site) return null;
  let rest = text.slice(site.length);
  const row: WoundRow = { site };
  const side = /^ \((left|right|midline)\)/.exec(rest);
  if (side) {
    row.side = side[1][0].toUpperCase() + side[1].slice(1);
    rest = rest.slice(side[0].length);
  }
  if (rest.startsWith(': ')) {
    // The phase is always last ("…, repair phase"); a stage may itself hold commas.
    let body = rest.slice(2);
    const phase = ULCER_PHASES.find(p => body === `${p.toLowerCase()}${PHASE_SUFFIX}` || body.endsWith(`, ${p.toLowerCase()}${PHASE_SUFFIX}`));
    if (phase) {
      row.phase = phase;
      body = body.slice(0, Math.max(0, body.length - `${phase.toLowerCase()}${PHASE_SUFFIX}`.length - 2));
    }
    if (body) row.stage = body;
  } else if (rest) return null;
  return row;
}

/**
 * The rows the form shows: the stored ones whose site is still chosen, then a
 * new row for each chosen site that has none. Text that cannot be read back
 * is returned apart, so it is shown and never silently dropped.
 */
export function woundRows(stored: unknown, chosenSites: string[], offeredSites: string[]): { rows: WoundRow[]; unread: string[] } {
  const list = Array.isArray(stored) ? stored.map(String) : typeof stored === 'string' && stored ? [stored] : [];
  const known = [...new Set([...offeredSites, ...chosenSites])];
  const rows: WoundRow[] = [];
  const unread: string[] = [];
  for (const t of list) {
    const r = parseWoundRow(t, known);
    if (!r) unread.push(t);
    else if (chosenSites.includes(r.site)) rows.push(r);
  }
  for (const s of chosenSites) if (!rows.some(r => r.site === s)) rows.push({ site: s });
  return { rows, unread };
}

/** What is saved: only rows with something beyond the site, plus any unread text kept as it was. */
export function woundRowsValue(rows: WoundRow[], unread: string[]): string[] | undefined {
  // A bare site is kept only when it is a second wound there (otherwise the site answer already says it).
  const out = [...unread, ...rows.filter(r => r.side || r.stage || r.phase || rows.filter(x => x.site === r.site).length > 1).map(woundRowText)];
  return out.length ? out : undefined;
}

/** The stored wounds at the sites still chosen (a site unticked later drops its wounds from the note), joined for print. */
export function woundRowsForPrint(stored: unknown, answers: Record<string, unknown>): string {
  const sitesAnswer = answers.wound_site;
  const chosen = Array.isArray(sitesAnswer) ? sitesAnswer.map(String) : typeof sitesAnswer === 'string' && sitesAnswer ? [sitesAnswer] : [];
  const list = Array.isArray(stored) ? stored.map(String) : typeof stored === 'string' && stored ? [stored] : [];
  return list.filter(t => parseWoundRow(t, chosen) !== null).join('; ');
}
