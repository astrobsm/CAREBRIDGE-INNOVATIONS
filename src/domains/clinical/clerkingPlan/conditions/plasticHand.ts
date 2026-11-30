/**
 * Plastic and hand surgery condition templates added in the specialty audit
 * (batch 1, 30 Nov 2026): hand infection, closed tendon injuries, thumb /
 * radial wrist pain, cubital tunnel, brachial plexus, cleft lip and palate,
 * facial palsy and body contouring.
 *
 * Timings and thresholds follow the cited guidance; the owner should confirm
 * they match the practice's own protocols (listed in the audit report).
 */
import type { ConditionTemplate, TemplateLine } from './types';
import { comp, counselAll, CX, exMulti, exSel, followUp, FU, fuAsk, fuCheck, fuMeasure, inv, list, monitor, multi, numQ, P, problem, proc, refer, sel, YNU } from './kit';
import { repairLine } from './traumaRepair';

const DIGITS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
const FBC = (id: string, why: string): TemplateLine => inv(id, 'Full blood count and CRP', why, { testId: 'fbc', analytes: ['hb', 'wbc', 'plt'] });
const GLUCOSE = (id: string, why: string): TemplateLine => inv(id, 'Blood glucose / HbA1c', why, { testId: 'glucose_hba1c', analytes: ['glucose', 'hba1c'] });

// Same ids and names as the trigger finger template (shared ids must mean the same thing).
const STEROID_GLUCOSE = comp('steroid_hyperglycaemia', 'Raised glucose after steroid injection (diabetes)', 'urgent', 'days 1–5', ['Capillary glucose above the usual range', 'Thirst, polyuria'], 'Check glucose more often for 5 days; adjust diabetes treatment with the medical team');
const STEROID_SKIN = comp('steroid_skin_atrophy', 'Skin / fat atrophy or depigmentation after steroid', 'routine', 'weeks 2–12', ['Pale, thin skin or a dip at the injection site (more visible on dark skin)'], 'Counsel; usually improves over months; avoid repeated injections at the same site');

// ── Hand infection ──────────────────────────────────────────────────────────
export const HAND_INFECTION: ConditionTemplate = {
  id: 'hand_infection', label: 'Hand infection (paronychia, felon, flexor sheath, deep space, fight bite)', group: 'Hand', prefix: 'hi_',
  synonyms: ['hand infection', 'finger infection', 'whitlow', 'felon', 'paronychia', 'flexor sheath infection', 'pyogenic flexor tenosynovitis', 'collar stud abscess', 'web space abscess', 'septic finger', 'fight bite infection'],
  complaintIds: ['hand_infection', 'fight_bite'],
  history: {
    id: 'cond_hand_infection', title: 'Hand infection details',
    questions: [
      sel('hi_onset', 'Time since symptoms began', ['Under 24 hours', '1–3 days', '3–7 days', 'Over a week']),
      sel('hi_cause', 'How it started', ['Punch to the mouth (fight bite)', 'Human bite', 'Animal bite', 'Thorn / splinter / puncture', 'Manicure / nail biting', 'Cut', 'Injection into the hand', 'No injury recalled', 'Other'],
        { redFlags: ['Punch to the mouth (fight bite)'] }),
      sel('hi_fever', 'Fever or rigors', YNU, { redFlags: ['Yes'] }),
      multi('hi_risk', 'Risk factors', ['Diabetes', 'HIV', 'Steroids / immunosuppression', 'Sickle cell disease', 'Injecting drug use', 'None known']),
      sel('hi_treatment', 'Treatment so far', ['None', 'Oral antibiotics', 'Injection antibiotics', 'Incised elsewhere', 'Herbal / native application', 'Unknown']),
    ],
  },
  exam: {
    id: 'cond_hand_infection_exam', title: 'Hand infection examination',
    questions: [
      exSel('hi_ex_type', 'Working diagnosis', ['Paronychia (acute)', 'Chronic paronychia', 'Felon (pulp abscess)', 'Herpetic whitlow (vesicles)', 'Flexor sheath infection', 'Web-space (collar-stud) abscess', 'Thenar / midpalmar space infection', 'Septic joint / fight bite', 'Dorsal subcutaneous abscess', 'Cellulitis only', 'Necrotising infection suspected'],
        { redFlags: ['Flexor sheath infection', 'Septic joint / fight bite', 'Thenar / midpalmar space infection', 'Necrotising infection suspected'] }),
      exMulti('hi_ex_kanavel', 'Kanavel signs', ['Fusiform swelling', 'Flexed posture', 'Pain on passive extension', 'Tenderness along the sheath', 'None']),
      exSel('hi_ex_pus', 'Pus / fluctuance', ['None', 'Pointing collection', 'Deep, not pointing']),
      exSel('hi_ex_lymphangitis', 'Lymphangitis / tender axillary nodes', ['None', 'Present']),
      exSel('hi_ex_systemic', 'Systemic features', ['None', 'Fever / tachycardia', 'Sepsis (hypotension, confusion)'], { redFlags: ['Sepsis (hypotension, confusion)'] }),
    ],
  },
  classification: { name: 'Kanavel signs of flexor sheath infection; anatomical space of infection', source: 'Kanavel AB. Infections of the Hand. 1912. Koshy JC, Bell B. Hand infections. J Hand Surg Am. 2019;44(1):46-54.' },
  sources: ['Koshy JC, Bell B. Hand infections. J Hand Surg Am. 2019;44(1):46-54.', 'British Society for Surgery of the Hand (BSSH). Hand infections: guidance.', 'Kennedy SA, Stoll LE, Lauder AS. Human and other mammalian bite injuries of the hand. J Am Acad Orthop Surg. 2015;23(1):47-57.'],
  anticipatedComplications: [
    CX.sepsis,
    comp('hi_recollection', 'Persistent or recurrent hand infection', 'urgent', 'days 1–5', ['Pain and swelling not settling within 24–48 h', 'Pus re-accumulating', 'Spreading redness'], 'Re-explore and wash out; review the culture and antibiotic'),
    CX.osteomyelitis,
    comp('hi_tendon_necrosis', 'Tendon necrosis / adhesions after sheath infection', 'routine', 'weeks 2–12', ['Loss of active flexion', 'Stiff finger'], 'Hand therapy; tenolysis or reconstruction later; amputation for a useless painful digit'),
    CX.stiffness,
  ],
  followUp: {
    items: [FU.temperature, FU.penMargin, fuCheck('hi_wound', 'Drainage wound', ['Clean, closing', 'Discharging', 'Re-collection']), FU.rom, FU.pain, FU.glucose],
    reviewIntervalDays: 2,
    dischargeCriteria: ['Infection resolved, wound healed and full (or plateaued) range of motion'],
  },
  plan: c => {
    const L = P.conditions.hand_infection;
    const type = String(c.a('hi_ex_type') ?? '');
    const kanavel = list(c.a('hi_ex_kanavel')).filter(x => x !== 'None' && x !== 'Not examined').length + list(c.a('hand_kanavel_signs')).filter(x => x !== 'None' && x !== 'Not examined').length;
    const sheath = type === 'Flexor sheath infection' || kanavel > 0 || c.is('hand_kanavel', 'Some present', 'All four present');
    const fight = type === 'Septic joint / fight bite' || c.is('hi_cause', 'Punch to the mouth (fight bite)') || c.is('injury_mechanism', 'Punch — tooth wound over a knuckle (fight bite)');
    const deep = type === 'Web-space (collar-stud) abscess' || type === 'Thenar / midpalmar space infection';
    const herpes = type === 'Herpetic whitlow (vesicles)';
    const nsti = type === 'Necrotising infection suspected';
    const superficial = ['Paronychia (acute)', 'Felon (pulp abscess)', 'Dorsal subcutaneous abscess'].includes(type);
    const bite = fight || c.is('hi_cause', 'Human bite', 'Animal bite');
    const out: TemplateLine[] = [
      problem('hi', `Hand infection: ${type || 'type not documented'}${sheath ? ' — flexor sheath involvement' : ''}`, { patient: L.name, urgency: sheath || fight || deep || nsti ? 'urgent' : 'soon' }),
      FBC('hi_fbc', 'Severity of infection'),
      GLUCOSE('hi_glucose', 'Undiagnosed or poorly controlled diabetes drives hand infection'),
      inv('hi_xray', 'X-ray of the hand / finger', 'Foreign body, tooth fragment, gas, osteomyelitis', { testId: 'xray', urgency: 'soon' }),
      monitor('hi_margin', 'Mark the edge of redness with a pen; elevate in a high sling; splint in the safe position'),
      followUp('hi_review', 'In 24–48 hours', 'Wound and infection review', 2, { patient: 'A check of the hand in 1 to 2 days' }),
      refer('hi_therapy', 'Hand therapy once the infection is controlled', 'Prevent stiffness'),
      ...counselAll('hi', L.counselling),
    ];
    if (!herpes) out.push(inv('hi_culture', 'Pus / tissue for culture and sensitivity at drainage', 'Direct the antibiotic', { testId: 'culture' }));
    if (nsti) out.push(proc('hi_nsti', 'Necrotising infection of the hand: emergency radical debridement (see the necrotising soft-tissue infection template)', 'Necrotising infection suspected', { urgency: 'urgent' }));
    if (sheath) out.push(proc('hi_sheath', 'Flexor sheath irrigation (proximal A1 and distal incisions, catheter irrigation) the same day; very early partial signs: IV antibiotics, splint and elevation with review at 12–24 h', 'Kanavel signs / flexor sheath infection', { urgency: 'urgent', patient: L.options.washout, procedureReviewModuleId: 'tendon_repair' }));
    if (fight) out.push(repairLine('hi_fight', 'trauma-any-005', 'Fight bite over the MCP joint: explore and wash out the joint, skin left open', { urgency: 'urgent' }));
    if (deep) out.push(proc('hi_deep', 'Drainage of the deep space (dorsal and volar incisions for a collar-stud abscess; never across the web)', 'Deep space infection', { urgency: 'urgent', patient: L.options.drainage }));
    if (superficial) out.push(proc('hi_drain', 'Incision and drainage under digital block (paronychia: lift the nail fold; felon: high lateral incision avoiding the pinch surface)', 'Localised collection', { urgency: 'soon', patient: L.options.drainage }));
    if (herpes) out.push(proc('hi_herpes', 'Herpetic whitlow: do NOT incise; antiviral if within 48 h, cover and analgesia; HIV test if recurrent', 'Vesicles on the finger'));
    if (bite || sheath || deep || c.is('hi_ex_lymphangitis', 'Present') || c.is('hi_ex_systemic', 'Fever / tachycardia', 'Sepsis (hypotension, confusion)')) {
      const w = c.facts.weightKg;
      const childDose = c.facts.isChild && w ? `per BNFc for ${w} kg` : null;
      out.push({
        id: 'med:hi_antibiotic', section: 'medications', text: 'Antibiotic for hand infection (co-amoxiclav; IV if admitted)', why: bite ? 'Bite: covers oral flora including Eikenella and Pasteurella' : 'Deep / spreading hand infection',
        medication: { drug: 'Co-amoxiclav (amoxicillin / clavulanic acid)', dose: childDose ?? '625 mg', route: 'oral (IV if admitted)', frequency: 'three times a day', duration: 'review at 48 h; usually 5–7 days, longer for joint / bone infection', weightBasis: childDose ?? undefined,
          cautions: c.facts.penicillinAllergy ? ['PENICILLIN ALLERGY recorded: do not give co-amoxiclav; use an alternative per local guideline / microbiology.'] : [] },
        withheld: c.facts.penicillinAllergy ? 'Penicillin allergy recorded: choose an alternative' : undefined,
        patient: P.medicines.coamoxiclav({ child: c.facts.isChild, duration: 'until we review you, usually for 5 to 7 days' }),
      });
    }
    if (c.is('hi_cause', 'Human bite') || fight) out.push(inv('hi_bbv', 'HIV, hepatitis B and C baseline after a human bite (with consent); post-exposure prophylaxis per guideline', 'Blood-borne virus exposure', { testId: 'hiv' }));
    if (c.is('injury_tetanus', 'No', 'Unknown') && (bite || c.is('hi_cause', 'Thorn / splinter / puncture', 'Cut'))) out.push({ id: 'med:hi_tetanus', section: 'medications', text: 'Tetanus toxoid booster (and tetanus immunoglobulin if tetanus-prone and not immunised)', why: 'Tetanus status not up to date / unknown',
      medication: { drug: 'Tetanus toxoid-containing vaccine', dose: '0.5 mL', route: 'IM', frequency: 'single dose', duration: '', cautions: [] }, patient: P.medicines.tetanus() });
    return out;
  },
};

