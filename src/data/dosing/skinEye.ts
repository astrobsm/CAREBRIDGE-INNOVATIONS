/**
 * Topical agents (wound care, skin, ear, nose) and eye preparations
 * (categories: topicalAgents, eyePreparations). The topical antifungals
 * (clotrimazole, miconazole, nystatin, terbinafine) and aciclovir are in
 * antiinfectives.ts; permethrin and benzyl benzoate in tropical.ts.
 *
 * Sources: BNF 89–90 (Skin; Eye; Ear), BNFc 2025–26, WHO Model List 2023
 * (sections 13 and 21), Nigeria Standard Treatment Guidelines (burns, wounds,
 * skin and eye), Nigeria Essential Medicines List (2020), and current
 * wound-care practice (Wounds UK / International Best Practice Statements on
 * antimicrobial dressings and topical antiseptics).
 */
import type { ChildDosing, DrugRecord } from './types';

/** The top of the children's age range (16 years), in months. */
const ADULT_TO = 192;
/** The same application for children, from `fromMonths` (with the reason it is not used younger). */
const sameForChildren = (dose: string, fromMonths = 1, avoidReason?: string): ChildDosing => ({
  bands: [{ minMonths: fromMonths, maxMonths: ADULT_TO, dose }],
  ...(fromMonths > 1 ? { minAgeMonths: fromMonths, avoidReason: avoidReason || `Not under ${fromMonths} months.` } : {}),
});

const STEROID_CREAM = 'Apply thinly to the affected skin only (one fingertip unit covers an area the size of two adult palms); wash hands after. Not on broken or infected skin unless prescribed, and not on the face unless told to. Use for the shortest time that works.';
const WOUND_ANTIBIOTIC = 'Clean the wound and dry gently first; apply a thin layer and cover with a dressing if told to. Use for no more than 7–10 days (bacteria become resistant). Stop if the skin becomes red, itchy or swollen.';
const EYE_DROPS = 'Wash hands; tilt your head back, pull the lower eyelid down and put 1 drop inside; close the eye and press on the inner corner for 1 minute. Do not let the dropper touch the eye. Leave 5 minutes between different eye drops. Remove contact lenses.';
const EYE_OINTMENT = 'Pull the lower eyelid down and squeeze about 1 cm of ointment inside; blink and close the eye. Vision blurs for a few minutes: do not drive straight after.';
const EAR_DROPS = 'Warm the bottle in your hand; lie with the affected ear up, pull the ear gently back and put the drops in; stay lying down for 5 minutes. Do not use if the eardrum may be perforated unless the doctor says so.';

