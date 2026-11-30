/**
 * General surgery, wound and burn procedures added in the specialty audit
 * (batch 3, 30 Nov 2026), for the surgical procedure catalogue
 * (surgicalFees.ts `surgicalProcedures`, category 'gensurg_wound_burn'). Pure data.
 *
 * Only procedures the catalogue did not already contain were added. Already
 * present and NOT duplicated: incision and drainage of an abscess (minor-006),
 * debridement of a chronic wound (intermediate-002), diabetic foot
 * debridement (intermediate-003), split-thickness skin graft small–moderate
 * (intermediate-001) and extensive grafting (major-001), escharotomy
 * (burns-001), fasciotomy (burns-002), burn wound excision and grafting
 * (burns-003) and serial burn sessions (burns-004), contracture releases,
 * pressure sore surgery, Fournier's reconstruction (major-010), lipoma / cyst
 * / lesion excisions, ray amputations and below-knee amputation, venous
 * ligation and stripping, pilonidal and hidradenitis excision and the
 * skin-cancer node dissections (batch 1), transmetatarsal / Syme and guillotine
 * amputations (batch 2), traumatic wound debridement and delayed closure
 * (traumaRepairProcedures.ts).
 *
 * FEES ARE PROVISIONAL (feeToConfirm: true), as for batches 1 and 2: no new
 * price level was invented — every entry copies the min / max / default fee of
 * an existing entry of similar complexity (`feeMirrors`) for the owner to
 * confirm (stage5-inputs/gensurg-wounds-burns-procedure-fees-to-confirm.csv).
 * The fee is the surgeon's professional fee only; mesh, staplers, stents and
 * NPWT consumables are charged separately.
 */
import type { ProcedureComplexity, SurgicalProcedure } from './surgicalFees';

/** The groups the procedure picker shows them under. */
export const GENSURG_GROUPS = [
  { id: 'hernia', label: 'Hernia, groin and scrotum' },
  { id: 'abdominal', label: 'Abdominal (laparotomy, appendix, bowel, stoma, endoscopy)' },
  { id: 'hepatobiliary', label: 'Hepatobiliary' },
  { id: 'anorectal', label: 'Anorectal' },
  { id: 'breast', label: 'Breast' },
  { id: 'endocrine', label: 'Thyroid and neck' },
  { id: 'lumps', label: 'Lumps, nodes and deep infection' },
  { id: 'wound', label: 'Wounds, NPWT and diabetic foot' },
  { id: 'burns', label: 'Burns' },
] as const;
export type GenSurgGroup = typeof GENSURG_GROUPS[number]['id'];

/**
 * Fee levels, each copied from an existing entry (`mirror`) of similar complexity. Owner to confirm.
 * CHECK: hemicolectomy, gastrectomy and complex abdominal-wall surgery mirror the below-knee amputation
 * and its revision — price levels only, not similar operations.
 */
export const GENSURG_FEE_TIERS = {
  injection: { mirror: 'minor-007', mirrorName: 'Keloid Steroid Injection', complexity: 'level1', minFee: 50000, maxFee: 80000, defaultFee: 65000 },
  minor: { mirror: 'minor-006', mirrorName: 'Incision & Drainage (Abscess)', complexity: 'level1', minFee: 60000, maxFee: 120000, defaultFee: 90000 },
  minorPlus: { mirror: 'minor-008', mirrorName: 'Minor Scar Revision', complexity: 'level1', minFee: 100000, maxFee: 200000, defaultFee: 150000 },
  intermediate: { mirror: 'intermediate-002', mirrorName: 'Debridement of Chronic Wound', complexity: 'level2', minFee: 200000, maxFee: 400000, defaultFee: 300000 },
  graft: { mirror: 'intermediate-001', mirrorName: 'Split-Thickness Skin Graft (Small–Moderate)', complexity: 'level2', minFee: 250000, maxFee: 400000, defaultFee: 325000 },
  intermediateHigh: { mirror: 'intermediate-006', mirrorName: 'Carpal Tunnel Release', complexity: 'level2', minFee: 300000, maxFee: 500000, defaultFee: 400000 },
  majorLow: { mirror: 'major-006', mirrorName: 'Cleft Lip Repair', complexity: 'level3', minFee: 800000, maxFee: 1500000, defaultFee: 1150000 },
  burnSession: { mirror: 'burns-004', mirrorName: 'Serial Burn Surgeries (Per Session)', complexity: 'level3', minFee: 800000, maxFee: 2000000, defaultFee: 1400000 },
  major: { mirror: 'major-004', mirrorName: 'Local/Regional Flap Reconstruction', complexity: 'level3', minFee: 1200000, maxFee: 2500000, defaultFee: 1850000 },
  burnExcision: { mirror: 'burns-003', mirrorName: 'Burn Wound Excision & Grafting', complexity: 'level3', minFee: 1000000, maxFee: 3000000, defaultFee: 2000000 },
  majorHigh: { mirror: 'diabetic-003', mirrorName: 'Below Knee Amputation (BKA)', complexity: 'level3', minFee: 1500000, maxFee: 3000000, defaultFee: 2000000 },
  complex: { mirror: 'diabetic-004', mirrorName: 'Below Knee Amputation (BKA) – Revision/Re-amputation', complexity: 'level3', minFee: 1800000, maxFee: 3500000, defaultFee: 2500000 },
} as const satisfies Record<string, { mirror: string; mirrorName: string; complexity: ProcedureComplexity; minFee: number; maxFee: number; defaultFee: number }>;
type Tier = keyof typeof GENSURG_FEE_TIERS;