// ── Closed tendon injuries ─────────────────────────────────────────────────
export const CLOSED_TENDON: ConditionTemplate = {
  id: 'closed_tendon_injury', label: 'Closed finger tendon injury (mallet, jersey, boutonnière)', group: 'Hand', prefix: 'ct_',
  synonyms: ['mallet finger', 'jersey finger', 'boutonniere', 'boutonnière', 'swan neck deformity', 'baseball finger', 'closed tendon injury', 'skier thumb'],
  complaintIds: ['closed_finger_injury'],
  history: {
    id: 'cond_closed_tendon', title: 'Closed tendon injury details',
    questions: [
      multi('ct_digits', 'Digit(s)', DIGITS),
      sel('ct_days', 'Time since injury', ['Under 1 week', '1–3 weeks', '3–8 weeks', 'Over 8 weeks']),
      sel('ct_mechanism', 'Mechanism', ['Fingertip struck end-on (ball, bed sheet)', 'Finger pulled while gripping (jersey)', 'Jammed over the middle joint', 'Thumb forced outwards', 'Other']),
      sel('ct_splinted', 'Splinted already', ['No', 'Yes — continuously', 'Yes — but removed often', 'Unknown']),
    ],
  },
  exam: {
    id: 'cond_closed_tendon_exam', title: 'Closed tendon injury examination',
    questions: [
      exSel('ct_ex_pattern', 'Pattern', ['Mallet — DIP droops, cannot actively straighten', 'Jersey — cannot actively bend the DIP', 'Boutonnière — PIP flexed, DIP hyperextended', 'Swan-neck', 'Thumb UCL laxity (skier thumb)']),
      numQ('ct_ex_lag', 'DIP or PIP extension lag', '°'),
      exSel('ct_ex_passive', 'Passively correctable', ['Yes', 'No (fixed)']),
      exSel('ct_ex_elson', 'Elson test', ['Negative', 'Positive (central slip)']),
      exSel('ct_ex_xray', 'X-ray', ['Not yet done', 'No fracture', 'Small bony fragment (under a third of the joint)', 'Large fragment or joint subluxation'], { redFlags: ['Large fragment or joint subluxation'] }),
    ],
  },
  classification: { name: 'Doyle classification (mallet); Leddy–Packer (jersey finger)', source: "Doyle JR. Extensor tendons — acute injuries. In: Green's Operative Hand Surgery. Leddy JP, Packer JW. Avulsion of the profundus tendon insertion in athletes. J Hand Surg Am. 1977;2(1):66-69." },
  sources: ['Handoll HH, Vaghela MV. Interventions for treating mallet finger injuries. Cochrane Database Syst Rev. 2004;(3):CD004574.', 'Leddy JP, Packer JW. J Hand Surg Am. 1977;2(1):66-69.', 'BSSH. Standards of care in hand trauma.'],
  anticipatedComplications: [
    comp('ct_splint_skin', 'Skin breakdown under the splint', 'routine', 'weeks 1–6', ['White, sore or broken skin over the DIP joint'], 'Pad or change the splint; keep the joint extended during skin care'),
    comp('ct_persistent_lag', 'Persistent extensor lag / secondary swan-neck', 'routine', 'after 8 weeks', ['Lag over 10–15°', 'PIP hyperextension'], 'Further night splinting; reconstruction only if it limits function'),
    comp('ct_jersey_retraction', 'Jersey finger: tendon retraction making primary repair impossible', 'urgent', 'first 7–10 days', ['Tender lump in the palm', 'Presentation after 10 days'], 'Repair within days; late: tenodesis, DIP fusion or two-stage reconstruction'),
    CX.stiffness,
  ],
  followUp: {
    items: [fuMeasure('ct_lag', 'Extension lag of the injured joint', '°'), FU.splint, FU.rom, FU.returnToFunction],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Lag under 10° with good flexion after the splint period', 'Back to work'],
  },
  plan: c => {
    const L = P.conditions.closed_tendon_injury;
    const pat = String(c.a('ct_ex_pattern') ?? '');
    const bigFragment = c.is('ct_ex_xray', 'Large fragment or joint subluxation');
    const out: TemplateLine[] = [
      problem('ct', `Closed tendon injury: ${pat.split(' —')[0] || 'pattern not documented'}${list(c.a('ct_digits')).length ? ` · ${list(c.a('ct_digits')).join(', ')}` : ''}`, { patient: L.name }),
      inv('ct_xray', 'X-ray of the digit (true lateral)', 'Bony fragment size and joint subluxation decide splint versus fixation', { testId: 'xray', urgency: 'soon' }),
      ...counselAll('ct', L.counselling),
    ];
    if (pat.startsWith('Mallet')) {
      out.push(bigFragment
        ? proc('ct_mallet_fix', 'Bony mallet with joint subluxation / large fragment: extension-block K-wire fixation', 'Volar subluxation or a fragment over a third of the joint', { urgency: 'soon', patient: L.options.repair })
        : proc('ct_mallet_splint', 'Mallet splint holding the DIP in neutral / slight extension continuously for 6–8 weeks (then 2–4 weeks at night); start even if presenting late (up to about 3 months)', 'Closed mallet finger', { patient: L.options.splint }));
    }
    if (pat.startsWith('Jersey')) out.push(repairLine('ct_jersey', 'trauma-tendon-001', 'Closed FDP avulsion (jersey finger): reinsertion within 7–10 days', { urgency: 'soon' }));
    if (pat.startsWith('Boutonnière')) out.push(proc('ct_bout', c.is('ct_ex_passive', 'No (fixed)') ? 'Fixed boutonnière: serial casting / dynamic splinting first; reconstruction only once passively correctable' : 'PIP extension splint for 6 weeks with active DIP flexion exercises', 'Central slip injury', { patient: L.options.splint }));
    if (pat.startsWith('Swan')) out.push(proc('ct_swan', 'Figure-of-eight (silver-ring) splint; treat the cause (old mallet, volar plate); reconstruction for persistent functional deficit', 'Swan-neck deformity'));
    if (pat.startsWith('Thumb UCL')) out.push(proc('ct_ucl', 'Thumb spica splint 4–6 weeks for a partial tear; complete rupture or Stener lesion: repair within 3 weeks', 'Thumb UCL laxity', { urgency: 'soon' }));
    out.push(refer('ct_therapy', 'Hand therapy: splint fitting, skin care teaching, and graded mobilisation', 'Outcome depends on correct splint use'));
    out.push(followUp('ct_review', 'In 2 weeks', 'Splint and skin check', 14, { patient: 'A check of the finger and the splint' }));
    return out;
  },
};