export const SKIN_EYE_DRUGS: DrugRecord[] = [
  // ── Wound care and skin ─────────────────────────────────────────────────
  {
    name: 'Silver Sulfadiazine Cream', genericName: 'Silver Sulfadiazine', categories: ['topicalAgents'],
    aliases: ['Flamazine', 'Dermazin', 'Silver Sulphadiazine', 'SSD Cream'],
    instructions: 'Burns: clean the wound, then apply a 3–5 mm layer with a sterile glove or spatula and cover with a dressing; reapply daily after washing off the old cream. Do not use if allergic to sulfonamide ("sulfa") medicines. Grey skin colour can occur with long use.',
    renal: 'Large burns: sulfonamide is absorbed; caution in kidney impairment and G6PD deficiency.',
    routes: [{
      route: 'topical', options: ['1% cream'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '1 application (3–5 mm layer)', frequency: 'Once daily', duration: 'Until review', note: 'Twice daily for heavily exuding burns. Avoid in pregnancy near term.' },
      child: sameForChildren('1 application (3–5 mm layer)', 2, 'Not under 2 months (risk of kernicterus).'),
    }],
  },
  {
    name: 'Mupirocin Ointment', genericName: 'Mupirocin', categories: ['topicalAgents'],
    aliases: ['Bactroban', 'Mupirocin', 'Mupirocin Nasal Ointment'],
    instructions: WOUND_ANTIBIOTIC,
    routes: [
      {
        route: 'topical', options: ['2% ointment', '2% cream'], frequencies: ['8 hourly'],
        adult: { dose: 'Apply thinly', frequency: '8 hourly', duration: '7 days', note: 'Max 10 days. Keep for staphylococcal (including MRSA) infection.' },
        child: sameForChildren('Apply thinly', 1),
      },
      {
        route: 'nasal', options: ['2% nasal ointment'], frequencies: ['12 hourly', '8 hourly'],
        adult: { dose: 'Match-head amount to each nostril', frequency: '12 hourly', duration: '5 days', note: 'MRSA / S. aureus decolonisation before surgery, with chlorhexidine body washes.' },
        child: sameForChildren('Match-head amount to each nostril', 1),
        instructions: 'Put a match-head amount inside each nostril and press the sides of the nose together to spread it. Use for 5 days.',
      },
    ],
  },
  {
    name: 'Fusidic Acid Cream', genericName: 'Fusidic Acid', categories: ['topicalAgents'],
    aliases: ['Fucidin', 'Fucidin Cream', 'Fusidic Acid Ointment'],
    instructions: WOUND_ANTIBIOTIC,
    routes: [{
      route: 'topical', options: ['2% cream', '2% ointment'], frequencies: ['8 hourly', '12 hourly'],
      adult: { dose: 'Apply thinly', frequency: '8 hourly', duration: '7 days', note: 'Max 10 days (resistance).' },
      child: sameForChildren('Apply thinly', 1),
    }],
  },
  {
    name: 'Gentamicin Cream', genericName: 'Gentamicin', categories: ['topicalAgents'],
    aliases: ['Gentamicin Ointment', 'Garamycin Cream'],
    instructions: WOUND_ANTIBIOTIC + ' Not on large raw areas (can be absorbed and damage hearing or kidneys).',
    routes: [{
      route: 'topical', options: ['0.1% cream'], frequencies: ['8 hourly', '12 hourly'],
      adult: { dose: 'Apply thinly', frequency: '8 hourly', duration: '7 days' },
      child: sameForChildren('Apply thinly', 1),
    }],
  },
  {
    name: 'Neomycin-Bacitracin Ointment', genericName: 'Neomycin-Bacitracin', categories: ['topicalAgents'],
    aliases: ['Cicatrin', 'Nebanol', 'Baneocin'],
    instructions: WOUND_ANTIBIOTIC + ' Neomycin allergy (red, itchy skin) is common: stop if it happens.',
    routes: [{
      route: 'topical', options: ['Ointment', 'Powder'], frequencies: ['8 hourly', '12 hourly'],
      adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '7 days', note: 'Not on more than 1% of the body surface.' },
      child: sameForChildren('Apply thinly', 1),
    }],
  },
  {
    name: 'Nitrofurazone', genericName: 'Nitrofurazone', categories: ['topicalAgents'],
    aliases: ['Furacin', 'Nitrofurazone Ointment', 'Nitrofural'],
    // Owner confirmed 21 Dec 2026: withdrawn in some countries (sensitisation); still widely sold in Nigeria for burns and graft donor sites.
    instructions: 'Apply directly to the wound or on the dressing; change daily. Stop if the skin around becomes red or itchy (allergy).',
    routes: [{
      route: 'topical', options: ['0.2% ointment', '0.2% dressing'], frequencies: ['Once daily'],
      adult: { dose: '1 application', frequency: 'Once daily', duration: '7 days' },
      child: sameForChildren('1 application', 1),
    }],
  },
  {
    name: 'Framycetin Tulle', genericName: 'Framycetin Sulfate', categories: ['topicalAgents'],
    aliases: ['Sofra-Tulle', 'Sofratulle'],
    instructions: 'Lay one layer of the tulle directly on the wound (cut to size) and cover with a secondary dressing; change daily, or as soon as it is soaked.',
    routes: [{
      route: 'topical', options: ['1% dressing'], frequencies: ['Once daily'],
      adult: { dose: '1 dressing', frequency: 'Once daily', duration: '7 days', note: 'Not on large areas (aminoglycoside absorption).' },
      child: sameForChildren('1 dressing', 1),
    }],
  },
  {
    name: 'Metronidazole Gel', genericName: 'Metronidazole (topical)', categories: ['topicalAgents'],
    aliases: ['Metrogel', 'Anabact', 'Rozex'],
    instructions: 'Malodorous or fungating wounds: clean the wound, apply the gel over the surface and cover. Rosacea: apply thinly to the face. Avoid the eyes.',
    routes: [{
      route: 'topical', options: ['0.75% gel', '0.8% gel'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '1 application', frequency: 'Once daily', duration: '7 days', note: 'Wound odour: daily (twice daily if heavy); rosacea 12 hourly for 8 weeks.' },
      child: sameForChildren('1 application', 1),
    }],
  },
  {
    name: 'Medical Honey', genericName: 'Medical-grade Honey', categories: ['topicalAgents'],
    aliases: ['Manuka Honey', 'Medihoney', 'Honey Dressing'],
    instructions: 'Use medical-grade (sterile) honey only, not kitchen honey. Spread on the wound or the dressing and cover; change daily, or sooner if soaked. It may sting at first.',
    routes: [{
      route: 'topical', options: ['Gel', 'Impregnated dressing'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '1 application', frequency: 'Once daily', duration: 'Until review', note: 'Check blood glucose in diabetes with large wounds.' },
      child: sameForChildren('1 application', 12, 'Not under 1 year (botulism risk).'),
    }],
  },
  {
    name: 'Povidone-Iodine', genericName: 'Povidone-Iodine', categories: ['topicalAgents'],
    aliases: ['Betadine', 'Pyodine'],
    instructions: 'Skin preparation: paint on and let it dry for 2 minutes. Wounds: dilute as directed, clean, then rinse with saline if told to. Not for long-term use on large wounds or burns; avoid in thyroid disease and pregnancy.',
    renal: 'Large burns or wounds: iodine absorption can affect the kidneys and thyroid.',
    routes: [{
      route: 'topical', options: ['10% solution', '7.5% scrub', '10% ointment'], frequencies: ['Once daily', 'PRN', 'Once only'],
      adult: { dose: '1 application', frequency: 'Once daily', duration: '7 days', note: 'Short courses only on open wounds.' },
      child: sameForChildren('1 application', 1),
    }],
  },
  {
    name: 'Chlorhexidine', genericName: 'Chlorhexidine Gluconate', categories: ['topicalAgents'],
    aliases: ['Hibiscrub', 'Savlon', 'Chlorhexidine Gluconate'],
    instructions: 'Skin wash / pre-operative wash: apply, wash for 1 minute, rinse. Wound cleansing: use the 0.05% solution. Keep out of the eyes, ears and mouth.',
    routes: [{
      route: 'topical', options: ['0.05% solution', '2% in alcohol', '4% scrub'], frequencies: ['Once daily', 'PRN', 'Once only'],
      adult: { dose: '1 application', frequency: 'Once daily', duration: '5 days', note: 'Pre-operative decolonisation: 4% body wash daily for 5 days with nasal mupirocin.' },
      child: sameForChildren('1 application', 2, 'Use with care under 2 months (skin burns in premature babies).'),
    }],
  },
  {
    name: 'Hydrogen Peroxide', genericName: 'Hydrogen Peroxide', categories: ['topicalAgents'],
    aliases: ['Hydrogen Peroxide Solution'],
    instructions: 'Use the 3% solution to clean the wound once, then rinse with saline. Never into deep cavities, sinuses or closed spaces (risk of gas embolism). Not for routine use (it harms healing tissue).',
    routes: [{
      route: 'topical', options: ['3% solution', '6% solution'], frequencies: ['Once only', 'Once daily'],
      adult: { dose: '1 application (3%)', frequency: 'Once only', duration: '1 day' },
      child: sameForChildren('1 application (3%)', 1),
    }],
  },
  {
    name: 'Sodium Hypochlorite Solution', genericName: 'Sodium Hypochlorite', categories: ['topicalAgents'],
    aliases: ['Eusol', "Dakin's Solution", 'Dakins Solution', 'Hypochlorite'],
    // Owner confirmed 21 Dec 2026: concentration (0.025–0.125% "quarter/half-strength Dakin's") is chosen by the surgeon.
    instructions: 'Soak gauze and pack or irrigate the wound; protect the surrounding skin with zinc or paraffin. Use short-term only, for heavily contaminated or sloughy wounds; stop once the wound is clean.',
    routes: [{
      route: 'topical', options: ['0.025%', '0.125%', '0.25%'], frequencies: ['12 hourly', 'Once daily'],
      adult: { dose: '1 application (0.125%)', frequency: '12 hourly', duration: '5 days' },
      child: sameForChildren('1 application (0.025%)', 1),
    }],
  },
  {
    name: 'Acetic Acid Solution', genericName: 'Acetic Acid', categories: ['topicalAgents'],
    aliases: ['Acetic Acid', 'Vinegar Soaks'],
    instructions: 'For wounds colonised with Pseudomonas (green discharge): soak gauze in the 1–3% solution and apply for 10–15 minutes or as a dressing, daily. It stings; protect the surrounding skin.',
    routes: [{
      route: 'topical', options: ['1%', '2%', '3%'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '1 application (1%)', frequency: 'Once daily', duration: '7 days' },
      child: sameForChildren('1 application (1%)', 1),
    }],
  },
  {
    name: 'Silver Nitrate', genericName: 'Silver Nitrate', categories: ['topicalAgents'],
    aliases: ['Silver Nitrate Stick', 'Caustic Pencil'],
    instructions: 'Clinician use: moisten the tip and touch only the over-granulation tissue for a few seconds; protect normal skin with soft paraffin. Stains skin black (fades).',
    routes: [{
      route: 'topical', options: ['75% stick', '95% stick'], frequencies: ['Once only', 'Weekly'],
      adult: { dose: '1 application', frequency: 'Once only', duration: '1 day', note: 'Repeat weekly if needed.' },
      child: sameForChildren('1 application', 1),
    }],
  },
  {
    name: 'Lidocaine Gel', genericName: 'Lidocaine Hydrochloride (topical)', categories: ['topicalAgents'],
    aliases: ['Xylocaine Jelly', 'Lignocaine Gel', 'Instillagel'],
    instructions: 'Apply to the area 3–5 minutes before the procedure (catheter, dressing change). Do not eat or drink for an hour after use in the mouth or throat.',
    routes: [{
      route: 'topical', options: ['2% gel', '5% ointment'], frequencies: ['Once only', 'PRN'],
      adult: { dose: '10 mL (2% gel)', frequency: 'Once only', duration: '1 day', maxDaily: '400 mg', note: 'Max 400 mg lidocaine (20 mL of 2%) in 24 hours.' },
      // Owner confirmed 21 Dec 2026: BNFc limits by weight (max about 3 mg/kg lidocaine); a fixed small amount is offered.
      child: sameForChildren('Up to 5 mL (2% gel)', 12, 'Under 1 year: lidocaine gel only on specialist advice.'),
    }],
  },
  {
    name: 'Lidocaine-Prilocaine Cream', genericName: 'Lidocaine-Prilocaine', categories: ['topicalAgents'],
    aliases: ['EMLA', 'EMLA Cream'],
    instructions: 'Apply a thick layer on the intact skin and cover with a clear dressing 60 minutes before the needle or procedure (up to 5 hours); remove and clean just before.',
    routes: [{
      route: 'topical', options: ['5% cream'], frequencies: ['Once only'],
      adult: { dose: '2 g (half a 5 g tube) per site', frequency: 'Once only', duration: '1 day' },
      child: {
        bands: [
          { minMonths: 1, maxMonths: 3, dose: 'Up to 1 g, max 1 hour' },
          { minMonths: 3, maxMonths: 12, dose: 'Up to 2 g in total' },
          { minMonths: 12, maxMonths: ADULT_TO, dose: '1–2 g per site' },
        ],
        frequency: 'Once only', duration: '1 day', note: 'Methaemoglobinaemia risk in babies: keep to the amount and time.',
      },
    }],
  },
  {
    name: 'Calamine Lotion', genericName: 'Calamine', categories: ['topicalAgents'],
    aliases: ['Calamine'],
    instructions: 'Shake well; dab on the itchy skin with cotton wool and let it dry. Not on weeping or broken skin.',
    routes: [{
      route: 'topical', frequencies: ['PRN', '6 hourly'],
      adult: { dose: '1 application', frequency: 'PRN', duration: '7 days' },
      child: sameForChildren('1 application', 1),
    }],
  },
  {
    name: 'Zinc Oxide Ointment', genericName: 'Zinc Oxide', categories: ['topicalAgents'],
    aliases: ['Zinc Oxide', 'Zinc and Castor Oil', 'Zinc Paste', 'Zinc/Castor Oil'],
    instructions: 'Apply to clean, dry skin as a barrier (nappy area, skin around a wound or stoma). Wipe off the old layer gently before reapplying.',
    routes: [{
      route: 'topical', options: ['15%', '25%'], frequencies: ['8 hourly', 'PRN'],
      adult: { dose: '1 application', frequency: '8 hourly', duration: '7 days' },
      child: sameForChildren('1 application', 1),
    }],
  },
  {
    name: 'Emulsifying Ointment', genericName: 'Emulsifying Ointment', categories: ['topicalAgents'],
    aliases: ['Aqueous Cream', 'Emollient'],
    instructions: 'Smooth (do not rub) a generous amount onto the skin in the direction of hair growth, as often as needed; also as a soap substitute. Keep away from flames: dressings and clothes with emollient burn easily.',
    routes: [{
      route: 'topical', frequencies: ['8 hourly', 'PRN'],
      adult: { dose: '1 application', frequency: '8 hourly', duration: 'Ongoing' },
      child: sameForChildren('1 application', 1),
    }],
  },
  {
    name: 'White Soft Paraffin', genericName: 'White Soft Paraffin', categories: ['topicalAgents'],
    aliases: ['Vaseline', 'Petroleum Jelly', 'Yellow Soft Paraffin'],
    instructions: 'Apply thinly to dry skin, healed scars, lips or around wounds as a barrier. Flammable on dressings and clothing: keep away from flames.',
    routes: [{
      route: 'topical', frequencies: ['12 hourly', 'PRN'],
      adult: { dose: '1 application', frequency: '12 hourly', duration: 'Ongoing' },
      child: sameForChildren('1 application', 1),
    }],
  },
  {
    name: 'Urea Cream', genericName: 'Urea', categories: ['topicalAgents'],
    aliases: ['Calmurid', 'Eucerin Urea'],
    instructions: 'Apply to very dry or thickened skin (heels, hands) after washing. It may sting on cracked skin.',
    routes: [{
      route: 'topical', options: ['10% cream', '25% cream'], frequencies: ['12 hourly'],
      adult: { dose: '1 application', frequency: '12 hourly', duration: 'Ongoing' },
      child: sameForChildren('1 application (10%)', 12, 'Not under 1 year.'),
    }],
  },
  {
    name: 'Salicylic Acid Ointment', genericName: 'Salicylic Acid', categories: ['topicalAgents'],
    aliases: ['Salicylic Acid'],
    instructions: 'Keratolytic: apply only to the thickened skin or wart; protect the surrounding skin with soft paraffin. Not on the face, broken skin or in diabetes with poor circulation.',
    routes: [{
      route: 'topical', options: ['2% ointment', '12% paint (warts)'], frequencies: ['12 hourly', 'Once daily'],
      adult: { dose: '1 application', frequency: '12 hourly', duration: '2 weeks' },
      child: sameForChildren('1 application', 24, 'Not under 2 years.'),
    }],
  },
  {
    name: "Whitfield's Ointment", genericName: 'Benzoic Acid-Salicylic Acid', categories: ['topicalAgents', 'antifungals'],
    aliases: ['Whitfields Ointment', 'Benzoic Acid Compound Ointment'],
    instructions: 'Apply thinly to the fungal patch and 2 cm around it; continue for 2 weeks after it clears. Can irritate: not on broken skin or the groin folds.',
    routes: [{
      route: 'topical', frequencies: ['12 hourly'],
      adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '4 weeks' },
      child: sameForChildren('Apply thinly', 24, 'Not under 2 years.'),
    }],
  },
  {
    name: 'Hydrocortisone Cream', genericName: 'Hydrocortisone (topical)', categories: ['topicalAgents'],
    aliases: ['Hydrocortisone Ointment'],
    instructions: STEROID_CREAM,
    routes: [{
      route: 'topical', options: ['0.5%', '1%', '2.5%'], frequencies: ['12 hourly', '8 hourly'],
      adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '7 days', note: 'Mild steroid: suitable for the face and skin folds.' },
      child: sameForChildren('Apply thinly', 1),
    }],
  },
  {
    name: 'Betamethasone Cream', genericName: 'Betamethasone Valerate', categories: ['topicalAgents'],
    aliases: ['Betnovate', 'Betamethasone Valerate Cream', 'Betamethasone Valerate 0.025%', 'Betnovate RD'],
    instructions: STEROID_CREAM,
    routes: [{
      route: 'topical', options: ['0.025%', '0.1%'], frequencies: ['12 hourly', 'Once daily'],
      adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '2 weeks', note: 'Potent steroid: not on the face; review after 2 weeks.' },
      child: sameForChildren('Apply thinly', 12, 'Potent steroid: not under 1 year.'),
    }],
  },
  {
    name: 'Betamethasone-Neomycin Cream', genericName: 'Betamethasone-Neomycin', categories: ['topicalAgents'],
    aliases: ['Betnovate-N'],
    instructions: STEROID_CREAM + ' For infected eczema only; 7 days.',
    routes: [{
      route: 'topical', frequencies: ['12 hourly'],
      adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '7 days' },
      child: sameForChildren('Apply thinly', 12, 'Potent steroid: not under 1 year.'),
    }],
  },
  {
    name: 'Fusidic Acid-Hydrocortisone Cream', genericName: 'Fusidic Acid-Hydrocortisone', categories: ['topicalAgents'],
    aliases: ['Fucidin H'],
    instructions: STEROID_CREAM + ' For infected eczema or dermatitis; no more than 2 weeks.',
    routes: [{
      route: 'topical', frequencies: ['8 hourly', '12 hourly'],
      adult: { dose: 'Apply thinly', frequency: '8 hourly', duration: '2 weeks' },
      child: sameForChildren('Apply thinly', 1),
    }],
  },
  {
    name: 'Mometasone Cream', genericName: 'Mometasone Furoate', categories: ['topicalAgents'],
    aliases: ['Elocon'],
    instructions: STEROID_CREAM,
    routes: [{
      route: 'topical', options: ['0.1% cream', '0.1% ointment'], frequencies: ['Once daily'],
      adult: { dose: 'Apply thinly', frequency: 'Once daily', duration: '2 weeks', note: 'Potent steroid: once a day is enough.' },
      child: sameForChildren('Apply thinly', 24, 'Not under 2 years.'),
    }],
  },
  {
    name: 'Clobetasol Cream', genericName: 'Clobetasol Propionate', categories: ['topicalAgents'],
    aliases: ['Dermovate', 'Clobetasol Ointment'],
    instructions: STEROID_CREAM + ' Very strong: no more than 50 g a week; never on the face or for skin lightening.',
    maxDaily: 'Max 50 g a week',
    routes: [{
      route: 'topical', options: ['0.05% cream', '0.05% ointment'], frequencies: ['12 hourly', 'Once daily'],
      adult: { dose: 'Apply thinly', frequency: 'Once daily', duration: '2 weeks', note: 'Very potent: max 4 weeks; review at 2 weeks.' },
      child: { avoid: true, avoidReason: 'Very potent steroid: specialist use only in children.' },
    }],
  },
  {
    name: 'Silicone Scar Gel', genericName: 'Silicone Gel', categories: ['topicalAgents'],
    aliases: ['Kelo-cote', 'Dermatix', 'Silicone Gel'],
    // Owner confirmed 21 Dec 2026: a medical device rather than a medicine; listed so scar care can be prescribed with instructions.
    instructions: 'Once the wound has fully healed (stitches out, no scab): apply a very thin layer to the clean, dry scar and let it dry; under clothes or sunscreen is fine. Use every day for at least 2–3 months.',
    routes: [{
      route: 'topical', frequencies: ['12 hourly'],
      adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '3 months' },
      child: sameForChildren('Apply thinly', 1),
    }],
  },
  {
    name: 'Potassium Permanganate Soaks', genericName: 'Potassium Permanganate', categories: ['topicalAgents'],
    aliases: ['Potassium Permanganate', 'Condy\'s Crystals'],
    instructions: 'Dissolve to a pale pink solution (1 in 10,000) — never use the crystals or tablets directly on skin or swallow them. Soak the weeping area for 10–15 minutes, then pat dry. Stains skin and nails brown.',
    routes: [{
      route: 'topical', options: ['1 in 10,000 solution'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '1 soak (1 in 10,000)', frequency: 'Once daily', duration: '5 days' },
      child: sameForChildren('1 soak (1 in 10,000)', 1),
    }],
  },
  {
    name: 'Gentian Violet', genericName: 'Crystal Violet', categories: ['topicalAgents'],
    aliases: ['Crystal Violet', 'GV Paint'],
    // Owner, 20 Dec 2026: 0.5% paint only, intact skin only (MHRA restriction: possible carcinogen).
    instructions: 'Paint thinly on the affected intact skin only; not on open wounds, the mouth or mucous membranes. Stains skin and clothes purple.',
    routes: [{
      route: 'topical', options: ['0.5% paint'], frequencies: ['12 hourly'],
      adult: { dose: '1 application', frequency: '12 hourly', duration: '5 days' },
      child: sameForChildren('1 application', 1),
    }],
  },
  // ── Ear ─────────────────────────────────────────────────────────────────
  {
    name: 'Ciprofloxacin Ear Drops', genericName: 'Ciprofloxacin (otic)', categories: ['topicalAgents'],
    aliases: ['Ciprodex', 'Ciloxan Otic'],
    instructions: EAR_DROPS + ' Safe with a perforated eardrum or grommets.',
    routes: [{
      route: 'otic', options: ['0.3% drops'], frequencies: ['12 hourly'],
      adult: { dose: '4 drops', frequency: '12 hourly', duration: '7 days' },
      child: sameForChildren('3 drops', 12, 'Not under 1 year.'),
    }],
  },
  {
    name: 'Gentamicin-Hydrocortisone Ear Drops', genericName: 'Gentamicin-Hydrocortisone', categories: ['topicalAgents'],
    aliases: ['Gentisone HC'],
    instructions: EAR_DROPS + ' Not with a perforated eardrum (risk to hearing).',
    routes: [{
      route: 'otic', frequencies: ['6 hourly', '8 hourly'],
      adult: { dose: '3 drops', frequency: '6 hourly', duration: '7 days' },
      child: sameForChildren('2 drops', 1),
    }],
  },
  {
    name: 'Sodium Bicarbonate Ear Drops', genericName: 'Sodium Bicarbonate (otic)', categories: ['topicalAgents'],
    aliases: ['Bicarbonate Ear Drops'],
    instructions: EAR_DROPS + ' To soften wax before syringing.',
    routes: [{
      route: 'otic', options: ['5% drops'], frequencies: ['8 hourly', '12 hourly'],
      adult: { dose: '3 drops', frequency: '8 hourly', duration: '5 days' },
      child: sameForChildren('2 drops', 1),
    }],
  },
  {
    name: 'Olive Oil Ear Drops', genericName: 'Olive Oil', categories: ['topicalAgents'],
    aliases: ['Olive Oil'],
    instructions: EAR_DROPS + ' To soften wax.',
    routes: [{
      route: 'otic', frequencies: ['12 hourly'],
      adult: { dose: '3 drops', frequency: '12 hourly', duration: '7 days' },
      child: sameForChildren('2 drops', 1),
    }],
  },
  // ── Eye ─────────────────────────────────────────────────────────────────
  {
    name: 'Chloramphenicol Eye Drops', genericName: 'Chloramphenicol (eye)', categories: ['eyePreparations'],
    aliases: ['Chloromycetin Eye Drops', 'Optrex Infected Eyes'],
    instructions: EYE_DROPS + ' Continue for 48 hours after the eye looks normal. Keep the bottle in the fridge; discard after the course.',
    routes: [{
      route: 'ophthalmic', options: ['0.5% drops'], frequencies: ['4 hourly', '6 hourly'],
      // Owner confirmed 21 Dec 2026: BNF allows 2-hourly for the first 48 hours; '2 hourly' is not used here because the medication chart cannot schedule it.
      adult: { dose: '1 drop', frequency: '4 hourly', duration: '5 days' },
      child: sameForChildren('1 drop', 1),
    }],
  },
  {
    name: 'Chloramphenicol Eye Ointment', genericName: 'Chloramphenicol (eye ointment)', categories: ['eyePreparations'],
    aliases: ['Chloramphenicol Ointment'],
    instructions: EYE_OINTMENT,
    routes: [{
      route: 'ophthalmic', options: ['1% ointment'], frequencies: ['At night', '8 hourly'],
      adult: { dose: '1 cm ribbon', frequency: 'At night', duration: '5 days', note: 'At night with daytime drops, or 3–4 times a day alone.' },
      child: sameForChildren('1 cm ribbon', 1),
    }],
  },
  {
    name: 'Tetracycline Eye Ointment', genericName: 'Tetracycline (eye)', categories: ['eyePreparations'],
    aliases: ['Tetracycline Ophthalmic Ointment'],
    instructions: EYE_OINTMENT,
    routes: [{
      route: 'ophthalmic', options: ['1% ointment'], frequencies: ['12 hourly', 'Once only'],
      adult: { dose: '1 cm ribbon', frequency: '12 hourly', duration: '6 weeks', note: 'Trachoma: 12 hourly for 6 weeks (or azithromycin). Bacterial conjunctivitis: 6 hourly for 5 days.' },
      child: { ...sameForChildren('1 cm ribbon', 1), note: 'Neonatal prophylaxis (once only at birth) follows the neonatal protocol.' },
    }],
  },
  {
    name: 'Ciprofloxacin Eye Drops', genericName: 'Ciprofloxacin (eye)', categories: ['eyePreparations'],
    aliases: ['Ciloxan'],
    instructions: EYE_DROPS,
    routes: [{
      route: 'ophthalmic', options: ['0.3% drops'], frequencies: ['4 hourly', '6 hourly'],
      adult: { dose: '1 drop', frequency: '4 hourly', duration: '7 days', note: 'Corneal ulcer: specialist regimen (every 15 minutes at first).' },
      child: sameForChildren('1 drop', 12, 'Not under 1 year.'),
    }],
  },
  {
    name: 'Ofloxacin Eye Drops', genericName: 'Ofloxacin (eye)', categories: ['eyePreparations'],
    aliases: ['Exocin'],
    instructions: EYE_DROPS,
    routes: [{
      route: 'ophthalmic', options: ['0.3% drops'], frequencies: ['4 hourly', '6 hourly'],
      adult: { dose: '1 drop', frequency: '6 hourly', duration: '7 days', note: 'Max 10 days.' },
      child: sameForChildren('1 drop', 12, 'Not under 1 year.'),
    }],
  },
  {
    name: 'Moxifloxacin Eye Drops', genericName: 'Moxifloxacin (eye)', categories: ['eyePreparations'],
    aliases: ['Vigamox'],
    instructions: EYE_DROPS,
    routes: [{
      route: 'ophthalmic', options: ['0.5% drops'], frequencies: ['8 hourly'],
      adult: { dose: '1 drop', frequency: '8 hourly', duration: '7 days' },
      child: sameForChildren('1 drop', 1),
    }],
  },
  {
    name: 'Gentamicin Eye Drops', genericName: 'Gentamicin (eye)', categories: ['eyePreparations'],
    aliases: ['Genticin Eye Drops'],
    instructions: EYE_DROPS,
    routes: [{
      route: 'ophthalmic', options: ['0.3% drops'], frequencies: ['4 hourly', '6 hourly'],
      adult: { dose: '1 drop', frequency: '6 hourly', duration: '7 days' },
      child: sameForChildren('1 drop', 1),
    }],
  },
  {
    name: 'Tobramycin Eye Drops', genericName: 'Tobramycin (eye)', categories: ['eyePreparations'],
    aliases: ['Tobrex'],
    instructions: EYE_DROPS,
    routes: [{
      route: 'ophthalmic', options: ['0.3% drops'], frequencies: ['4 hourly', '6 hourly'],
      adult: { dose: '1 drop', frequency: '4 hourly', duration: '7 days' },
      child: sameForChildren('1 drop', 12, 'Not under 1 year.'),
    }],
  },
  {
    name: 'Aciclovir Eye Ointment', genericName: 'Aciclovir (eye)', categories: ['eyePreparations'],
    aliases: ['Zovirax Eye Ointment'],
    instructions: EYE_OINTMENT + ' Continue for at least 3 days after healing.',
    routes: [{
      route: 'ophthalmic', options: ['3% ointment'], frequencies: ['4 hourly'],
      adult: { dose: '1 cm ribbon', frequency: '4 hourly', duration: '7 days', note: 'Herpes simplex keratitis: 5 times a day while awake (4 hourly), ophthalmology review.' },
      child: sameForChildren('1 cm ribbon', 1),
    }],
  },
  {
    name: 'Prednisolone Eye Drops', genericName: 'Prednisolone (eye)', categories: ['eyePreparations'],
    aliases: ['Pred Forte', 'Predsol Eye Drops'],
    instructions: EYE_DROPS + ' Shake well. Do not stop suddenly after long use; never for a red eye without an eye examination (can worsen herpes and raise eye pressure).',
    routes: [{
      route: 'ophthalmic', options: ['0.5% drops', '1% drops'], frequencies: ['6 hourly', '4 hourly', '8 hourly'],
      adult: { dose: '1 drop', frequency: '6 hourly', duration: '2 weeks', note: 'Post-operative / uveitis: ophthalmologist taper.' },
      child: sameForChildren('1 drop', 1),
    }],
  },
  {
    name: 'Dexamethasone Eye Drops', genericName: 'Dexamethasone (eye)', categories: ['eyePreparations'],
    aliases: ['Maxidex'],
    instructions: EYE_DROPS + ' Shake well. Never for a red eye without an eye examination.',
    routes: [{
      route: 'ophthalmic', options: ['0.1% drops'], frequencies: ['6 hourly', '4 hourly'],
      adult: { dose: '1 drop', frequency: '6 hourly', duration: '2 weeks' },
      child: sameForChildren('1 drop', 1),
    }],
  },
  {
    name: 'Dexamethasone-Neomycin-Polymyxin Eye Drops', genericName: 'Dexamethasone-Neomycin-Polymyxin B', categories: ['eyePreparations'],
    aliases: ['Maxitrol'],
    instructions: EYE_DROPS + ' Shake well. Short courses only.',
    routes: [{
      route: 'ophthalmic', frequencies: ['6 hourly', '4 hourly'],
      adult: { dose: '1 drop', frequency: '6 hourly', duration: '7 days' },
      child: sameForChildren('1 drop', 24, 'Not under 2 years.'),
    }],
  },
  {
    name: 'Betamethasone-Neomycin Eye Drops', genericName: 'Betamethasone-Neomycin (eye)', categories: ['eyePreparations'],
    aliases: ['Betnesol-N'],
    instructions: EYE_DROPS + ' Short courses only; never for a red eye without an eye examination.',
    routes: [{
      route: 'ophthalmic', frequencies: ['6 hourly', '4 hourly'],
      adult: { dose: '1 drop', frequency: '6 hourly', duration: '7 days' },
      child: sameForChildren('1 drop', 12, 'Not under 1 year.'),
    }],
  },
  {
    name: 'Timolol Eye Drops', genericName: 'Timolol (eye)', categories: ['eyePreparations'],
    aliases: ['Timoptol'],
    instructions: EYE_DROPS + ' Press on the inner corner of the eye for 2 minutes to reduce effects on the heart and lungs. Tell the doctor about asthma or a slow heart.',
    routes: [{
      route: 'ophthalmic', options: ['0.25% drops', '0.5% drops'], frequencies: ['12 hourly'],
      adult: { dose: '1 drop', frequency: '12 hourly', duration: 'Ongoing', note: 'Avoid in asthma, COPD, heart block or bradycardia.' },
      child: { avoid: true, avoidReason: 'Glaucoma in children: specialist only.' },
    }],
  },
  {
    name: 'Latanoprost Eye Drops', genericName: 'Latanoprost', categories: ['eyePreparations'],
    aliases: ['Xalatan'],
    instructions: EYE_DROPS + ' Use once in the evening. It can darken the iris and lengthen the eyelashes. Keep unopened bottles in the fridge.',
    routes: [{
      route: 'ophthalmic', options: ['0.005% drops'], frequencies: ['At night'],
      adult: { dose: '1 drop', frequency: 'At night', duration: 'Ongoing' },
      child: { avoid: true, avoidReason: 'Glaucoma in children: specialist only.' },
    }],
  },
  {
    name: 'Brimonidine Eye Drops', genericName: 'Brimonidine Tartrate', categories: ['eyePreparations'],
    aliases: ['Alphagan'],
    instructions: EYE_DROPS + ' Can cause tiredness or drowsiness.',
    routes: [{
      route: 'ophthalmic', options: ['0.2% drops'], frequencies: ['12 hourly'],
      adult: { dose: '1 drop', frequency: '12 hourly', duration: 'Ongoing' },
      child: { avoid: true, avoidReason: 'Not under 2 years (breathing problems); older children specialist only.' },
    }],
  },
  {
    name: 'Pilocarpine Eye Drops', genericName: 'Pilocarpine', categories: ['eyePreparations'],
    aliases: ['Isopto Carpine'],
    instructions: EYE_DROPS + ' Vision may be dim, especially at night: take care driving.',
    routes: [{
      route: 'ophthalmic', options: ['1% drops', '2% drops', '4% drops'], frequencies: ['6 hourly', '8 hourly'],
      adult: { dose: '1 drop', frequency: '6 hourly', duration: 'Ongoing', note: 'Acute angle closure: specialist regimen with acetazolamide.' },
    }],
  },
  {
    name: 'Acetazolamide', genericName: 'Acetazolamide', categories: ['eyePreparations'],
    aliases: ['Diamox'],
    instructions: 'Take with food; drink plenty of fluids. Tingling of the fingers and a metallic taste are common. Not if allergic to sulfonamide ("sulfa") medicines. Report a sore throat, rash or kidney pain.',
    renal: 'Avoid if eGFR is under 10; reduce the dose and lengthen the interval below 50.',
    routes: [
      {
        route: 'oral', options: ['250 mg', '250 mg SR'], frequencies: ['6 hourly', '8 hourly', '12 hourly'],
        adult: { dose: '250 mg', frequency: '6 hourly', duration: '7 days', maxDaily: '1 g', note: 'Glaucoma (short-term before surgery); altitude sickness 125 mg 12 hourly.' },
        child: { weight: { unit: 'mg', perKg: 5, maxPerDose: 250, maxPerDay: 750, round: 25 }, frequency: '8 hourly', duration: '7 days' },
      },
      {
        route: 'intravenous', frequencies: ['Once only', '8 hourly'],
        adult: { dose: '500 mg', frequency: 'Once only', duration: '1 day', maxDaily: '1 g', note: 'Acute angle-closure glaucoma, then oral.' },
        child: { weight: { unit: 'mg', perKg: 5, maxPerDose: 500, maxPerDay: 750, round: 25 }, frequency: '8 hourly', duration: '1 day' },
      },
    ],
  },
  {
    name: 'Atropine Eye Drops', genericName: 'Atropine Sulfate (eye)', categories: ['eyePreparations'],
    aliases: ['Atropine Eye Ointment'],
    instructions: EYE_DROPS + ' Blurs vision and makes the eye sensitive to light for up to 7–14 days: wear sunglasses; do not drive. Keep away from children (poisonous if swallowed).',
    routes: [{
      route: 'ophthalmic', options: ['0.5% drops', '1% drops'], frequencies: ['12 hourly', '8 hourly'],
      adult: { dose: '1 drop', frequency: '12 hourly', duration: '7 days', note: 'Uveitis: cycloplegia as directed by the ophthalmologist.' },
      child: { ...sameForChildren('1 drop (0.5%)', 3, 'Not under 3 months.'), note: 'Refraction: 12 hourly for 3 days before the test.' },
    }],
  },
  {
    name: 'Cyclopentolate Eye Drops', genericName: 'Cyclopentolate', categories: ['eyePreparations'],
    aliases: ['Mydrilate'],
    instructions: EYE_DROPS + ' Blurs vision and enlarges the pupil for up to 24 hours: do not drive.',
    routes: [{
      route: 'ophthalmic', options: ['0.5% drops', '1% drops'], frequencies: ['Once only', '8 hourly'],
      adult: { dose: '1 drop (1%)', frequency: 'Once only', duration: '1 day', note: 'Refraction / examination; uveitis 2–4 times a day.' },
      child: { ...sameForChildren('1 drop (0.5%)', 3, 'Not under 3 months.') },
    }],
  },
  {
    name: 'Tropicamide Eye Drops', genericName: 'Tropicamide', categories: ['eyePreparations'],
    aliases: ['Mydriacyl'],
    instructions: EYE_DROPS + ' Blurs vision for 4–6 hours: do not drive until it clears.',
    routes: [{
      route: 'ophthalmic', options: ['0.5% drops', '1% drops'], frequencies: ['Once only', 'PRN'],
      adult: { dose: '1 drop', frequency: 'Once only', duration: '1 day', note: 'For examination of the back of the eye.' },
      child: sameForChildren('1 drop (0.5%)', 1),
    }],
  },
  {
    name: 'Tetracaine Eye Drops', genericName: 'Tetracaine (Amethocaine)', categories: ['eyePreparations'],
    aliases: ['Amethocaine Eye Drops', 'Minims Tetracaine'],
    instructions: 'Clinician use, for examination or removal of a foreign body. The eye is numb for about 30 minutes: do not rub it; protect it (a pad if needed). Never given to take home.',
    routes: [{
      route: 'ophthalmic', options: ['0.5% drops', '1% drops'], frequencies: ['Once only'],
      adult: { dose: '1 drop', frequency: 'Once only', duration: '1 day' },
      child: sameForChildren('1 drop', 1),
    }],
  },
  {
    name: 'Ketotifen Eye Drops', genericName: 'Ketotifen (eye)', categories: ['eyePreparations'],
    aliases: ['Zaditen'],
    instructions: EYE_DROPS + ' For allergic (itchy) eyes; works best used every day through the season.',
    routes: [{
      route: 'ophthalmic', options: ['0.025% drops'], frequencies: ['12 hourly'],
      adult: { dose: '1 drop', frequency: '12 hourly', duration: '2 weeks' },
      child: sameForChildren('1 drop', 36, 'Not under 3 years.'),
    }],
  },
  {
    name: 'Sodium Cromoglicate Eye Drops', genericName: 'Sodium Cromoglicate (eye)', categories: ['eyePreparations'],
    aliases: ['Opticrom', 'Sodium Cromoglycate Eye Drops'],
    instructions: EYE_DROPS + ' For allergic conjunctivitis (including vernal "Apollo-season" allergy): use regularly to prevent symptoms.',
    routes: [{
      route: 'ophthalmic', options: ['2% drops'], frequencies: ['6 hourly'],
      adult: { dose: '1 drop', frequency: '6 hourly', duration: '1 month' },
      child: sameForChildren('1 drop', 1),
    }],
  },
  {
    name: 'Artificial Tears', genericName: 'Hypromellose', categories: ['eyePreparations'],
    aliases: ['Hypromellose Eye Drops', 'Tears Naturale', 'Carbomer Eye Gel'],
    instructions: 'Lubricant for dry eyes: use as often as needed. ' + EYE_DROPS,
    routes: [{
      route: 'ophthalmic', options: ['0.3% drops', '0.5% drops'], frequencies: ['PRN', '4 hourly', '6 hourly'],
      adult: { dose: '1 drop', frequency: '6 hourly', duration: 'Ongoing' },
      child: sameForChildren('1 drop', 1),
    }],
  },
  // ── Batch 1 (Dec 2026): from the formulary's medicines with no dosing. Owner review: docs/dosing-review/batch-1.md
  {
    name: 'Sodium Chloride 0.9% Irrigation', genericName: 'Sodium Chloride 0.9% (Irrigation)', categories: ['topicalAgents'],
    aliases: ['Normal Saline Irrigation', 'Saline Irrigation', 'Normasol', 'Irriclens'],
    instructions: 'For cleaning wounds only, never for injection. Warm to body temperature, irrigate gently, then dry the skin around the wound. Single use: throw away what is left once opened.',
    routes: [{
      route: 'topical', options: ['100 mL', '500 mL', '1000 mL'], frequencies: ['Once daily', '12 hourly', 'PRN'],
      adult: { dose: '1 application (irrigate the wound)', frequency: 'Once daily', duration: '7 days', note: 'At each dressing change.' },
      child: sameForChildren('1 application (irrigate the wound)', 1),
    }],
  },
  {
    name: 'Betamethasone-Fusidic Acid Cream', genericName: 'Betamethasone Valerate-Fusidic Acid', categories: ['topicalAgents'],
    aliases: ['Fucicort', 'Betamethasone/Fusidic Acid'],
    instructions: STEROID_CREAM + ' A potent steroid with an antibiotic: for infected eczema or dermatitis; no more than 2 weeks. Not on the face.',
    routes: [{
      route: 'topical', frequencies: ['12 hourly', '8 hourly'],
      // No child dose entered (potent steroid): check the BNFc.
      adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '2 weeks' },
    }],
  },
  {
    name: 'Hydrocortisone-Miconazole Cream', genericName: 'Hydrocortisone-Miconazole', categories: ['topicalAgents', 'antifungals'],
    aliases: ['Daktacort', 'Hydrocortisone/Miconazole'],
    instructions: STEROID_CREAM + ' For a fungal skin infection with inflammation (skin folds, intertrigo, nappy area); no more than 7 days.',
    routes: [{
      route: 'topical', frequencies: ['12 hourly', '8 hourly'],
      adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '7 days' },
      // Owner confirmed 21 Dec 2026: BNFc, same as adults (2–3 times a day, max 7 days).
      child: sameForChildren('Apply thinly', 1),
    }],
  },
  {
    name: 'Hydrocortisone-Clotrimazole Cream', genericName: 'Hydrocortisone-Clotrimazole', categories: ['topicalAgents', 'antifungals'],
    aliases: ['Canesten HC', 'Hydrocortisone/Clotrimazole'],
    instructions: STEROID_CREAM + ' For a fungal skin infection with inflammation; no more than 7 days.',
    routes: [{
      route: 'topical', frequencies: ['12 hourly'],
      adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '7 days' },
      // Owner confirmed 21 Dec 2026: BNFc, same as adults (twice a day, max 7 days).
      child: sameForChildren('Apply thinly', 1),
    }],
  },
  // ── Batch 2 (Dec 2026): docs/dosing-review/batch-2.md ───────────────────
  {
    name: 'Proprietary Emollient', genericName: 'Emollient cream or ointment (proprietary)', categories: ['topicalAgents'],
    aliases: ['Cetomacrogol Cream', 'Diprobase', 'Doublebase', 'Hydromol', 'Epaderm', 'Cetraben', 'E45', 'Aveeno'],
    instructions: 'Smooth (do not rub) a generous amount onto the skin in the direction of hair growth, as often as needed; also as a soap substitute. Keep away from flames: dressings and clothes with emollient burn easily.',
    routes: [{
      route: 'topical', frequencies: ['8 hourly', 'PRN'],
      adult: { dose: '1 application', frequency: '8 hourly', duration: 'Ongoing', note: 'Apply liberally and often (at least 3–4 times a day for dry skin or eczema): ointments for very dry skin, creams or lotions by day.' },
      child: sameForChildren('1 application', 1),
    }],
  },
  {
    name: 'Clobetasone Butyrate', genericName: 'Clobetasone Butyrate 0.05%', categories: ['topicalAgents'],
    aliases: ['Clobetasone Butyrate 0.05%', 'Eumovate'],
    instructions: STEROID_CREAM,
    routes: [{
      route: 'topical', frequencies: ['12 hourly', 'Once daily'],
      adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '2 weeks', note: 'Moderately potent steroid: 1–2 times a day; review after 2 weeks.' },
      child: sameForChildren('Apply thinly', 12, 'Under 1 year: use a mild steroid (hydrocortisone) unless a specialist advises.'),
    }],
  },
  {
    name: 'Betamethasone Dipropionate Cream', genericName: 'Betamethasone Dipropionate 0.05%', categories: ['topicalAgents'],
    aliases: ['Betamethasone Dipropionate 0.05%', 'Diprosone'],
    instructions: STEROID_CREAM,
    routes: [{
      route: 'topical', frequencies: ['12 hourly', 'Once daily'],
      adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '2 weeks', note: 'Potent steroid: 1–2 times a day; not on the face or skin folds; review after 2 weeks.' },
    }],
  },
  {
    name: 'Retapamulin', genericName: 'Retapamulin 1%', categories: ['topicalAgents'],
    aliases: ['Retapamulin Ointment', 'Altargo'],
    instructions: WOUND_ANTIBIOTIC + ' Not inside the nose or mouth.',
    routes: [{
      route: 'topical', frequencies: ['12 hourly'],
      adult: { dose: '1 application', frequency: '12 hourly', duration: '5 days', note: 'Impetigo, or small infected lacerations and wounds: up to 100 cm² (children: 2% of body surface). Review if no better after 2–3 days.' },
      child: sameForChildren('1 application', 9, 'Not under 9 months.'),
    }],
  },
  {
    name: 'Polyhexanide Wound Solution', genericName: 'Polyhexanide with Betaine', categories: ['topicalAgents'],
    aliases: ['Polyhexanide Solution', 'Prontosan'],
    instructions: 'At each dressing change, soak or irrigate the wound and the skin around it (for sloughy wounds, leave soaked gauze on for 10–15 minutes); no need to rinse off. Not on cartilage, in the eye or ear, or into body cavities.',
    routes: [{
      route: 'topical', frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '1 application (cleanse the wound)', frequency: 'Once daily', duration: '14 days', note: 'At each dressing change. A wound-cleansing device: no BNF dose (manufacturer\'s instructions).' },
      // Decided 7 Dec 2026 (owner accepted Claude's recommendation): children the same topical use as adults.
      child: sameForChildren('1 application (cleanse the wound)', 1),
    }],
  },
  {
    name: 'Collagenase Ointment', genericName: 'Collagenase Clostridiopeptidase A', categories: ['topicalAgents'],
    aliases: ['Santyl', 'Iruxol Mono'],
    instructions: 'Clean the wound with saline first (silver and some antiseptics stop it working). Apply a 2 mm layer to the wound bed only, once a day, and cover; protect the skin around the wound.',
    routes: [{
      route: 'topical', frequencies: ['Once daily'],
      adult: { dose: '1 application (2 mm layer to the wound bed)', frequency: 'Once daily', duration: '14 days', note: 'Enzymatic debridement: stop when the wound bed is clean and granulating. US prescribing information (Santyl); not a BNF product.' },
    }],
  },
];