const LABEL: Record<ProcedureComplexity, string> = { level1: 'Minor', level2: 'Intermediate', level3: 'Major', level4: 'Super Major' };

function g(id: string, name: string, group: GenSurgGroup, tier: Tier, description: string, synonyms: string[]): SurgicalProcedure {
  const fee = GENSURG_FEE_TIERS[tier];
  return {
    id, name, category: 'gensurg_wound_burn', complexity: fee.complexity, complexityLabel: LABEL[fee.complexity],
    minFee: fee.minFee, maxFee: fee.maxFee, defaultFee: fee.defaultFee,
    description, region: group, synonyms, feeToConfirm: true, feeMirrors: fee.mirror,
    notes: `Fee provisional: copied from ${fee.mirror} (${fee.mirrorName}) for the owner to confirm. Mesh, staplers, stents and NPWT consumables are charged separately.`,
  };
}

export const GENSURG_PROCEDURES: SurgicalProcedure[] = [
  // ── Hernia, groin and scrotum (HerniaSurge 2018; EHS / AHS 2020) ────────
  g('gs-her-001', 'Inguinal hernia repair — open mesh (Lichtenstein), unilateral', 'hernia', 'intermediateHigh', 'Tension-free open mesh repair of a primary unilateral inguinal hernia under local, spinal or general anaesthetic.', ['Lichtenstein', 'inguinal hernia repair', 'herniorrhaphy', 'hernioplasty', 'mesh repair']),
  g('gs-her-002', 'Inguinal hernia repair — bilateral or recurrent (open or laparoscopic TEP / TAPP)', 'hernia', 'majorLow', 'Repair of bilateral or recurrent inguinal hernias, through the unoperated plane for a recurrence.', ['TEP', 'TAPP', 'laparoscopic hernia repair', 'bilateral hernia', 'recurrent hernia']),
  g('gs-her-003', 'Herniotomy (child inguinal hernia / communicating hydrocele)', 'hernia', 'intermediate', 'High ligation of the patent processus vaginalis through a groin crease incision; no mesh.', ['herniotomy', 'paediatric hernia', 'child hernia repair', 'PPV ligation']),
  g('gs-her-004', 'Femoral hernia repair (elective)', 'hernia', 'intermediateHigh', 'Preperitoneal mesh repair (open or laparoscopic) of a femoral hernia.', ['femoral hernia repair', 'McEvedy', 'Lockwood']),
  g('gs-her-005', 'Emergency repair of an obstructed / strangulated hernia (± bowel resection)', 'hernia', 'major', 'Exploration of an incarcerated hernia, assessment of bowel viability with resection and anastomosis if needed, and repair (mesh only in a clean field).', ['strangulated hernia', 'obstructed hernia', 'incarcerated hernia repair', 'emergency herniorrhaphy']),
  g('gs-her-006', 'Umbilical / paraumbilical hernia repair (suture or mesh)', 'hernia', 'intermediate', 'Suture repair for a defect under 1 cm; mesh repair for larger defects (EHS / AHS 2020).', ['umbilical hernia repair', 'paraumbilical hernia', 'Mayo repair']),
  g('gs-her-007', 'Epigastric hernia repair', 'hernia', 'intermediate', 'Repair of an upper midline (linea alba) defect, with mesh if over 1 cm.', ['epigastric hernia', 'linea alba hernia']),
  g('gs-her-008', 'Incisional / ventral hernia repair with mesh (open or laparoscopic)', 'hernia', 'major', 'Retromuscular (sublay) or laparoscopic intraperitoneal mesh repair of an incisional hernia after optimisation.', ['incisional hernia repair', 'ventral hernia', 'Rives-Stoppa', 'IPOM']),
  g('gs-her-009', 'Complex abdominal wall reconstruction (component separation)', 'hernia', 'complex', 'Anterior or posterior (TAR) component separation with mesh for a large incisional hernia or loss of domain.', ['component separation', 'TAR', 'abdominal wall reconstruction', 'giant incisional hernia']),
  g('gs-her-010', 'Hydrocelectomy (adult)', 'hernia', 'intermediate', 'Jaboulay eversion or Lord plication of the tunica vaginalis for a symptomatic adult hydrocele.', ['hydrocele repair', 'Jaboulay', 'Lord procedure', 'hydrocelectomy']),
  g('gs-her-011', 'Orchidopexy (undescended testis)', 'hernia', 'intermediateHigh', 'Inguinal orchidopexy with herniotomy (laparoscopy for an impalpable testis), ideally at 6–18 months.', ['orchidopexy', 'orchiopexy', 'undescended testis surgery', 'UDT']),
  g('gs-her-012', 'Parastomal hernia repair', 'hernia', 'major', 'Mesh repair (keyhole / Sugarbaker) or stoma relocation for a symptomatic parastomal hernia.', ['parastomal hernia repair', 'stoma hernia']),

  // ── Abdominal ────────────────────────────────────────────────────────────
  g('gs-abd-001', 'Appendicectomy — open', 'abdominal', 'intermediateHigh', 'Open appendicectomy through a right iliac fossa incision, with washout for perforation.', ['appendicectomy', 'appendectomy', 'appendix removal']),
  g('gs-abd-002', 'Laparoscopic appendicectomy', 'abdominal', 'majorLow', 'Keyhole appendicectomy (WSES 2020 preferred approach where available).', ['laparoscopic appendicectomy', 'lap appendix', 'keyhole appendix']),
  g('gs-abd-003', 'Exploratory laparotomy (diagnostic ± washout)', 'abdominal', 'majorLow', 'Midline laparotomy to find and treat the cause of peritonitis or an acute abdomen, with peritoneal lavage.', ['laparotomy', 'exploratory laparotomy', 'explorative laparotomy', 'ex lap']),
  g('gs-abd-004', 'Laparotomy for typhoid ileal perforation (repair / segmental resection, lavage)', 'abdominal', 'major', 'Debridement and two-layer closure of the perforation(s), or segmental ileal resection / ileostomy, with copious lavage and delayed skin closure.', ['typhoid perforation', 'enteric perforation repair', 'ileal perforation']),
  g('gs-abd-005', 'Laparotomy for perforated peptic ulcer (omental patch and washout)', 'abdominal', 'major', 'Graham omental patch repair with peritoneal lavage; biopsy of a gastric ulcer.', ['perforated ulcer', 'Graham patch', 'omental patch', 'perforated duodenal ulcer']),
  g('gs-abd-006', 'Small bowel resection and anastomosis', 'abdominal', 'major', 'Resection of non-viable or diseased small bowel with hand-sewn or stapled anastomosis.', ['small bowel resection', 'enterectomy', 'bowel resection', 'anastomosis']),
  g('gs-abd-007', 'Right hemicolectomy', 'abdominal', 'majorHigh', 'Resection of the right colon with lymphadenectomy and ileocolic anastomosis (cancer, obstruction, TB, perforation).', ['right hemicolectomy', 'ileocaecal resection', 'colectomy']),
  g('gs-abd-008', 'Left / sigmoid colectomy (± primary anastomosis)', 'abdominal', 'majorHigh', 'Left or sigmoid colectomy for cancer, volvulus or diverticular disease, with anastomosis ± defunctioning stoma.', ['sigmoid colectomy', 'left hemicolectomy', 'sigmoidectomy', 'volvulus resection']),
  g('gs-abd-009', "Hartmann's procedure (sigmoid resection with end colostomy)", 'abdominal', 'majorHigh', 'Emergency resection of the sigmoid / rectosigmoid with end colostomy and closure of the rectal stump.', ['Hartmann procedure', "Hartmann's", 'end colostomy', 'gangrenous volvulus']),
  g('gs-abd-010', 'Sigmoid volvulus — endoscopic / rigid sigmoidoscopic decompression and flatus tube', 'abdominal', 'minorPlus', 'Decompression of a sigmoid volvulus with a flatus tube left in place, before elective resection.', ['volvulus decompression', 'flatus tube', 'sigmoidoscopic decompression']),
  g('gs-abd-011', 'Adhesiolysis for adhesive small-bowel obstruction', 'abdominal', 'major', 'Laparotomy or laparoscopy to divide adhesions and relieve obstruction, with resection if needed.', ['adhesiolysis', 'adhesions surgery', 'band obstruction']),
  g('gs-abd-012', 'Stoma formation (loop / end colostomy or ileostomy)', 'abdominal', 'majorLow', 'Formation of a defunctioning or end stoma, open or laparoscopic.', ['colostomy', 'ileostomy', 'stoma formation', 'defunctioning stoma']),
  g('gs-abd-013', 'Stoma closure / reversal (loop stoma)', 'abdominal', 'majorLow', 'Closure of a loop colostomy or ileostomy after distal contrast study / endoscopy.', ['stoma reversal', 'colostomy closure', 'ileostomy closure']),
  g('gs-abd-014', "Reversal of Hartmann's procedure", 'abdominal', 'majorHigh', 'Laparotomy to restore bowel continuity after a Hartmann procedure.', ["Hartmann's reversal", 'colostomy reversal']),
  g('gs-abd-015', 'Intussusception — operative reduction ± resection (child)', 'abdominal', 'major', 'Laparotomy for failed enema reduction or peritonitis: manual reduction or resection with anastomosis.', ['intussusception surgery', 'operative reduction']),
  g('gs-abd-016', 'Intussusception — image-guided air / hydrostatic enema reduction', 'abdominal', 'minorPlus', 'Ultrasound- or fluoroscopy-guided pneumatic or saline enema reduction with a surgeon present.', ['enema reduction', 'hydrostatic reduction', 'pneumatic reduction']),
  g('gs-abd-017', 'Relaparotomy (anastomotic leak, abscess, bleeding)', 'abdominal', 'major', 'Return to theatre for a postoperative leak, collection or bleeding: washout, exteriorisation / stoma, drainage.', ['relaparotomy', 're-look laparotomy', 'second look', 'anastomotic leak surgery']),
  g('gs-abd-018', 'Closure of a burst abdomen / fascial dehiscence (± temporary abdominal closure)', 'abdominal', 'majorLow', 'Mass closure of a fascial dehiscence, or a temporary abdominal closure / NPWT when the abdomen is contaminated or under tension.', ['burst abdomen', 'fascial dehiscence', 'abdominal wound dehiscence', 'laparostomy']),
  g('gs-abd-019', 'Laparotomy for abdominal trauma (splenectomy / liver packing / bowel repair)', 'abdominal', 'majorHigh', 'Trauma laparotomy, including damage-control surgery with packing and temporary closure.', ['trauma laparotomy', 'damage control laparotomy', 'liver packing', 'ruptured spleen']),
  g('gs-abd-020', 'Splenectomy (elective or trauma)', 'abdominal', 'major', 'Open or laparoscopic splenectomy, with post-splenectomy vaccines.', ['splenectomy', 'spleen removal']),
  g('gs-abd-021', 'Feeding gastrostomy / jejunostomy or gastrojejunostomy', 'abdominal', 'majorLow', 'Surgical feeding access, or bypass for gastric outlet obstruction.', ['gastrostomy', 'feeding jejunostomy', 'gastrojejunostomy', 'GJ bypass']),
  g('gs-abd-022', 'Drainage of an intra-abdominal / appendiceal abscess (percutaneous or open)', 'abdominal', 'intermediate', 'Image-guided or open drainage of an intra-abdominal, pelvic or appendiceal abscess.', ['abscess drainage', 'appendix abscess', 'pelvic abscess drainage']),
  g('gs-abd-023', 'Diagnostic laparoscopy', 'abdominal', 'intermediateHigh', 'Laparoscopy to establish the diagnosis (and biopsy, e.g. abdominal TB).', ['diagnostic laparoscopy', 'laparoscopy']),
  g('gs-abd-024', 'Upper GI endoscopy (OGD) ± biopsy / haemostasis', 'abdominal', 'minorPlus', 'Oesophagogastroduodenoscopy with biopsy, H. pylori test or endoscopic haemostasis (adrenaline, clips, thermal, band ligation).', ['OGD', 'endoscopy', 'gastroscopy', 'upper endoscopy']),
  g('gs-abd-025', 'Colonoscopy / flexible sigmoidoscopy ± biopsy', 'abdominal', 'minorPlus', 'Lower GI endoscopy with biopsy or polypectomy.', ['colonoscopy', 'flexible sigmoidoscopy', 'lower endoscopy']),
  g('gs-abd-026', 'Oesophageal dilatation (caustic / peptic stricture)', 'abdominal', 'minorPlus', 'Endoscopic balloon or bougie dilatation of an oesophageal stricture (per session).', ['oesophageal dilatation', 'stricture dilatation', 'caustic stricture']),
  g('gs-abd-027', 'Enterocutaneous fistula repair (resection and anastomosis)', 'abdominal', 'majorHigh', 'Definitive resection of a persistent enterocutaneous fistula after sepsis control and nutrition (usually 3–6 months).', ['fistula repair', 'enterocutaneous fistula', 'faecal fistula repair']),
  g('gs-abd-028', 'Anterior resection / abdominoperineal resection of the rectum', 'abdominal', 'complex', 'Total mesorectal excision for rectal cancer, with anastomosis (± defunctioning stoma) or permanent colostomy.', ['anterior resection', 'APR', 'abdominoperineal resection', 'rectal cancer surgery', 'TME']),
  g('gs-abd-029', 'Gastrectomy (partial / total)', 'abdominal', 'complex', 'Gastrectomy with lymphadenectomy for gastric cancer or complicated ulcer disease.', ['gastrectomy', 'partial gastrectomy', 'total gastrectomy']),

  // ── Hepatobiliary ────────────────────────────────────────────────────────
  g('gs-hpb-001', 'Open cholecystectomy', 'hepatobiliary', 'majorLow', 'Open removal of the gallbladder for symptomatic gallstones or cholecystitis.', ['cholecystectomy', 'gallbladder removal', 'open cholecystectomy']),
  g('gs-hpb-002', 'Laparoscopic cholecystectomy', 'hepatobiliary', 'major', 'Keyhole cholecystectomy (early for acute cholecystitis, TG18).', ['lap chole', 'laparoscopic cholecystectomy', 'keyhole gallbladder']),
  g('gs-hpb-003', 'Common bile duct exploration', 'hepatobiliary', 'majorHigh', 'Open or laparoscopic exploration and clearance of bile-duct stones (± T-tube) where ERCP is unavailable or failed.', ['CBD exploration', 'bile duct exploration', 'choledochotomy']),
  g('gs-hpb-004', 'Drainage of a liver abscess (aspiration, percutaneous catheter or open)', 'hepatobiliary', 'intermediate', 'Ultrasound-guided aspiration / drain, or open drainage for rupture.', ['liver abscess drainage', 'amoebic liver abscess aspiration']),
  g('gs-hpb-005', 'Biliary / gastric bypass for malignant obstruction', 'hepatobiliary', 'majorHigh', 'Choledochojejunostomy ± gastrojejunostomy (double / triple bypass) for unresectable periampullary cancer.', ['biliary bypass', 'triple bypass', 'choledochojejunostomy', 'hepaticojejunostomy']),
  g('gs-hpb-006', 'Liver biopsy (percutaneous)', 'hepatobiliary', 'minor', 'Image-guided core biopsy of a liver lesion (after clotting check).', ['liver biopsy']),

  // ── Anorectal (ASCRS 2017–2022) ──────────────────────────────────────────
  g('gs-ano-001', 'Examination under anaesthesia and drainage of a perianal / ischiorectal abscess', 'anorectal', 'minorPlus', 'EUA, incision and drainage of a perianal, ischiorectal or intersphincteric abscess (no primary fistulotomy unless superficial).', ['perianal abscess drainage', 'ischiorectal abscess', 'EUA anus']),
  g('gs-ano-002', 'Examination under anaesthesia of the anorectum (± biopsy, sigmoidoscopy)', 'anorectal', 'minorPlus', 'EUA with proctoscopy / rigid sigmoidoscopy and biopsy.', ['EUA', 'examination under anaesthesia', 'rigid sigmoidoscopy']),
  g('gs-ano-003', 'Haemorrhoid rubber-band ligation (per session)', 'anorectal', 'minor', 'Office banding of grade I–III internal haemorrhoids.', ['banding', 'rubber band ligation', 'RBL', 'piles banding']),
  g('gs-ano-004', 'Haemorrhoidectomy (Milligan–Morgan / Ferguson)', 'anorectal', 'intermediateHigh', 'Excisional haemorrhoidectomy for grade III–IV or mixed haemorrhoids.', ['haemorrhoidectomy', 'hemorrhoidectomy', 'Milligan-Morgan', 'piles operation']),
  g('gs-ano-005', 'Excision of a thrombosed external haemorrhoid', 'anorectal', 'minor', 'Excision under local anaesthetic within 72 h of onset.', ['thrombosed pile excision', 'perianal haematoma']),
  g('gs-ano-006', 'Lateral internal sphincterotomy', 'anorectal', 'intermediate', 'Partial division of the internal sphincter for a chronic anal fissure resistant to topical treatment.', ['LIS', 'sphincterotomy', 'fissure surgery']),
  g('gs-ano-007', 'Fistulotomy (low fistula-in-ano)', 'anorectal', 'intermediate', 'Laying open a simple low fistula-in-ano.', ['fistulotomy', 'fistula in ano', 'lay open fistula']),
  g('gs-ano-008', 'Seton insertion / complex fistula surgery (LIFT, advancement flap)', 'anorectal', 'intermediateHigh', 'Draining or cutting seton, ligation of the intersphincteric tract (LIFT) or advancement flap for a high / complex fistula.', ['seton', 'LIFT procedure', 'advancement flap', 'complex fistula']),
  g('gs-ano-009', 'Rectal prolapse repair (perineal or abdominal rectopexy)', 'anorectal', 'major', 'Delorme or Altemeier perineal repair, or abdominal (laparoscopic) rectopexy.', ['rectal prolapse surgery', 'Delorme', 'Altemeier', 'rectopexy']),
  g('gs-ano-010', 'Excision / fulguration of anal warts', 'anorectal', 'minor', 'Surgical excision or diathermy of perianal condylomata (histology if atypical).', ['anal warts', 'condylomata excision']),
  g('gs-ano-011', 'Botulinum toxin injection for anal fissure', 'anorectal', 'injection', 'Injection of botulinum toxin into the internal sphincter for a chronic fissure.', ['botox fissure', 'botulinum toxin anal']),

  // ── Breast (NICE NG12 / NG101; ABS) ─────────────────────────────────────
  g('gs-br-001', 'Breast lump excision (benign, e.g. fibroadenoma)', 'breast', 'minorPlus', 'Excision of a benign breast lump after triple assessment.', ['lumpectomy benign', 'fibroadenoma excision', 'breast lump excision']),
  g('gs-br-002', 'Ultrasound-guided core needle biopsy (breast / axillary node)', 'breast', 'minor', 'Core biopsy under local anaesthetic for triple assessment, with marker clip if neoadjuvant treatment is likely.', ['core biopsy', 'trucut biopsy', 'breast biopsy', 'Tru-Cut']),
  g('gs-br-003', 'Drainage of a breast abscess (aspiration or incision)', 'breast', 'minor', 'Ultrasound-guided aspiration (repeated) or incision and drainage of a breast abscess.', ['breast abscess drainage', 'mastitis drainage']),
  g('gs-br-004', 'Wide local excision (breast-conserving surgery) for breast cancer', 'breast', 'majorLow', 'Breast-conserving excision with clear margins (± wire localisation, oncoplastic closure).', ['WLE breast', 'wide local excision', 'breast conserving surgery', 'lumpectomy']),
  g('gs-br-005', 'Simple (total) mastectomy', 'breast', 'majorLow', 'Removal of the breast without axillary clearance (± sentinel node biopsy).', ['simple mastectomy', 'total mastectomy']),
  g('gs-br-006', 'Modified radical mastectomy (mastectomy with axillary clearance)', 'breast', 'major', 'Mastectomy with level I–II (± III) axillary lymph node clearance.', ['MRM', 'modified radical mastectomy', 'Patey']),
  g('gs-br-007', 'Sentinel lymph node biopsy / axillary sampling (breast cancer)', 'breast', 'intermediateHigh', 'Sentinel node biopsy with dye ± isotope, or four-node sampling where SLNB is unavailable, for clinically node-negative breast cancer.', ['SLNB breast', 'axillary sampling', 'sentinel node breast']),
  g('gs-br-008', 'Axillary lymph node clearance for breast cancer', 'breast', 'majorLow', 'Level I–II (± III) axillary clearance for node-positive breast cancer.', ['ALND', 'axillary clearance', 'axillary dissection']),
  g('gs-br-009', 'Microdochectomy / total duct excision', 'breast', 'intermediate', 'Excision of a single discharging duct, or of all major ducts (Hadfield) for periductal disease.', ['microdochectomy', 'total duct excision', 'Hadfield procedure']),
  g('gs-br-010', 'Toilet mastectomy for fungating breast cancer', 'breast', 'majorLow', 'Palliative mastectomy for a bleeding / fungating tumour, with graft or flap closure if needed.', ['toilet mastectomy', 'palliative mastectomy', 'fungating breast']),

  // ── Thyroid and neck (BTA 2014; ATA 2015) ───────────────────────────────
  g('gs-end-001', 'Thyroid lobectomy / hemithyroidectomy', 'endocrine', 'major', 'Removal of one thyroid lobe and the isthmus (diagnostic or therapeutic), with nerve preservation.', ['hemithyroidectomy', 'thyroid lobectomy', 'thyroidectomy']),
  g('gs-end-002', 'Total thyroidectomy', 'endocrine', 'majorHigh', 'Total thyroidectomy for multinodular / retrosternal goitre, Graves disease or cancer, with parathyroid preservation.', ['total thyroidectomy', 'goitre surgery', 'thyroidectomy']),
  g('gs-end-003', 'Total thyroidectomy with central / lateral neck dissection', 'endocrine', 'complex', 'Thyroidectomy with level VI (± II–V) neck dissection for nodal thyroid cancer.', ['thyroidectomy neck dissection', 'central neck dissection']),
  g('gs-end-004', 'Sistrunk operation (thyroglossal duct cyst)', 'endocrine', 'majorLow', 'Excision of the cyst and tract with the central hyoid bone.', ['Sistrunk', 'thyroglossal cyst excision']),
  g('gs-end-005', 'Ultrasound-guided fine-needle aspiration (thyroid / neck lump)', 'endocrine', 'injection', 'FNA cytology of a thyroid nodule (U3–U5) or a neck lump.', ['FNA', 'FNAC', 'thyroid FNA', 'fine needle aspiration']),
  g('gs-end-006', 'Excision of a branchial cyst', 'endocrine', 'majorLow', 'Excision of a branchial cyst / sinus after cytology excludes a cystic nodal metastasis.', ['branchial cyst excision', 'branchial sinus']),
  g('gs-end-007', 'Retrosternal goitre excision (cervical ± sternotomy)', 'endocrine', 'complex', 'Thyroidectomy for a retrosternal goitre, usually through the neck, sternotomy rarely.', ['retrosternal goitre', 'substernal goitre', 'mediastinal goitre']),

  // ── Lumps, nodes and deep infection ─────────────────────────────────────
  g('gs-lump-001', 'Excision biopsy of a lymph node (cervical / axillary / inguinal)', 'lumps', 'intermediate', 'Excision of a whole lymph node for histology (lymphoma, TB) — after ENT assessment for a suspected head and neck metastasis.', ['lymph node biopsy', 'node excision', 'excision biopsy lymph node']),
  g('gs-lump-002', 'Core biopsy of a deep soft-tissue mass (planned along the excision line)', 'lumps', 'minor', 'Image-guided core biopsy of a suspected sarcoma, planned with the sarcoma team.', ['core biopsy sarcoma', 'soft tissue biopsy']),
  g('gs-lump-003', 'Drainage of a deep abscess / pyomyositis under anaesthesia', 'lumps', 'intermediate', 'Open or guided drainage of a deep-seated abscess or tropical pyomyositis.', ['pyomyositis drainage', 'deep abscess drainage', 'psoas abscess']),

  // ── Wounds, NPWT and diabetic foot (IWII 2022; IWGDF 2023) ──────────────
  g('gs-wd-001', 'Sharp excisional debridement at the bedside / clinic (skin and subcutaneous tissue)', 'wound', 'minorPlus', 'Sharp debridement of slough, necrosis or callus to bleeding tissue under local anaesthetic.', ['sharp debridement', 'bedside debridement', 'clinic debridement']),
  g('gs-wd-002', 'Debridement to bone with bone biopsy / partial ostectomy', 'wound', 'intermediateHigh', 'Theatre debridement down to infected bone with bone specimen for culture and histology (osteomyelitis).', ['bone debridement', 'ostectomy', 'bone biopsy debridement']),
  g('gs-wd-003', "Radical debridement of necrotising soft-tissue infection (including Fournier's) — emergency", 'wound', 'major', 'Emergency radical excision of necrotic fascia and skin to bleeding tissue, with tissue for culture; planned re-look.', ['necrotising fasciitis debridement', "Fournier's debridement", 'NSTI surgery']),
  g('gs-wd-004', 'Re-look / second-look debridement (24–48 h)', 'wound', 'intermediate', 'Planned return to theatre after debridement of necrotising infection or contaminated trauma.', ['second look', 're-look debridement']),
  g('gs-wd-005', 'NPWT application or change at the bedside (per change)', 'wound', 'minor', 'Application or change of a negative-pressure dressing without anaesthesia.', ['NPWT', 'VAC dressing', 'vacuum dressing', 'negative pressure dressing']),
  g('gs-wd-006', 'NPWT application or change under anaesthesia', 'wound', 'intermediate', 'Application or change of a negative-pressure dressing in theatre (large, painful or complex wounds).', ['NPWT under anaesthesia', 'VAC in theatre']),
  g('gs-wd-007', 'Dressing change under anaesthesia (large wound)', 'wound', 'minorPlus', 'Wound inspection, washout and dressing under anaesthesia or sedation.', ['DUGA', 'dressing under anaesthesia', 'EUA wound']),
  g('gs-wd-008', 'Secondary suture / delayed closure of a surgical wound', 'wound', 'minorPlus', 'Closure of an opened surgical wound once clean (after SSI or delayed primary closure).', ['secondary suture', 'delayed primary closure surgical wound', 'resuture wound']),
  g('gs-wd-009', 'Toe amputation (digital, diabetic foot)', 'wound', 'minorPlus', 'Amputation of a toe at the MTP or IP level with a bone-margin specimen.', ['toe amputation', 'digital amputation']),
  g('gs-wd-010', 'Excision of a chronic leg ulcer with split-skin grafting', 'wound', 'graft', 'Excision / shave of the ulcer bed and split-skin grafting once infection is controlled (± NPWT bolster).', ['ulcer excision graft', 'leg ulcer grafting', 'venous ulcer graft']),

  // ── Burns (ISBI 2016 / 2018) ─────────────────────────────────────────────
  g('gs-bn-001', 'Burn excision (tangential / fascial) and split-skin grafting — up to 10% TBSA', 'burns', 'majorLow', 'Early excision of deep dermal / full-thickness burn with autografting, per stage.', ['tangential excision', 'early excision and grafting', 'burn grafting small']),
  g('gs-bn-002', 'Burn excision and split-skin grafting — 10–20% TBSA', 'burns', 'burnExcision', 'Staged early excision and meshed autografting of a moderate burn.', ['burn excision 10-20%', 'burn grafting moderate']),
  g('gs-bn-003', 'Burn excision and split-skin grafting — over 20% TBSA (per stage)', 'burns', 'complex', 'Major burn excision with meshed / Meek autograft and temporary cover, per operative stage.', ['major burn excision', 'burn grafting large', 'Meek graft']),
  g('gs-bn-004', 'Burn dressing change under anaesthesia — up to 20% TBSA', 'burns', 'minorPlus', 'Burn wound cleansing, deroofing and dressing under ketamine / general anaesthesia.', ['burn dressing under anaesthesia', 'burn DUGA']),
  g('gs-bn-005', 'Burn dressing change under anaesthesia — over 20% TBSA', 'burns', 'intermediate', 'Dressing of a major burn in theatre with warming.', ['major burn dressing', 'burn bath']),
  g('gs-bn-006', 'Temporary burn cover (skin substitute, allograft or xenograft)', 'burns', 'intermediate', 'Application of a biological or synthetic skin substitute after excision when autograft is insufficient.', ['skin substitute', 'allograft', 'xenograft', 'biological dressing']),
  g('gs-bn-007', 'Excision and full-thickness grafting of a hand or face burn (special area)', 'burns', 'major', 'Precise excision and sheet / full-thickness grafting of a deep burn of the hand, face or eyelids.', ['hand burn grafting', 'face burn grafting', 'sheet graft']),
  g('gs-bn-008', 'High-voltage electrical burn — exploration, fasciotomy and debridement', 'burns', 'burnSession', 'Exploration of deep muscle damage under the electrical entry / exit wounds with compartment release and debridement (second look at 48 h).', ['electrical burn surgery', 'electrical injury debridement']),
];