// ── Thumb-base and radial wrist pain ───────────────────────────────────────
export const THUMB_WRIST_PAIN: ConditionTemplate = {
  id: 'thumb_wrist_pain', label: "Thumb-base / radial wrist pain (de Quervain's, thumb CMC arthritis)", group: 'Hand', prefix: 'tw_',
  synonyms: ["de Quervain's tenosynovitis", 'de quervain', 'thumb base arthritis', 'CMC osteoarthritis', 'basal joint arthritis', "mother's thumb"],
  complaintIds: ['wrist_thumb_pain'],
  history: {
    id: 'cond_thumb_wrist', title: 'Thumb / wrist pain details',
    questions: [
      sel('tw_site', 'Where the pain is', ['Thumb side of the wrist (radial styloid)', 'Base of the thumb (CMC joint)', 'Snuffbox after a fall', 'Back of the wrist (with a lump)', 'Other']),
      multi('tw_trigger', 'Brought on by', ['Lifting a baby', 'Wringing clothes / pounding', 'Pinch / opening jars / turning keys', 'A fall on the hand', 'None identified']),
      sel('tw_postpartum', 'Pregnant, recently delivered or breastfeeding', ['Yes', 'No', 'Not applicable']),
      sel('tw_previous', 'Previous treatment', ['None', 'Splint', 'One steroid injection', 'Two or more steroid injections', 'Surgery']),
    ],
  },
  exam: {
    id: 'cond_thumb_wrist_exam', title: 'Thumb / wrist examination',
    questions: [
      exSel('tw_ex_finkelstein', 'Finkelstein / Eichhoff test', ['Positive', 'Negative']),
      exSel('tw_ex_grind', 'CMC grind test', ['Positive', 'Negative']),
      exSel('tw_ex_swelling', 'Swelling / crepitus over the first dorsal compartment', ['None', 'Present']),
      exSel('tw_ex_snuffbox', 'Snuffbox / scaphoid tubercle tenderness', ['Not tender', 'Tender'], { redFlags: ['Tender'] }),
      exSel('tw_ex_eaton', 'X-ray stage (Eaton–Littler), if CMC', ['Not done', 'I', 'II', 'III', 'IV']),
    ],
  },
  classification: { name: 'Eaton–Littler staging of thumb CMC osteoarthritis', source: 'Eaton RG, Littler JW. Ligament reconstruction for the painful thumb carpometacarpal joint. J Bone Joint Surg Am. 1973;55(8):1655-1666.' },
  sources: ['Ilyas AM, Ast M, Schaffer AA, Thoder J. De Quervain tenosynovitis of the wrist. J Am Acad Orthop Surg. 2007;15(12):757-764.', 'Eaton RG, Littler JW. J Bone Joint Surg Am. 1973;55(8):1655-1666.', 'NICE NG226. Osteoarthritis in over 16s: diagnosis and management (2022).', 'NICE NG38. Fractures (non-complex): assessment and management (2016).'],
  anticipatedComplications: [
    STEROID_GLUCOSE, STEROID_SKIN,
    comp('tw_srn', 'Superficial radial nerve neuroma / numbness after release', 'routine', 'weeks', ['Numb or tingling back of the thumb', 'Tender point at the scar'], 'Desensitisation; explore if a painful neuroma persists'),
    comp('tw_persistent', "Persistent de Quervain's pain (unreleased EPB sub-compartment)", 'routine', 'weeks 6–12', ['Positive Finkelstein after release'], 'Re-explore the first dorsal compartment for a separate EPB tunnel'),
    CX.crps,
  ],
  followUp: {
    items: [FU.pain, fuCheck('tw_finkelstein', 'Finkelstein test', ['Negative', 'Positive']), fuMeasure('pinch_strength', 'Key pinch strength', 'kg'), FU.glucose],
    reviewIntervalDays: 42,
    dischargeCriteria: ['Pain settled and function restored 6 weeks after injection or surgery'],
  },
  plan: c => {
    const L = P.conditions.thumb_wrist_pain;
    const dq = c.is('tw_ex_finkelstein', 'Positive') || c.is('tw_site', 'Thumb side of the wrist (radial styloid)');
    const cmc = c.is('tw_ex_grind', 'Positive') || c.is('tw_site', 'Base of the thumb (CMC joint)');
    const scaphoid = c.is('tw_ex_snuffbox', 'Tender') || c.is('tw_site', 'Snuffbox after a fall') || c.is('tw_trigger', 'A fall on the hand');
    const injections = c.is('tw_previous', 'Two or more steroid injections');
    const out: TemplateLine[] = [
      problem('tw', `${[dq && "De Quervain's tenosynovitis", cmc && 'thumb CMC osteoarthritis', scaphoid && 'possible scaphoid fracture'].filter(Boolean).join(' / ') || 'Radial wrist / thumb-base pain'}`, { patient: L.name, urgency: scaphoid ? 'soon' : 'routine' }),
      ...counselAll('tw', L.counselling),
    ];
    if (scaphoid) out.push(
      inv('tw_scaphoid', 'Scaphoid series X-rays (4 views); MRI if normal but clinically suspected', 'Snuffbox tenderness after a fall: a missed scaphoid fracture risks nonunion and avascular necrosis (NICE NG38)', { testId: 'xray', urgency: 'soon' }),
      proc('tw_immobilise', 'Below-elbow splint / cast until a scaphoid fracture is excluded', 'Suspected scaphoid fracture', { urgency: 'soon' }),
    );
    if (cmc) out.push(inv('tw_xray', 'X-ray of the thumb (Robert view): Eaton–Littler stage', 'Stage the CMC arthritis', { testId: 'xray' }));
    if (c.facts.diabetes) out.push(GLUCOSE('tw_glucose', 'Steroid injection raises glucose for several days'));
    if (dq) {
      out.push(proc('tw_dq_splint', 'Thumb spica splint and activity modification', "De Quervain's first-line", { patient: L.options.splint }));
      if (!injections) out.push(proc('tw_dq_inject', 'Corticosteroid injection into the first dorsal compartment (up to 2)', "De Quervain's", { patient: L.options.injection }));
      out.push(proc('tw_dq_release', 'Release of the first dorsal compartment (look for a separate EPB tunnel; protect the superficial radial nerve)', injections ? 'Failed 2 injections' : 'If splint and injection fail', { patient: L.options.surgery }));
    }
    if (cmc) {
      out.push(proc('tw_cmc_conservative', 'Hand-based thumb splint, analgesia (topical NSAID first per NICE NG226), joint-protection therapy; intra-articular steroid for flares', 'Thumb CMC osteoarthritis', { patient: L.options.splint }));
      if (c.is('tw_ex_eaton', 'III', 'IV') || injections) out.push(proc('tw_cmc_surgery', 'Trapeziectomy (± ligament reconstruction) when conservative care fails', 'Advanced / refractory CMC arthritis', { patient: L.options.surgery }));
    }
    out.push(followUp('tw_review', scaphoid ? 'In 10–14 days' : 'In 6 weeks', scaphoid ? 'Imaging review (scaphoid)' : 'Response to splint / injection', scaphoid ? 12 : 42, { patient: 'A check of your wrist' }));
    return out;
  },
};

