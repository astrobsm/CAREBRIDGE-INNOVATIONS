/**
 * Patient-facing strings for the clerking treatment plan (stage 5), part of
 * the one locale table (en.ts `plan`). Same rules as en.ts: plain words, no
 * scores, no clinical shorthand, second person. Nothing about safeguarding,
 * mental health or substance use: the patient copy may be read by others.
 */

const WOUND_WARNING = [
  'The wound becomes more painful, red, hot or swollen, or starts to smell bad.',
  'Pus or a lot of fluid comes out of the wound.',
  'You have a fever, feel shivery, or feel unwell.',
  'The skin around the wound turns dark or black.',
];

/** A child's dose on the patient copy: the dose worked out for the child, or the prescription. */
const forChild = (dose?: string | null) => dose || 'the dose your doctor has written for your child\'s weight';

export const planEn = {
  copy: {
    title: 'YOUR TREATMENT PLAN',
    intro: 'This is your copy of the plan we agreed with you. It explains what we found, the tests we have asked for and why, your medicines, the treatment options, what we talked about, when to get help, and your follow-up dates. Please keep it and bring it to every visit.',
    footer: 'Your copy. Keep it safe and contact the clinic with any questions.',
    fileName: (name: string, date: string) => `treatment-plan-${name}-${date}.pdf`,
    sections: {
      diagnosis: 'What we found',
      tests: 'Your tests and why we need them',
      results: 'Your test results',
      medicines: 'Your medicines and how to take them',
      food: 'Eating to heal',
      options: 'Your treatment options',
      counselling: 'What we talked about',
      warning: 'Get help straight away if',
      followUp: 'Your follow-up visits',
    },
    noTests: 'No tests are needed at the moment.',
    noMedicines: 'No new medicines were started at this visit.',
    resultsIntro: 'Your doctor will explain what your results mean for you.',
    followUpNone: 'Your doctor will tell you when to come back.',
    followUpLine: (date: string, purpose: string) => `${date}: ${purpose}`,
    followUpUndated: (when: string, purpose: string) => `${when}: ${purpose}`,
    contactLine: 'Contact the clinic, or go to the nearest emergency department.',
    foodLine: (kcal: string | null, protein: string | null, fluid: string | null) =>
      [kcal && `Aim for about ${kcal} of food energy a day`, protein && `about ${protein} of protein a day`, fluid && `and about ${fluid} of fluid a day`]
        .filter(Boolean).join(', ') + '.',
    foods: 'Foods that help: eggs, beans and moi moi, fish (including crayfish and stockfish), chicken, milk, groundnuts and soya.',
    drink: 'If you are not eating well, a high-protein drink between meals helps.',
    generalWarning: [
      'You have a fever or feel hot and shivery.',
      'Pain is getting worse instead of better.',
      'You feel very unwell, faint or breathless.',
    ],
  },

  /** Why each test is done, in plain words (keyed by the protocol / template test id). */
  tests: {
    fbc: 'Full blood count: checks for low blood (anaemia) and signs of infection.',
    esr_crp: 'ESR and CRP: measure inflammation and infection.',
    glucose_hba1c: 'Blood sugar and HbA1c: check for diabetes and how well it is controlled.',
    eucr: 'Kidney tests: check how well your kidneys are working.',
    lft_albumin: 'Liver tests and albumin: check your liver and general health.',
    iron_studies: 'Iron tests: check whether your body is short of iron.',
    zinc: 'Zinc level, taken in the morning before you eat: zinc helps wounds close.',
    vitamin_d: 'Vitamin D level: low vitamin D is common and affects healing.',
    hiv: 'HIV test, only with your agreement: some infections slow healing and change the treatment.',
    genotype: 'Genotype test: sickle cell disease can cause ulcers and slow healing.',
    urinalysis: 'Urine test: checks for sugar, protein and infection.',
    nutrition_screen: 'Weight, height and arm measurement: to check your nutrition.',
    wound_baseline: 'Measuring and photographing your wound, so we can see it heal.',
    culture: 'A sample from deep in the wound to find the germ and choose the right antibiotic.',
    blood_culture: 'A blood test to look for germs in the blood.',
    xray: 'An X-ray to look at the bone.',
    abpi: 'A blood-flow test of the legs, before any tight bandaging.',
    duplex: 'A scan of the leg veins.',
    biopsy: 'A small piece of tissue sent to the laboratory to find out exactly what it is.',
    vasculitis: 'Blood and urine tests for inflammation of the blood vessels.',
    minerals: 'Blood minerals (magnesium, phosphate and calcium).',
    b12_folate: 'Vitamin B12 and folate levels.',
    copper: 'Copper level, checked when zinc is taken for a long time.',
    thyroid: 'A thyroid blood test.',
    child_growth: 'Weight and height on a growth chart, and stool and malaria tests if needed.',
    ultrasound: 'An ultrasound scan.',
    mri: 'An MRI scan, if available, to see the deeper tissues.',
    ct: 'A CT scan: a detailed X-ray scan of the bones and the inside of the body.',
    ecg: 'A heart tracing (ECG).',
    nerve_test: 'A nerve test, to see how much the nerve is squeezed.',
    hormones: 'Hormone blood tests, to look for a cause.',
    breast_imaging: 'A breast scan (ultrasound, and a mammogram if you are older).',
    filaria: 'A blood test for filaria (a worm infection that can block lymph drainage).',
    fbc_preop: 'Full blood count: checks the blood count before the operation.',
    genotype_preop: 'Genotype test: sickle cell status matters for a safe anaesthetic and operation.',
    g6pd: 'G6PD blood test: shows whether some medicines could break down your red blood cells.',
    cytology: 'A small needle sample of the lump, looked at under the microscope.',
    frozen_section: 'A quick tissue check during the operation, so the surgeon knows the edges are clear.',
    tissue_stains: 'Extra laboratory tests on the tissue sample to find out exactly what it is.',
    sentinel_node: 'A test of the nearest lymph gland, to see whether the growth has spread.',
    syndrome_screen: 'A check of the heart, kidneys, spine or other parts of the body, as some children have other differences.',
    // Specialty audit batch 3 (general surgery).
    pregnancy_test: 'A pregnancy test, needed before some scans, medicines and operations.',
    hpylori: 'A test for a stomach germ (H. pylori) that causes ulcers.',
    fit: 'A stool test that looks for hidden blood.',
    laryngoscopy: 'A check of the voice box with a small camera, before a thyroid operation.',
  },

  /**
   * Medicine lines for the patient copy, in plain words (owner decision
   * 2026-11-27): the medicine, how many and what strength, how often, for how
   * long, and one key tip. No "elemental", no "e.g." product notes, no mg/kg
   * working: a child's line shows only the dose worked out for the child (or
   * says the doctor has written it, when the weight is not recorded). The
   * clinician copy keeps the full protocol wording. Keyed by medicine.
   */
  medicines: {
    multivitamin: (k: { child: boolean }) => k.child
      ? 'Children\'s multivitamin – give the dose for your child\'s age written on the label, once a day, until the wound has healed and your child is eating well.'
      : 'Multivitamin with minerals – take 1 tablet once a day until the wound has healed and you are eating well.',
    antenatal: () => 'Antenatal vitamins with folic acid – take 1 dose once a day, as written on the pack, through your pregnancy. Do not take any other vitamin A supplement.',
    vitamin_c: (k: { child: boolean; dose?: string | null }) => k.child
      ? `Vitamin C – give ${forChild(k.dose)} once a day until the wound has healed.`
      : 'Vitamin C tablet – take 500 mg once a day (or 250 mg twice a day) until the wound has healed. Tell us if you have ever had kidney stones.',
    zinc: (k: { child: boolean; dose?: string | null }) => k.child
      ? `Zinc – give ${forChild(k.dose)} once a day with food for 8–12 weeks. Do not give it at the same time as iron.`
      : 'Zinc tablet – take 1 tablet (50 mg) once a day with food for 8–12 weeks. Do not take it at the same time as your iron tablet.',
    iron: (k: { child: boolean; dose?: string | null; severe?: boolean }) => k.child
      ? `Iron – give ${forChild(k.dose)} ${k.severe ? 'a day' : 'once a day'} until 3 months after your child's blood count is back to normal. Keep it out of children's reach: too much iron is dangerous.`
      : 'Iron tablet – take 1 tablet (ferrous sulphate 200 mg) once a day or every other day, until 3 months after your blood count is back to normal. Take it with orange juice, not with tea, milk or antacids.',
    folic_acid: (k: { child: boolean; dose?: string | null; continuous: boolean }) =>
      `Folic acid${k.child ? '' : ' tablet'} – ${k.child ? `give ${forChild(k.dose)}` : 'take 5 mg'} once a day${k.continuous ? ', every day, for as long as your doctor tells you. Keep taking it even when you feel well.' : k.child ? ' for as long as your doctor tells you.' : ' for 4 months.'}`,
    vitamin_d: (k: { child: boolean; dose?: string | null; then?: string | null }) => k.child
      ? `Vitamin D3 – give ${forChild(k.dose)} once a day for 12 weeks${k.then ? `, then ${k.then} once a day` : ''}. Give it with milk or other calcium-rich food if your child eats little.`
      : 'Vitamin D3 – take 50,000 units once a week for 8 weeks, then 800 to 2,000 units once a day. Tell us if you have kidney stones.',
    b12: (k: { child: boolean }) => k.child
      ? 'Vitamin B12 injection (1 mg) – given in the clinic, with advice from a children\'s specialist.'
      : 'Vitamin B12 injection (1 mg) – given in the clinic three times a week for 2 weeks, then once every 3 months. Please keep every appointment.',
    vitamin_a: () => 'Vitamin A – take 10,000 to 25,000 units once a day for 10 to 14 days only. Do not take it if you are or could be pregnant.',
    arginine: () => 'Arginine nutrition drink – take the amount of the special drink that gives about 4.5 g of arginine a day, while the pressure sore is open.',
    paracetamol: (k: { child: boolean; dose?: string | null; light?: boolean }) => k.child
      ? `Paracetamol – give ${forChild(k.dose)} every 6 hours when needed for pain. Do not give more than 4 doses in 24 hours.`
      : k.light
        ? 'Paracetamol 500 mg tablets – take 1 or 2 tablets (500 mg to 1 g) every 6 hours when needed for pain. Do not take more than 6 tablets (3 g) in 24 hours.'
        : 'Paracetamol 500 mg tablets – take 2 tablets (1 g) every 6 hours when needed for pain. Do not take more than 8 tablets (4 g) in 24 hours.',
    ibuprofen: (k: { child: boolean; dose?: string | null }) => k.child
      ? `Ibuprofen – give ${forChild(k.dose)} every 8 hours with food when needed for pain. Do not give it if your child is not drinking or is being sick.`
      : 'Ibuprofen tablet – take 1 tablet (400 mg) three times a day with food when needed for pain. Stop it and tell us if you get stomach pain or black stools.',
    coamoxiclav: (k: { child: boolean; dose?: string | null; duration: string }) =>
      `Co-amoxiclav antibiotic – ${k.child ? `give ${forChild(k.dose)}` : 'take 1 tablet (625 mg)'} three times a day ${k.duration}. Finish the course, even if the wound looks better.`,
    clindamycin: (k: { child: boolean; dose?: string | null; duration: string; drip?: boolean }) => k.drip
      ? `Clindamycin antibiotic – given by drip in hospital at first, then by mouth, ${k.duration}. Tell us straight away if you get bad diarrhoea.`
      : `Clindamycin antibiotic – ${k.child ? `give ${forChild(k.dose)}` : `take ${k.dose || 'the dose on your prescription'}`} four times a day (every 6 hours) ${k.duration}. Tell us straight away if you get bad diarrhoea.`,
    flucloxacillin: (k: { child: boolean; dose?: string | null; duration: string; drip?: boolean }) => k.drip
      ? `Flucloxacillin antibiotic – given by drip in hospital at first, then by mouth, ${k.duration}. Finish the course, even if the skin looks better.`
      : `Flucloxacillin antibiotic – ${k.child ? `give ${forChild(k.dose)}` : 'take 1 or 2 capsules (500 mg to 1 g)'} four times a day (every 6 hours) ${k.duration}. ${k.child ? 'Give' : 'Take'} it on an empty stomach, 1 hour before food.`,
    dripAntibiotic: () => 'Antibiotics by drip – given into a vein in hospital. We choose the medicine from the wound sample and review it after 2 to 3 days.',
    doxycycline: () => 'Doxycycline – take 200 mg once a day for 6 weeks. Swallow it with a full glass of water while sitting or standing.',
    cellulitisPrevention: (k: { penicillinAllergy: boolean }) => k.penicillinAllergy
      ? 'Erythromycin tablet – take 250 mg twice a day, every day, to prevent skin infections. We will review it after 6 to 12 months.'
      : 'Penicillin V tablet – take 250 mg twice a day, every day, to prevent skin infections. Take it 1 hour before food. We will review it after 6 to 12 months.',
    clotrimazole: () => 'Clotrimazole 1% cream – rub a thin layer between the toes twice a day for 2 to 4 weeks. Dry well between the toes before you put it on.',
    tetanus: () => 'Tetanus vaccine – one injection (0.5 mL) given in the clinic. Ask us to update your vaccination card.',
    rabies: () => 'Rabies vaccine – a course of injections given in the clinic, starting today, then on days 3 and 7 (and later as we tell you), with an injection into and around the wound. Do not miss any dose.',
    propranolol: (k: { start?: string | null }) =>
      `Propranolol liquid – ${k.start ? `start with ${k.start}` : 'give the dose written on the prescription'} twice a day with a feed or food; we increase the dose at the review visits. Do not give it if your baby is not feeding or is being sick.`,
  },

  wound: {
    monitoring: 'We will measure and photograph your wound at every visit, the same way each time.',
    week4: 'At about 4 weeks we check whether the wound is shrinking well. If it is not, we look again for the cause and change the plan.',
    warning: WOUND_WARNING,
    followUp: {
      twoWeeks: 'Wound check: we measure and photograph the wound to see how it is healing',
      week4: 'Wound check at 4 weeks: is the wound shrinking well enough?',
      bloods: 'Repeat blood tests',
      zinc: 'Repeat zinc level; we stop zinc once the wound has healed',
    },
  },

  conditions: {
    syndactyly: {
      name: 'Syndactyly (fingers or toes joined together)',
      about: 'Some fingers or toes did not separate fully before birth. It is common, it is not caused by anything the parents did, and it can be treated with an operation.',
      options: {
        release: 'An operation to separate the fingers, usually with a small skin graft (skin from a hidden area such as the groin) to line the new web space.',
      },
      counselling: [
        'The best time for the operation is usually between 12 and 18 months of age. Fingers at the edge of the hand (thumb and index, ring and little) are often separated earlier, from about 6 months, so they do not pull the growing fingers crooked.',
        'Only one side of a finger is separated at a time, so more than one operation may be needed.',
        'After the operation the hand is kept in a bulky dressing or cast for about 2 to 3 weeks. Keep it clean and dry.',
        'As your child grows, the new web can creep forward, and a small further operation is sometimes needed later.',
        'An X-ray may be needed if the bones are joined.',
        'We will also check the rest of the body, as some children have other differences that need attention.',
      ],
      warning: ['After the operation: the fingers become cold, pale or blue, the dressing gets wet, smells bad, or your child has a fever.'],
    },
    polydactyly: {
      name: 'Polydactyly (an extra finger or toe)',
      about: 'An extra finger or toe formed before birth. It is common and often runs in families.',
      options: {
        excision: 'A small operation to remove the extra finger or toe, with stitches that dissolve.',
        reconstruction: 'For an extra thumb, an operation to remove the extra part and rebuild the remaining thumb so it is straight and stable, usually around 1 year of age.',
      },
      counselling: [
        'Tying a thread around the extra finger is not recommended: it can leave a painful bump or cause infection.',
        'A small extra finger on the little-finger side, on a thin stalk, can be removed in a short day-case operation.',
        'An extra thumb needs a more careful operation to make the remaining thumb stable and straight.',
        'Some children need X-rays to see the bones before the operation.',
      ],
      warning: ['After the operation: bleeding that does not stop with pressure, a fever, or the wound smells bad.'],
    },
    congenital_hand: {
      name: 'A difference in how the hand formed',
      about: 'Your child\'s hand formed differently before birth. Every hand is different, and we plan treatment around how your child uses the hand.',
      options: {
        reconstruction: 'An operation may be offered to improve how the hand works, for example widening the space between the thumb and index finger or closing a cleft, usually in the first 1 to 2 years.',
      },
      counselling: [
        'Many children with a hand difference adapt very well and use the hand for most tasks.',
        'Any operation is planned for function first; appearance is also considered.',
        'We will examine the other hand, the feet and the rest of the body, and may ask for X-rays.',
        'A family assessment may be offered, as some hand differences run in families.',
      ],
      warning: [],
    },
    trigger_finger: {
      name: 'Trigger finger (a finger that catches or locks)',
      about: 'The tendon that bends the finger is catching in a tight tunnel at the base of the finger. It is common and can be treated.',
      options: {
        splint: 'A small splint worn at night to rest the finger.',
        injection: 'A steroid injection into the tunnel at the base of the finger. It helps many people, and a second injection can be given if needed.',
        release: 'A short operation under local anaesthetic to open the tight tunnel, if injections do not work or the finger stays locked.',
      },
      counselling: [
        'Many trigger fingers settle with a splint or an injection.',
        'If you have diabetes, an injection can raise your blood sugar for a few days: check it more often.',
        'After an operation, move the finger gently from the first day.',
        'In young children a trigger thumb is different: we may watch it for a while before deciding on an operation.',
      ],
      warning: [],
    },
    dupuytren: {
      name: 'Dupuytren\'s disease (tight bands in the palm)',
      about: 'Thickened tissue under the skin of the palm forms cords that slowly pull the fingers into the palm. It is not cancer.',
      options: {
        needle: 'Needle release: the cord is divided through the skin with a needle, under local anaesthetic.',
        fasciectomy: 'An operation to remove the tight cords so the finger straightens better.',
      },
      counselling: [
        'Treatment is usually offered when you cannot put your hand flat on a table, or a finger joint is bending in.',
        'The condition can come back after any treatment.',
        'After treatment you will need hand exercises and often a night splint for some months.',
        'Tell us about diabetes and any medicines you take.',
      ],
      warning: [],
    },
    carpal_tunnel: {
      name: 'Carpal tunnel syndrome (a squeezed nerve at the wrist)',
      about: 'The nerve that gives feeling to the thumb and fingers is squeezed at the wrist. It causes tingling, numbness and weakness, often worse at night.',
      options: {
        splint: 'A wrist splint worn at night, keeping the wrist straight.',
        injection: 'A steroid injection near the nerve, which can ease the symptoms.',
        release: 'An operation under local anaesthetic to release the tight band at the wrist and take the pressure off the nerve.',
      },
      counselling: [
        'Mild symptoms often improve with a night splint.',
        'If the thumb muscles are wasting or the numbness is constant, an operation is usually advised so the nerve is not permanently damaged.',
        'A nerve test may be arranged to see how badly the nerve is squeezed.',
        'Carpal tunnel can be linked to diabetes, an underactive thyroid, pregnancy or arthritis, so we may check your blood.',
      ],
      warning: [],
    },
    ganglion: {
      name: 'Ganglion (a fluid-filled lump near a joint or tendon)',
      about: 'A ganglion is a harmless swelling filled with jelly-like fluid. Many go away on their own.',
      options: {
        observe: 'Leaving it alone and watching it: a safe choice if it does not hurt or get in the way.',
        aspiration: 'Drawing the fluid out with a needle. The lump can come back.',
        excision: 'An operation to remove the ganglion and its root. It can still come back in some people.',
      },
      counselling: [
        'A ganglion is not cancer.',
        'Do not try to burst it by hitting it.',
        'A lump at the end joint of a finger (a mucous cyst) is linked to wear in that joint, so we may take an X-ray.',
      ],
      warning: [],
    },
    hand_trauma: {
      name: 'Hand or fingertip injury',
      about: 'You have an injury to your hand or fingertip. Finding out which parts are hurt (bone, tendon, nerve, nail bed) helps us plan the right repair.',
      options: {
        repair: 'Cleaning the wound and repairing the injured parts (skin, nail bed, tendon or nerve) in theatre.',
        tip: 'For a fingertip injury: dressings to let it heal, or a repair or small flap to cover the tip, depending on the injury.',
      },
      counselling: [
        'Keep the hand raised above the level of your heart to reduce swelling.',
        'Hand exercises after the repair are as important as the operation for getting movement back.',
        'Do not remove the splint unless you are told to.',
        'Smoking slows healing.',
        'You may need a tetanus injection.',
      ],
      warning: ['The finger or hand becomes cold, pale, blue or very swollen, or the pain becomes severe.'],
    },
    facial_laceration: {
      name: 'A cut on the face',
      about: 'You have a cut on your face. We check for damage to the nerves of the face, the tear duct, the eyelid and the saliva duct before repairing it.',
      options: {
        repair: 'Careful cleaning and stitching of the cut, layer by layer, usually under local anaesthetic.',
      },
      counselling: [
        'Stitches on the face are usually removed after about 5 days.',
        'Keep the wound clean and apply the ointment you are given.',
        'Protect the scar from the sun for at least 6 months (hat, sunscreen) to help it fade.',
        'Scars take 12 to 18 months to mature, and usually soften and flatten with time.',
        'If you tend to form keloids, tell us: we may add treatment to lower the risk.',
        'You may need a tetanus injection; after a dog bite you may also need rabies vaccine.',
      ],
      warning: [],
    },
    lipoma_cyst: {
      name: 'A lump under the skin (lipoma or cyst)',
      about: 'A lipoma is a soft lump of fat. A sebaceous (epidermoid) cyst is a small sac under the skin, often with a tiny dark dot on top. Both are usually harmless.',
      options: {
        excision: 'A small operation to remove the lump, usually under local anaesthetic. The lump is sent to the laboratory.',
        observe: 'Leaving it alone and watching it, if it is small, soft and not changing.',
      },
      counselling: [
        'Removal is a choice if the lump is not causing problems, unless it is growing quickly, painful, hard or large.',
        'A cyst that is red and painful (infected) is treated first, and removed once it has settled, so it is less likely to come back.',
        'Do not squeeze a cyst.',
        'There will be a scar, usually a little longer than the lump.',
        'A large or deep lump may need a scan before the operation.',
      ],
      warning: [],
    },
    keloid: {
      name: 'Keloid or raised scar',
      about: 'A keloid is a scar that keeps growing beyond the original wound. A raised (hypertrophic) scar stays within the wound and often flattens with time.',
      options: {
        injection: 'Steroid injections into the scar every 4 to 6 weeks to flatten and soften it.',
        silicone: 'Silicone gel or sheets on the scar every day for several months.',
        excision: 'Removing the keloid, always followed by treatment to stop it coming back (injections, pressure earrings or radiotherapy).',
      },
      counselling: [
        'Cutting out a keloid without other treatment usually makes it come back bigger.',
        'For ear keloids, pressure earrings are worn day and night for several months after surgery.',
        'Treatment takes months; please keep every appointment.',
        'Avoid new piercings, tattoos and tribal marks, as they can cause new keloids.',
      ],
      warning: [],
    },
    burn_contracture: {
      name: 'Tight burn scar (burn contracture)',
      about: 'A burn scar has tightened and is pulling on a joint, limiting movement.',
      options: {
        release: 'An operation to release the tight scar and cover the gap with a skin graft or a flap of nearby skin.',
        therapy: 'Splints, stretching exercises and pressure garments, before and after any operation.',
      },
      counselling: [
        'After the operation, a splint and exercises are needed for months to stop the scar tightening again.',
        'Pressure garments may be needed to keep the new scar flat.',
        'An old burn scar that breaks down into a sore that does not heal needs to be checked, as rarely it can turn into a skin cancer.',
      ],
      warning: [],
    },
    chronic_wound: {
      name: 'A wound or ulcer that is slow to heal',
      about: 'Your wound has been slow to heal. We look for the reasons (such as blood flow, infection, blood sugar, low blood or poor nutrition) and treat each one.',
      options: {
        debridement: 'Cleaning the wound and removing dead tissue, in the clinic or in theatre.',
        compression: 'Compression bandaging, for leg ulcers caused by poor vein circulation, only after a test of the blood flow in your legs.',
        closure: 'Once the wound is clean and healthy, a skin graft or flap may be offered to close it faster.',
      },
      counselling: [
        'Keep the dressing clean and dry, and change it as advised.',
        'Raise your leg when sitting, if we advise it.',
        'Eat protein at every meal.',
        'Do not put herbs, powders or native medicine on the wound.',
        'If you smoke, stopping helps the wound heal.',
      ],
      warning: WOUND_WARNING,
    },
    diabetic_foot: {
      name: 'Diabetic foot ulcer',
      about: 'Diabetes can reduce feeling and blood flow in the feet, so small injuries become ulcers that heal slowly and can get infected.',
      options: {
        debridement: 'Removing dead and infected tissue, in the clinic or in theatre.',
        offloading: 'Taking pressure off the ulcer with a special shoe, a cast or crutches.',
        amputation: 'If infection or dead tissue spreads, an operation to remove part of a toe or the foot may be needed to save the leg.',
      },
      counselling: [
        'Keep weight off the foot as much as you can: the ulcer will not heal while you walk on it.',
        'Keep your blood sugar under control: this helps healing and fights infection.',
        'Check both feet every day for cuts, blisters, redness or swelling.',
        'Never walk barefoot, and wear shoes that fit well.',
      ],
      warning: [...WOUND_WARNING, 'Your blood sugar stays very high or very low.'],
    },
    pressure_injury: {
      name: 'Pressure sore',
      about: 'Pressure on the skin over a bony area has damaged the skin and the tissue under it.',
      options: {
        debridement: 'Removing dead tissue to help healing.',
        flap: 'For a deep sore that does not heal, an operation to close it with nearby tissue, once nutrition and pressure relief are right.',
      },
      counselling: [
        'Change position at least every 2 hours, day and night.',
        'Use a pressure-relieving mattress or cushion if you can.',
        'Keep the skin clean and dry, especially after passing urine or stool.',
        'Food with protein at every meal helps healing.',
        'Check the skin every day for new red areas.',
      ],
      warning: WOUND_WARNING,
    },
    cellulitis_abscess: {
      name: 'Skin infection (cellulitis) or abscess (a collection of pus)',
      about: 'Germs have infected the skin and the tissue under it. An abscess is a pocket of pus that needs draining.',
      options: {
        drainage: 'Opening and draining the abscess, under local or general anaesthetic.',
        antibiotics: 'Antibiotics, when the infection is spreading in the skin.',
      },
      counselling: [
        'Take the antibiotics exactly as prescribed and finish the course.',
        'Raise the affected arm or leg to reduce swelling.',
        'We drew a line around the redness: if it spreads beyond the line, come back.',
        'If you have diabetes, check your blood sugar more often while you have an infection.',
      ],
      warning: [
        'The redness spreads quickly, the skin turns dark or blistered, or the pain becomes severe.',
        'You feel faint, confused or very unwell, or have a high fever.',
      ],
    },
    breast_hypertrophy: {
      name: 'Large breasts causing symptoms',
      about: 'Very large breasts can cause neck, back and shoulder pain, bra-strap grooves and skin rashes under the breasts.',
      options: {
        support: 'A well-fitted supportive bra, physiotherapy and weight management.',
        reduction: 'Breast reduction: an operation to remove breast tissue and skin and lift the breasts.',
      },
      counselling: [
        'Reaching a healthy weight before surgery gives a better and safer result.',
        'There will be permanent scars around the nipple and under the breast.',
        'Breastfeeding may not be possible after a reduction, and nipple feeling may change.',
        'Stopping smoking at least 4 weeks before surgery lowers the risk of wound problems.',
        'A breast scan may be arranged before the operation.',
      ],
      warning: [],
    },
    gynaecomastia: {
      name: 'Enlarged breast tissue in a man or boy (gynaecomastia)',
      about: 'Breast tissue has grown in the chest. In teenage boys it is common and often goes away on its own within 1 to 2 years.',
      options: {
        observe: 'Waiting and checking again, especially in teenagers, as most cases settle.',
        excision: 'An operation to remove the extra tissue (liposuction, removal through a small cut at the edge of the nipple, or both).',
      },
      counselling: [
        'Some medicines and body-building supplements can cause it: tell us everything you take.',
        'Blood tests may be done to look for a hormone cause.',
        'Tell us if you notice a lump in a testicle.',
      ],
      warning: [],
    },
    vascular_anomaly: {
      name: 'A birthmark made of blood vessels (haemangioma or vascular malformation)',
      about: 'An infantile haemangioma grows in the first months of life and then slowly shrinks over years. A vascular malformation is present from birth and grows with the child.',
      options: {
        observe: 'Watching it with photos at each visit, as most haemangiomas shrink with time.',
        propranolol: 'A medicine (propranolol) to shrink a haemangioma that is in a risky place, has formed a sore, or is growing fast.',
        sclerotherapy: 'For some malformations, injections to shrink the vessels, or an operation.',
        excision: 'An operation to remove a leftover lump or loose skin after a haemangioma has shrunk.',
      },
      counselling: [
        'Most haemangiomas need no treatment and shrink with time.',
        'If your baby is on propranolol: give each dose with a feed or food, and do not give it if your baby is not feeding or is vomiting, as it can lower blood sugar.',
        'If the birthmark bleeds, press on it firmly with a clean cloth for 10 minutes.',
      ],
      warning: [
        'The birthmark bleeds and does not stop with pressure, or forms a sore.',
        'A baby on propranolol is unusually sleepy, sweaty, floppy, cold or wheezy, or is not feeding.',
        'A lump near the eye, nose or mouth affects sight, breathing or feeding.',
      ],
    },
    pigmented_lesion: {
      name: 'A mole or skin growth that needs checking',
      about: 'A mole or skin growth has features that need a closer look. Removing it (or a piece of it) and examining it in the laboratory tells us exactly what it is.',
      options: {
        excisionBiopsy: 'An operation to remove the whole growth with a small margin of normal skin, sent to the laboratory.',
        incisionalBiopsy: 'For a large growth, a small piece is taken first to make the diagnosis.',
        wideExcision: 'If the result shows a skin cancer, a second operation with a wider margin, and sometimes a check of the lymph glands.',
      },
      counselling: [
        'We will tell you the laboratory result at your next visit; please come back for it.',
        'Protect your skin from the sun: wide hat, long sleeves, shade and sunscreen.',
        'Check your skin, including the soles, palms and nails, for new or changing spots.',
        'If you have albinism, sun protection and regular skin checks are especially important.',
      ],
      warning: ['The growth bleeds, breaks down, or grows quickly before your next visit.'],
    },
    lymphoedema: {
      name: 'Lymphoedema (long-term swelling of a limb)',
      about: 'The lymph drainage of the limb is not working well, so fluid builds up and the limb swells. It can be controlled with daily care.',
      options: {
        decongestive: 'Decongestive therapy: special massage, layered bandaging, then fitted compression stockings.',
        surgery: 'Surgery is considered only for some people, after a period of good compression care.',
      },
      counselling: [
        'Wash and dry the skin carefully every day, especially between the toes, and moisturise.',
        'Treat any cut, scratch or fungal infection between the toes early, as infection makes the swelling worse.',
        'Wear shoes and socks outdoors.',
        'Wear your compression garment every day, and raise the leg when resting.',
        'Keep moving and exercise.',
      ],
      warning: ['The limb becomes red, hot and more painful, or you have a fever: this is an infection that needs antibiotics quickly.'],
    },
    hypospadias: {
      name: 'Hypospadias (the opening of the penis is not at the tip)',
      about: 'The opening where urine comes out is on the underside of the penis instead of at the tip. It is common and can be repaired with an operation.',
      options: {
        repair: 'An operation to move the opening to the tip and straighten the penis, usually between 6 and 18 months of age.',
      },
      counselling: [
        'Do not circumcise your baby: the foreskin is often used in the repair.',
        'Some children need more than one operation.',
        'After the operation a small tube may drain urine for about a week.',
        'We will check that both testicles are in the scrotum.',
      ],
      warning: ['After the operation: your child cannot pass urine, the tube falls out or blocks, or there is bleeding or fever.'],
    },
    atypical_ulcer: {
      name: 'A skin ulcer that needs more tests to find the cause',
      about: 'Your ulcer does not look like an ordinary wound. Some ulcers are caused by inflammation of the skin or blood vessels, by problems with the immune system, by infection, or rarely by a growth. We test for these so that the right treatment can be given.',
      options: {
        biopsy: 'A small piece of skin from the edge of the ulcer, taken with local anaesthetic and sent to the laboratory.',
        gentleCare: 'Gentle cleaning and soft dressings only, without cutting away tissue, until we know the cause.',
        specialist: 'A review by a skin specialist (dermatologist) or joint specialist (rheumatologist), if the tests suggest it.',
      },
      counselling: [
        'Some of these tests take one to two weeks. Please come back for the results.',
        'Do not let anyone cut or scrape the ulcer until we know the cause.',
        'Tell us about any new medicine, fever, joint pain, mouth sores or blood in your urine.',
        'Do not put herbs, powders or native medicine on the ulcer.',
        'Healing can leave the skin darker or lighter than before; this often fades slowly.',
      ],
      warning: [
        'The ulcer grows quickly or becomes much more painful.',
        'New sores or dark, purple or black patches appear on the skin.',
        'You have a fever, blood in your urine, or feel very unwell.',
      ],
    },
    sjs_ten: {
      name: 'A severe skin reaction to a medicine',
      about: 'Some medicines can cause a serious reaction with blisters and peeling of the skin and sore mouth or eyes. It needs care in hospital, and the medicine should never be taken again.',
      options: {
        admission: 'Care in hospital (a burns unit or high-dependency ward) with skin, eye and mouth care.',
      },
      counselling: [
        'Stop the medicine we named and never take it, or similar medicines, again.',
        'Tell every doctor, nurse and pharmacist about this reaction.',
        'Your eyes will be checked by an eye specialist.',
        'After healing, the skin can be darker or lighter for some months.',
      ],
      warning: [
        'New blisters, peeling skin, or sores in the mouth, eyes or private parts.',
        'Your eyes become red, painful or sticky.',
        'You cannot drink, or you pass very little urine.',
      ],
    },
    hidradenitis: {
      name: 'Hidradenitis suppurativa (painful lumps and tunnels in skin folds)',
      about: 'A long-term condition of the hair roots in the armpits, groin, buttocks or under the breasts. It causes painful lumps, boils and tunnels under the skin. It is not caused by poor hygiene and it is not contagious.',
      options: {
        medicines: 'Antibiotic creams or tablets that calm the inflammation, taken for some weeks.',
        surgery: 'An operation to open or remove the affected skin and tunnels, for long-standing areas.',
      },
      counselling: [
        'Stopping smoking helps the condition settle.',
        'Losing weight, if advised, reduces flares.',
        'Wear loose cotton clothes and avoid shaving the affected skin.',
        'It is not caused by being unclean and you cannot pass it to others.',
      ],
      warning: [
        'A lump becomes very painful and swollen, or you have a fever.',
        'An area stays open and does not heal for many weeks.',
        'Redness spreads fast, the skin turns dark, or you feel very unwell.',
        'Your skin or eyes turn yellow, or you have bad or bloody diarrhoea while on the tablets.',
      ],
      plan: {
        about: 'This is a long-term condition of the skin folds. It is common, it is not an infection, it is not caused by poor washing and you cannot pass it to anyone. Treating it early stops tunnels and scars forming.',
        skin: 'Wash the affected areas once a day with the antiseptic wash we give you. Trim hair with clippers instead of shaving over sore spots. Wear loose cotton clothes.',
        smoking: 'Stopping smoking is one of the most helpful things you can do for this condition. Ask us for help to stop.',
        weight: 'If we have advised it, losing a little weight (5 to 10 kg for every 100 kg you weigh) often means fewer and milder flares.',
        pain: 'Use the pain tablets as agreed. A warm, clean cloth held on a new painful lump can ease it.',
        dressings: 'Cover areas that leak with a soft dressing that does not stick, and change it when it is wet through. Avoid sticky tape on sore skin.',
        iandd: 'Draining the boil gives quick relief, but the lump usually comes back. We will plan a small procedure to stop it returning at this spot.',
        deroof: 'A small procedure under local anaesthetic opens the tunnel under the skin so it heals from the bottom up. It needs daily dressings for 2 to 6 weeks.',
        surgery: 'An operation to remove the affected skin in long-standing areas. It is the treatment most likely to stop it coming back in that area.',
        review: 'Come back on the date we give you, and bring your medicines. We will check each area, ask how you are coping and adjust the treatment.',
      },
    },
    acute_burn: {
      name: 'A burn injury',
      about: 'You have a burn. We measure how much of the skin is burned and how deep it is, because this decides whether you need a drip, a stay in hospital and an operation.',
      options: {
        dressings: 'Cleaning the burn and covering it with special dressings, changed regularly, while it heals.',
        fluids: 'A drip of fluid into a vein for a large burn, checked every hour against how much urine you pass.',
        grafting: 'For a deep burn, an operation to remove the burned skin and cover the area with a thin skin graft.',
        escharotomy: 'If a deep burn goes all the way round a limb or the chest, cuts through the burned skin to let the blood flow and the chest move.',
      },
      counselling: [
        'Do not put oil, egg, toothpaste, herbs or native medicine on the burn.',
        'Keep the dressing clean and dry, and come back on the day we ask.',
        'Raise a burned arm or leg to reduce swelling.',
        'Eat and drink well: burns use up a lot of energy and protein.',
        'Healed burn skin is fragile: protect it from the sun and moisturise it every day.',
        'Itching is common as the burn heals; tell us if it stops you sleeping.',
      ],
      warning: [
        'The burn becomes more painful, red or swollen, smells bad, or pus comes out.',
        'You have a fever, feel shivery, are vomiting, or pass little or no urine.',
        'The fingers or toes beyond the burn become cold, pale, numb or blue.',
        'Your voice becomes hoarse or you find it hard to breathe.',
      ],
    },
    laceration: {
      name: 'A cut or wound',
      about: 'You have a cut. We check for damage underneath (tendons, nerves, blood vessels, joints, or anything left inside the wound) before we close it.',
      options: {
        repair: 'Cleaning the wound well and closing it with stitches, staples, glue or strips, usually under local anaesthetic.',
        delayed: 'For a dirty wound or a bite, cleaning it and leaving it open for a few days before closing it, to lower the risk of infection.',
        theatre: 'An operation to repair a cut tendon, nerve or blood vessel.',
      },
      counselling: [
        'Keep the wound clean and dry for the first 48 hours, then wash gently.',
        'Raise the injured arm or leg to reduce swelling.',
        'We will tell you when to come back to have the stitches removed.',
        'You may need a tetanus injection; after an animal bite you may also need rabies vaccine.',
        'Protect the scar from the sun for at least 6 months to help it fade.',
      ],
      warning: [
        'The wound becomes more painful, red, hot or swollen, or pus comes out.',
        'Red streaks spread up the arm or leg, or you have a fever.',
        'The fingers or toes become numb, cold or pale.',
        'After an animal bite: tingling at the bite, fever, or fear of water.',
      ],
    },
    fracture: {
      name: 'A broken bone (fracture)',
      about: 'You have a broken bone. We check the skin over it and the blood flow and feeling beyond it, then hold the bone in a splint or cast while it heals, or fix it with an operation.',
      options: {
        splint: 'A splint or cast to hold the bone still while it heals.',
        fixation: 'An operation to put the bone back in place and hold it with wires, screws, a plate or a frame.',
        openFracture: 'If the bone has broken through the skin: antibiotics straight away, then an operation to clean the wound, fix the bone and cover it with healthy skin.',
      },
      counselling: [
        'Keep the injured arm or leg raised for the first few days.',
        'Wiggle the fingers or toes often.',
        'Do not let anyone apply a tight traditional bandage or splint over the cast.',
        'Bones usually take 6 to 12 weeks to heal; smoking slows healing.',
        'Exercises after the cast comes off help the movement return.',
      ],
      warning: [
        'Pain becomes severe and is not helped by your painkillers, especially when the fingers or toes are moved.',
        'The fingers or toes become numb, tingling, cold, pale or blue, or you cannot move them.',
        'The cast becomes too tight, cracked, wet or smells bad.',
        'You have a fever, or fluid or a bad smell comes from a wound under the cast.',
      ],
    },
    necrotising_soft_tissue_infection: {
      name: 'A severe, fast-spreading infection under the skin',
      about: 'You have a serious infection that spreads quickly under the skin. It needs an urgent operation to remove the infected tissue, together with strong antibiotics by drip.',
      options: {
        debridement: 'An urgent operation to remove all the infected and dead tissue. Most people need more than one operation in the first days.',
        reconstruction: 'When the infection is controlled, the wound is closed with special dressings, skin grafts or flaps.',
      },
      counselling: [
        'This is an emergency: treatment cannot wait for scans or tests.',
        'You will be cared for in hospital, often in a high-dependency or intensive care unit at first.',
        'More than one operation is usually needed; we will explain each one before it happens.',
        'Healing and rehabilitation can take weeks; we will plan the wound closure with you.',
        'If you have diabetes, good sugar control helps the infection clear.',
      ],
      warning: [
        'Any new area of redness, swelling, dark skin or blisters, or pain that is getting worse.',
        'Fever, confusion, fast breathing, or passing little urine.',
      ],
    },
    malignancy: {
      name: 'A growth that may be a skin or soft-tissue cancer',
      about: 'You have a growth that needs to be checked for cancer. A small sample examined in the laboratory tells us exactly what it is, and scans show whether it has spread.',
      options: {
        biopsy: 'A small piece of the growth (or the whole growth, if small) taken under local anaesthetic and sent to the laboratory.',
        excision: 'An operation to remove the growth with a margin of normal tissue, with the wound closed directly, with a skin graft or with a flap.',
        mdt: 'Your results are discussed by a team of specialists (surgeons, cancer doctors and others) who agree the best treatment with you.',
        nodes: 'If the lymph glands are affected, an operation to remove them, and sometimes radiotherapy or other cancer treatment.',
      },
      counselling: [
        'Please come back for your laboratory result; we will explain it and the next steps.',
        'Do not put herbs, caustic or native medicine on the growth: it can make treatment harder.',
        'Protect your skin from the sun: wide hat, long sleeves, shade and sunscreen.',
        'Check your skin and the area around the scar regularly, and tell us about any new lump.',
        'Many skin cancers are cured when they are removed early.',
      ],
      warning: [
        'The growth bleeds heavily, breaks down, or grows quickly before your next visit.',
        'You notice a new lump in your neck, armpit or groin.',
      ],
    },
    peripheral_arterial_disease: {
      name: 'Narrowed arteries in the legs (poor blood flow)',
      about: 'The arteries that carry blood to your legs are narrowed. This can cause pain on walking, pain at rest or wounds that do not heal. The same narrowing can affect the heart and brain, so we also lower your risk of heart attack and stroke.',
      options: {
        exercise: 'A regular walking programme: walk until the pain comes, rest, then walk again, for about 30 minutes most days.',
        medicines: 'Medicines to protect your arteries: a blood-thinning tablet and a cholesterol-lowering tablet, with good blood pressure and sugar control.',
        revascularisation: 'A procedure to open or bypass a blocked artery (a balloon, a stent or a bypass operation), when the blood flow is too poor.',
      },
      counselling: [
        'Stopping smoking is the most important thing you can do for your legs; we can help you stop.',
        'Check your feet every day for cuts, blisters or colour change.',
        'Wear well-fitting shoes and do not walk barefoot.',
        'Do not use hot water bottles or heat on your feet.',
        'Do not wear tight bandages or compression stockings on the legs unless a doctor has checked the blood flow.',
      ],
      warning: [
        'Your leg or foot suddenly becomes painful, pale, cold, numb or weak.',
        'You get pain in the foot at night or at rest.',
        'A wound, blister or black area appears on your foot or toes.',
      ],
    },
    venous_leg_ulcer: {
      name: 'A leg ulcer caused by poor vein circulation',
      about: 'The valves in the veins of your leg do not work well, so blood pools in the lower leg and the skin breaks down. Compression and treating the veins are what make these ulcers heal and stop them coming back.',
      options: {
        compression: 'Firm compression bandages or ulcer stockings from the toes to below the knee, after a test of the blood flow in your legs.',
        veinTreatment: 'A scan of the leg veins, and a procedure to close the faulty veins, which helps the ulcer heal and stops it coming back.',
        closure: 'For a large ulcer that is clean and healthy, a skin graft to close it faster.',
      },
      counselling: [
        'Wear the compression every day as advised; tell us if it hurts or the toes change colour.',
        'Raise your leg above the level of your heart when you sit or lie down.',
        'Walk often and move your ankles up and down many times a day.',
        'Keep the skin of your legs moisturised and protect it from knocks.',
        'After the ulcer heals, keep wearing compression stockings to stop it coming back.',
      ],
      warning: [
        'The ulcer becomes more painful, red or hot, smells bad, or pus comes out.',
        'The toes become cold, pale, blue or numb under the bandage, or the bandage becomes very painful.',
        'You have a fever or feel unwell.',
      ],
    },
    hand_infection: {
      name: 'Hand or finger infection',
      about: 'You have an infection in your hand or finger. Some hand infections spread quickly along the tendons or into a joint and need an operation the same day.',
      options: {
        drainage: 'A small operation to let the pus out and wash the infected area, under a local or general anaesthetic.',
        washout: 'An operation to wash out the tendon tunnel or the knuckle joint, because infection there can destroy the tendon or joint.',
        antibiotics: 'Antibiotics by mouth or through a drip, with the hand raised and rested in a splint.',
      },
      counselling: [
        'Keep the hand raised above the level of your heart, in a sling during the day and on pillows at night.',
        'If you have diabetes, control of your blood sugar helps the infection settle.',
        'Hand exercises start early after the wound is washed out, to stop the fingers becoming stiff.',
        'Do not cut or burst the swelling yourself, and do not apply herbal or native preparations to it.',
      ],
      warning: ['The redness spreads, the finger swells more, you cannot bend or straighten the finger because of pain, red lines run up the arm, or you have a fever.'],
    },
    closed_tendon_injury: {
      name: 'Finger tendon injury without a cut (mallet, jersey or boutonnière finger)',
      about: 'A tendon that straightens or bends your finger has been torn or pulled off the bone. Most heal well with a splint worn correctly; some need an operation.',
      options: {
        splint: 'A small splint that keeps the finger joint straight all day and night for 6 to 8 weeks.',
        repair: 'An operation to reattach the tendon or fix a broken piece of bone.',
      },
      counselling: [
        'For a mallet finger, keep the tip straight all the time: if it bends even once, the healing starts again.',
        'When you clean the finger, keep it straight on a flat surface while the splint is off.',
        'A finger that cannot bend at the tip after an injury (jersey finger) needs an operation within days.',
        'Stiffness and a small bump are common and usually improve over months.',
      ],
      warning: ['The skin under the splint becomes sore, white or broken, or the finger becomes numb, cold or blue.'],
    },
    thumb_wrist_pain: {
      name: 'Pain at the thumb side of the wrist or the base of the thumb',
      about: "This is usually inflammation of the tendons on the thumb side of the wrist (de Quervain's) or wear of the joint at the base of the thumb. Both are common and treatable.",
      options: {
        splint: 'A thumb splint to rest the tendons or the joint.',
        injection: 'A steroid injection into the tendon tunnel or the joint. Many people improve after one or two injections.',
        surgery: 'An operation to release the tendon tunnel, or to remove a small worn wrist bone (trapezium) for thumb-base arthritis.',
      },
      counselling: [
        'Lifting a baby with the thumb spread, wringing clothes and pounding can make the tendon pain worse: change the way you do these for a while.',
        'If you have diabetes, a steroid injection can raise your blood sugar for a few days: check it more often.',
        'After a fall on the hand with pain at the base of the thumb, we need X-rays to rule out a broken wrist bone (scaphoid).',
      ],
      warning: ['Numbness on the back of the thumb after an injection or operation, or a wound that becomes red and painful.'],
    },
    cubital_tunnel: {
      name: 'Ulnar nerve compression at the elbow (cubital tunnel syndrome)',
      about: 'The nerve that supplies the little and ring fingers is squeezed at the elbow. It causes tingling and, if severe, weakness of the hand.',
      options: {
        advice: 'Avoiding long periods with the elbow bent or leaning on it, and a soft splint to keep the elbow straighter at night.',
        surgery: 'An operation to release the nerve at the elbow when there is weakness or the symptoms do not settle.',
      },
      counselling: [
        'Keep the elbow straighter when you sleep and when you use the phone.',
        'Do not lean on the inside of the elbow.',
        'Weakness and thinning of the hand muscles need earlier treatment, as nerve recovery is slower once the muscles have wasted.',
      ],
      warning: ['New weakness of the hand, the fingers starting to curl, or a wound problem after an operation.'],
    },
    brachial_plexus: {
      name: 'Brachial plexus injury (injury to the nerves of the arm)',
      about: 'The large group of nerves that runs from the neck to the arm has been stretched or torn. Some nerves recover on their own; others need an operation, and timing matters.',
      options: {
        therapy: 'Daily exercises to keep the joints moving while the nerves recover.',
        surgery: 'Nerve surgery (nerve grafts or nerve transfers) if there is no recovery after about 3 months, ideally within 6 months of the injury.',
      },
      counselling: [
        'Move every joint of the arm through its full range every day, so the joints do not stiffen while the nerves recover.',
        'For a baby, gentle exercises at every nappy change keep the shoulder and elbow supple.',
        'Protect a numb hand from burns and cuts: test water and cooking heat with the other hand.',
        'Regular reviews are needed to measure recovery and decide on surgery at the right time.',
      ],
      warning: ['Burning pain that stops you sleeping, a cold or pale hand, or a burn or wound on a numb hand.'],
    },
    cleft_lip_palate: {
      name: 'Cleft lip and / or palate',
      about: 'The lip and / or the roof of the mouth did not join fully before birth. It is common, it is not caused by anything the parents did, and it is treated by a team over several years.',
      options: {
        lip: 'An operation to close the lip (and shape the nose), usually at about 3 to 6 months of age.',
        palate: 'An operation to close the roof of the mouth, usually at about 9 to 12 months, before your child starts to talk.',
        later: 'Later care: speech therapy, hearing checks, dental and orthodontic care, and sometimes a bone graft to the gum at 8 to 11 years.',
      },
      counselling: [
        'Feeding comes first: we will show you how to feed with a special bottle or cup and spoon so your baby gains weight before surgery.',
        'Feed your baby sitting upright and burp often; milk coming out of the nose is common with a cleft palate.',
        'Babies with a cleft palate often get fluid behind the ear drums, so hearing checks are part of the care.',
        'Speech is checked as your child grows; some children need speech therapy or a further operation.',
      ],
      warning: ['Your baby is not gaining weight, struggles to breathe while feeding or sleeping, or after an operation there is bleeding from the mouth, the wound opens, or your child will not drink.'],
    },
    facial_palsy: {
      name: 'Facial palsy (weakness of the face)',
      about: 'The nerve that moves one side of the face is not working fully. Many recover on their own; protecting the eye is the most important thing while the eye does not close.',
      options: {
        eye: 'Eye protection: lubricating drops by day, ointment and taping the eye closed at night; a small weight in the upper eyelid if the eye stays open.',
        repair: 'An operation to repair a cut nerve, ideally within 3 days of the injury.',
        reanimation: 'Later operations to restore a smile or support the face if the nerve does not recover.',
      },
      counselling: [
        'Use your eye drops and ointment as advised and tape the eye closed at night if it does not close.',
        'Wear glasses or sunglasses outdoors to protect the eye from dust and wind.',
        'Most facial palsy that comes on suddenly without a cause improves over weeks to months.',
      ],
      warning: ['The eye becomes red, painful or your sight becomes blurred, a new lump appears in front of the ear, or other parts of the body become weak.'],
    },
    body_contouring: {
      name: 'Body contouring (tummy tuck and related operations)',
      about: 'Body-contouring operations remove loose skin and fat and tighten the muscles of the tummy. They give the best and safest results when your weight is stable and you do not smoke.',
      options: {
        abdominoplasty: 'A tummy tuck: removing loose skin and fat from the lower tummy and tightening the muscles, leaving a long scar low across the tummy.',
        liposuction: 'Liposuction to remove fat through small cuts, alone or with a tummy tuck.',
      },
      counselling: [
        'Your weight should be stable for at least 6 months before surgery; losing more weight afterwards can loosen the skin again.',
        'Stop smoking at least 4 to 6 weeks before and after surgery: smoking greatly increases wound problems.',
        'A future pregnancy can stretch the tummy again, so it is best to finish having children first.',
        'Blood clots are a risk after this surgery: walk early and use the leg stockings and injections we advise.',
        'Swelling settles over months and the scar fades over 1 to 2 years.',
      ],
      warning: ['Leg pain or swelling, breathlessness or chest pain, a hard, swollen or darkening tummy wound, or a fever.'],
    },
    // ── Orthopaedics and trauma (specialty audit batch 2) ──
    major_trauma: {
      name: 'Serious injuries to more than one part of the body',
      about: 'You have been badly injured. The team checks and treats the most dangerous injuries first (breathing, bleeding, the head and neck), then looks at every part of the body.',
      options: {
        resuscitation: 'Emergency treatment: oxygen, drips, blood if needed, and stopping any bleeding, sometimes with an operation.',
      },
      counselling: [
        'More than one team (bone, general surgery, head) may look after you; we will tell you who is in charge.',
        'We check you again from head to toe within a day, because small injuries can be missed at first.',
        'Blood thinning injections are started once the bleeding has stopped, to prevent clots.',
      ],
      warning: ['New pain anywhere, breathlessness, confusion or drowsiness, or bleeding.'],
    },
    hip_fracture: {
      name: 'A broken hip',
      about: 'The top of the thigh bone near the hip is broken. Almost everyone with a broken hip needs an operation, ideally on the day of admission or the next day, so they can get up and walk again.',
      options: {
        block: 'An injection near the nerves at the top of the thigh to numb the pain, as well as pain tablets.',
        surgery: 'An operation to fix the bone with a screw or nail, or to replace the broken part of the hip joint.',
      },
      counselling: [
        'You will be helped to stand and walk the day after the operation; getting up early helps recovery and prevents chest infections and clots.',
        'Some people become confused for a few days after a broken hip; tell us if your relative seems different from usual.',
        'Bones that break after a small fall are usually thin (osteoporosis): we will check your bones and start treatment to make them stronger.',
        'We will look at why you fell and how to prevent another fall at home.',
      ],
      warning: ['Sudden severe hip pain, the leg looks shorter or turned, the wound leaks or becomes red, calf swelling, or breathlessness.'],
    },
    spinal_injury: {
      name: 'An injury to the spine (neck or back)',
      about: 'You have injured the bones of the neck or back. We keep the spine still until the scans show it is safe, and we check the strength and feeling in your arms and legs often.',
      options: {
        brace: 'A collar or back brace while the bone heals, with gentle walking as advised.',
        surgery: 'An operation to take pressure off the spinal cord or nerves and hold the bones still with screws and rods.',
      },
      counselling: [
        'Do not remove the collar or brace until we tell you it is safe.',
        'Tell us at once about any new numbness, weakness, or a change in passing urine or stool.',
        'If you cannot move much, we turn you regularly to protect your skin.',
      ],
      warning: ['New weakness or numbness in the arms or legs, or new difficulty passing urine or controlling your bowels.'],
    },
    low_back_pain: {
      name: 'Low back pain and sciatica',
      about: 'Most back pain and sciatica comes from the muscles, joints and discs of the back and gets better over weeks. Staying active helps it settle; scans are not needed unless there are warning signs.',
      options: {
        selfCare: 'Keep moving and keep working if you can, with exercises and anti-inflammatory pain tablets for a short time.',
        sciatica: 'For leg pain that does not settle, a scan, an injection or an operation on the disc may be offered.',
      },
      counselling: [
        'Bed rest makes back pain last longer: keep up your normal activities as much as you can.',
        'Exercise and physiotherapy help most; strong pain killers for a long time do not.',
        'Most sciatica settles within 6 to 12 weeks.',
      ],
      warning: ['Numbness between your legs or around your back passage, new difficulty passing urine or controlling your bowels, or weakness in both legs: go to the emergency department at once.'],
    },
    septic_arthritis: {
      name: 'An infected joint (septic arthritis)',
      about: 'Germs have got into a joint. This is an emergency: infection can damage the joint within days, so we take fluid from the joint, wash it out and give antibiotics.',
      options: {
        washout: 'An operation to wash the infection out of the joint, through small cuts or a camera.',
        antibiotics: 'Antibiotics through a drip in hospital at first, then by mouth for several weeks.',
      },
      counselling: [
        'We take fluid from the joint before giving antibiotics so we can find the right medicine.',
        'Moving the joint gently after the washout helps keep it from stiffening.',
        'Children with a hip infection are followed up for some years to check the hip grows normally.',
      ],
      warning: ['Fever returns, the joint becomes more swollen or painful, or a child stops walking again.'],
    },
    osteomyelitis: {
      name: 'Bone infection (osteomyelitis)',
      about: 'Germs have infected the bone. New infections are treated with antibiotics and sometimes drainage; long-standing infection with dead bone needs an operation to remove the dead bone.',
      options: {
        drainage: 'An operation to let out the pus around the bone.',
        prepare: 'Improving your general health first (blood level, nutrition, sugar control) so the operation heals well.',
        surgery: 'An operation to remove the dead bone and infected tissue, sometimes leaving antibiotic beads in the bone, then several weeks of antibiotics.',
      },
      counselling: [
        'Long-standing bone infection can come back, even years later; keep your follow-up appointments.',
        'Do not put herbs or powders into the wound.',
        'If you have sickle cell disease, keep taking your usual medicines and drink plenty of water.',
      ],
      warning: ['Fever, new pain or swelling over the bone, the wound starts leaking again, or the limb suddenly bends or hurts after a small knock.'],
    },
    clubfoot: {
      name: 'Clubfoot',
      about: 'Your child was born with a foot that turns in and down. With weekly plasters (the Ponseti method) and a special brace, most clubfeet are corrected without a big operation.',
      options: {
        stretching: 'Gentle stretching exercises that you do at home.',
        casting: 'A new plaster from the toes to the top of the leg every week, usually for 5 to 7 weeks, gently correcting the foot a little each time.',
        tenotomy: 'A small procedure with local anaesthetic to release the tight heel cord, then a plaster for 3 weeks.',
        brace: 'Special boots on a bar, worn day and night for 3 months, then at night and nap times until about 4 years of age.',
      },
      counselling: [
        'The brace is the most important part: if it is not worn, the clubfoot comes back.',
        'Check the toes every day in the plaster: they should be pink, warm and able to wiggle.',
        'Keep the plaster dry and come back every week on time.',
      ],
      warning: ['The toes become swollen, blue, cold or disappear into the plaster, the plaster slips or smells, or your child cries a lot in the plaster.'],
    },
    ddh: {
      name: 'Hip dysplasia (developmental dysplasia of the hip)',
      about: 'The hip socket has not formed properly, so the hip may be loose or out of joint. Treated early, most hips develop normally.',
      options: {
        harness: 'A soft harness (Pavlik) that holds the baby\'s legs bent and apart, worn day and night, with regular scans.',
        surgery: 'In older babies and children, putting the hip back in place under anaesthetic and holding it in a plaster, sometimes with an operation.',
      },
      counselling: [
        'Do not wrap your baby with the legs straight and pressed together; let the legs bend and spread.',
        'Keep the harness on as you were shown; do not adjust the straps yourself.',
        'Your child will have hip checks until they finish growing.',
      ],
      warning: ['Your baby stops kicking one leg, the harness rubs the skin raw, or the plaster becomes loose, wet or smelly.'],
    },
    arthroplasty_problem: {
      name: 'A problem with your joint replacement',
      about: 'Pain or other problems with a joint replacement can come from infection, loosening, a fall or the joint coming out of place. We look for infection first, because it changes the treatment.',
      options: {
        infection: 'An operation to clean out the infection, sometimes in two stages with a temporary spacer and several weeks of antibiotics before a new joint is put in.',
        revision: 'An operation to replace the worn or loose parts of the joint.',
      },
      counselling: [
        'Do not start antibiotics before the joint is tested, unless your doctor tells you to: they can hide the infection.',
        'Tell any doctor or dentist that you have a joint replacement.',
      ],
      warning: ['Fever, the wound leaks or becomes red, sudden pain or the leg looks shorter or turned.'],
    },
    knee_sports_injury: {
      name: 'A knee ligament or cartilage injury',
      about: 'A twisting injury has torn a ligament or the cartilage (meniscus) in your knee. Many improve with exercises; some need an operation.',
      options: {
        physio: 'Exercises with a physiotherapist to settle the swelling and strengthen the thigh muscles.',
        arthroscopy: 'A keyhole operation to repair or trim the torn cartilage when the knee is locked.',
        acl: 'An operation to rebuild the torn ligament, usually after some weeks of exercises, if the knee keeps giving way or you play pivoting sports.',
      },
      counselling: [
        'Getting the knee fully straight again early is the most important first goal.',
        'Avoid twisting sports until the knee is stable and strong.',
      ],
      warning: ['The knee locks and will not straighten, the calf swells, the foot becomes cold, numb or weak.'],
    },
    bone_tumour: {
      name: 'A swelling on a bone',
      about: 'You have a swelling or pain in a bone that needs scans to find the cause. Most bone swellings are not cancer, but some need specialist care quickly.',
      options: {
        referral: 'A referral to a specialist bone tumour team, who will take a sample (biopsy) and plan the treatment.',
        observe: 'Repeat X-rays to check the swelling does not change.',
      },
      counselling: [
        'Please do not let anyone cut into the swelling or take a sample outside the specialist team: it can make later treatment harder.',
        'Avoid heavy lifting or jumping on the affected limb until we have the results.',
      ],
      warning: ['The swelling grows quickly, the pain wakes you at night, or the limb suddenly hurts and bends after a small knock.'],
    },
    bonesetter_complication: {
      name: 'Problems after treatment by a traditional bone-setter',
      about: 'Your injury was first treated by a traditional bone-setter and there are now problems such as a wound, infection, a bone that has not healed straight, or poor blood flow to the limb. We will explain what can be done.',
      options: {
        amputation: 'If part of the limb has died, an operation to remove it at a level where the tissue is healthy, so the wound heals and an artificial limb can be fitted.',
        fixation: 'An operation to straighten the bone or help it heal, using plates, nails, wires or a frame, sometimes with a bone graft.',
      },
      counselling: [
        'Tight bandages or splints on a broken limb can stop the blood flow: remove them if the fingers or toes become cold, pale or numb.',
        'Healing after a late start takes longer and may need more than one operation.',
        'Bring all the medicines, herbs or powders that were used, so we know what has been applied.',
      ],
      warning: ['The limb becomes cold, dark or very painful, the wound smells or leaks pus, or you have a fever or jaw stiffness.'],
    },
    child_limb_deformity: {
      name: 'Bow legs or knock knees in a child',
      about: 'Many young children have bow legs or knock knees that straighten as they grow. Some are caused by soft bones (rickets) or by a growth problem at the knee (Blount\'s disease), which need treatment.',
      options: {
        observe: 'Measuring and photographing the legs every few months to check they are straightening.',
        medicine: 'Calcium and vitamin D for at least 3 months to harden the bones, with blood tests and X-rays to check healing.',
        surgery: 'A brace in young children, or an operation to straighten the bone in older children.',
      },
      counselling: [
        'Give your child milk, eggs, fish (such as crayfish or sardines with bones) or other calcium-rich foods every day, and time in the sunshine.',
        'Give the calcium and vitamin D every day as prescribed.',
      ],
      warning: ['The legs are getting more bent, one leg is different from the other, or your child has pain or stops walking.'],
    },
    // ── General surgery, wounds and burns (specialty audit batch 3) ─────────
    acute_abdomen: {
      name: 'Severe tummy (abdominal) pain',
      about: 'You have severe pain in your tummy. We are finding the cause with an examination, blood tests and scans. Some causes need an operation the same day.',
      options: {
        assessment: 'A drip, pain relief, nothing to eat or drink for now, and close checks while we find the cause.',
        surgery: 'An operation to look inside the tummy and treat the cause, if the tests show it is needed.',
      },
      counselling: [
        'Do not eat or drink until the doctor says you may, in case you need an operation.',
        'Tell the nurse at once if the pain gets worse, spreads, or you feel faint.',
        'Pain relief is safe and does not hide the problem from the doctors.',
      ],
      warning: ['The pain becomes much worse or spreads over the whole tummy.', 'You vomit green or brown fluid, or your tummy swells up.', 'You feel faint, very hot and shivery, or pass little urine.'],
    },
    appendicitis: {
      name: 'Appendicitis (inflamed appendix)',
      about: 'The appendix is a small tube attached to the bowel. When it is inflamed it causes pain on the right side of the tummy and can burst if not treated.',
      options: {
        surgery: 'An operation to remove the appendix, usually through small cuts (keyhole) or a small cut on the right side.',
        antibiotics: 'For some adults with a mild, scan-confirmed appendicitis, antibiotics alone can be tried; about 1 in 3 come back later and need the operation.',
      },
      counselling: [
        'You will be able to eat soon after the operation and go home in 1 to 3 days if there are no problems.',
        'Avoid heavy lifting for about 2 weeks after keyhole surgery, longer after an open operation.',
        'Keep the wounds clean and dry; you can shower after 48 hours.',
      ],
      warning: ['The tummy pain gets worse instead of better, or you have a fever.', 'The wound becomes red, swollen or leaks pus.', 'You cannot pass urine, keep vomiting, or have diarrhoea with fever.'],
    },
    bowel_obstruction: {
      name: 'Blocked bowel (bowel obstruction)',
      about: 'Food and gas cannot pass along your bowel, so you are vomiting and your tummy is swollen. We need to rest the bowel and find what is blocking it.',
      options: {
        dripSuck: 'A drip into a vein and a tube through the nose into the stomach to empty it, with nothing to eat or drink for now.',
        surgery: 'An operation to relieve the blockage if it does not settle or if the bowel is in danger.',
      },
      counselling: [
        'Do not eat or drink until the doctor says you may.',
        'Tell us at once if the pain becomes constant or much worse.',
        'Passing wind or opening your bowels is a good sign: tell the nurse.',
      ],
      warning: ['The pain becomes constant or much worse.', 'You have a fever, feel faint or your heart races.'],
    },
    typhoid_perforation: {
      name: 'A hole in the bowel from typhoid fever',
      about: 'Typhoid fever has made a small hole in your bowel, and the bowel content has leaked into your tummy. This needs fluids, strong antibiotics and an operation.',
      options: {
        resuscitation: 'Drips, a tube into the bladder and a tube through the nose into the stomach to prepare you safely for the operation.',
        surgery: 'An operation to wash out the tummy and close or remove the damaged part of the bowel; sometimes a bag (stoma) is made for a while.',
      },
      counselling: [
        'The wound is often left partly open to heal from below, because infection is common; the dressings are changed regularly.',
        'Typhoid spreads through dirty water and food: boil or treat drinking water and wash hands with soap.',
        'Other people at home with a fever should be checked.',
        'Finish all the antibiotics, even when you feel better.',
      ],
      warning: ['Bowel content or pus comes out of the wound.', 'The tummy pain or fever comes back.', 'The wound opens and you see something inside.'],
    },
    hernia: {
      name: 'A hernia',
      about: 'A hernia is a bulge where part of the tummy contents pushes through a weak spot in the tummy wall, often in the groin or at the navel.',
      options: {
        emergency: 'An urgent operation to free the trapped bowel and repair the weak spot.',
        herniotomy: 'For a child, a short operation through a small cut in the groin to close the opening (no mesh is needed).',
        repair: 'A planned operation to push the hernia back and strengthen the weak spot, usually with a mesh.',
      },
      counselling: [
        'Avoid heavy lifting and straining for about 4 weeks after the repair.',
        'Treat any cough, constipation or difficulty passing urine, as straining makes hernias worse or come back.',
        'Stopping smoking and losing extra weight make the repair stronger.',
      ],
      warning: ['The hernia becomes painful, hard, red or will not go back.', 'You vomit, your tummy swells, or you cannot pass wind or stool.'],
    },
    paediatric_abdomen: {
      name: 'Tummy pain or vomiting in your child',
      about: 'Your child has tummy pain or vomiting. One cause in young children is part of the bowel sliding inside itself (intussusception), which needs urgent treatment.',
      options: {
        reduction: 'Pushing the bowel back with air or water through the back passage under a scan, or an operation if that does not work.',
      },
      counselling: [
        'Keep your child nil by mouth until the doctor says they may drink.',
        'Deworm all the children in the home as advised.',
      ],
      warning: ['Your child has bouts of screaming and goes pale, or passes blood or jelly-like stool.', 'Your child vomits green fluid, is very sleepy, or passes little urine.'],
    },
    upper_gi_bleed: {
      name: 'Bleeding from the stomach or gullet',
      about: 'You have vomited blood or passed black stool, which means bleeding from the stomach, gullet or upper bowel. We check how serious it is and look with a camera to find and stop it.',
      options: {
        endoscopy: 'A camera test (endoscopy) through the mouth to find and stop the bleeding.',
      },
      counselling: [
        'Stop painkillers like diclofenac, ibuprofen and aspirin unless the doctor tells you otherwise.',
        'Take the stomach-protecting medicine exactly as prescribed.',
        'If a stomach germ (H. pylori) is found, finish the whole treatment.',
      ],
      warning: ['You vomit blood again or pass black or bloody stool.', 'You feel faint, dizzy or breathless.'],
    },
    colorectal_red_flags: {
      name: 'Bleeding from the back passage or a change in bowel habit',
      about: 'Bleeding from the back passage or a lasting change in your bowel habit needs checking. Most causes are not serious, but bowel cancer is checked for early, when it can be cured.',
      options: {
        colonoscopy: 'A camera test of the large bowel (colonoscopy) with small samples taken if needed.',
      },
      counselling: [
        'Bowel cancer can happen at any age: please attend the tests even if you feel well.',
        'Bring a list of your symptoms and any family history of bowel cancer.',
      ],
      warning: ['Heavy bleeding, or you feel faint.', 'Your tummy swells and you cannot pass wind or stool.'],
    },
    anorectal: {
      name: 'A problem at the back passage (anus)',
      about: 'You have a common problem at the back passage, such as a tear (fissure), piles, an abscess or a small tunnel (fistula). Most get better with simple treatment; some need a small operation.',
      options: {
        conservative: 'Soft stools with fibre and water, warm salt-water sitz baths, and ointment.',
        drainage: 'Draining the abscess under anaesthetic the same day.',
        surgery: 'A small operation for piles, a fissure or a fistula if simple treatment does not work.',
      },
      counselling: [
        'Eat fruit, vegetables, beans and whole grains, and drink plenty of water, so stools stay soft.',
        'Do not strain or sit on the toilet for a long time.',
        'Sit in a bowl of warm water for 10 minutes two or three times a day.',
      ],
      warning: ['Heavy bleeding, a painful swelling with fever, or you cannot pass urine.', 'You lose control of stool or wind.'],
    },
    obstructive_jaundice: {
      name: 'Yellow eyes and skin (jaundice) from a blocked bile duct',
      about: 'Bile from the liver cannot drain into the bowel, so your eyes and skin have turned yellow. We find where the blockage is and clear it.',
      options: {
        stones: 'A camera test through the mouth to clear stones from the bile duct, then removal of the gallbladder.',
        cancer: 'Scans and a meeting of specialists to plan an operation or a tube (stent) to keep the bile duct open.',
      },
      counselling: [
        'Drink plenty of water, especially before tests and procedures.',
        'Stop herbal and traditional medicines: some damage the liver.',
      ],
      warning: ['You have a fever with shivering, or feel confused.', 'You vomit blood, pass black stool or bruise easily.'],
    },
    breast_triple_assessment: {
      name: 'A breast lump or nipple change',
      about: 'Every breast lump or nipple change is checked in three ways: examination, a breast scan, and a small needle sample of the lump. Most lumps are not cancer, but breast cancer is treated best when found early.',
      options: {
        clinic: 'An appointment at the breast clinic within 2 weeks for the examination, scan and needle sample.',
        treatment: 'If a cancer is found, a team plans treatment: surgery, medicines (chemotherapy or hormone tablets) and radiotherapy, and options to rebuild the breast.',
      },
      counselling: [
        'The needle sample does not spread cancer: it tells us exactly what the lump is.',
        'Please do not let anyone cut, burn or put herbs on the breast; it delays treatment and can make the lump break down.',
        'Come back for your results: the plan depends on them.',
      ],
      warning: ['The lump grows quickly, the skin over it changes or breaks down, or there is blood from the nipple.'],
    },
    breast_abscess: {
      name: 'A breast infection or abscess',
      about: 'There is infection in the breast, sometimes with a collection of pus. It is treated with antibiotics and by draining the pus with a needle or a small cut.',
      options: {
        drainage: 'Draining the pus with a needle under a scan (sometimes repeated), or a small cut if needed.',
      },
      counselling: [
        'If you are breastfeeding, keep feeding or expressing from both breasts: it helps the infection clear and is safe for your baby.',
        'Finish the antibiotics.',
        'Stopping smoking lowers the chance of this coming back.',
      ],
      warning: ['The redness spreads, you have a fever, or the lump grows.', 'The redness does not go after the antibiotics.'],
    },
    thyroid_swelling: {
      name: 'A thyroid swelling (goitre or nodule)',
      about: 'The thyroid gland in the front of the neck is enlarged or has a lump. We check how it is working, scan it, and sometimes take a small needle sample.',
      options: {
        surgery: 'An operation to remove half or all of the thyroid gland, through a cut in a skin crease of the neck.',
      },
      counselling: [
        'Use iodised salt at home.',
        'Take thyroid medicines exactly as prescribed and attend blood tests.',
        'After a full thyroid operation you will take a thyroid hormone tablet every day for life.',
      ],
      warning: ['Noisy breathing or difficulty breathing or swallowing.', 'After surgery: neck swelling, tingling around the mouth or fingers, or cramps.'],
    },
    surgical_site_infection: {
      name: 'A problem after your operation (wound infection or fever)',
      about: 'You have a fever or a wound problem after your operation. We look for the cause and treat it.',
      options: {
        wound: 'Opening the wound to let out pus, cleaning it and dressing it until it heals from below.',
      },
      counselling: [
        'Keep the wound clean and dry and come for dressings as arranged.',
        'Walk around and breathe deeply to protect your chest and legs.',
      ],
      warning: ['The wound becomes red, swollen or leaks pus, or opens.', 'You have a fever, worse tummy pain, or a painful swollen leg.'],
    },
    stoma: {
      name: 'Your stoma (bag)',
      about: 'A stoma is an opening of the bowel on the tummy, with a bag to collect stool. We help you look after it and plan when it can be closed, if that is possible.',
      options: {
        nurse: 'Teaching by a stoma nurse on how to change and fit the bag and care for the skin.',
        reversal: 'An operation to close the stoma and rejoin the bowel, usually a few months later.',
      },
      counselling: [
        'Measure the stoma and cut the bag opening to fit snugly, to protect the skin.',
        'With a high output, drink oral rehydration solution rather than lots of plain water or tea.',
        'Keep a spare supply of bags.',
      ],
      warning: ['The stoma turns dark or black.', 'No output with tummy pain or vomiting, or very watery output with thirst and dizziness.'],
    },
    emergency_laparotomy: {
      name: 'An emergency operation on the tummy',
      about: 'You need an urgent operation to look inside the tummy and treat the problem. We prepare you carefully, and some people need intensive care afterwards.',
      options: {
        preparation: 'Drips, antibiotics, tubes into the bladder and stomach, and safety checks before the operation.',
      },
      counselling: [
        'You may wake up with drips, drains, a tube in the nose or a stoma bag; the team will explain each one.',
        'Getting up and walking early, deep breathing and eating soon help you recover.',
      ],
      warning: ['After going home: fever, worse tummy pain, vomiting, or the wound leaks or opens.'],
    },
    abdominal_trauma: {
      name: 'An injury to the tummy',
      about: 'You have an injury to the tummy. We check for bleeding inside and damage to the organs; some injuries settle with close watching, others need an operation.',
      options: {
        surgery: 'An operation to stop bleeding and repair the injured organs.',
      },
      counselling: [
        'Avoid contact sports and heavy work for the time the doctor advises.',
        'If your spleen was removed, you need vaccines and quick treatment of any fever for life.',
      ],
      warning: ['Tummy pain gets worse, you feel faint, or the shoulder tip hurts.', 'You have a fever or vomit repeatedly.'],
    },
    burn_rehab: {
      name: 'Recovering after a burn',
      about: 'Your burn has healed or is healing. Scars can become thick, itchy or tight over the next months, so we keep checking and treating them to protect movement and appearance.',
      options: {
        scar: 'Moisturising, massage, silicone gel and sun protection for the healed skin.',
        therapy: 'Exercises, positioning and splints with the physiotherapist to keep joints moving.',
        garments: 'Pressure garments worn day and night to keep the scar flat, refitted as you or your child grows.',
      },
      counselling: [
        'Moisturise and massage the healed skin twice a day.',
        'Protect healed skin from the sun for at least a year.',
        'Wear the pressure garments and splints as advised; they work only when worn.',
        'It is common to feel upset or have bad dreams after a burn; tell us and we can arrange support.',
      ],
      warning: ['A sore in the scar does not heal, or the scar breaks down again and again.', 'A joint becomes tight and harder to move.'],
    },
    // ── Internal medicine (specialty audit batch 4a) ───────────────────────
    hypertension: {
      name: 'High blood pressure',
      about: 'Your blood pressure is higher than it should be. Over years this strains the heart, kidneys, brain and eyes. Treatment lowers the risk of stroke, heart attack and kidney damage.',
      options: { medicine: 'A daily blood pressure tablet, adjusted at each visit until your pressure is at target.' },
      counselling: [
        'Take your blood pressure tablets every day, even when you feel well; do not stop them without asking us.',
        'Cut down on salt (Maggi cubes, salted fish, added salt), keep active and keep a healthy weight.',
        'Avoid herbal mixtures and pain killers like diclofenac without advice: they can raise the pressure.',
        'If you can, check your pressure at home or at a pharmacy and bring the readings.',
      ],
      warning: ['A very bad headache, blurred vision, chest pain, breathlessness, confusion or a fit.', 'Sudden weakness of the face, arm or leg, or difficulty speaking.'],
    },
    diabetes: {
      name: 'Diabetes (high blood sugar)',
      about: 'Diabetes means the body cannot keep the blood sugar normal. Good control protects your eyes, kidneys, nerves, feet and heart, and helps wounds heal after an operation.',
      options: { tablets: 'Diabetes tablets taken every day with meals, and insulin if needed.' },
      counselling: [
        'Take your diabetes medicines every day as prescribed; never stop insulin without advice.',
        'Check your feet every day for cuts, blisters or colour change; never walk barefoot.',
        'When you are ill and not eating, ask us how to change your medicines (sick-day rules).',
        'Before an operation we will tell you exactly which tablets and insulin to take or leave out.',
        'Know the signs of low sugar (sweating, shaking, confusion) and take sugar or a sweet drink at once.',
      ],
      warning: ['Sugar very high with vomiting, deep breathing or drowsiness.', 'Low sugar that does not get better after a sugary drink.', 'A new wound, swelling or colour change on the foot.'],
    },
    ckd: {
      name: 'Chronic kidney disease',
      about: 'Your kidneys are not working as well as they should. We aim to protect them, control blood pressure and sugar, and avoid medicines that harm them.',
      options: { medicine: 'A daily tablet that protects the kidneys and lowers blood pressure; we check your blood a week or two after starting it.' },
      counselling: [
        'Avoid pain killers like diclofenac and ibuprofen, and herbal medicines, unless a doctor who knows your kidneys agrees.',
        'Tell every doctor and pharmacist that you have kidney disease, so they can adjust medicine doses.',
        'Keep your blood pressure and sugar under control and limit salt.',
      ],
      warning: ['Passing very little urine, swelling, or breathlessness.', 'Vomiting, confusion or severe weakness.'],
    },
    heart_failure: {
      name: 'Heart failure (weak heart)',
      about: 'Your heart is not pumping as well as it should, so fluid builds up in the lungs and legs. Medicines help the heart work better and keep the fluid away.',
      options: { water: 'A water tablet (or injection) to remove the extra fluid.' },
      counselling: [
        'Weigh yourself every morning; tell us if your weight goes up by 2 kg in 3 days.',
        'Take all your heart medicines every day; some are increased slowly at each visit.',
        'Limit salt and do not drink large amounts of fluid.',
      ],
      warning: ['Breathless lying flat, or waking up gasping.', 'Fast weight gain or more swelling.', 'Chest pain or fainting.'],
    },
    asthma_copd: {
      name: 'Asthma or COPD (chest disease)',
      about: 'Your airways narrow and become inflamed, causing wheeze and breathlessness. Regular preventer treatment keeps attacks away.',
      options: { inhalers: 'Inhalers used every day as prescribed, with your technique checked at each visit.' },
      counselling: [
        'Use your preventer inhaler every day, not only when you are wheezy.',
        'Avoid smoke from firewood, charcoal, kerosene and cigarettes.',
        'Keep your written plan of what to do in an attack.',
      ],
      warning: ['Your reliever inhaler is not helping, or you need it every few hours.', 'Too breathless to speak in full sentences, blue lips or drowsiness.'],
    },
    sickle_cell_periop: {
      name: 'Sickle cell disease and your operation',
      about: 'People with sickle cell disease need extra care around an operation to prevent a crisis. We plan your fluids, oxygen, warmth, pain relief and sometimes a blood transfusion beforehand.',
      options: {
        care: 'A drip while you are not eating, oxygen, warmth, good pain relief and breathing exercises after the operation.',
        transfusion: 'A blood transfusion before the operation to lower the risk of a crisis.',
      },
      counselling: [
        'Drink plenty and keep warm before and after the operation.',
        'Use the breathing exerciser every 2 hours while awake after surgery, and get up and walk early.',
        'Tell the nurse at once about chest pain, cough or new pain anywhere.',
      ],
      warning: ['Chest pain, cough, fever or breathlessness after the operation.', 'New severe pain, yellow eyes, or dark urine.'],
    },
    hiv_care: {
      name: 'HIV care',
      about: 'HIV is a long-term infection that is well controlled with daily treatment. Treatment keeps the immune system strong and protects the people close to you.',
      options: {},
      counselling: [
        'Take your treatment every day at the same time; do not stop it, even for an operation or when you feel well.',
        'Keep your clinic appointments for blood tests that show the treatment is working.',
        'Tell us about any other medicines or herbs, as some interact with your treatment.',
      ],
      warning: ['Fever, headache with confusion, or breathlessness.', 'Cough for more than 2 weeks, or weight loss.'],
    },
    anticoagulation_bridging: {
      name: 'Blood-thinning medicine and your operation',
      about: 'You take a medicine that thins the blood. We plan when to stop it before the operation and when to restart it, to balance bleeding against the risk of a clot.',
      options: { stop: 'Stop your blood-thinner on the day we write down for you, and restart it when we tell you after the operation.' },
      counselling: [
        'Follow the written stop and restart dates exactly; do not stop or restart on your own.',
        'Do not stop a heart-stent medicine without speaking to your heart doctor.',
      ],
      warning: ['Bleeding from the wound or black stools.', 'Sudden weakness, chest pain, breathlessness or a swollen leg while the medicine is stopped.'],
    },
    thyroid_medical: {
      name: 'Thyroid gland problem (overactive or underactive)',
      about: 'Your thyroid gland is making too much or too little hormone. Tablets bring the level back to normal; we check the blood test regularly.',
      options: { tablets: 'Thyroid tablets taken every day, with the dose adjusted by your blood tests.' },
      counselling: [
        'Take the tablets every day; do not stop them on your own.',
        'If you take carbimazole: a sore throat, mouth ulcers or fever need an urgent blood test.',
        'Levothyroxine works best on an empty stomach, away from iron and calcium tablets.',
      ],
      warning: ['High fever, very fast heartbeat, confusion or vomiting.', 'Sore throat with fever while on carbimazole.'],
    },
    epilepsy: {
      name: 'Seizures (fits) or epilepsy',
      about: 'A seizure is a burst of abnormal electrical activity in the brain. We look for a cause and decide whether regular medicine is needed.',
      options: {},
      counselling: [
        'Take seizure medicines every day without missing doses.',
        'Do not drive, ride a motorcycle, swim alone or work at heights until the doctor says it is safe.',
        'Family: during a fit, lay the person on their side, do not put anything in the mouth, and time it.',
      ],
      warning: ['A fit lasting more than 5 minutes, or fits one after another.', 'Not waking up properly after a fit.'],
    },
    liver_disease: {
      name: 'Long-term liver disease or hepatitis B',
      about: 'Your liver has long-term damage, often from hepatitis B. Treatment and regular checks protect the liver and find problems early.',
      options: { antiviral: 'A daily tablet that controls the hepatitis B virus, taken long term.' },
      counselling: [
        'Do not drink beer, palm wine or spirits, and avoid herbal mixtures.',
        'Avoid pain killers like diclofenac; paracetamol in normal doses is safer.',
        'Your family and partner should be tested and vaccinated against hepatitis B.',
        'Come for a liver scan and blood test every 6 months.',
      ],
      warning: ['Vomiting blood or black stools.', 'Confusion, drowsiness, a swelling tummy or yellow eyes getting worse.'],
    },
    sickle_crisis_acute: {
      name: 'Sickle cell crisis',
      about: 'A sickle cell crisis happens when sickled cells block small blood vessels, causing pain and sometimes damage to the chest, spleen or brain. We relieve the pain quickly and watch for complications.',
      options: { pain: 'Strong pain relief given quickly and repeated until the pain is controlled.' },
      counselling: [
        'Drink plenty of water every day and keep warm.',
        'Take folic acid and your other regular sickle cell medicines; keep your clinic visits.',
        'Use the breathing exerciser while in hospital to protect your chest.',
        'Sleep under a treated net and treat any fever quickly.',
      ],
      warning: ['Chest pain, cough or breathlessness.', 'A swelling left side of the tummy or sudden paleness.', 'Weakness of the face, arm or leg, or a fit.', 'A painful erection lasting more than 2 hours.'],
    },
    sepsis_medical: {
      name: 'Sepsis (severe infection)',
      about: 'Sepsis is a serious reaction to an infection that can affect the whole body. Antibiotics by drip, fluids and close checks are started straight away.',
      options: {},
      counselling: [
        'We will check you often and change the treatment as test results come back.',
        'Tiredness can last weeks after sepsis; recovery takes time.',
      ],
      warning: ['Confusion, very fast breathing, cold mottled skin or passing very little urine.'],
    },
    malaria: {
      name: 'Malaria',
      about: 'Malaria is an infection carried by mosquitoes. It is treated with artemisinin medicines; severe malaria needs injections in hospital.',
      options: {
        injection: 'Artesunate injections in hospital, then a full course of malaria tablets.',
        tablets: 'Malaria tablets (artemether–lumefantrine) taken twice a day for 3 days with fatty food or milk.',
      },
      counselling: [
        'Finish the whole 3-day course even when you feel better.',
        'Sleep under a treated mosquito net every night.',
        'If the fever is not better in 3 days, come back for a check.',
      ],
      warning: ['Confusion, fits, vomiting everything or unable to sit or stand.', 'Dark urine, yellow eyes, bleeding or passing little urine.'],
    },
    typhoid_fever: {
      name: 'Typhoid (enteric) fever',
      about: 'Typhoid is an infection spread through unsafe water and food. A blood test (culture) confirms it, and antibiotics treat it.',
      options: { tablets: 'Antibiotic tablets for 7 days (or longer if needed).' },
      counselling: [
        'Finish the antibiotics even when the fever settles.',
        'Wash hands with soap after the toilet and before food; drink safe (boiled or treated) water.',
        'If you handle food for others, stay off work until we say it is safe.',
      ],
      warning: ['Sudden severe tummy pain or a hard swollen tummy.', 'Black or bloody stools, or confusion.'],
    },
    tuberculosis: {
      name: 'Tuberculosis (TB)',
      about: 'TB is an infection, usually of the lungs, that is cured with at least 6 months of daily tablets. Treatment is free in the national programme.',
      options: { tablets: 'Combined TB tablets every day for at least 6 months, with a treatment supporter.' },
      counselling: [
        'Take the tablets every day for the whole course, even when you feel well.',
        'Your urine may turn orange; this is expected.',
        'Cover your mouth when you cough; family members should be checked for TB.',
        'Tell us at once about yellow eyes, vomiting or a rash.',
      ],
      warning: ['Yellow eyes, repeated vomiting or a rash.', 'Coughing a lot of blood or severe breathlessness.'],
    },
    stroke: {
      name: 'Stroke',
      about: 'A stroke happens when part of the brain loses its blood supply or bleeds. Fast treatment, then rehabilitation and medicines to prevent another stroke, give the best recovery.',
      options: {},
      counselling: [
        'Do not eat or drink until your swallowing has been checked.',
        'Take your stroke-prevention tablets every day and keep your blood pressure controlled.',
        'Exercises with the physiotherapist help recovery.',
      ],
      warning: ['New or worse weakness, speech problem or drowsiness.', 'Coughing or choking when eating or drinking.'],
    },
    dka_hhs: {
      name: 'Very high blood sugar emergency',
      about: 'Your blood sugar is very high and acids (ketones) or dehydration have built up. Fluids, insulin by drip and close checks correct it safely over a day or two.',
      options: {},
      counselling: [
        'Never stop insulin, even when you are not eating; ask us how to manage sick days.',
        'Check your sugar (and ketones if you have a meter) more often when you are unwell.',
      ],
      warning: ['Vomiting, tummy pain, deep breathing or drowsiness with high sugar.'],
    },
    aki: {
      name: 'Sudden kidney injury',
      about: 'Your kidneys have suddenly started working less well, often from dehydration, infection, malaria or some medicines. Most people recover when the cause is treated.',
      options: {},
      counselling: [
        'Avoid pain killers like diclofenac and herbal medicines while the kidneys recover.',
        'Some of your usual medicines are paused; we will tell you when to restart them.',
        'Come back for a kidney blood test on the date we give you.',
      ],
      warning: ['Passing very little urine, swelling, breathlessness or confusion.'],
    },
    acs_chest_pain: {
      name: 'Chest pain (heart check)',
      about: 'Chest pain can come from the heart. We check heart tracings and blood tests and start treatment quickly if a heart attack is found.',
      options: {},
      counselling: [
        'Take your heart medicines every day; do not stop the blood-thinning tablets without your heart doctor.',
        'Stop smoking, eat less salt and fat, and keep active as advised.',
      ],
      warning: ['Chest pain at rest lasting more than 15 minutes, with sweating or breathlessness — come straight to hospital.'],
    },
    pneumonia_cap: {
      name: 'Pneumonia (chest infection)',
      about: 'Pneumonia is an infection of the lungs. Antibiotics treat it; most people feel better within a week, though the cough and tiredness can last longer.',
      options: { antibiotics: 'Antibiotic tablets for 5 days.' },
      counselling: [
        'Finish the antibiotic course.',
        'Drink plenty and rest; stop smoking.',
        'Come back if you are not better in 3 days.',
      ],
      warning: ['Worse breathlessness, confusion, or blue lips.', 'Fever not settling after 3 days of antibiotics.'],
    },
    lassa_fever: {
      name: 'Suspected Lassa fever',
      about: 'Lassa fever is a viral infection spread by rats and by contact with body fluids of sick people. We keep you in a separate room to protect others and start treatment early.',
      options: { isolation: 'Care in a separate room, with staff wearing protective clothing, and transfer to a Lassa treatment centre.' },
      counselling: [
        'Family and visitors should not touch you or your body fluids; staff will guide them.',
        'People who cared for you will be checked daily for fever for 21 days.',
        'At home: store food in covered containers, keep the house free of rats, and do not dry food on the roadside.',
      ],
      warning: ['Anyone in contact with you who develops fever within 21 days should report to a health worker at once.'],
    },
    poisoning: {
      name: 'Poisoning or overdose',
      about: 'You have swallowed or been exposed to something harmful. We give the antidote where there is one and watch you closely until it is safe.',
      options: {},
      counselling: [
        'Keep insecticides, kerosene and medicines in labelled containers, locked away from children.',
        'We will talk with you about how you are feeling and arrange support before you go home.',
      ],
      warning: ['Drowsiness, slow breathing, fits or yellow eyes in the days after.'],
    },
    anaphylaxis: {
      name: 'Severe allergic reaction (anaphylaxis)',
      about: 'Anaphylaxis is a sudden, severe allergic reaction that can affect breathing and blood pressure. An adrenaline injection is the main treatment.',
      options: { allergy: 'Your allergy is recorded; you may be given adrenaline pens to carry and a referral to an allergy clinic.' },
      counselling: [
        'Avoid the cause of the reaction and tell every doctor, nurse and pharmacist about it.',
        'If you are given adrenaline pens, carry two at all times and learn how to use them.',
      ],
      warning: ['Swelling of the lips or tongue, wheeze, or feeling faint: use your adrenaline pen and come to hospital.'],
    },
    // ── Specialty audit batch 4b (conditions/specialtiesPaedsObs.ts, specialtiesOther.ts) ──
    febrile_child: {
      name: 'Fever in your child',
      about: 'Fever is the body fighting an infection. In Nigeria malaria is common, so your child has a malaria test first; we also look for infections of the chest, urine, ears and blood.',
      options: { malaria: 'Malaria tablets (artemether–lumefantrine) twice a day for 3 days, given with milk or food. Give the dose again if your child vomits within 30 minutes.' },
      counselling: [
        'Give plenty to drink and keep breastfeeding.',
        'Paracetamol is for comfort only; do not sponge your child with cold water.',
        'Sleep under a treated mosquito net every night.',
      ],
      warning: ['Your child cannot drink or breastfeed, vomits everything, has a fit, or is very sleepy and hard to wake.', 'A rash that does not fade when a glass is pressed on it, fast or difficult breathing, or cold hands and feet.'],
    },
    child_dehydration: {
      name: 'Diarrhoea and dehydration',
      about: 'Diarrhoea makes children lose water and salts quickly. Oral rehydration solution (ORS) and zinc replace them and help your child recover.',
      options: {
        ors: 'Small, frequent sips of ORS from a cup or spoon over the next 4 hours while we watch your child.',
        home: 'Give ORS after every loose stool, keep breastfeeding and feeding, and give zinc once a day for 10 days.',
      },
      counselling: [
        'Make ORS with clean water exactly as written on the packet.',
        'Give zinc once a day for 10 days, even after the diarrhoea stops.',
        'Wash hands with soap after the toilet and before preparing food.',
      ],
      warning: ['Your child cannot drink, is very sleepy, has sunken eyes, or passes very little urine.', 'Blood in the stool, green vomit, or the stomach is swollen.'],
    },
    sam_child: {
      name: 'Malnutrition (your child is too thin or swollen)',
      about: 'Your child is not getting enough nourishment to grow. A special therapeutic food and treatment for hidden infection help your child recover over a few weeks.',
      options: { rutf: 'Ready-to-use therapeutic food (RUTF) sachets each day, as shown, with clean water to drink; it is medicine for your child only — please do not share it.' },
      counselling: [
        'Finish the RUTF sachets for the day before giving other food, and keep breastfeeding.',
        'Come every week for weighing and a new supply.',
        'Give the antibiotic until it is finished.',
      ],
      warning: ['Your child stops eating the RUTF, gets more swollen, is cold, very sleepy, or has diarrhoea or vomiting.'],
    },
    child_pneumonia: {
      name: 'Chest infection (pneumonia) in your child',
      about: 'Pneumonia is an infection of the lungs that causes cough and fast or difficult breathing. Antibiotics treat it.',
      options: { antibiotic: 'Amoxicillin dispersible tablets twice a day for 5 days, dissolved in a little water or breast milk.' },
      counselling: [
        'Finish all the antibiotic doses, even when your child seems better.',
        'Keep your child away from smoke from firewood, kerosene, generators and cigarettes.',
        'Bring your child back in 2–3 days for a check.',
      ],
      warning: ['Breathing becomes harder or faster, the chest pulls in, the lips look blue, or your child cannot drink.'],
    },
    neonatal_jaundice: {
      name: 'Jaundice in your newborn baby',
      about: 'Jaundice makes a baby\'s skin and eyes yellow. Most is harmless, but high levels can damage the brain, so we measure it with a blood test and treat it with light if needed.',
      options: { phototherapy: 'Light treatment (phototherapy): your baby lies under a special light with the eyes covered; you can keep breastfeeding often.' },
      counselling: [
        'Breastfeed often, at least 8–12 times a day.',
        'Do not put your baby in the sun as treatment, and do not use herbs, mothballs, camphor or menthol products near your baby.',
        'Watch the colour of the stool: tell us at once if it is pale or white.',
      ],
      warning: ['Your baby becomes very yellow, sleepy, will not feed, has a high-pitched cry, arches the back or has a fit.', 'Pale or white stools, or yellow skin after 2 weeks of age.'],
    },
    neonatal_sepsis: {
      name: 'Serious infection in your newborn baby',
      about: 'Newborn babies can become very ill from infection quickly. Your baby needs antibiotic injections in hospital and close watching.',
      options: {},
      counselling: [
        'Keep your baby warm with skin-to-skin contact and keep breastfeeding or giving expressed milk.',
        'Keep the cord clean and dry; do not put anything on it.',
      ],
      warning: ['Your baby stops feeding, is cold or hot, breathes fast, has a fit, or is floppy.'],
    },
    pre_eclampsia: {
      name: 'High blood pressure in pregnancy (pre-eclampsia)',
      about: 'Pre-eclampsia is high blood pressure in pregnancy that can affect the mother\'s kidneys, liver and brain and the baby\'s growth. Treatment controls the blood pressure; delivery of the baby is the cure.',
      options: { tablets: 'Blood pressure tablets every day as written, until we tell you to stop after the birth.' },
      counselling: [
        'Come to every check: blood pressure, urine and the baby\'s growth.',
        'Keep taking your blood pressure tablets after the birth until you are reviewed.',
        'In your next pregnancy, start low-dose aspirin from 12 weeks as your doctor advises.',
      ],
      warning: ['Severe headache, flashing lights or blurred vision, pain under the ribs, sudden swelling of the face or hands, or a fit.', 'The baby moves less, or bleeding from the vagina.'],
    },
    pph: {
      name: 'Heavy bleeding after childbirth',
      about: 'Heavy bleeding after the birth is usually because the womb has not tightened. Medicines, massage of the womb and sometimes an operation stop it.',
      options: {},
      counselling: [
        'Take iron tablets as prescribed to rebuild your blood.',
        'Tell the team in your next pregnancy that you bled heavily this time, and deliver in a hospital.',
      ],
      warning: ['Soaking a pad in an hour, large clots, dizziness or fainting, or a fast heartbeat.'],
    },
    early_pregnancy: {
      name: 'Bleeding or pain in early pregnancy',
      about: 'Bleeding in early pregnancy can be a threatened or completed miscarriage or, less often, a pregnancy outside the womb (ectopic). A scan and blood tests find the cause.',
      options: {},
      counselling: [
        'Rest as you feel able; use pads, not tampons.',
        'Come back for the planned scan or blood test.',
        'We can talk about family planning when you are ready.',
      ],
      warning: ['Severe pain, pain in the shoulder tip, fainting, or heavy bleeding.', 'Fever or a smelly discharge.'],
    },
    pregnancy_safety: {
      name: 'Pregnancy and your treatment',
      about: 'Being pregnant changes which medicines, scans and operations are safest. We plan your care so that you and your baby are safe.',
      options: {},
      counselling: [
        'Tell every doctor, nurse and pharmacist that you are pregnant, and do not take herbal or over-the-counter medicines without asking.',
        'Keep going to your antenatal clinic.',
      ],
      warning: ['Bleeding, leaking fluid, regular tightenings, or the baby moving less.'],
    },
    leprosy_care: {
      name: 'Leprosy (Hansen disease)',
      about: 'Leprosy is an infection of the skin and nerves. It is cured with free tablets taken for 6 or 12 months. Treatment also stops it spreading.',
      options: { mdt: 'Leprosy tablets from the blister pack every day, with a monthly dose taken in front of the health worker. The skin may darken for a while; urine may look red on the monthly day.' },
      counselling: [
        'Take every dose until the course is finished.',
        'Check your hands, feet and eyes every day; soak, oil and protect numb skin and wear good shoes.',
        'People at home can be checked and given a preventive dose.',
      ],
      warning: ['New pain, weakness or numbness in the hands, feet or face, painful lumps in the skin, or a red, painful eye.'],
    },
    suicide_safety: {
      name: 'Keeping safe',
      about: 'You told us you have been going through a very hard time. We have agreed a plan with you to keep you safe and to get you support.',
      options: {},
      counselling: [
        'Keep your safety plan with you and use it when things feel too much.',
        'Ask a family member to lock away insecticides and medicines at home.',
        'Come to your follow-up appointment in the next 2 days.',
      ],
      warning: ['If you feel unsafe, go to the nearest hospital or call the number on your plan at once.'],
    },
    depression_care: {
      name: 'Low mood',
      about: 'Low mood that lasts for weeks is common and treatable. Talking treatment, activity and sometimes a medicine help most people recover.',
      options: {},
      counselling: [
        'Keep a daily routine with some activity, light and time with people you trust.',
        'If a medicine is started, take it every day; it takes 2–4 weeks to work, so do not stop it suddenly.',
        'Come back in 2 weeks so we can see how you are.',
      ],
      warning: ['If you feel you cannot keep yourself safe, go to the nearest hospital at once.'],
    },
    epistaxis_care: {
      name: 'Nosebleed',
      about: 'Most nosebleeds come from small vessels at the front of the nose and stop with firm pressure. Sometimes the vessel is sealed or the nose is packed.',
      options: { first_aid: 'Sit up and lean forward, breathe through your mouth and pinch the soft part of your nose firmly for 10–15 minutes without letting go.' },
      counselling: [
        'Do not blow or pick your nose, lift heavy things or have hot drinks for 24 hours.',
        'Use the nasal cream as prescribed; keep the inside of the nose moist in the harmattan.',
        'Have your blood pressure checked.',
      ],
      warning: ['Bleeding that does not stop after 20 minutes of pressure, blood running down the throat, or feeling faint.'],
    },
    sore_throat_care: {
      name: 'Sore throat',
      about: 'Most sore throats are caused by viruses and get better in a week. Some are caused by bacteria and need an antibiotic.',
      options: { antibiotic: 'Penicillin tablets as prescribed; finish the whole course.' },
      counselling: [
        'Take paracetamol or ibuprofen for pain, and drink plenty.',
        'If an antibiotic is prescribed, finish the whole course.',
      ],
      warning: ['You cannot swallow fluids or saliva, cannot open your mouth, your voice is muffled, your neck swells, or breathing is noisy.'],
    },
    chemical_eye_injury: {
      name: 'Chemical injury to the eye',
      about: 'Chemicals such as cement, lime, hair relaxer and battery acid can burn the eye. Washing the eye for a long time straight away is the most important treatment.',
      options: { irrigate: 'Washing of the eye with a large amount of fluid until the eye surface is back to normal.' },
      counselling: [
        'If a chemical gets in the eye again, wash it at once with plenty of clean water for at least 15 minutes, then come to hospital.',
        'Wear eye protection when mixing cement, lime or relaxers; do not use traditional eye medicines.',
      ],
      warning: ['More pain, worse sight, or a white or cloudy eye.'],
    },
    luts_bph: {
      name: 'Enlarged prostate (urine flow problems)',
      about: 'The prostate gland often enlarges with age and can slow the urine flow. Tablets help most men; some need an operation.',
      options: { tablets: 'Tamsulosin capsule once a day after the same meal; stand up slowly as it can make you dizzy.' },
      counselling: [
        'Drink less in the evening and cut down on coffee, tea, cola and beer.',
        'Avoid cold and flu remedies that contain decongestants.',
      ],
      warning: ['You cannot pass urine at all, there is blood in the urine, or you have fever with burning urine.'],
    },
    renal_colic_care: {
      name: 'Kidney stone pain',
      about: 'A kidney stone moving down the tube to the bladder causes severe waves of pain. Most small stones pass on their own with painkillers and plenty to drink.',
      options: { painkiller: 'An anti-inflammatory painkiller as prescribed; take it with food.' },
      counselling: [
        'Drink 2.5–3 litres of water a day.',
        'Sieve your urine if you can and bring the stone for testing.',
      ],
      warning: ['Fever or shivering with the pain, vomiting so you cannot keep fluids down, or passing very little urine.'],
    },
    cancer_care: {
      name: 'Cancer care',
      about: 'We are finding out the type and extent of the illness so that the cancer team can agree the best treatment with you.',
      options: { pain: 'Morphine solution for pain, taken regularly as prescribed, with a laxative to prevent constipation.' },
      counselling: [
        'Bring all your results and medicines to every visit.',
        'Ask us anything; you can bring a family member to the discussions.',
        'Tell us early about pain, fever, or new problems.',
      ],
      warning: ['Fever or shivering after chemotherapy, new back pain with weak or numb legs, confusion with great thirst, or swelling of the face and arms.'],
    },
    other: {
      name: 'Your condition',
      about: 'Your doctor will explain what was found and the plan.',
      options: {},
      counselling: [],
      warning: [],
    },
  },

  /**
   * The derm & rheum review's patient leaflet section: plain names for the
   * knowledge-base conditions and plain words for its tests. Never a score,
   * a likelihood or a drug dose per kilogram.
   */
  dermRheum: {
    leafletTitle: 'YOUR SKIN REVIEW',
    intro: 'Your doctor looked carefully at your skin problem, with help from a computer program that checks medical guidelines. These are the possible causes being checked and what happens next. Your doctor has checked everything on this page.',
    possibleCauses: 'Possible causes we are checking',
    tests: 'Tests',
    advice: 'What we talked about',
    warning: 'Come back at once, or go to the emergency unit, if',
    photosNote: 'Photos of your skin were looked at without your name.',
    names: {
      pyoderma_gangrenosum: 'Pyoderma gangrenosum: an inflammation of the skin (not an infection) that makes ulcers grow quickly',
      small_vessel_vasculitis: 'Inflammation of the small blood vessels in the skin (vasculitis)',
      systemic_vasculitis: 'Inflammation of the blood vessels that can affect other organs (vasculitis)',
      sle: 'Lupus: a condition where the immune system attacks the body',
      systemic_sclerosis: 'Systemic sclerosis (scleroderma): a condition that thickens the skin and narrows small blood vessels',
      rheumatoid_ulcer: 'An ulcer linked to rheumatoid arthritis',
      antiphospholipid: 'A blood condition that makes small clots in the skin',
      cryoglobulinaemia: 'Proteins in the blood that clump in the cold and block small blood vessels',
      calciphylaxis: 'Calcium blocking the small blood vessels of the skin, linked to the kidneys',
      livedoid_vasculopathy: 'Small clots in the skin vessels around the ankles',
      necrobiosis_lipoidica: 'A shiny skin patch on the shins, often linked to diabetes',
      sickle_cell_ulcer: 'An ulcer caused by sickle cell disease',
      marjolin_scc: 'A growth (skin cancer) that can start in an old scar or a long-standing ulcer',
      bcc: 'A slow-growing skin cancer that does not usually spread',
      acral_melanoma: 'Melanoma: a skin cancer that can start on the sole, palm or under a nail',
      kaposi_sarcoma: 'Kaposi sarcoma: a growth of blood vessels in the skin',
      buruli_ulcer: 'Buruli ulcer: an infection that causes deep painless ulcers, treated with antibiotics',
      tropical_ulcer: 'A tropical ulcer, from infection after a small injury',
      cutaneous_tb: 'Tuberculosis (TB) of the skin, treated with TB medicines',
      leprosy: 'Leprosy: a curable infection of the skin and nerves, with free treatment',
      mycetoma: 'Mycetoma: a long-lasting infection of the foot from a thorn or soil',
      hidradenitis: 'Hidradenitis suppurativa: painful lumps and tunnels in skin folds',
      dfsp: 'A firm growth in the skin that can look like a keloid',
      sjs_ten: 'A severe skin reaction to a medicine',
    } as Record<string, string>,
    testWords: {
      biopsy: 'A small piece of skin taken with local anaesthetic and sent to the laboratory.',
      serology: 'Blood tests for the immune system and inflammation of the blood vessels.',
      blood: 'Blood tests for blood count, kidneys, liver and sugar.',
      microbiology: 'Tests on a swab or tissue sample for germs, including TB and the Buruli germ.',
      imaging: 'A scan or X-ray.',
      bedside: 'A urine test and a blood pressure check.',
    } as Record<string, string>,
  },
  /**
   * Trauma and wound repair procedures (data/traumaRepairProcedures.ts): what
   * each repair is, by catalogue id, and the aftercare, stitch-removal day
   * and warning signs by body region. Used by the clerking plan's procedure
   * lines and the manual plan builder, so the patient copy says what the
   * repair is and when to come back.
   */
  traumaRepair: {
    regions: {
      scalp: {
        stitches: 'Stitches or staples in the scalp usually come out after 7 to 10 days.',
        aftercare: ['You can wash your hair gently after 48 hours; pat the wound dry.', 'Do not cut or shave the hair around the wound.'],
        warning: ['A soft swelling under the scalp keeps growing, or you have a bad headache, vomiting or drowsiness.'],
      },
      face: {
        stitches: 'Stitches on the face usually come out after about 5 days.',
        aftercare: ['Keep the wound clean and put on a thin layer of the ointment you were given twice a day.', 'Protect the scar from the sun for at least 6 months.'],
        warning: ['Part of your face becomes weak or droops.', 'Clear fluid leaks from a wound on the cheek, especially when you eat.'],
      },
      eyelid: {
        stitches: 'Stitches on the eyelid usually come out after about 5 days; stitches at the edge of the lid may stay a few days longer.',
        aftercare: ['Do not rub the eye. Use the eye ointment as you were shown.', 'Sleep with your head raised for the first few nights to reduce swelling.'],
        warning: ['Your sight becomes blurred or the eye becomes very painful or red.', 'The eye will not close or keeps watering.'],
      },
      nose: {
        stitches: 'Stitches on the nose usually come out after about 5 days.',
        aftercare: ['Do not blow your nose hard for a week.', 'Sleep with your head raised for the first few nights.'],
        warning: ['The inside of your nose becomes swollen and blocked on both sides, or very painful.'],
      },
      lip_mouth: {
        stitches: 'Stitches on the skin of the lip come out after about 5 days. Stitches inside the mouth dissolve by themselves.',
        aftercare: ['Rinse your mouth with clean salt water after meals.', 'Eat soft food and avoid very hot or spicy food for a few days.'],
        warning: ['Bleeding from the mouth does not stop with pressure.', 'You find it hard to swallow or breathe, or the swelling grows.'],
      },
      ear: {
        stitches: 'Stitches on the ear usually come out after about 7 days. The pad on the ear is checked the next day.',
        aftercare: ['Keep the pad on the ear dry and in place until it is checked.', 'Do not sleep on the injured ear.'],
        warning: ['The ear becomes swollen again, hot, red or very painful.'],
      },
      neck: {
        stitches: 'Stitches in the neck usually come out after about 7 days.',
        aftercare: ['Keep the wound clean and dry for 48 hours, then wash gently.'],
        warning: ['A swelling in the neck grows, or you have difficulty breathing, swallowing or speaking.'],
      },
      trunk: {
        stitches: 'Stitches on the chest, tummy or back usually come out after 10 to 14 days.',
        aftercare: ['Keep the wound clean and dry for 48 hours, then wash gently.', 'Avoid heavy lifting and stretching the wound until the stitches are out.'],
        warning: ['You become short of breath, or have chest pain or a swollen, painful tummy.'],
      },
      upper_limb: {
        stitches: 'Stitches on the arm usually come out after 10 to 14 days.',
        aftercare: ['Keep the arm raised for the first 2 days to reduce swelling.', 'Keep the wound clean and dry for 48 hours, then wash gently.'],
        warning: ['The hand or fingers become numb, cold, pale or blue, or you cannot move them.'],
      },
      hand: {
        stitches: 'Stitches on the hand or finger usually come out after 10 to 14 days.',
        aftercare: ['Keep the hand raised above the level of your heart for the first 2 days.', 'Move the fingers that are not injured from the first day.', 'Take off rings on that hand.'],
        warning: ['The finger becomes cold, pale or blue, or the swelling and pain get worse.', 'The finger swells like a sausage and hurts when you straighten it.'],
      },
      structures: {
        stitches: 'Skin stitches come out after 10 to 14 days. The repaired tendon, nerve or blood vessel inside takes many weeks to heal.',
        aftercare: ['Wear the splint all the time until you are told you can take it off.', 'Do the exercises exactly as the therapist shows you; they are part of the treatment.', 'Do not grip, lift or carry with the hand until you are told it is safe (usually about 12 weeks after a tendon repair).'],
        warning: ['You feel a snap or suddenly cannot bend or straighten the finger.', 'The hand or finger becomes cold, pale or blue.'],
      },
      lower_limb: {
        stitches: 'Stitches on the leg or foot usually come out after 10 to 14 days (about 14 days on the sole of the foot).',
        aftercare: ['Keep the leg raised when sitting for the first few days.', 'Do not walk on a wound on the sole until it has healed; use the crutches or footwear you were given.'],
        warning: ['The calf becomes painful and swollen.', 'The toes become numb, cold or pale.'],
      },
      perineum: {
        stitches: 'The stitches dissolve by themselves over 2 to 3 weeks; nothing needs removing.',
        aftercare: ['Wash with clean water after passing urine or opening your bowels, and pat dry.', 'Wear loose cotton underwear.'],
        warning: ['You cannot pass urine, or there is blood in the urine.', 'The swelling grows or the pain becomes severe.'],
      },
      any_site: {
        stitches: 'We will tell you when to come back to have the stitches removed; it depends on where the wound is.',
        aftercare: ['Keep the dressing clean and dry and come for the dressing changes you were given.', 'Raise the injured part to reduce swelling.'],
        warning: ['After an animal bite: tingling at the bite, fever, or fear of water.'],
      },
    },
    procedures: {
      'trauma-scalp-001': 'Cleaning and stitching (or stapling) a cut on the scalp.',
      'trauma-scalp-002': 'Cleaning and stitching a deep or long cut on the scalp in layers.',
      'trauma-scalp-003': 'An operation to clean a large area of torn scalp and put it back, or cover it with a skin graft or flap.',
      'trauma-face-001': 'Careful stitching of a cut on the forehead in layers.',
      'trauma-face-002': 'Careful stitching of a cut on the eyebrow, lining up the brow (the eyebrow is not shaved).',
      'trauma-face-003': 'Careful stitching of a cut on the cheek in layers.',
      'trauma-face-004': 'An operation to explore a cut on the cheek and repair the saliva duct or a nerve that moves the face.',
      'trauma-face-005': 'Careful stitching of a cut on the chin in layers.',
      'trauma-face-006': 'Careful repair of several cuts, or a torn cut, on the face.',
      'trauma-eyelid-001': 'Fine stitching of a cut on the skin of the eyelid.',
      'trauma-eyelid-002': 'Careful repair of a cut through the edge or the full thickness of the eyelid, lining up the lid edge.',
      'trauma-eyelid-003': 'An operation to repair the tear duct of the eyelid over a small tube, with the eye doctors.',
      'trauma-nose-001': 'Fine stitching of a cut on the skin of the nose.',
      'trauma-nose-002': 'Careful repair of a deep cut through the nose or the rim of the nostril, layer by layer.',
      'trauma-nose-003': 'Draining a collection of blood inside the nose to protect the nose cartilage.',
      'trauma-lip-001': 'Careful stitching of a cut on the lip, lining up the edge of the lip exactly.',
      'trauma-lip-002': 'Careful repair of a cut right through the lip: the inside, the muscle and the skin.',
      'trauma-lip-003': 'Careful repair of a cut at the corner of the mouth.',
      'trauma-oral-001': 'Stitching a cut inside the mouth with stitches that dissolve.',
      'trauma-oral-002': 'Stitching a cut on the tongue with stitches that dissolve.',
      'trauma-ear-001': 'Stitching a cut on the ear, with a pad to stop blood collecting.',
      'trauma-ear-002': 'Careful repair of a cut through the ear and its cartilage, with a pad to stop blood collecting.',
      'trauma-ear-003': 'Draining a collection of blood in the ear and putting on a pressure pad, to stop the ear thickening.',
      'trauma-ear-004': 'Repair of a torn earlobe.',
      'trauma-neck-001': 'Stitching a cut on the neck in layers.',
      'trauma-neck-002': 'An operation to explore a deep cut in the neck and repair what is injured.',
      'trauma-trunk-001': 'Cleaning and stitching a cut on the chest, tummy or back.',
      'trauma-trunk-002': 'Cleaning and stitching a long or deep cut on the chest, tummy or back in layers.',
      'trauma-trunk-003': 'Stitching a cut on the breast in layers.',
      'trauma-ul-001': 'Cleaning and stitching a cut on the arm.',
      'trauma-ul-002': 'Cleaning and stitching a long or deep cut on the arm in layers.',
      'trauma-ul-003': 'An operation to explore a cut at the wrist and repair the tendons, nerves and blood vessels.',
      'trauma-hand-001': 'Cleaning and stitching a cut on the hand.',
      'trauma-hand-002': 'Cleaning and stitching a cut on a finger.',
      'trauma-hand-003': 'Repair of the nail bed under the nail, with the nail (or a splint) put back.',
      'trauma-hand-004': 'Treatment of a fingertip injury with dressings, or tidying and closing the tip.',
      'trauma-hand-005': 'Covering a fingertip injury with a small flap of nearby skin.',
      'trauma-tendon-001': 'An operation to repair the tendon that bends the tip of the finger.',
      'trauma-tendon-002': 'An operation to repair the tendons that bend the finger, inside the finger.',
      'trauma-tendon-003': 'An operation to repair the tendons that bend the fingers, in the palm, wrist or forearm.',
      'trauma-tendon-004': 'An operation to repair the tendon that bends the thumb.',
      'trauma-tendon-005': 'An operation to repair the tendon that straightens the finger.',
      'trauma-tendon-006': 'An operation to repair the tendons that straighten the fingers or thumb, on the back of the hand, wrist or forearm.',
      'trauma-nerve-001': 'An operation to repair a cut nerve of the finger under a microscope.',
      'trauma-nerve-002': 'An operation to repair a cut nerve of the arm or leg under a microscope.',
      'trauma-vessel-001': 'An operation to repair an injured blood vessel.',
      'trauma-vessel-002': 'An operation to tie off a bleeding blood vessel.',
      'trauma-ll-001': 'Cleaning and stitching a cut on the leg.',
      'trauma-ll-002': 'Cleaning and stitching a long or deep cut on the leg in layers.',
      'trauma-ll-003': 'Cleaning a torn flap of skin on the shin and laying it back with paper strips, or a skin graft.',
      'trauma-ll-004': 'Cleaning and stitching a cut on the ankle or foot.',
      'trauma-ll-005': 'Cleaning and stitching a cut on the sole of the foot.',
      'trauma-ll-006': 'Cleaning and stitching a cut on a toe, or repairing the toenail bed.',
      'trauma-perineum-001': 'Repair of a cut between the legs with stitches that dissolve.',
      'trauma-genital-001': 'Repair of a cut on the scrotum with stitches that dissolve.',
      'trauma-genital-002': 'Repair of a cut on the skin of the penis with stitches that dissolve.',
      'trauma-genital-003': 'Repair of a cut on the vulva with stitches that dissolve.',
      'trauma-any-001': 'An operation to clean a dirty or crushed wound thoroughly in theatre.',
      'trauma-any-002': 'Closing a wound with stitches a few days after it was cleaned, once it is clean.',
      'trauma-any-003': 'An operation to clean an injury where the skin was torn off, and put the skin back as a graft or cover it later.',
      'trauma-any-004': 'Cleaning a bite wound well, then closing it or leaving it open for a few days to lower the risk of infection.',
      'trauma-any-005': 'An operation to wash out the knuckle joint after a tooth injury from a punch.',
      'trauma-any-006': 'Finding and removing a piece of glass, wood or metal from under the skin.',
      'trauma-any-007': 'Careful repair of a large or deep cut in several layers.',
      'trauma-any-008': 'Careful, fine stitching of a cut in a visible area to give the best scar.',
      'trauma-any-009': 'Exploring and repairing a cut while the child is asleep under a general anaesthetic.',
    } as Record<string, string>,
    /** The patient line for a repair: what it is, when it is planned, when the stitches come out. */
    line: (what: string, stitches: string, when?: string) => `${what}${when ? ` Planned ${when}.` : ''} ${stitches}`,
  },
} as const;

export type PlanLocale = typeof planEn;
export type ConditionLocale = PlanLocale['conditions'][keyof PlanLocale['conditions']];
