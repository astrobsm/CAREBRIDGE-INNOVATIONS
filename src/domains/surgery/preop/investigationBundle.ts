/**
 * The package's investigations as request-bundle items
 * (services/investigationRequestService InvestigationRequestOps.submitBundle).
 * Pure. Codes are the request catalogue's; the category is the test's own
 * kind (a full blood count is haematology even though the catalogue also
 * lists it under "Pre-Operative Tests"), so the Investigation row it spawns is
 * filed correctly. A test already requested for this operation is skipped.
 */
import type { Investigation, InvestigationCategory, InvestigationRequestItem } from '../../../types';
import type { InvestigationType } from '../../preoperative-planning/types';
import { toAppInvestigation } from '../data/preopProtocolBridge';
import { liveItems } from './packageOps';
import type { PackageItem, PreopPackage } from './types';

const CATEGORY: Partial<Record<InvestigationType, InvestigationCategory>> = {
  fbc: 'hematology', coagulation: 'hematology', blood_group: 'hematology', sickling_test: 'hematology',
  electrolytes: 'biochemistry', renal_function: 'biochemistry', liver_function: 'biochemistry', blood_glucose: 'biochemistry',
  hba1c: 'biochemistry', lactate: 'biochemistry', thyroid_function: 'biochemistry', abg: 'biochemistry', pregnancy_test: 'biochemistry',
  urinalysis: 'microbiology', hiv_screening: 'microbiology', hbsag_screening: 'microbiology', hcv_screening: 'microbiology',
  ecg: 'cardiac_preop', echo: 'echocardiography', cardiac_enzymes: 'cardiac_preop', bnp: 'cardiac_preop', pulmonary_function: 'cardiac_preop',
  chest_xray: 'plain_xray',
};

/** The kind of a free-text investigation line (a procedure module's own). */
export function categoryOfText(t: string): InvestigationCategory {
  const s = t.toLowerCase();
  if (/x-?ray|radiograph/.test(s)) return 'plain_xray';
  if (/echocardio|\becho\b/.test(s)) return 'echocardiography';
  if (/doppler|duplex|angiogra|abpi|ankle.brachial/.test(s)) return 'vascular';
  if (/ultraso|sonograph|\buss?\b/.test(s)) return 'ultrasound';
  if (/\bct\b|\bmri\b|scan|imaging/.test(s)) return 'advanced_imaging';
  if (/biops|histolog|cytolog|fnac/.test(s)) return 'histopathology';
  if (/culture|swab|mcs|microbiolog/.test(s)) return 'microbiology';
  if (/ecg|echo|cardiac/.test(s)) return 'cardiac_preop';
  if (/blood count|\bfbc\b|haemoglobin|platelet|clotting|coagul|group|cross.?match|genotype/.test(s)) return 'hematology';
  return 'biochemistry';
}

const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function alreadyRequested(i: PackageItem, existing: Investigation[]): boolean {
  const name = norm(i.text);
  const type = i.investigation?.protocolType as InvestigationType | undefined;
  const mapped = type ? toAppInvestigation(type) : null;
  return existing.some(e => {
    if (mapped && !mapped.isGeneric && e.type === mapped.type) return true;
    const hay = norm(`${e.name ?? ''} ${e.typeName ?? ''} ${e.clinicalDetails ?? ''}`);
    return !!name && hay.includes(name);
  });
}

export function bundleItemsFor(pkg: PreopPackage, existing: Investigation[]): { items: InvestigationRequestItem[]; skipped: string[] } {
  const items: InvestigationRequestItem[] = [];
  const skipped: string[] = [];
  const codes = new Set<string>();
  for (const i of liveItems(pkg, 'investigations')) {
    if (alreadyRequested(i, existing)) { skipped.push(i.text); continue; }
    const type = i.investigation?.protocolType as InvestigationType | undefined;
    const code = i.investigation?.catalogCode ?? (type ? `preop_${type}` : `module_${i.id.split(':')[1]}`);
    if (codes.has(code)) continue; // electrolytes and renal function are one request (E/U/Cr)
    codes.add(code);
    items.push({
      id: `${pkg.builtAt}:${code}`, code, name: i.text, ticked: true,
      category: (type && CATEGORY[type]) || categoryOfText(i.text),
      group: i.group ?? 'Pre-operative work-up',
      ...(code === 'preop_crossmatch' ? { modifiers: { units: 2 } } : {}),
    });
  }
  return { items, skipped };
}