// ── Cubital tunnel syndrome ────────────────────────────────────────────────
export const CUBITAL_TUNNEL: ConditionTemplate = {
  id: 'cubital_tunnel', label: 'Cubital tunnel syndrome (ulnar nerve at the elbow)', group: 'Hand', prefix: 'cub_',
  synonyms: ['cubital tunnel', 'ulnar neuropathy', 'ulnar nerve compression', 'tingling little finger', 'tardy ulnar palsy'],
  complaintIds: [], suggestFor: ['hand_numbness', 'weak_grip', 'forearm_elbow_pain'],
  history: {
    id: 'cond_cubital_tunnel', title: 'Cubital tunnel history',
    questions: [
      sel('cub_side', 'Side', ['Left', 'Right', 'Both']),
      multi('cub_symptoms', 'Symptoms', ['Numb little / ring finger', 'Worse with the elbow bent', 'Clumsy / weak hand', 'Wasting noticed', 'Elbow pain']),
      sel('cub_duration', 'Duration', ['Under 3 months', '3–12 months', 'Over 12 months']),
      multi('cub_history', 'Background', ['Previous elbow fracture / deformity', 'Leans on the elbows at work', 'Diabetes', 'None']),
      sel('cub_previous', 'Previous treatment', ['None', 'Splint', 'Surgery']),
    ],
  },
  exam: {
    id: 'cond_cubital_tunnel_exam', title: 'Ulnar nerve examination',
    questions: [
      exSel('cub_ex_mcgowan', 'McGowan grade', ['I — sensory symptoms only', 'II — weak intrinsics, no wasting', 'III — wasting / clawing'], { redFlags: ['III — wasting / clawing'] }),
      exSel('cub_ex_froment', 'Froment sign', ['Negative', 'Positive']),
      exSel('cub_ex_wartenberg', 'Wartenberg sign', ['Negative', 'Positive']),
      exSel('cub_ex_tinel', 'Tinel / elbow flexion test at the cubital tunnel', ['Negative', 'Positive']),
      exSel('cub_ex_subluxing', 'Nerve subluxes over the medial epicondyle on flexion', ['No', 'Yes']),
      exSel('cub_ex_dorsal', 'Sensation on the back of the ulnar hand', ['Reduced (lesion at the elbow)', 'Spared (consider Guyon canal at the wrist)']),
    ],
  },
  classification: { name: 'McGowan grading (I–III)', source: 'McGowan AJ. The results of transposition of the ulnar nerve for traumatic ulnar neuritis. J Bone Joint Surg Br. 1950;32-B(3):293-301.' },
  sources: ['Caliandro P, La Torre G, Padua R, et al. Treatment for ulnar neuropathy at the elbow. Cochrane Database Syst Rev. 2016;(11):CD006839.', 'McGowan AJ. J Bone Joint Surg Br. 1950;32-B:293-301.'],
  anticipatedComplications: [
    comp('cub_persistent', 'Persistent or progressive ulnar symptoms', 'routine', 'months', ['Night numbness continuing', 'Worsening weakness'], 'Repeat nerve studies; consider revision / transposition'),
    comp('cub_mabc', 'Medial antebrachial cutaneous nerve neuroma', 'routine', 'weeks', ['Numb patch or tender point near the scar'], 'Desensitisation; explore if persistent'),
    comp('cub_subluxation', 'Ulnar nerve subluxation after in situ release', 'routine', 'weeks', ['Painful snapping over the medial epicondyle'], 'Anterior transposition'),
    CX.woundInfection,
  ],
  followUp: {
    items: [fuCheck('cub_mcgowan', 'McGowan grade', ['I', 'II', 'III']), fuMeasure('grip_strength', 'Grip strength', 'kg'), fuMeasure('cub_2pd', 'Two-point discrimination (little finger)', 'mm'), FU.scarQuality],
    reviewIntervalDays: 90,
    dischargeCriteria: ['Symptoms resolved or stable after decompression', 'Mild symptoms settled with advice'],
  },
  plan: c => {
    const L = P.conditions.cubital_tunnel;
    const severe = c.is('cub_ex_mcgowan', 'II — weak intrinsics, no wasting', 'III — wasting / clawing') || c.is('cub_symptoms', 'Wasting noticed');
    const out: TemplateLine[] = [
      problem('cub', `Cubital tunnel syndrome ${c.a('cub_side') || ''}${c.a('cub_ex_mcgowan') && !c.is('cub_ex_mcgowan', 'Not examined') ? ` · McGowan ${String(c.a('cub_ex_mcgowan')).split(' —')[0]}` : ''}`.trim(), { patient: L.name }),
      inv('cub_ncs', 'Nerve conduction studies / EMG', severe ? 'Weakness: confirm the level and severity before surgery' : 'If the diagnosis or level (elbow vs wrist) is uncertain', { testId: 'nerve_test', urgency: severe ? 'soon' : 'routine' }),
      ...counselAll('cub', L.counselling),
    ];
    if (c.is('cub_history', 'Previous elbow fracture / deformity')) out.push(inv('cub_xray', 'Elbow X-ray', 'Valgus deformity / old fracture (tardy ulnar palsy)', { testId: 'xray' }));
    if (c.is('cub_history', 'Diabetes') || c.facts.diabetes) out.push(GLUCOSE('cub_glucose', 'Diabetes worsens nerve compression'));
    out.push(proc('cub_advice', 'Avoid prolonged elbow flexion and leaning; night elbow splint (about 45° flexion) for 3 months', 'First-line for sensory-only symptoms', { patient: L.options.advice }));
    if (severe) out.push(proc('cub_release', `In situ decompression of the ulnar nerve${c.is('cub_ex_subluxing', 'Yes') ? ' with anterior transposition (subluxing nerve)' : ''}`, 'Weakness or wasting (McGowan II–III)', { urgency: 'soon', patient: L.options.surgery }));
    out.push(followUp('cub_review', severe ? 'In 4 weeks' : 'In 3 months', severe ? 'Nerve study result and surgical planning' : 'Response to advice and splint', severe ? 28 : 90, { patient: 'A check of your hand and elbow' }));
    return out;
  },
};

// ── Brachial plexus injury ─────────────────────────────────────────────────
export const BRACHIAL_PLEXUS: ConditionTemplate = {
  id: 'brachial_plexus', label: 'Brachial plexus injury (adult traction / birth injury)', group: 'Limb', prefix: 'bp_',
  synonyms: ['brachial plexus injury', "Erb's palsy", 'obstetric brachial plexus palsy', 'birth brachial plexus injury', 'flail arm', 'root avulsion'],
  complaintIds: ['brachial_plexus'],
  history: {
    id: 'cond_brachial_plexus', title: 'Brachial plexus history',
    questions: [
      sel('bp_type', 'Type', ['Adult traction injury (motorcycle / fall)', 'Birth injury (obstetric)', 'Penetrating (stab / gunshot)', 'Other']),
      sel('bp_time', 'Time since injury', ['Under 4 weeks', '1–3 months', '3–6 months', '6–12 months', 'Over 12 months']),
      sel('bp_recovery', 'Any recovery so far', ['None', 'Some', 'Good']),
      sel('bp_pain', 'Pain', ['None', 'Burning / crushing pain in a numb hand (deafferentation)', 'Other pain'], { redFlags: ['Burning / crushing pain in a numb hand (deafferentation)'] }),
      multi('bp_birth', 'Birth details (if a baby)', ['Shoulder dystocia', 'Baby over 4 kg', 'Breech delivery', 'Instrumental delivery', 'Not applicable']),
      multi('bp_associated', 'Associated injuries', ['Fractured clavicle / humerus', 'Head injury', 'Vascular injury', 'Chest injury', 'None']),
    ],
  },
  exam: {
    id: 'cond_brachial_plexus_exam', title: 'Brachial plexus examination',
    questions: [
      exSel('bp_ex_pattern', 'Pattern', ['Upper (C5–6, Erb): shoulder and elbow flexion lost', 'Extended upper (C5–7): wrist extension also lost', 'Total (C5–T1): flail, numb arm', 'Lower (C8–T1, Klumpke): hand intrinsics lost']),
      exSel('bp_ex_horner', 'Horner syndrome', ['Absent', 'Present'], { redFlags: ['Present'] }),
      exSel('bp_ex_biceps', 'Elbow flexion power (MRC)', ['0', '1–2', '3', '4–5']),
      exSel('bp_ex_winging', 'Serratus / rhomboids (winging = proximal root injury)', ['Normal', 'Weak / winging']),
      exSel('bp_ex_tinel', 'Tinel sign in the supraclavicular fossa', ['Positive', 'Negative']),
      exSel('bp_ex_pulse', 'Radial pulse', ['Present', 'Absent'], { redFlags: ['Absent'] }),
    ],
  },
  classification: { name: 'Narakas classification (birth injury, I–IV); level (pre- / postganglionic) for adults', source: 'Narakas AO. Obstetrical brachial plexus injuries. In: Lamb DW, ed. The Paralysed Hand. Edinburgh: Churchill Livingstone; 1987:116-135.' },
  sources: ['Limthongthang R, Bachoura A, Songcharoen P, Osterman AL. Adult brachial plexus injury: evaluation and management. Orthop Clin North Am. 2013;44(4):591-603.', 'Pondaag W, Malessy MJA. Evidence that nerve surgery improves functional outcome for obstetric brachial plexus injury. J Hand Surg Eur. 2021;46(3):229-236.', 'Narakas AO. 1987.'],
  anticipatedComplications: [
    comp('bp_contracture', 'Joint contracture (shoulder internal rotation, elbow flexion)', 'routine', 'months', ['Loss of passive external rotation', 'Fixed elbow flexion'], 'Intensify passive exercises; splinting; release / tendon transfer'),
    comp('bp_shoulder', 'Posterior shoulder subluxation (birth injury)', 'urgent', 'months 3–12', ['Passive external rotation under 30°', 'Asymmetric skin folds, prominent posterior shoulder'], 'Shoulder ultrasound; botulinum / reduction and casting / release'),
    comp('bp_pain_neuropathic', 'Neuropathic (deafferentation) pain', 'urgent', 'any time', ['Burning or crushing pain, sleep disturbance'], 'Neuropathic analgesia, pain team; nerve reconstruction may help'),
    comp('bp_window', 'Missed window for nerve surgery', 'urgent', '3–6 months after injury', ['No recovery of biceps by 3 months (adult) or 3–6 months (infant)'], 'Refer to a brachial plexus surgeon before 6 months'),
  ],
  followUp: {
    items: [fuMeasure('bp_biceps_mrc', 'Elbow flexion power (MRC 0–5)'), fuCheck('bp_shoulder_er', 'Passive shoulder external rotation', ['Full', 'Reduced']), FU.pain, fuAsk('bp_function', 'Uses the arm for daily tasks', ['Yes', 'Partly', 'No'])],
    reviewIntervalDays: 30,
    dischargeCriteria: ['Full recovery, or reconstruction complete with function plateaued (often 2–3 years after nerve surgery)'],
  },
  plan: c => {
    const L = P.conditions.brachial_plexus;
    const infant = c.is('bp_type', 'Birth injury (obstetric)') || (c.facts.ageYears != null && c.facts.ageYears < 2);
    const open = c.is('bp_type', 'Penetrating (stab / gunshot)');
    const vascular = c.is('bp_ex_pulse', 'Absent') || c.is('bp_associated', 'Vascular injury');
    const noRecovery = c.is('bp_recovery', 'None') && c.is('bp_time', '3–6 months', '6–12 months', 'Over 12 months');
    const out: TemplateLine[] = [
      problem('bp', `Brachial plexus injury: ${[c.a('bp_type'), String(c.a('bp_ex_pattern') ?? '').split(':')[0], c.is('bp_ex_horner', 'Present') && 'Horner sign (root avulsion likely)'].filter(Boolean).join(' · ') || 'pattern not documented'}`, { patient: L.name, urgency: vascular || open ? 'urgent' : 'soon' }),
      inv('bp_xray', 'X-ray of the clavicle, shoulder and humerus (and cervical spine in adults)', 'Associated fractures', { testId: 'xray' }),
      inv('bp_ncs', 'Nerve conduction studies / EMG at 3–4 weeks and serially', 'Baseline and evidence of recovery', { testId: 'nerve_test' }),
      refer('bp_physio', infant ? 'Physiotherapy: teach parents daily passive range-of-motion exercises' : 'Physiotherapy: daily passive range of motion; sling for subluxation', 'Prevent contractures while nerves recover', { patient: L.options.therapy }),
      monitor('bp_mrc', 'Record the power of each muscle group (MRC; Active Movement Scale in infants) at every visit'),
      followUp('bp_review', 'Monthly', 'Measure recovery and decide on surgery by 3 months', 30, { patient: 'Regular checks of the arm' }),
      ...counselAll('bp', L.counselling),
    ];
    if (!infant) out.push(inv('bp_mri', 'MRI (or CT myelogram) of the cervical spine and plexus at 3–4 weeks', 'Root avulsion (pseudomeningocele) changes the surgical plan', { testId: 'mri' }));
    if (vascular) out.push(refer('bp_vascular', 'URGENT vascular surgery: subclavian / axillary artery injury', 'Absent radial pulse / vascular injury', { urgency: 'urgent' }));
    if (open) out.push(proc('bp_explore_open', 'Early exploration and repair of a penetrating plexus injury', 'Sharp / penetrating injury', { urgency: 'urgent' }));
    out.push(proc('bp_surgery', infant ? 'Refer for nerve reconstruction if no biceps recovery by about 3 months (total palsy / Horner sign: earlier)' : 'Refer for exploration, nerve grafting or nerve transfers (e.g. Oberlin, spinal accessory to suprascapular) if no recovery by about 3 months — ideally before 6 months', noRecovery ? 'No recovery: the window for nerve surgery is closing' : 'Timing matters for nerve surgery', { urgency: noRecovery ? 'soon' : 'routine', patient: L.options.surgery }));
    if (c.is('bp_time', 'Over 12 months')) out.push(proc('bp_late', 'Late presentation: tendon transfers, free functional muscle transfer or arthrodesis for function', 'Over 12 months since injury'));
    return out;
  },
};

// ── Cleft lip and palate ───────────────────────────────────────────────────
export const CLEFT_LIP_PALATE: ConditionTemplate = {
  id: 'cleft_lip_palate', label: 'Cleft lip and / or palate', group: 'Face', prefix: 'cleft_',
  synonyms: ['cleft lip', 'cleft palate', 'harelip', 'hare lip', 'orofacial cleft', 'submucous cleft', 'velopharyngeal insufficiency', 'palatal fistula'],
  complaintIds: ['cleft_lip_palate'],
  history: {
    id: 'cond_cleft', title: 'Cleft history',
    questions: [
      sel('cleft_type', 'Type of cleft', ['Cleft lip only — unilateral', 'Cleft lip only — bilateral', 'Cleft lip and palate — unilateral', 'Cleft lip and palate — bilateral', 'Cleft palate only', 'Submucous cleft palate', 'Repaired — secondary problem']),
      sel('cleft_feeding', 'Feeding and growth', ['Feeding well, gaining weight', 'Slow feeding / milk through the nose', 'Poor weight gain', 'Breathing difficulty when feeding or lying on the back'],
        { redFlags: ['Poor weight gain', 'Breathing difficulty when feeding or lying on the back'] }),
      sel('cleft_speech', 'Speech', ['Not yet talking', 'Normal speech', 'Nasal-sounding speech', 'Air escapes through the nose / nasal regurgitation', 'Not assessed']),
      sel('cleft_ears', 'Ear infections / hearing concern', YNU),
      sel('cleft_previous', 'Previous cleft surgery', ['None', 'Lip repaired', 'Lip and palate repaired', 'Repaired with complications']),
      sel('cleft_family', 'Family history of cleft', YNU),
      multi('cleft_assoc', 'Associated features', ['None known', 'Small jaw / breathing difficulty (Pierre Robin)', 'Lip pits (Van der Woude)', 'Heart problem', 'Developmental delay', 'Other'],
        { redFlags: ['Small jaw / breathing difficulty (Pierre Robin)'] }),
    ],
  },
  exam: {
    id: 'cond_cleft_exam', title: 'Cleft examination',
    questions: [
      exSel('cleft_ex_extent', 'Extent', ['Lip — incomplete', 'Lip — complete', 'Lip and alveolus', 'Lip, alveolus and palate', 'Soft palate only', 'Hard and soft palate', 'Submucous (bifid uvula, notched hard palate, translucent midline)']),
      exSel('cleft_ex_nose', 'Nose', ['Symmetrical', 'Cleft nasal deformity']),
      exSel('cleft_ex_fistula', 'Palatal fistula (after repair)', ['None', 'Present', 'Not applicable']),
      exSel('cleft_ex_growth', 'Growth', ['On the centile', 'Below the centile / failing to thrive'], { redFlags: ['Below the centile / failing to thrive'] }),
      exSel('cleft_ex_airway', 'Airway', ['No distress', 'Obstructed breathing / small jaw'], { redFlags: ['Obstructed breathing / small jaw'] }),
    ],
  },
  classification: { name: 'LAHSHAL classification', source: 'Kriens O. LAHSHAL: a concise documentation system for cleft lip, alveolus and palate diagnoses. In: Kriens O, ed. What is a cleft lip and palate? Stuttgart: Thieme; 1989:30-34.' },
  sources: ['American Cleft Palate–Craniofacial Association. Parameters for evaluation and treatment of patients with cleft lip/palate or other craniofacial differences. Cleft Palate Craniofac J. 2018;55(1):137-156.', 'Smile Train. Cleft care standards and safety protocols.', 'World Health Organization. Global strategies to reduce the health-care burden of craniofacial anomalies. Geneva: WHO; 2002.'],
  anticipatedComplications: [
    comp('cleft_airway', 'Airway obstruction after palate repair', 'emergency', 'first 24–48 h', ['Noisy breathing, recession, low oxygen saturation', 'Swollen tongue'], 'Airway support, tongue stitch, nasopharyngeal airway; senior anaesthetic review'),
    comp('cleft_bleeding', 'Bleeding after palate repair', 'emergency', 'first 24 h', ['Fresh blood from the mouth or nose', 'Repeated swallowing, pallor'], 'Pressure, adrenaline-soaked pack, return to theatre if it continues'),
    comp('cleft_dehiscence', 'Lip or palate wound breakdown', 'urgent', 'first 2 weeks', ['Wound gaping', 'Child refusing feeds'], 'Feed, keep clean; delayed revision once healed'),
    comp('cleft_fistula', 'Palatal fistula', 'routine', 'weeks to months', ['Fluid or food coming through the nose', 'Hole visible in the palate'], 'Review with speech; repair if symptomatic, often with alveolar bone grafting'),
    comp('cleft_vpi', 'Velopharyngeal insufficiency', 'routine', 'from 3–4 years', ['Hypernasal speech, nasal air escape'], 'Speech assessment, nasendoscopy; palate re-repair or pharyngoplasty'),
    CX.hypertrophicScar,
  ],
  followUp: {
    items: [FU.weight, fuCheck('cleft_feeding_fu', 'Feeding', ['Good', 'Slow', 'Poor']), fuCheck('cleft_speech_fu', 'Speech (nasality / nasal emission)', ['Normal for age', 'Hypernasal / nasal emission', 'Not yet assessable']), fuCheck('cleft_hearing', 'Hearing / middle-ear effusion', ['Normal', 'Effusion / reduced hearing']), FU.scarQuality],
    reviewIntervalDays: 30,
    dischargeCriteria: ['Cleft care continues to skeletal maturity (about 18–20 years): speech, hearing, dental and orthodontic reviews'],
  },
  plan: c => {
    const L = P.conditions.cleft_lip_palate;
    const type = String(c.a('cleft_type') ?? '');
    const lip = /lip/i.test(type);
    const palate = /palate/i.test(type);
    const secondary = c.is('cleft_type', 'Repaired — secondary problem') || c.is('cleft_previous', 'Lip repaired', 'Lip and palate repaired', 'Repaired with complications');
    const robin = c.is('cleft_assoc', 'Small jaw / breathing difficulty (Pierre Robin)') || c.is('cleft_ex_airway', 'Obstructed breathing / small jaw') || c.is('cleft_feeding', 'Breathing difficulty when feeding or lying on the back');
    const growth = c.is('cleft_feeding', 'Poor weight gain') || c.is('cleft_ex_growth', 'Below the centile / failing to thrive');
    const m = c.facts.ageMonths;
    const out: TemplateLine[] = [
      problem('cleft', `Cleft: ${type || 'type not documented'}${c.a('cleft_ex_extent') && !c.is('cleft_ex_extent', 'Not examined') ? ` · ${c.a('cleft_ex_extent')}` : ''}`, { patient: L.name, urgency: robin ? 'urgent' : 'routine' }),
      refer('cleft_feeding_support', 'Cleft nurse / feeding support: specialist bottle or cup and spoon, weight checks every 1–2 weeks until gaining well', 'Feeding is the first priority', { urgency: growth ? 'soon' : 'routine' }),
      inv('cleft_fbc', 'Full blood count before general anaesthesia', 'Baseline haemoglobin before an operation in a child', { testId: 'fbc', analytes: ['hb', 'wbc', 'plt'], patient: P.tests.fbc_preop }),
      inv('cleft_genotype', 'Haemoglobin genotype before general anaesthesia (if not known)', 'Sickle status changes anaesthetic management', { testId: 'genotype', options: ['AA', 'AS', 'AC', 'SS', 'SC', 'Other'], patient: P.tests.genotype_preop }),
      refer('cleft_audiology', 'Audiology / ENT: hearing assessment (middle-ear effusion is common with cleft palate)', 'Hearing'),
      ...counselAll('cleft', L.counselling),
    ];
    if (robin) out.push(refer('cleft_airway', 'URGENT: airway assessment (Pierre Robin sequence) — prone positioning, nasopharyngeal airway; paediatrics / anaesthesia', 'Airway obstruction with a small jaw', { urgency: 'urgent' }));
    if (c.is('cleft_assoc', 'Heart problem', 'Developmental delay')) out.push(refer('cleft_paeds', 'Paediatrics / genetics: syndromic assessment (e.g. 22q11 deletion); echocardiogram if a murmur', 'Associated anomalies'));
    if (!secondary && lip) out.push(proc('cleft_lip', 'Cleft lip (± primary nasal) repair at about 3–6 months once feeding and weight gain are established', 'Primary lip repair', { patient: L.options.lip, procedureReviewModuleId: 'cleft_lip_palate', urgency: 'routine' }),
      followUp('cleft_lip_plan', m != null && m < 3 ? 'At about 3 months of age' : 'Within 4 weeks', 'Lip repair planning: weight, anaesthetic review, consent', m != null && m < 3 ? Math.max(14, Math.round((3 - m) * 30.4)) : 28, { patient: 'A visit to plan the lip operation' }));
    if (!secondary && palate) out.push(proc('cleft_palate', 'Cleft palate repair (with levator muscle reconstruction) at about 9–12 months', 'Palate repair before speech develops', { patient: L.options.palate, procedureReviewModuleId: 'cleft_lip_palate' }));
    if (secondary || (m != null && m >= 36)) out.push(
      refer('cleft_slt', 'Speech and language therapy assessment (nasality, nasal emission, articulation)', 'Speech after cleft repair', { patient: L.options.later }),
      refer('cleft_ortho', 'Dental / orthodontic review; alveolar bone graft planning at 8–11 years if the alveolus is cleft', 'Dental arch and alveolus'),
    );
    if (c.is('cleft_ex_fistula', 'Present')) out.push(proc('cleft_fistula', 'Palatal fistula repair if symptomatic (local / tongue / FAMM flap), often with alveolar bone grafting', 'Palatal fistula'));
    if (c.is('cleft_speech', 'Nasal-sounding speech', 'Air escapes through the nose / nasal regurgitation')) out.push(proc('cleft_vpi', 'Velopharyngeal insufficiency: nasendoscopy / videofluoroscopy, then palate re-repair (e.g. Furlow) or pharyngoplasty', 'Hypernasal speech / nasal emission'));
    return out;
  },
};

// ── Facial palsy ───────────────────────────────────────────────────────────
export const FACIAL_PALSY: ConditionTemplate = {
  id: 'facial_palsy', label: 'Facial palsy', group: 'Face', prefix: 'fp_',
  synonyms: ['facial palsy', 'facial paralysis', "Bell's palsy", 'facial nerve palsy', 'facial reanimation', 'drooping face'],
  complaintIds: ['facial_palsy'],
  history: {
    id: 'cond_facial_palsy', title: 'Facial palsy history',
    questions: [
      sel('fp_onset', 'How it began', ['Suddenly (hours to days), no cause', 'Gradually (weeks to months)', 'After facial / ear / parotid surgery', 'After a wound or fracture', 'Since birth']),
      sel('fp_duration', 'Duration', ['Under 72 hours', '72 hours – 3 weeks', '3 weeks – 12 months', 'Over 12 months']),
      multi('fp_ear', 'Ear symptoms', ['None', 'Ear pain', 'Vesicles / rash', 'Hearing loss', 'Discharge']),
      sel('fp_eye', 'Eye symptoms', ['None', 'Dry / gritty', 'Watering', 'Painful red eye or blurred vision'], { redFlags: ['Painful red eye or blurred vision'] }),
      sel('fp_lump', 'Lump in front of or below the ear', YNU, { redFlags: ['Yes'] }),
      sel('fp_recurrent', 'Previous episodes', ['First episode', 'Recurrent, same side', 'Recurrent, other side']),
    ],
  },
  exam: {
    id: 'cond_facial_palsy_exam', title: 'Facial palsy — zones of the face',
    questions: [
      exSel('fp_ex_rest', 'Symmetry at rest', ['Symmetrical', 'Asymmetrical']),
      exSel('fp_ex_brow', 'Brow ptosis', ['None', 'Present']),
      exSel('fp_ex_lower_lid', 'Lower-lid ectropion / scleral show', ['None', 'Present']),
      exSel('fp_ex_oral', 'Oral competence', ['Competent', 'Drooling / food pocketing']),
      exSel('fp_ex_nasal', 'Nasal valve collapse on the weak side', ['No', 'Yes']),
    ],
  },
  classification: { name: 'House–Brackmann grade (I–VI); Sunnybrook facial grading for long-standing palsy', source: 'House JW, Brackmann DE. Facial nerve grading system. Otolaryngol Head Neck Surg. 1985;93(2):146-147.' },
  sources: ['Baugh RF, Basura GJ, Ishii LE, et al. Clinical practice guideline: Bell’s palsy. Otolaryngol Head Neck Surg. 2013;149(3 Suppl):S1-27.', 'House JW, Brackmann DE. 1985.', 'Owusu JA, Stewart CM, Boahene K. Facial nerve paralysis. Med Clin North Am. 2018;102(6):1135-1143.'],
  anticipatedComplications: [
    comp('fp_keratopathy', 'Exposure keratopathy / corneal ulcer', 'emergency', 'any time while the eye does not close', ['Red, painful eye', 'Blurred vision', 'Eye open during sleep'], 'Same-day ophthalmology; lubricants, taping, moisture chamber; lid loading or tarsorrhaphy'),
    comp('fp_synkinesis', 'Synkinesis', 'routine', 'months 3–12', ['Eye closes when smiling', 'Tight face, twitching'], 'Facial therapy, botulinum toxin'),
    comp('fp_no_recovery', 'No recovery by 3–4 months', 'urgent', '3–4 months', ['No movement returning'], 'MRI (tumour), EMG; plan reanimation before muscle atrophy (nerve transfer within 12–18 months)'),
  ],
  followUp: {
    items: [fuCheck('fp_hb', 'House–Brackmann grade', ['I', 'II', 'III', 'IV', 'V', 'VI']), fuCheck('fp_eye_closure', 'Eye closure / cornea', ['Complete', 'Incomplete, cornea clear', 'Corneal exposure']), fuAsk('fp_eating', 'Eats and drinks without spilling', ['Yes', 'Partly', 'No'])],
    reviewIntervalDays: 28,
    dischargeCriteria: ['Full recovery (House–Brackmann I–II)', 'Reanimation complete with stable function'],
  },
  plan: c => {
    const L = P.conditions.facial_palsy;
    const traumatic = c.is('fp_onset', 'After a wound or fracture');
    const acuteIdiopathic = c.is('fp_onset', 'Suddenly (hours to days), no cause');
    const early = c.is('fp_duration', 'Under 72 hours');
    const zoster = c.is('fp_ear', 'Vesicles / rash') || c.is('fn_cause_signs', 'Vesicles in the ear / palate (Ramsay Hunt)');
    const lump = c.is('fp_lump', 'Yes') || c.is('fn_cause_signs', 'Parotid mass');
    const gradual = c.is('fp_onset', 'Gradually (weeks to months)') || c.is('fp_recurrent', 'Recurrent, same side');
    const longstanding = c.is('fp_duration', 'Over 12 months');
    const eyeAtRisk = c.is('fp_eye', 'Painful red eye or blurred vision') || c.is('fn_eye_closure', 'Incomplete closure, corneal exposure / ulcer');
    const out: TemplateLine[] = [
      problem('fp', `Facial palsy: ${[c.a('fp_onset'), c.a('fp_duration'), c.a('fn_hb_grade') && `House–Brackmann ${String(c.a('fn_hb_grade')).split(' —')[0]}`].filter(Boolean).join(' · ') || 'details not documented'}`, { patient: L.name, urgency: eyeAtRisk || (traumatic && early) ? 'urgent' : 'soon' }),
      proc('fp_eye', 'Eye protection: lubricating drops by day, ointment and taping at night, glasses; upper-lid loading if closure stays incomplete', 'Corneal protection', { patient: L.options.eye }),
      followUp('fp_review', 'In 4 weeks', 'Grade recovery and check the eye', 28, { patient: 'A check of your face and eye' }),
      ...counselAll('fp', L.counselling),
    ];
    if (eyeAtRisk) out.push(refer('fp_eye_urgent', 'Same-day ophthalmology: corneal exposure', 'Painful red eye / corneal exposure', { urgency: 'urgent' }));
    if (traumatic) out.push(repairLine('fp_nerve', 'trauma-face-004', 'Facial nerve injury from a wound: explore and repair within 72 h (laceration posterior to the lateral canthus)', { urgency: 'urgent' }));
    if (acuteIdiopathic && !zoster) out.push(proc('fp_bell', "Bell's palsy within 72 h: oral prednisolone per guideline (antiviral only alongside steroid in severe cases); check the forehead is involved", "Acute idiopathic palsy", { urgency: early ? 'urgent' : 'soon' }));
    if (zoster) out.push(refer('fp_rhs', 'Ramsay Hunt: steroid and antiviral per guideline within 72 h; ENT and hearing assessment', 'Vesicles in the ear / palate', { urgency: 'urgent' }));
    if (lump || gradual) out.push(inv('fp_imaging', 'Ultrasound ± FNA of the parotid; MRI of the facial nerve course', 'Gradual, recurrent or with a lump: exclude a tumour', { testId: 'mri', urgency: 'soon' }));
    if (longstanding) out.push(proc('fp_reanimation', 'Facial reanimation: nerve transfer / cross-facial nerve graft (under 12–18 months), free functional muscle transfer or static sling (later); brow lift, lower-lid tightening', 'Long-standing palsy', { patient: L.options.reanimation }));
    return out;
  },
};

// ── Body contouring (abdominoplasty) ───────────────────────────────────────
export const BODY_CONTOURING: ConditionTemplate = {
  id: 'body_contouring', label: 'Body contouring / abdominoplasty', group: 'Body contour', prefix: 'abd_',
  synonyms: ['abdominoplasty', 'tummy tuck', 'body contouring', 'apron belly', 'panniculectomy', 'divarication of recti', 'excess skin after weight loss'],
  complaintIds: ['abdominal_wall'], suggestFor: ['aesthetic_request'],
  history: {
    id: 'cond_body_contouring', title: 'Body contouring history',
    questions: [
      multi('abd_concern', 'Concern', ['Excess skin / apron', 'Fat excess', 'Bulge / muscle separation', 'Stretch marks', 'Rash / infection under the apron', 'Previous scars']),
      sel('abd_weight', 'Weight history', ['Stable over 6 months', 'Still losing', 'Gaining', 'After bariatric surgery / massive weight loss']),
      sel('abd_children', 'Childbearing', ['Completed', 'Planning more', 'Not applicable']),
      multi('abd_surgery', 'Previous abdominal surgery', ['None', 'Caesarean section', 'Laparotomy', 'Hernia repair', 'Liposuction', 'Bariatric surgery']),
      sel('abd_smoking', 'Smoking / nicotine', ['Never', 'Stopped over 6 weeks ago', 'Current'], { redFlags: ['Current'] }),
      sel('abd_vte', 'Previous clot, clotting disorder, oestrogen pill / HRT', YNU, { redFlags: ['Yes'] }),
    ],
  },
  exam: {
    id: 'cond_body_contouring_exam', title: 'Abdominal wall examination',
    questions: [
      exSel('abd_ex_skin', 'Skin excess (Matarasso)', ['I — minimal skin, fat excess (liposuction)', 'II — mild skin excess (mini-abdominoplasty)', 'III — moderate skin excess and divarication', 'IV — severe skin excess / apron']),
      exSel('abd_ex_pannus', 'Pannus', ['None', 'Covers the pubis', 'Covers the thighs', 'With intertrigo / ulceration']),
      exSel('abd_ex_divarication', 'Rectus divarication', ['None', 'Present']),
      exSel('abd_ex_hernia', 'Hernia (umbilical / incisional)', ['None', 'Present'], { redFlags: ['Present'] }),
      exSel('abd_ex_scars', 'Scars that affect the blood supply (subcostal, upper midline)', ['None', 'Present'], { redFlags: ['Present'] }),
    ],
  },
  classification: { name: 'Matarasso classification of abdominal contour (I–IV)', source: 'Matarasso A. Classification and patient selection in abdominoplasty. Clin Plast Surg. 1995;22(4):687-707.' },
  sources: ['Matarasso A. Clin Plast Surg. 1995;22(4):687-707.', 'American Society of Plastic Surgeons. Evidence-based clinical practice guideline: abdominoplasty / VTE prevention (Pannucci CJ et al. Plast Reconstr Surg. 2012;129:160-168; Caprini risk assessment).'],
  anticipatedComplications: [
    CX.vte,
    comp('abd_seroma', 'Seroma', 'routine', 'weeks 1–4', ['Fluid wave / swelling above the scar'], 'Ultrasound-guided or needle aspiration; compression garment'),
    CX.haematoma,
    comp('abd_necrosis', 'Wound edge / umbilical necrosis', 'urgent', 'days 3–14', ['Dark skin at the centre of the scar or umbilicus'], 'Dressings, debridement once demarcated; check smoking'),
    CX.dehiscence,
    CX.woundInfection,
  ],
  followUp: {
    items: [fuCheck('abd_seroma', 'Seroma', ['None', 'Small', 'Needs aspiration']), FU.weight, FU.scarQuality, fuCheck('abd_garment', 'Compression garment worn', ['Yes', 'Partly', 'No'])],
    reviewIntervalDays: 7,
    dischargeCriteria: ['Healed scar, no seroma, 3–6 months after surgery'],
  },
  plan: c => {
    const L = P.conditions.body_contouring;
    const smoker = c.is('abd_smoking', 'Current') || c.facts.smoker;
    const unstable = c.is('abd_weight', 'Still losing', 'Gaining');
    const hernia = c.is('abd_ex_hernia', 'Present');
    const scars = c.is('abd_ex_scars', 'Present');
    const out: TemplateLine[] = [
      problem('abd', `Abdominal contour: ${[c.a('abd_ex_skin') && String(c.a('abd_ex_skin')).split(' —')[0] && `Matarasso ${String(c.a('abd_ex_skin')).split(' —')[0]}`, c.is('abd_ex_divarication', 'Present') && 'divarication', hernia && 'hernia'].filter(Boolean).join(' · ') || 'grade not documented'}`, { patient: L.name }),
      inv('abd_fbc', 'Full blood count, glucose / HbA1c, U&E', 'Pre-operative baseline; nutritional deficits after bariatric surgery', { testId: 'fbc', analytes: ['hb', 'wbc', 'plt'] }),
      monitor('abd_vte', 'VTE risk assessment (Caprini) with prophylaxis per score; mobilise early'),
      monitor('abd_bmi', 'Record BMI; aim for a stable weight and BMI ideally under 30–35 before surgery'),
      ...counselAll('abd', L.counselling),
    ];
    if (smoker) out.push(proc('abd_stop_smoking', 'Stop smoking / nicotine at least 4–6 weeks before and after surgery; defer surgery until stopped', 'Smoking multiplies wound necrosis and infection'));
    if (unstable) out.push(monitor('abd_defer', 'Defer contouring until the weight has been stable for 6–12 months'));
    if (c.is('abd_weight', 'After bariatric surgery / massive weight loss')) out.push(inv('abd_nutrition', 'Albumin, iron studies, B12 / folate, vitamin D', 'Deficiencies after bariatric surgery impair healing', { testId: 'lft_albumin', analytes: ['albumin'] }));
    if (hernia) out.push(inv('abd_imaging', 'Ultrasound / CT of the abdominal wall', 'Plan the hernia repair with the contouring', { testId: 'ultrasound' }));
    if (scars) out.push(monitor('abd_scars', 'Upper abdominal scars: modify the design (limited undermining, fleur-de-lis) to protect the flap blood supply'));
    out.push(proc('abd_operation', c.is('abd_ex_skin', 'I — minimal skin, fat excess (liposuction)') ? 'Liposuction of the abdomen' : c.is('abd_ex_skin', 'II — mild skin excess (mini-abdominoplasty)') ? 'Mini-abdominoplasty' : 'Abdominoplasty with plication of the divarication (fleur-de-lis after massive weight loss)',
      unstable || smoker ? 'Once weight is stable and smoking stopped' : 'Matched to the Matarasso grade', { patient: L.options.abdominoplasty, procedureReviewModuleId: 'breast_and_body_contouring' }));
    out.push(followUp('abd_plan', 'In 4–6 weeks', 'Pre-operative planning: weight, smoking, VTE risk, consent and photographs', 35, { patient: 'A visit to plan the operation' }));
    return out;
  },
};

export const PLASTIC_HAND_TEMPLATES: ConditionTemplate[] = [HAND_INFECTION, CLOSED_TENDON, THUMB_WRIST_PAIN, CUBITAL_TUNNEL, BRACHIAL_PLEXUS, CLEFT_LIP_PALATE, FACIAL_PALSY, BODY_CONTOURING];
