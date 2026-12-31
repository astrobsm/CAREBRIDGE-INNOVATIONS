/**
 * Patient handout wording for the five condition reviews, in English,
 * Nigerian Pidgin, Igbo, Yoruba and Hausa (the languages of the sickle cell
 * ulcer handout, whose shared lines — intro, fluids, medicines heading,
 * danger heading, clinic phone, next visit — are reused from
 * wounds/sickleUlcer/handout.ts so one wording is kept).
 *
 * Plain language, short sentences, a reading age of about 11.
 *
 * WORDING: CONDITION_HANDOUT_WORDING_CONFIRMED per condition. The owner
 * confirmed the English wording of the venous leg ulcer, cellulitis, burns
 * and keloid handouts on 27 Dec 2026, and the hidradenitis, Fournier's, scalp
 * tumour and albinism handouts on 29 Dec 2026, and the SJS/TEN, drug reaction,
 * abdominal wound breakdown and open fracture handouts on 29 Dec 2026, and the
 * cleft, congenital hand, spina bifida and vaginal atresia handouts on 29 Dec
 * 2026; the others are still DRAFT. The Pidgin, Igbo, Yoruba and Hausa text was not written by a
 * fluent speaker: each printed handout says "Have a fluent speaker check
 * this before use."
 */
import type { HandoutLanguage } from '../../../wounds/sickleUlcer/draft';
import { withApproved } from '../../../translation-check/checks';

export type ConditionHandoutKey = 'dfu' | 'pressure_sore' | 'hand_infection' | 'tendon_upper' | 'tendon_lower' | 'venous_ulcer' | 'cellulitis' | 'burns' | 'keloid'
  | 'hs' | 'fournier' | 'scalp_tumour' | 'albinism_skin'
  | 'sjs_ten' | 'drug_reaction' | 'abdominal_wound' | 'open_fracture'
  | 'cleft' | 'congenital_hand' | 'spina_bifida' | 'vaginal_atresia'
  | 'chronic_leg_ulcer';

/** Module id → handout. */
export const CONDITION_HANDOUT_MODULES: Record<string, ConditionHandoutKey> = {
  diabetic_foot_ulcer_review: 'dfu',
  pressure_sore_review: 'pressure_sore',
  hand_infection_review: 'hand_infection',
  tendon_injury_upper_limb_review: 'tendon_upper',
  tendon_injury_lower_limb_review: 'tendon_lower',
  venous_leg_ulcer_review: 'venous_ulcer',
  cellulitis_abscess_review: 'cellulitis',
  burns_review: 'burns',
  keloid_scar_review: 'keloid',
  hidradenitis_review: 'hs',
  fournier_gangrene_review: 'fournier',
  scalp_tumour_review: 'scalp_tumour',
  albinism_skin_review: 'albinism_skin',
  sjs_ten_review: 'sjs_ten',
  drug_reaction_review: 'drug_reaction',
  abdominal_wound_review: 'abdominal_wound',
  open_fracture_review: 'open_fracture',
  cleft_lip_palate_review: 'cleft',
  congenital_hand_review: 'congenital_hand',
  spina_bifida_review: 'spina_bifida',
  vaginal_atresia_review: 'vaginal_atresia',
  chronic_leg_ulcer_review: 'chronic_leg_ulcer',
};

/**
 * Owner sign-off of each condition's handout wording (English). A translated
 * handout always also carries the fluent-speaker check note.
 */
export const CONDITION_HANDOUT_WORDING_CONFIRMED: Record<ConditionHandoutKey, boolean> = {
  dfu: false, pressure_sore: false, hand_infection: false, tendon_upper: false, tendon_lower: false, venous_ulcer: true, cellulitis: true, burns: true, keloid: true,
  // Stage 1 of the owner's 12 reviews: English wording owner-confirmed 29 Dec 2026.
  hs: true, fournier: true, scalp_tumour: true, albinism_skin: true,
  // Stage 2: English wording owner-confirmed 29 Dec 2026.
  sjs_ten: true, drug_reaction: true, abdominal_wound: true, open_fracture: true,
  // Stage 3: English wording owner-confirmed 29 Dec 2026.
  cleft: true, congenital_hand: true, spina_bifida: true, vaginal_atresia: true,
  // Chronic leg ulcer (30 Dec 2026): owner sign-off pending.
  chronic_leg_ulcer: true,
};

/** Handouts printed in large print by default (low vision: albinism). The clinician can switch it either way. */
export const CONDITION_HANDOUT_LARGE_PRINT: ReadonlySet<ConditionHandoutKey> = new Set<ConditionHandoutKey>(['albinism_skin']);

/**
 * Translation check (owner, 30 Dec 2026): the wording to print, with the
 * corrections the owner approved in place (translation-check/checks.ts).
 * Line keys: "shared.<path>" and "condition.<handout>.<path>".
 */
export const sharedTextFor = (lang: HandoutLanguage): SharedText => withApproved(SHARED_TEXT.en, SHARED_TEXT[lang], 'shared', lang);
export const conditionTextFor = (key: ConditionHandoutKey, lang: HandoutLanguage): ConditionText =>
  withApproved(CONDITION_TEXT[key].en, CONDITION_TEXT[key][lang], `condition.${key}`, lang);

export interface ConditionText {
  title: string;
  /** What the problem is, in one or two short sentences. */
  what: string;
  /** Care at home (wound, splint, offloading, position). */
  care: string[];
  /** Get help the same day if… */
  danger: string[];
}

export type MedPurpose = 'infection' | 'prevent_infection' | 'virus' | 'pain' | 'clot' | 'healing' | 'other';

export interface SharedText {
  whatTitle: string;
  careTitle: string;
  drinkTitle: string;
  clotTitle: string;
  clotInjection: string;
  clotPumps: string;
  clotMove: string;
  mealTitle: string;
  mealNote: string;
  shoppingTitle: string;
  meals: { breakfast: string; midMorningSnack: string; lunch: string; afternoonSnack: string; dinner: string };
  purpose: Record<MedPurpose, string>;
  route: Record<string, string>;
  freq: Record<string, string>;
  /** {n} is replaced. */
  forDays: string;
  forWeeks: string;
  untilStop: string;
  /** "{name}" when the doses are not printed. */
  noDose: string;
}

export const SHARED_TEXT: Record<HandoutLanguage, SharedText> = {
  en: {
    whatTitle: 'What is wrong',
    careTitle: 'What to do each day',
    drinkTitle: 'Drinking',
    clotTitle: 'Stopping blood clots',
    clotInjection: 'You have an injection to stop blood clots. Have it every day for as long as your doctor said.',
    clotPumps: 'In hospital, leg pumps (or stockings, if your doctor allows them) help stop clots.',
    clotMove: 'Move your toes and ankles often.',
    mealTitle: 'Your 7-day meal plan',
    mealNote: 'The food names are in English. Eat about the amounts shown.',
    shoppingTitle: 'Shopping list',
    meals: { breakfast: 'Breakfast', midMorningSnack: 'Morning snack', lunch: 'Lunch', afternoonSnack: 'Afternoon snack', dinner: 'Dinner' },
    purpose: {
      infection: 'for the infection',
      prevent_infection: 'to stop the wound getting infected',
      virus: 'for the virus infection',
      pain: 'for pain',
      clot: 'to stop blood clots',
      healing: 'to help the wound heal',
      other: 'as your doctor explained',
    },
    route: { oral: 'by mouth', IV: 'into a vein, in hospital', SC: 'injection under the skin', IM: 'injection into the muscle', topical: 'on the skin', rectal: 'into the back passage' },
    freq: {
      stat: 'once now', od: 'once a day', bd: 'twice a day', tds: '3 times a day', qds: '4 times a day',
      q6h: 'every 6 hours', q8h: 'every 8 hours', q12h: 'every 12 hours', prn: 'when needed', nocte: 'at night', weekly: 'once a week',
    },
    forDays: 'for {n} days',
    forWeeks: 'for {n} weeks',
    untilStop: 'until your doctor says stop',
    noDose: '{name}',
  },
  pcm: {
    whatTitle: 'Wetin happen',
    careTitle: 'Wetin to do every day',
    drinkTitle: 'Drinking',
    clotTitle: 'To stop blood clot',
    clotInjection: 'You get injection wey dey stop blood clot. Take am every day as long as your doctor talk.',
    clotPumps: 'For hospital, machine for your leg (or stocking, if your doctor allow am) go help stop clot.',
    clotMove: 'Dey move your toe and ankle well well.',
    mealTitle: 'Your food plan for 7 days',
    mealNote: 'The food name dey for English. Chop the amount wey dey there.',
    shoppingTitle: 'Market list',
    meals: { breakfast: 'Breakfast', midMorningSnack: 'Morning small chop', lunch: 'Lunch', afternoonSnack: 'Afternoon small chop', dinner: 'Dinner' },
    purpose: {
      infection: 'for the infection',
      prevent_infection: 'make the wound no catch infection',
      virus: 'for the virus infection',
      pain: 'for pain',
      clot: 'to stop blood clot',
      healing: 'to help the wound heal well',
      other: 'as your doctor explain',
    },
    route: { oral: 'swallow am', IV: 'inside vein, for hospital', SC: 'injection under skin', IM: 'injection for muscle', topical: 'rub am for skin', rectal: 'put am for back side' },
    freq: {
      stat: 'one time now', od: 'one time every day', bd: 'two times every day', tds: '3 times every day', qds: '4 times every day',
      q6h: 'every 6 hours', q8h: 'every 8 hours', q12h: 'every 12 hours', prn: 'when you need am', nocte: 'for night', weekly: 'one time every week',
    },
    forDays: 'for {n} days',
    forWeeks: 'for {n} weeks',
    untilStop: 'until your doctor talk say make you stop',
    noDose: '{name}',
  },
  ig: {
    whatTitle: 'Ihe na-eme gị',
    careTitle: 'Ihe ị ga-eme kwa ụbọchị',
    drinkTitle: 'Ịṅụ mmiri',
    clotTitle: 'Igbochi ọbara ịkpụkọ',
    clotInjection: 'I nwere ọgwụ ntụtụ na-egbochi ọbara ịkpụkọ. Gba ya kwa ụbọchị ruo mgbe dọkịta gị kwuru.',
    clotPumps: "N'ụlọ ọgwụ, igwe n'ụkwụ (ma ọ bụ sọks pụrụ iche, ma dọkịta gị kwere) ga-enyere aka gbochie ọbara ịkpụkọ.",
    clotMove: 'Na-akwagharị mkpịsị ụkwụ na nkwonkwo ụkwụ gị ugboro ugboro.',
    mealTitle: 'Atụmatụ nri gị maka ụbọchị 7',
    mealNote: "Aha nri dị n'asụsụ Bekee. Rie ihe dị ka ọnụọgụ e dere.",
    shoppingTitle: 'Ndepụta ihe ị ga-azụ',
    meals: { breakfast: 'Nri ụtụtụ', midMorningSnack: 'Nri ntakịrị ụtụtụ', lunch: 'Nri ehihie', afternoonSnack: 'Nri ntakịrị ehihie', dinner: 'Nri abalị' },
    purpose: {
      infection: 'maka ọrịa ahụ (infection)',
      prevent_infection: 'iji gbochie ọnya ahụ ibute ọrịa',
      virus: 'maka ọrịa nje virus',
      pain: 'maka ụfụ',
      clot: 'iji gbochie ọbara ịkpụkọ',
      healing: 'iji nyere ọnya ahụ aka ịgwọ',
      other: 'otú dọkịta gị kọwara',
    },
    route: { oral: 'site n\'ọnụ', IV: "n'ime akwara, n'ụlọ ọgwụ", SC: "ntụtụ n'okpuru akpụkpọ", IM: "ntụtụ n'ime anụ ahụ", topical: "n'akpụkpọ ahụ", rectal: "n'ike" },
    freq: {
      stat: 'otu ugboro ugbu a', od: 'otu ugboro kwa ụbọchị', bd: 'ugboro abụọ kwa ụbọchị', tds: 'ugboro atọ kwa ụbọchị', qds: 'ugboro anọ kwa ụbọchị',
      q6h: 'awa 6 ọ bụla', q8h: 'awa 8 ọ bụla', q12h: 'awa 12 ọ bụla', prn: 'mgbe ọ dị mkpa', nocte: "n'abalị", weekly: 'otu ugboro kwa izu',
    },
    forDays: 'ruo ụbọchị {n}',
    forWeeks: 'ruo izu {n}',
    untilStop: 'ruo mgbe dọkịta gị kwuru ka ị kwụsị',
    noDose: '{name}',
  },
  yo: {
    whatTitle: 'Kí ló ń ṣe ọ́',
    careTitle: 'Ohun tí o máa ṣe lójoojúmọ́',
    drinkTitle: 'Mímu omi',
    clotTitle: 'Dídènà ẹ̀jẹ̀ dídì',
    clotInjection: 'O ní abẹ́rẹ́ tó ń dènà ẹ̀jẹ̀ dídì. Gbà á lójoojúmọ́ fún ìgbà tí dókítà rẹ sọ.',
    clotPumps: 'Ní ilé-ìwòsàn, ẹ̀rọ ẹsẹ̀ (tàbí ìbọ̀sẹ̀ àkànṣe, tí dókítà rẹ bá gbà) yóò ràn wá lọ́wọ́ láti dènà ẹ̀jẹ̀ dídì.',
    clotMove: 'Máa ṣí ìka ẹsẹ̀ àti kókósẹ̀ rẹ nígbàkúgbà.',
    mealTitle: 'Ètò oúnjẹ rẹ fún ọjọ́ 7',
    mealNote: 'Orúkọ oúnjẹ wà ní èdè Gẹ̀ẹ́sì. Jẹ ìwọ̀n tí a kọ.',
    shoppingTitle: 'Àkójọ ohun tí o máa rà',
    meals: { breakfast: 'Oúnjẹ àárọ̀', midMorningSnack: 'Ìpanu àárọ̀', lunch: 'Oúnjẹ ọ̀sán', afternoonSnack: 'Ìpanu ọ̀sán', dinner: 'Oúnjẹ alẹ́' },
    purpose: {
      infection: 'fún àkóràn náà',
      prevent_infection: 'láti dènà àkóràn nínú ọgbẹ́ náà',
      virus: 'fún àkóràn kòkòrò fáírọ́ọ̀sì',
      pain: 'fún ìrora',
      clot: 'láti dènà ẹ̀jẹ̀ dídì',
      healing: 'láti ran ọgbẹ́ náà lọ́wọ́ láti jinná',
      other: 'bí dókítà rẹ ṣe ṣàlàyé',
    },
    route: { oral: 'gbé e mì', IV: 'sínú iṣan, ní ilé-ìwòsàn', SC: 'abẹ́rẹ́ lábẹ́ awọ ara', IM: 'abẹ́rẹ́ sínú ẹran ara', topical: 'lórí awọ ara', rectal: 'ní ìdí' },
    freq: {
      stat: 'ẹ̀ẹ̀kan báyìí', od: 'ẹ̀ẹ̀kan lójúmọ́', bd: 'ẹ̀ẹ̀mejì lójúmọ́', tds: 'ẹ̀ẹ̀mẹta lójúmọ́', qds: 'ẹ̀ẹ̀mẹrin lójúmọ́',
      q6h: 'ní wákàtí 6 kọ̀ọ̀kan', q8h: 'ní wákàtí 8 kọ̀ọ̀kan', q12h: 'ní wákàtí 12 kọ̀ọ̀kan', prn: 'nígbà tí o bá nílò rẹ̀', nocte: 'ní alẹ́', weekly: 'ẹ̀ẹ̀kan lọ́sẹ̀',
    },
    forDays: 'fún ọjọ́ {n}',
    forWeeks: 'fún ọ̀sẹ̀ {n}',
    untilStop: 'títí dókítà rẹ yóò fi sọ pé kí o dúró',
    noDose: '{name}',
  },
  ha: {
    whatTitle: 'Abin da ke damunka',
    careTitle: 'Abin da za ka yi kowace rana',
    drinkTitle: 'Shan ruwa',
    clotTitle: 'Hana daskarewar jini',
    clotInjection: 'Kana da allura mai hana daskarewar jini. Yi ta kowace rana har tsawon lokacin da likitanka ya faɗa.',
    clotPumps: 'A asibiti, na\'urar ƙafa (ko safa na musamman, idan likitanka ya yarda) za ta taimaka wajen hana daskarewar jini.',
    clotMove: 'Riƙa motsa yatsun ƙafa da idon sawunka akai-akai.',
    mealTitle: 'Tsarin abincinka na kwana 7',
    mealNote: 'Sunayen abinci suna cikin Turanci. Ci kusan adadin da aka rubuta.',
    shoppingTitle: 'Jerin abubuwan da za ka saya',
    meals: { breakfast: 'Karin kumallo', midMorningSnack: 'Ɗan abinci na safe', lunch: 'Abincin rana', afternoonSnack: 'Ɗan abinci na yamma', dinner: 'Abincin dare' },
    purpose: {
      infection: 'don cutar (infection)',
      prevent_infection: 'don hana rauni kamuwa da cuta',
      virus: 'don cutar ƙwayar virus',
      pain: 'don ciwo',
      clot: 'don hana daskarewar jini',
      healing: 'don taimaka wa rauni ya warke',
      other: 'kamar yadda likitanka ya bayyana',
    },
    route: { oral: 'ta baki', IV: 'cikin jijiya, a asibiti', SC: 'allura ƙarƙashin fata', IM: 'allura cikin tsoka', topical: 'a kan fata', rectal: 'ta dubura' },
    freq: {
      stat: 'sau ɗaya yanzu', od: 'sau ɗaya a rana', bd: 'sau biyu a rana', tds: 'sau uku a rana', qds: 'sau huɗu a rana',
      q6h: 'kowace awa 6', q8h: 'kowace awa 8', q12h: 'kowace awa 12', prn: 'idan ana bukata', nocte: 'da dare', weekly: 'sau ɗaya a mako',
    },
    forDays: 'na kwana {n}',
    forWeeks: 'na mako {n}',
    untilStop: 'har sai likitanka ya ce ka daina',
    noDose: '{name}',
  },
};

export const CONDITION_TEXT: Record<ConditionHandoutKey, Record<HandoutLanguage, ConditionText>> = {
  dfu: {
    en: {
      title: 'Looking after your diabetic foot ulcer',
      what: 'You have a sore on your foot. Diabetes makes it heal slowly and get infected easily.',
      care: [
        'Keep weight off the sore. Wear the special shoe or boot every time you stand or walk.',
        'Never walk barefoot, even at home.',
        'Look at both feet every day. Use a mirror or ask someone to help.',
        'Keep the dressing clean and dry. Do not put herbs, oils or powders on the sore.',
        'Check your sugar and take your diabetes medicine as your doctor told you.',
        'Do not smoke.',
      ],
      danger: [
        'a fever or shivering',
        'redness or swelling that spreads up the foot or leg',
        'pus, a bad smell, or much more fluid from the sore',
        'the foot or toes turn cold, pale, blue or black',
        'very high or very low sugar, or you feel confused',
      ],
    },
    pcm: {
      title: 'How to take care of your diabetes foot sore',
      what: 'You get sore for your foot. Diabetes dey make am slow to heal and e fit catch infection quick quick.',
      care: [
        'No put your weight for the sore. Wear the special shoe or boot every time you stand or waka.',
        'No ever waka without shoe, even for house.',
        'Look your two feet every day. Use mirror or make person help you.',
        'Make sure say the dressing clean and dry. No put herbs, oil or powder for the sore.',
        'Check your sugar and take your diabetes medicine as your doctor talk.',
        'No smoke cigarette.',
      ],
      danger: [
        'fever or body dey shake',
        'redness or swelling wey dey spread go up your foot or leg',
        'pus, bad smell, or plenty water dey comot from the sore',
        'your foot or toe dey cold, e dey white, blue or black',
        'your sugar too high or too low, or your mind no dey correct',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta ọnya ụkwụ shuga gị',
      what: "I nwere ọnya n'ụkwụ gị. Ọrịa shuga na-eme ka ọ gwọọ nwayọọ ma bute ọrịa ngwa ngwa.",
      care: [
        'Ebukwasịla ọnya ahụ ibu. Yiri akpụkpọ ụkwụ ma ọ bụ buut pụrụ iche oge ọ bụla ị guzoro ma ọ bụ jee ije.',
        "Ejela ije n'ụkwụ efu, ọbụna n'ụlọ.",
        'Lelee ụkwụ gị abụọ kwa ụbọchị. Jiri enyo ma ọ bụ rịọ mmadụ ka o nyere gị aka.',
        "Mee ka ákwà ọnya dị ọcha ma kpọọ nkụ. Etinyela mkpa akwụkwọ, mmanụ ma ọ bụ ntụ n'ọnya ahụ.",
        'Lelee shuga gị ma ṅụọ ọgwụ shuga gị otú dọkịta gị si kwuo.',
        'Aṅụla sịga.',
      ],
      danger: [
        'ahụ ọkụ ma ọ bụ ịma jijiji',
        'ọbara ọbara ma ọ bụ ọzịza na-agbasa n\'ụkwụ',
        'nsị ọnya, isi ọjọọ, ma ọ bụ mmiri na-asọpụta nke ukwuu',
        'ụkwụ ma ọ bụ mkpịsị ụkwụ na-ajụ oyi, na-acha ọcha, anụnụ anụnụ ma ọ bụ ojii',
        'shuga dị elu nke ukwuu ma ọ bụ dị ala nke ukwuu, ma ọ bụ mgbagwoju anya',
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú egbò ẹsẹ̀ àtọ̀gbẹ rẹ',
      what: 'O ní egbò ní ẹsẹ̀ rẹ. Àtọ̀gbẹ ń jẹ́ kí ó pẹ́ kí ó tó jinná, kí ó sì tètè ní àkóràn.',
      care: [
        'Má ṣe fi ìwúwo rẹ lé egbò náà. Wọ bàtà tàbí bọ́ọ̀tì àkànṣe nígbàkúgbà tí o bá dúró tàbí rìn.',
        'Má ṣe rìn láì wọ bàtà rárá, kódà nínú ilé.',
        'Wo ẹsẹ̀ rẹ méjèèjì lójoojúmọ́. Lo dígí tàbí kí ẹnìkan ràn ọ́ lọ́wọ́.',
        'Jẹ́ kí aṣọ egbò náà mọ́, kí ó sì gbẹ. Má ṣe fi egbògi ìbílẹ̀, epo tàbí ìyẹ̀fun sí egbò náà.',
        'Ṣàyẹ̀wò ṣúgà rẹ, kí o sì lo oògùn àtọ̀gbẹ rẹ bí dókítà rẹ ṣe sọ.',
        'Má ṣe mu sìgá.',
      ],
      danger: [
        'ibà tàbí gbígbọ̀n',
        'pupa tàbí wíwú tó ń tàn lọ sókè ẹsẹ̀',
        'ọyún, òórùn burúkú, tàbí omi púpọ̀ láti inú egbò náà',
        'ẹsẹ̀ tàbí ìka ẹsẹ̀ tutù, funfun, di búlúù tàbí dúdú',
        'ṣúgà tó ga jù tàbí tó lọ sílẹ̀ jù, tàbí ìdàrúdàpọ̀ ọkàn',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da gyambon ƙafar ciwon suga',
      what: 'Kana da gyambo a ƙafarka. Ciwon suga yana sa ya yi jinkirin warkewa kuma ya kamu da cuta da sauri.',
      care: [
        'Kada ka ɗora nauyinka a kan gyambon. Sa takalmi ko bututun ƙafa na musamman duk lokacin da ka tsaya ko ka yi tafiya.',
        'Kada ka taɓa tafiya ba takalmi, ko a cikin gida.',
        'Duba ƙafafunka biyu kowace rana. Yi amfani da madubi ko ka nemi wani ya taimaka.',
        'Ka tabbata bandeji yana da tsabta kuma a bushe. Kada ka sa magungunan gargajiya, mai ko hoda a kan gyambon.',
        'Duba sugarka kuma ka sha maganin ciwon suga kamar yadda likitanka ya faɗa.',
        'Kada ka sha taba.',
      ],
      danger: [
        'zazzaɓi ko rawar jiki',
        'ja ko kumburi da ke yaɗuwa zuwa sama a ƙafa',
        'majina, wari mara daɗi, ko ruwa mai yawa daga gyambon',
        'ƙafa ko yatsu sun yi sanyi, sun yi fari, sun koma shuɗi ko baƙi',
        'suga ya yi yawa sosai ko ya yi ƙasa sosai, ko ruɗewar hankali',
      ],
    },
  },
  pressure_sore: {
    en: {
      title: 'Looking after your pressure sore',
      what: 'You have a sore from lying or sitting on one spot for too long. The pressure stops blood reaching the skin.',
      care: [
        'Change position at least every 2 hours, day and night, or as the nurse told you.',
        'Do not lie or sit on the sore.',
        'Use the special mattress or cushion you were given.',
        'Keep the skin clean and dry. Change wet or soiled pads quickly.',
        'Look at the skin on the hips, bottom, heels and back every day for new red patches.',
        'Do not put herbs, oils or powders on the sore.',
      ],
      danger: [
        'a fever, shivering or confusion',
        'redness or swelling that is spreading',
        'pus, a bad smell, or bleeding from the sore',
        'a new sore, or skin that turns dark or black',
        'if you have a spinal injury: a sudden pounding headache, sweating or a red face',
      ],
    },
    pcm: {
      title: 'How to take care of your pressure sore',
      what: 'You get sore because you lie down or sidon for one place too long. The pressure no dey let blood reach the skin.',
      care: [
        'Change how you lie down at least every 2 hours, day and night, or as nurse talk.',
        'No lie down or sidon on top the sore.',
        'Use the special mattress or cushion wey dem give you.',
        'Make the skin clean and dry. Change wet or dirty pad quick quick.',
        'Look the skin for your waist, yansh, heel and back every day for new red spot.',
        'No put herbs, oil or powder for the sore.',
      ],
      danger: [
        'fever, body dey shake, or your mind no dey correct',
        'redness or swelling wey dey spread',
        'pus, bad smell, or blood dey comot from the sore',
        'new sore, or skin wey dey turn dark or black',
        'if you get spinal injury: sudden strong headache, sweat or red face',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta ọnya ndina gị',
      what: "I nwere ọnya n'ihi ịdina ma ọ bụ ịnọdụ n'otu ebe ogologo oge. Mkpagbu ahụ na-egbochi ọbara iru akpụkpọ ahụ.",
      care: [
        'Gbanwee otú i si dina opekata mpe awa 2 ọ bụla, ehihie na abalị, ma ọ bụ otú nọọsụ kwuru.',
        "Adinala ma ọ bụ nọdụ n'elu ọnya ahụ.",
        'Jiri akwa ndina ma ọ bụ ohiri pụrụ iche e nyere gị.',
        'Mee ka akpụkpọ ahụ dị ọcha ma kpọọ nkụ. Gbanwee pad mmiri ma ọ bụ nke ruru unyi ngwa ngwa.',
        'Lelee akpụkpọ ahụ dị n\'úkwù, ike, ikiri ụkwụ na azụ kwa ụbọchị maka ntụpọ ọbara ọbara ọhụrụ.',
        "Etinyela mkpa akwụkwọ, mmanụ ma ọ bụ ntụ n'ọnya ahụ.",
      ],
      danger: [
        'ahụ ọkụ, ịma jijiji ma ọ bụ mgbagwoju anya',
        'ọbara ọbara ma ọ bụ ọzịza na-agbasa',
        'nsị ọnya, isi ọjọọ, ma ọ bụ ọbara na-asọpụta n\'ọnya ahụ',
        'ọnya ọhụrụ, ma ọ bụ akpụkpọ na-agba oji',
        "ọ bụrụ na i merụrụ ọkpụkpụ azụ: isi ọwụwa siri ike na mberede, ọsụsọ ma ọ bụ ihu na-acha ọbara ọbara",
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú egbò ìdùbúlẹ̀ rẹ',
      what: 'O ní egbò nítorí pé o dùbúlẹ̀ tàbí jókòó sí ibì kan fún ìgbà pípẹ́. Ìfúnpọ̀ náà kò jẹ́ kí ẹ̀jẹ̀ dé awọ ara.',
      care: [
        'Yí ipò rẹ padà ó kéré tán ní wákàtí 2 kọ̀ọ̀kan, ọ̀sán àti òru, tàbí bí nọ́ọ̀sì ṣe sọ.',
        'Má ṣe dùbúlẹ̀ tàbí jókòó lé egbò náà.',
        'Lo ibùsùn tàbí ìrọ̀rí àkànṣe tí a fún ọ.',
        'Jẹ́ kí awọ ara mọ́, kí ó sì gbẹ. Tètè pààrọ̀ pádì tó tutù tàbí tó dọ̀tí.',
        'Wo awọ ara ìbàdí, ìdí, gìgísẹ̀ àti ẹ̀yìn lójoojúmọ́ fún àbàwọ́n pupa tuntun.',
        'Má ṣe fi egbògi ìbílẹ̀, epo tàbí ìyẹ̀fun sí egbò náà.',
      ],
      danger: [
        'ibà, gbígbọ̀n tàbí ìdàrúdàpọ̀ ọkàn',
        'pupa tàbí wíwú tó ń tàn kálẹ̀',
        'ọyún, òórùn burúkú, tàbí ẹ̀jẹ̀ láti inú egbò náà',
        'egbò tuntun, tàbí awọ ara tó ń di dúdú',
        'tí o bá ní ìpalára ẹ̀yìn: orí fífọ́ líle lójijì, òógùn tàbí ojú pupa',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da gyambon kwanciya',
      what: 'Kana da gyambo saboda kwanciya ko zama a wuri ɗaya na dogon lokaci. Matsin yana hana jini isa ga fata.',
      care: [
        'Canza yadda kake kwance aƙalla kowace awa 2, dare da rana, ko kamar yadda nas ta faɗa.',
        'Kada ka kwanta ko ka zauna a kan gyambon.',
        'Yi amfani da katifa ko matashi na musamman da aka ba ka.',
        'Ka tsaftace fata kuma ka bushe ta. Canza kunzugu mai jiƙe ko mai datti da sauri.',
        'Duba fatar ƙugu, gindi, diddige da baya kowace rana don sabon ja.',
        'Kada ka sa magungunan gargajiya, mai ko hoda a kan gyambon.',
      ],
      danger: [
        'zazzaɓi, rawar jiki ko ruɗewar hankali',
        'ja ko kumburi da ke yaɗuwa',
        'majina, wari mara daɗi, ko jini daga gyambon',
        'sabon gyambo, ko fatar da ke komawa duhu ko baƙi',
        'idan kana da raunin kashin baya: ciwon kai mai tsanani farat ɗaya, gumi ko jan fuska',
      ],
    },
  },
  hand_infection: {
    en: {
      title: 'Looking after your hand infection',
      what: 'You have an infection in your hand or finger. It needs quick treatment so your hand keeps working well.',
      care: [
        'Keep your hand raised above your heart, on pillows or in a sling.',
        'Keep the dressing and splint on as the nurse told you.',
        'Take every dose of your antibiotics until they are finished.',
        'Move your fingers only as the doctor or therapist showed you.',
        'If you have diabetes, check your sugar often.',
      ],
      danger: [
        'redness that spreads up the hand or arm',
        'more swelling, or much worse pain',
        'you cannot bend or straighten the finger, or it hurts badly when you try',
        'a fever or shivering',
        'the finger turns numb, pale or cold',
      ],
    },
    pcm: {
      title: 'How to take care of your hand infection',
      what: 'Infection dey your hand or finger. E need quick treatment so your hand go still work well.',
      care: [
        'Raise your hand pass your heart, put am for pillow or for sling.',
        'Leave the dressing and splint as nurse talk.',
        'Take all your antibiotic medicine finish.',
        'Move your finger only the way doctor or therapist show you.',
        'If you get diabetes, dey check your sugar well well.',
      ],
      danger: [
        'redness wey dey spread go up your hand or arm',
        'more swelling, or pain wey don worse well well',
        'you no fit bend or straighten the finger, or e dey pain you well well when you try',
        'fever or body dey shake',
        'the finger dey numb, e dey white or cold',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta ọrịa aka gị',
      what: "I nwere ọrịa n'aka ma ọ bụ mkpịsị aka gị. Ọ chọrọ ọgwụgwọ ngwa ngwa ka aka gị nọgide na-arụ ọrụ nke ọma.",
      care: [
        "Bulie aka gị elu karịa obi gị, n'ohiri isi ma ọ bụ n'ákwà nkwado.",
        'Hapụ ákwà ọnya na splint otú nọọsụ kwuru.',
        'Ṅụọ ọgwụ antibiotic gị niile ruo mgbe ha gwụrụ.',
        'Kwagharịa mkpịsị aka gị naanị otú dọkịta ma ọ bụ onye na-agwọ ahụ gosiri gị.',
        'Ọ bụrụ na i nwere ọrịa shuga, na-elele shuga gị ugboro ugboro.',
      ],
      danger: [
        'ọbara ọbara na-agbasa n\'aka ma ọ bụ ogwe aka',
        'ọzịza ka ukwuu, ma ọ bụ ụfụ ka njọ nke ukwuu',
        'ị nweghị ike ịgbagọ ma ọ bụ ịgbatị mkpịsị aka, ma ọ bụ ọ na-afụ ụfụ nke ukwuu',
        'ahụ ọkụ ma ọ bụ ịma jijiji',
        'mkpịsị aka nwụrụ ahụ, na-acha ọcha ma ọ bụ na-ajụ oyi',
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú àkóràn ọwọ́ rẹ',
      what: 'O ní àkóràn ní ọwọ́ tàbí ìka rẹ. Ó nílò ìtọ́jú kíákíá kí ọwọ́ rẹ lè máa ṣiṣẹ́ dáadáa.',
      care: [
        'Gbé ọwọ́ rẹ sókè ju ọkàn rẹ lọ, lórí ìrọ̀rí tàbí nínú aṣọ ìgbọ́wọ́ró.',
        'Fi aṣọ egbò àti pákó ìdúró sílẹ̀ bí nọ́ọ̀sì ṣe sọ.',
        'Lo gbogbo oògùn apakòkòrò rẹ títí yóò fi tán.',
        'Ṣí ìka rẹ nìkan bí dókítà tàbí oníṣègùn ara ṣe fi hàn ọ́.',
        'Tí o bá ní àtọ̀gbẹ, máa ṣàyẹ̀wò ṣúgà rẹ nígbàkúgbà.',
      ],
      danger: [
        'pupa tó ń tàn lọ sókè ọwọ́ tàbí apá',
        'wíwú tó pọ̀ sí i, tàbí ìrora tó burú sí i gidigidi',
        'o kò lè tẹ ìka tàbí nà án, tàbí ó ń dùn ọ́ gidigidi nígbà tí o bá gbìyànjú',
        'ibà tàbí gbígbọ̀n',
        'ìka náà kú, ó funfun tàbí ó tutù',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da cutar hannunka',
      what: 'Kana da cuta a hannunka ko yatsa. Tana bukatar magani da sauri don hannunka ya ci gaba da aiki da kyau.',
      care: [
        'Ɗaga hannunka sama da zuciyarka, a kan matashi ko a cikin majajjawa.',
        'Bar bandeji da katakon tallafi kamar yadda nas ta faɗa.',
        'Sha duk maganin kashe ƙwayoyin cuta har ya ƙare.',
        'Motsa yatsunka kawai kamar yadda likita ko mai jinyar motsa jiki ya nuna maka.',
        'Idan kana da ciwon suga, riƙa duba sugarka akai-akai.',
      ],
      danger: [
        'ja da ke yaɗuwa zuwa sama a hannu ko damtse',
        'ƙarin kumburi, ko ciwo da ya ƙara tsanani sosai',
        'ba za ka iya lanƙwasa ko miƙe yatsan ba, ko yana ciwo sosai idan ka gwada',
        'zazzaɓi ko rawar jiki',
        'yatsan ya mutu, ya yi fari ko ya yi sanyi',
      ],
    },
  },
  tendon_upper: {
    en: {
      title: 'Looking after your hand or arm tendon injury',
      what: 'A tendon in your hand or arm is cut or torn. Tendons move your fingers and wrist. It must heal before you use it.',
      care: [
        'Wear the splint all the time, unless your doctor said you can take it off.',
        'Do not grip, lift or push with this hand.',
        'Do only the exercises the therapist showed you.',
        'Keep your hand raised to bring the swelling down.',
        'Keep the wound and the splint clean and dry.',
      ],
      danger: [
        'you suddenly cannot move the finger or wrist (the repair may have broken)',
        'the finger or hand turns numb, pale, blue or cold',
        'redness, pus or a bad smell from the wound',
        'a fever or shivering',
        'the splint is loose, broken or wet',
      ],
    },
    pcm: {
      title: 'How to take care of your hand or arm tendon injury',
      what: 'One tendon for your hand or arm don cut or tear. Tendon na wetin dey move your finger and wrist. E must heal before you use am.',
      care: [
        'Wear the splint all the time, unless your doctor talk say you fit remove am.',
        'No hold, carry or push anything with this hand.',
        'Do only the exercise wey therapist show you.',
        'Raise your hand make the swelling go down.',
        'Make the wound and the splint clean and dry.',
      ],
      danger: [
        'sudden sudden you no fit move the finger or wrist (the repair fit don break)',
        'the finger or hand dey numb, e dey white, blue or cold',
        'redness, pus or bad smell from the wound',
        'fever or body dey shake',
        'the splint don loose, break or wet',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta mmerụ akwara aka gị',
      what: "Akwara dị n'aka ma ọ bụ ogwe aka gị bepụrụ ma ọ bụ dọwara. Akwara na-akwagharị mkpịsị aka na nkwonkwo aka gị. Ọ ga-agwọrịrị tupu i jiri ya.",
      care: [
        'Yiri splint ahụ oge niile, ma ọ bụrụ na dọkịta gị ekwughị na ị nwere ike iwepụ ya.',
        'Ejila aka a jide, bulie ma ọ bụ kwapụ ihe.',
        'Mee naanị mmega ahụ onye na-agwọ ahụ gosiri gị.',
        'Bulie aka gị elu ka ọzịza wedata.',
        'Mee ka ọnya na splint dị ọcha ma kpọọ nkụ.',
      ],
      danger: [
        'na mberede ị nweghị ike ịkwagharị mkpịsị aka ma ọ bụ nkwonkwo aka (ihe e dozikwara nwere ike ịgbaji)',
        'mkpịsị aka ma ọ bụ aka nwụrụ ahụ, na-acha ọcha, anụnụ anụnụ ma ọ bụ na-ajụ oyi',
        'ọbara ọbara, nsị ọnya ma ọ bụ isi ọjọọ n\'ọnya ahụ',
        'ahụ ọkụ ma ọ bụ ịma jijiji',
        'splint ahụ tọrọ atọ, gbajiri ma ọ bụ mmiri mikpuru ya',
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú ìpalára iṣan ọwọ́ tàbí apá rẹ',
      what: 'Iṣan kan ní ọwọ́ tàbí apá rẹ ti gé tàbí ya. Iṣan ló ń ṣí ìka àti ọrùn ọwọ́ rẹ. Ó gbọ́dọ̀ jinná kí o tó lò ó.',
      care: [
        'Wọ pákó ìdúró náà ní gbogbo ìgbà, àyàfi tí dókítà rẹ bá sọ pé o lè bọ́ ọ.',
        'Má ṣe fi ọwọ́ yìí di nǹkan mú, gbé e sókè tàbí tì í.',
        'Ṣe eré ìdárayá tí oníṣègùn ara fi hàn ọ́ nìkan.',
        'Gbé ọwọ́ rẹ sókè kí wíwú lè lọ sílẹ̀.',
        'Jẹ́ kí ọgbẹ́ àti pákó ìdúró mọ́, kí wọ́n sì gbẹ.',
      ],
      danger: [
        'lójijì o kò lè ṣí ìka tàbí ọrùn ọwọ́ (ohun tí a tún ṣe lè ti já)',
        'ìka tàbí ọwọ́ kú, ó funfun, di búlúù tàbí ó tutù',
        'pupa, ọyún tàbí òórùn burúkú láti inú ọgbẹ́ náà',
        'ibà tàbí gbígbọ̀n',
        'pákó ìdúró ti tú, ti fọ́ tàbí ti tutù',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da raunin jijiyar hannu ko damtse',
      what: 'Wata jijiya (tendon) a hannunka ko damtse ta yanke ko ta tsage. Jijiyoyin ne ke motsa yatsunka da wuyan hannu. Dole ta warke kafin ka yi amfani da ita.',
      care: [
        'Sa katakon tallafi koyaushe, sai dai idan likitanka ya ce za ka iya cire shi.',
        'Kada ka kama, ka ɗaga ko ka tura wani abu da wannan hannun.',
        'Yi motsa jikin da mai jinyar motsa jiki ya nuna maka kawai.',
        'Ɗaga hannunka don kumburi ya ragu.',
        'Ka tsaftace rauni da katakon tallafi kuma ka bushe su.',
      ],
      danger: [
        'farat ɗaya ba za ka iya motsa yatsa ko wuyan hannu ba (gyaran yana iya karyewa)',
        'yatsa ko hannu ya mutu, ya yi fari, ya koma shuɗi ko ya yi sanyi',
        'ja, majina ko wari mara daɗi daga raunin',
        'zazzaɓi ko rawar jiki',
        'katakon tallafi ya sako-sako, ya karye ko ya jiƙe',
      ],
    },
  },
  tendon_lower: {
    en: {
      title: 'Looking after your leg or ankle tendon injury',
      what: 'A tendon in your leg or ankle is torn or cut. It needs rest in a boot, cast or brace so it can heal.',
      care: [
        'Wear the boot, cast or brace all the time, unless your doctor said you can take it off.',
        'Put weight on the leg only as your doctor told you. Use your crutches.',
        'Move your toes often. Keep the leg raised when you sit.',
        'Keep the wound, cast or boot clean and dry.',
        'Go to every physiotherapy visit.',
      ],
      danger: [
        'pain, swelling or warmth in the calf',
        'chest pain or trouble breathing',
        'the toes turn numb, pale, blue or cold, or the cast feels too tight',
        'redness, pus or a bad smell from the wound',
        'a fever or shivering',
      ],
    },
    pcm: {
      title: 'How to take care of your leg or ankle tendon injury',
      what: 'One tendon for your leg or ankle don tear or cut. E need rest inside boot, cast or brace make e fit heal.',
      care: [
        'Wear the boot, cast or brace all the time, unless your doctor talk say you fit remove am.',
        'Put weight for the leg only as your doctor talk. Use your crutches.',
        'Dey move your toe well well. Raise the leg when you sidon.',
        'Make the wound, cast or boot clean and dry.',
        'Go every physiotherapy visit.',
      ],
      danger: [
        'pain, swelling or hotness for your calf',
        'chest pain or you no fit breathe well',
        'the toe dey numb, e dey white, blue or cold, or the cast too tight',
        'redness, pus or bad smell from the wound',
        'fever or body dey shake',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta mmerụ akwara ụkwụ gị',
      what: "Akwara dị n'ụkwụ ma ọ bụ nkwonkwo ụkwụ gị dọwara ma ọ bụ bepụrụ. Ọ chọrọ izu ike n'ime buut, kast ma ọ bụ breesụ ka o wee gwọọ.",
      care: [
        'Yiri buut, kast ma ọ bụ breesụ ahụ oge niile, ma ọ bụrụ na dọkịta gị ekwughị na ị nwere ike iwepụ ya.',
        "Bukwasị ụkwụ ahụ ibu naanị otú dọkịta gị kwuru. Jiri osisi nkwado gị.",
        'Na-akwagharị mkpịsị ụkwụ gị ugboro ugboro. Bulie ụkwụ elu mgbe ị nọdụrụ ala.',
        'Mee ka ọnya, kast ma ọ bụ buut dị ọcha ma kpọọ nkụ.',
        'Gaa nleta physiotherapy ọ bụla.',
      ],
      danger: [
        'ụfụ, ọzịza ma ọ bụ okpomọkụ n\'ọkpụ ụkwụ',
        'mgbu obi ma ọ bụ nsogbu iku ume',
        'mkpịsị ụkwụ nwụrụ ahụ, na-acha ọcha, anụnụ anụnụ ma ọ bụ na-ajụ oyi, ma ọ bụ kast siri ike nke ukwuu',
        'ọbara ọbara, nsị ọnya ma ọ bụ isi ọjọọ n\'ọnya ahụ',
        'ahụ ọkụ ma ọ bụ ịma jijiji',
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú ìpalára iṣan ẹsẹ̀ tàbí kókósẹ̀ rẹ',
      what: 'Iṣan kan ní ẹsẹ̀ tàbí kókósẹ̀ rẹ ti ya tàbí gé. Ó nílò ìsinmi nínú bọ́ọ̀tì, kásítì tàbí bírésì kí ó lè jinná.',
      care: [
        'Wọ bọ́ọ̀tì, kásítì tàbí bírésì náà ní gbogbo ìgbà, àyàfi tí dókítà rẹ bá sọ pé o lè bọ́ ọ.',
        'Fi ìwúwo lé ẹsẹ̀ náà nìkan bí dókítà rẹ ṣe sọ. Lo igi ìtìlẹ́yìn rẹ.',
        'Máa ṣí ìka ẹsẹ̀ rẹ nígbàkúgbà. Gbé ẹsẹ̀ sókè nígbà tí o bá jókòó.',
        'Jẹ́ kí ọgbẹ́, kásítì tàbí bọ́ọ̀tì mọ́, kí wọ́n sì gbẹ.',
        'Lọ sí gbogbo ìbẹ̀wò físíótẹ́rápì.',
      ],
      danger: [
        'ìrora, wíwú tàbí gbígbóná ní ẹ̀yìn ẹsẹ̀ (ọmọ ẹsẹ̀)',
        'ìrora àyà tàbí ìṣòro mímí',
        'ìka ẹsẹ̀ kú, funfun, di búlúù tàbí tutù, tàbí kásítì há jù',
        'pupa, ọyún tàbí òórùn burúkú láti inú ọgbẹ́ náà',
        'ibà tàbí gbígbọ̀n',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da raunin jijiyar ƙafa ko idon sawu',
      what: 'Wata jijiya (tendon) a ƙafarka ko idon sawu ta tsage ko ta yanke. Tana bukatar hutu a cikin bututun ƙafa, filasta ko tallafi don ta warke.',
      care: [
        'Sa bututun ƙafa, filasta ko tallafin koyaushe, sai dai idan likitanka ya ce za ka iya cire shi.',
        'Ɗora nauyi a kan ƙafar kawai kamar yadda likitanka ya faɗa. Yi amfani da sandunan tallafi.',
        'Riƙa motsa yatsun ƙafarka akai-akai. Ɗaga ƙafar idan ka zauna.',
        'Ka tsaftace rauni, filasta ko bututun ƙafa kuma ka bushe su.',
        'Je duk ziyarar motsa jiki (physiotherapy).',
      ],
      danger: [
        'ciwo, kumburi ko zafi a damtsen ƙafa (bayan ƙafa)',
        'ciwon ƙirji ko wahalar numfashi',
        'yatsun ƙafa sun mutu, sun yi fari, sun koma shuɗi ko sun yi sanyi, ko filasta ya matse sosai',
        'ja, majina ko wari mara daɗi daga raunin',
        'zazzaɓi ko rawar jiki',
      ],
    },
  },
  venous_ulcer: {
    en: {
      title: 'Looking after your leg ulcer',
      what: 'You have a sore on your leg because the veins do not carry blood back to the heart well. Compression and moving your legs help it heal.',
      care: [
        'Keep the bandage or stocking on as the nurse told you. Do not cut it or take it off yourself.',
        'Walk every day, and move your foot up and down often.',
        'When you sit or lie down, raise your legs above your hip.',
        'Put moisturiser on the skin of your legs every day.',
        'After the sore heals, wear your compression stockings every day for life.',
      ],
      danger: [
        'your toes go blue, white, cold or numb under the bandage',
        'much worse pain in the leg or foot',
        'redness that spreads around the sore, or a fever',
        'the sore gets bigger or smells bad',
      ],
    },
    pcm: {
      title: 'How to take care of the sore for your leg',
      what: 'Sore dey your leg because your vein no dey carry blood go back to heart well. Compression and to dey move your leg go help am heal.',
      care: [
        'Leave the bandage or stocking as nurse talk. No cut am or remove am by yourself.',
        'Waka every day, and dey move your foot up and down well well.',
        'When you sit or lie down, raise your leg pass your hip.',
        'Rub cream for your leg skin every day.',
        'After the sore don heal, wear your compression stocking every day for life.',
      ],
      danger: [
        'your toe dey blue, white, cold or numb under the bandage',
        'pain for leg or foot wey don worse well well',
        'redness wey dey spread around the sore, or fever',
        'the sore dey big pass before or e dey smell',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta ọnya ụkwụ gị',
      what: "I nwere ọnya n'ụkwụ gị n'ihi na akwara anaghị ebuga ọbara laghachi n'obi nke ọma. Ịkekọta ụkwụ na ịkwagharị ụkwụ gị na-enyere ya aka ịgwọ.",
      care: [
        'Hapụ bandeeji ma ọ bụ sọks nkekọta otú nọọsụ kwuru. Ebipụla ya ma ọ bụ wepụ ya n\'onwe gị.',
        'Na-eje ije kwa ụbọchị, ma na-ebuli ụkwụ gị elu na ala ugboro ugboro.',
        'Mgbe ị nọdụrụ ala ma ọ bụ dina, bulie ụkwụ gị elu karịa úkwù gị.',
        "Tee ude n'akpụkpọ ụkwụ gị kwa ụbọchị.",
        'Mgbe ọnya ahụ gwọchara, na-eyi sọks nkekọta gị kwa ụbọchị ruo ndụ gị niile.',
      ],
      danger: [
        'mkpịsị ụkwụ gị na-acha anụnụ anụnụ, ọcha, ajụ oyi ma ọ bụ nwụrụ ahụ n\'okpuru bandeeji',
        "ụfụ ka njọ nke ukwuu n'ụkwụ",
        'ọbara ọbara na-agbasa gburugburu ọnya ahụ, ma ọ bụ ahụ ọkụ',
        'ọnya ahụ na-ebuwanye ibu ma ọ bụ na-esi ísì ọjọọ',
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú egbò ẹsẹ̀ rẹ',
      what: 'O ní egbò ní ẹsẹ̀ rẹ nítorí pé àwọn iṣan kò gbé ẹ̀jẹ̀ padà sí ọkàn dáadáa. Ìdìmú ẹsẹ̀ àti mímú ẹsẹ̀ rẹ rìn ń ràn án lọ́wọ́ láti jinná.',
      care: [
        'Fi bándéèjì tàbí ìbọ̀sẹ̀ ìdìmú sílẹ̀ bí nọ́ọ̀sì ṣe sọ. Má ṣe gé e tàbí bọ́ ọ fúnra rẹ.',
        'Máa rìn lójoojúmọ́, kí o sì máa gbé ẹsẹ̀ rẹ sókè àti sílẹ̀ nígbàkúgbà.',
        'Nígbà tí o bá jókòó tàbí dùbúlẹ̀, gbé ẹsẹ̀ rẹ sókè ju ìbàdí rẹ lọ.',
        'Fi ìpara sí awọ ẹsẹ̀ rẹ lójoojúmọ́.',
        'Lẹ́yìn tí egbò náà bá jinná, máa wọ ìbọ̀sẹ̀ ìdìmú rẹ lójoojúmọ́ títí ayé.',
      ],
      danger: [
        'ọmọ ìka ẹsẹ̀ rẹ di aláwọ̀ búlúù, funfun, tutù tàbí kú lábẹ́ bándéèjì',
        'ìrora tó burú sí i gidigidi ní ẹsẹ̀',
        'pupa tó ń tàn yí egbò náà ká, tàbí ibà',
        'egbò náà ń tóbi sí i tàbí ó ń rùn',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da gyambon ƙafarka',
      what: 'Kana da gyambo a ƙafarka saboda jijiyoyi ba sa mayar da jini zuwa zuciya da kyau. Matse ƙafa da motsa ƙafafunka suna taimaka masa ya warke.',
      care: [
        'Bar bandeji ko safa mai matsewa kamar yadda nas ta faɗa. Kada ka yanke shi ko ka cire shi da kanka.',
        'Yi tafiya kowace rana, kuma riƙa motsa ƙafarka sama da ƙasa akai-akai.',
        'Idan ka zauna ko ka kwanta, ɗaga ƙafafunka sama da kugunka.',
        'Shafa man shafawa a fatar ƙafafunka kowace rana.',
        'Bayan gyambon ya warke, riƙa sa safa mai matsewa kowace rana har abada.',
      ],
      danger: [
        "yatsun ƙafarka sun yi shuɗi, fari, sanyi ko sun mutu a ƙarƙashin bandeji",
        'ciwo da ya ƙara tsanani sosai a ƙafa',
        'ja da ke yaɗuwa kewaye da gyambon, ko zazzaɓi',
        'gyambon yana ƙara girma ko yana wari',
      ],
    },
  },
  cellulitis: {
    en: {
      title: 'Looking after your skin infection',
      what: 'You have an infection of the skin and the tissue under it (cellulitis), or a collection of pus (abscess). It needs treatment so it does not spread.',
      care: [
        'We drew a line around the redness. Check it every day.',
        'Keep the area raised when you sit or lie down.',
        'Take every dose of your antibiotics until they are finished.',
        'Keep the skin clean and moisturised; treat any cracks between the toes.',
        'If you have diabetes, check your sugar often.',
      ],
      danger: [
        'the redness spreads past the line we drew',
        'a fever, shivering, or feeling confused',
        'blisters, or grey or black skin',
        'very bad pain, much worse than the redness looks',
        'near the eye: the eye pushes forward, hurts to move, or you cannot see well',
      ],
    },
    pcm: {
      title: 'How to take care of your skin infection',
      what: 'Infection dey your skin and the flesh wey dey under am (cellulitis), or pus don gather (abscess). E need treatment so e no go spread.',
      care: [
        'We draw line round the redness. Dey check am every day.',
        'Raise the place when you sit or lie down.',
        'Take all your antibiotic medicine finish.',
        'Keep the skin clean and rub cream; treat any crack for between your toe.',
        'If you get diabetes, dey check your sugar well well.',
      ],
      danger: [
        'the redness don pass the line wey we draw',
        'fever, body dey shake, or your head no dey correct',
        'water blister, or skin wey don turn grey or black',
        'pain wey too much pass how the redness be',
        'near eye: the eye dey push come front, e dey pain to move am, or you no fit see well',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta ọrịa akpụkpọ ahụ gị',
      what: "I nwere ọrịa n'akpụkpọ ahụ na anụ dị n'okpuru ya (cellulitis), ma ọ bụ nsị chịkọtara (abscess). Ọ chọrọ ọgwụgwọ ka ọ ghara ịgbasa.",
      care: [
        'Anyị sere ahịrị gburugburu ọbara ọbara ahụ. Lelee ya kwa ụbọchị.',
        'Bulie ebe ahụ elu mgbe ị nọdụrụ ala ma ọ bụ dina.',
        'Ṅụọ ọgwụ antibiotic gị niile ruo mgbe ha gwụrụ.',
        "Debe akpụkpọ ahụ ọcha ma tee ude; gwọọ mgbawa ọ bụla dị n'etiti mkpịsị ụkwụ.",
        'Ọ bụrụ na i nwere ọrịa shuga, na-elele shuga gị ugboro ugboro.',
      ],
      danger: [
        'ọbara ọbara ahụ gafere ahịrị anyị sere',
        'ahụ ọkụ, ịma jijiji, ma ọ bụ mgbagwoju anya',
        'afụ, ma ọ bụ akpụkpọ ahụ na-acha ntụ ntụ ma ọ bụ oji',
        'ụfụ dị oke njọ karịa otú ọbara ọbara ahụ dị',
        'nso anya: anya na-apụta n\'ihu, ọ na-afụ ụfụ ịkwagharị ya, ma ọ bụ ị naghị ahụ ụzọ nke ọma',
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú àkóràn awọ ara rẹ',
      what: 'O ní àkóràn awọ ara àti ẹran tó wà lábẹ́ rẹ̀ (cellulitis), tàbí ọyún tó kó jọ (abscess). Ó nílò ìtọ́jú kí ó má baà tàn kálẹ̀.',
      care: [
        'A fa ìlà yí pupa náà ká. Máa wò ó lójoojúmọ́.',
        'Gbé ibẹ̀ sókè nígbà tí o bá jókòó tàbí dùbúlẹ̀.',
        'Lo gbogbo oògùn apakòkòrò rẹ títí yóò fi tán.',
        'Jẹ́ kí awọ ara mọ́, kí o sì máa fi ìpara sí i; tọ́jú èyíkéyìí ìfọ́ láàrin ọmọ ìka ẹsẹ̀.',
        'Tí o bá ní àtọ̀gbẹ, máa ṣàyẹ̀wò ṣúgà rẹ nígbàkúgbà.',
      ],
      danger: [
        'pupa náà kọjá ìlà tí a fà',
        'ibà, gbígbọ̀n, tàbí ìdàrúdàpọ̀ ọkàn',
        'ìléròró, tàbí awọ ara tó di eérú tàbí dúdú',
        'ìrora tó pọ̀ gan-an ju bí pupa náà ṣe rí lọ',
        'nítòsí ojú: ojú ń yọ síwájú, ó ń dùn láti yí i, tàbí o kò ríran dáadáa',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da cutar fatarka',
      what: 'Kana da cuta a fata da naman da ke ƙarƙashinta (cellulitis), ko ƙuruji ya taru (abscess). Tana bukatar magani don kada ta yaɗu.',
      care: [
        'Mun zana layi kewaye da jan. Riƙa duba shi kowace rana.',
        'Ɗaga wurin idan ka zauna ko ka kwanta.',
        'Sha duk maganin kashe ƙwayoyin cuta har ya ƙare.',
        'Kiyaye fata da tsabta kuma ka shafa mai; yi maganin duk wani tsagewa tsakanin yatsun ƙafa.',
        'Idan kana da ciwon suga, riƙa duba sugarka akai-akai.',
      ],
      danger: [
        'jan ya wuce layin da muka zana',
        'zazzaɓi, rawar jiki, ko rikicewar hankali',
        'kumfa, ko fata da ta yi toka ko baƙi',
        'ciwo mai tsanani sosai fiye da yadda jan yake',
        'kusa da ido: ido yana fitowa gaba, yana ciwo idan an motsa shi, ko ba ka gani da kyau',
      ],
    },
  },
  burns: {
    en: {
      title: 'Looking after your burn',
      what: 'You have a burn. Good care of the burn helps it heal, lowers the chance of infection, and reduces scarring.',
      care: [
        'Keep the dressing clean and dry, and come for every dressing change.',
        'Raise a burned hand or leg on pillows when you rest.',
        'Do the stretching exercises for the burned joints every day, as we showed you.',
        'Eat well and drink enough; take extra protein (eggs, beans, fish, meat).',
        'Once healed: moisturise the skin, keep it out of the sun, and use the pressure garment or silicone if we gave you one.',
      ],
      danger: [
        'a fever, shivering, or feeling very unwell',
        'more pain, swelling or redness around the burn',
        'pus, a bad smell, or green fluid from the dressing',
        'passing very little urine',
        'a burned hand or leg that becomes numb, cold or pale',
      ],
    },
    pcm: {
      title: 'How to take care of your burn',
      what: 'You get burn. If you take care of the burn well, e go heal, infection no go easily enter, and the scar no go too bad.',
      care: [
        'Keep the dressing clean and dry, and come for every dressing change.',
        'Put the burned hand or leg up for pillow when you dey rest.',
        'Do the stretching exercise for the burned joint every day, like we show you.',
        'Chop well and drink enough water; chop plenty protein (egg, beans, fish, meat).',
        'When e don heal: rub cream for the skin, no let sun touch am, and use the pressure cloth or silicone if we give you.',
      ],
      danger: [
        'fever, body dey shake, or you no well at all',
        'the pain, swelling or redness round the burn dey increase',
        'pus, bad smell, or green water dey comot from the dressing',
        'you dey piss small small',
        'the burned hand or leg dey numb, cold or e don pale',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta ọkụ gbara gị',
      what: 'Ọkụ gbara gị. Ilekọta ya nke ọma na-enyere ya aka ịgwọ, na-ebelata ọrịa, na-ebelatakwa ọnya.',
      care: [
        'Debe ihe e ji kechie ya ọcha na nkụ, bịakwa maka mgbanwe ọ bụla.',
        'Bulie aka ma ọ bụ ụkwụ ọkụ gbara n\'elu ohiri isi mgbe ị na-ezu ike.',
        'Mee mmega ahụ ịgbatị nkwonkwo ọkụ gbara kwa ụbọchị, dịka anyị gosiri gị.',
        'Rie nri nke ọma ma ṅụọ mmiri zuru ezu; rie protein karịa (akwa, agwa, azụ, anụ).',
        'Mgbe ọ gwọchara: tee ude n\'akpụkpọ ahụ, zere anwụ, jiri uwe nrụgide ma ọ bụ silicone ma ọ bụrụ na anyị nyere gị.',
      ],
      danger: [
        'ahụ ọkụ, ịma jijiji, ma ọ bụ ịdị njọ nke ukwuu',
        'ụfụ, ọzịza ma ọ bụ ọbara ọbara gburugburu ọkụ ahụ na-abawanye',
        'nsị, isi ọjọọ, ma ọ bụ mmiri akwụkwọ ndụ site na ihe e ji kechie ya',
        'ịgba obere mamịrị',
        'aka ma ọ bụ ụkwụ ọkụ gbara na-anwụ anwụ, ajụ oyi ma ọ bụ na-acha ọcha',
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú iná tó jó ọ',
      what: 'Iná jó ọ. Ìtọ́jú tó dára ń ràn án lọ́wọ́ láti jinná, ó ń dín àkóràn kù, ó sì ń dín àpá kù.',
      care: [
        'Jẹ́ kí aṣọ ọgbẹ́ náà mọ́, kí ó sì gbẹ, kí o sì wá fún gbogbo ìyípadà aṣọ ọgbẹ́.',
        'Gbé ọwọ́ tàbí ẹsẹ̀ tí iná jó sókè lórí ìrọ̀rí nígbà tí o bá ń sinmi.',
        'Máa ṣe eré ìnàjú fún àwọn oríkèé tí iná jó lójoojúmọ́, bí a ṣe fi hàn ọ́.',
        'Jẹun dáadáa kí o sì mu omi tó; jẹ oúnjẹ protein púpọ̀ (ẹyin, ẹ̀wà, ẹja, ẹran).',
        'Lẹ́yìn tí ó bá jinná: máa fi ìpara sí awọ ara, yẹra fún oòrùn, kí o sì lo aṣọ ìfúnpọ̀ tàbí silicone tí a bá fún ọ.',
      ],
      danger: [
        'ibà, gbígbọ̀n, tàbí àìlera tó pọ̀',
        'ìrora, wíwú tàbí pupa yí iná náà ká ń pọ̀ sí i',
        'ọyún, òórùn burúkú, tàbí omi àwọ̀ ewé láti inú aṣọ ọgbẹ́',
        'ìtọ̀ tó kéré gan-an',
        'ọwọ́ tàbí ẹsẹ̀ tí iná jó di kíkú, tutù tàbí funfun',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da ƙunar wuta',
      what: 'Wuta ta ƙone ka. Kyakkyawar kulawa tana taimaka masa ya warke, tana rage kamuwa da cuta, kuma tana rage tabo.',
      care: [
        'Kiyaye bandeji da tsabta kuma a bushe, kuma ka zo duk lokacin canjin bandeji.',
        'Ɗaga hannu ko ƙafar da ta ƙone a kan matashin kai idan kana hutawa.',
        'Yi motsa jiki na miƙe gaɓoɓin da suka ƙone kowace rana, kamar yadda muka nuna maka.',
        'Ci abinci mai kyau kuma ka sha ruwa isasshe; ci ƙarin furotin (ƙwai, wake, kifi, nama).',
        'Bayan ya warke: shafa mai a fata, guji rana, kuma yi amfani da rigar matsi ko silicone idan mun ba ka.',
      ],
      danger: [
        'zazzaɓi, rawar jiki, ko jin rashin lafiya sosai',
        'ciwo, kumburi ko ja a kewayen ƙunar yana ƙaruwa',
        'ƙuruji, wari mara daɗi, ko ruwa kore daga bandeji',
        'yin fitsari kaɗan sosai',
        'hannu ko ƙafar da ta ƙone ta yi sanyi, ta mutu ko ta yi fari',
      ],
    },
  },
  keloid: {
    en: {
      title: 'Looking after your keloid or raised scar',
      what: 'You have a keloid or a raised (hypertrophic) scar. Treatment takes months and works best when you keep to it every day.',
      care: [
        'Use the silicone gel or sheet on the scar every day, as we showed you.',
        'Wear the pressure device (for example the pressure earring) as many hours a day as we advised.',
        'Come back every 4–6 weeks for review and the next injection.',
        'Avoid new piercings, tattoos or cuts where you can.',
        'Keep the scar out of the sun.',
      ],
      danger: [
        'the scar gets bigger quickly, breaks open or bleeds',
        'pus, a bad smell or spreading redness after an injection or operation',
        'the skin around the scar becomes very thin or very light',
        'you think you may be pregnant: tell us before the next injection',
        'a fever after an operation',
      ],
    },
    pcm: {
      title: 'How to take care of your keloid or the scar wey rise',
      what: 'You get keloid or scar wey rise (hypertrophic scar). The treatment go take months and e dey work well if you dey do am every day.',
      care: [
        'Use the silicone gel or sheet for the scar every day, like we show you.',
        'Wear the pressure thing (like the pressure earring) for the hours wey we tell you.',
        'Come back every 4–6 weeks make we check am and give the next injection.',
        'No do new piercing, tattoo or cut if you fit avoid am.',
        'No let sun touch the scar.',
      ],
      danger: [
        'the scar dey grow fast, e burst or e dey bleed',
        'pus, bad smell or redness wey dey spread after injection or operation',
        'the skin round the scar don thin well well or e don white',
        'you think say you get belle: tell us before the next injection',
        'fever after operation',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta keloid ma ọ bụ ọnya bulitere elu',
      what: 'I nwere keloid ma ọ bụ ọnya bulitere elu (hypertrophic scar). Ọgwụgwọ na-ewe ọtụtụ ọnwa, ọ na-arụkwa ọrụ nke ọma ma ọ bụrụ na ị na-eme ya kwa ụbọchị.',
      care: [
        'Jiri gel ma ọ bụ mpempe silicone n\'ọnya ahụ kwa ụbọchị, dịka anyị gosiri gị.',
        'Yiri ihe nrụgide (dịka ọla ntị nrụgide) ruo awa anyị gwara gị.',
        'Bịaghachi kwa izu 4–6 maka nlele na ọgwụ ntụtụ ọzọ.',
        'Zere ịkpọpụ ntị ọhụrụ, tattoo ma ọ bụ mbelata ebe ị nwere ike.',
        'Zere ka anwụ ghara ịcha n\'ọnya ahụ.',
      ],
      danger: [
        'ọnya ahụ na-eto ngwa ngwa, gbawaa ma ọ bụ na-agba ọbara',
        'nsị, isi ọjọọ ma ọ bụ ọbara ọbara na-agbasa mgbe ntụtụ ma ọ bụ ịwa ahụ gasịrị',
        'akpụkpọ ahụ gburugburu ọnya ahụ dị gịrịgịrị nke ukwuu ma ọ bụ na-acha ọcha',
        'i chere na ị dị ime: gwa anyị tupu ntụtụ ọzọ',
        'ahụ ọkụ mgbe ịwa ahụ gasịrị',
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú keloid tàbí àpá tó gbé sókè',
      what: 'O ní keloid tàbí àpá tó gbé sókè (hypertrophic scar). Ìtọ́jú ń gba ọ̀pọ̀ oṣù, ó sì ń ṣiṣẹ́ dáadáa jù tí o bá ń ṣe é lójoojúmọ́.',
      care: [
        'Lo gel tàbí ìwé silicone lórí àpá náà lójoojúmọ́, bí a ṣe fi hàn ọ́.',
        'Wọ ohun ìfúnpọ̀ (bí yẹtí ìfúnpọ̀) fún iye wákàtí tí a sọ fún ọ.',
        'Padà wá ní gbogbo ọ̀sẹ̀ 4–6 fún àyẹ̀wò àti abẹ́rẹ́ tó kàn.',
        'Yẹra fún lílu etí tuntun, tatú tàbí gígé níbi tí o bá lè ṣe é.',
        'Má ṣe jẹ́ kí oòrùn tàn sí àpá náà.',
      ],
      danger: [
        'àpá náà ń tóbi kíákíá, ó ṣí sílẹ̀ tàbí ó ń ṣẹ̀jẹ̀',
        'ọyún, òórùn burúkú tàbí pupa tó ń tàn kálẹ̀ lẹ́yìn abẹ́rẹ́ tàbí iṣẹ́ abẹ',
        'awọ ara yí àpá náà ká di tínín-ín gan-an tàbí funfun gan-an',
        'o rò pé o lóyún: sọ fún wa ṣáájú abẹ́rẹ́ tó kàn',
        'ibà lẹ́yìn iṣẹ́ abẹ',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da keloid ko tabon da ya tashi',
      what: 'Kana da keloid ko tabo da ya tashi (hypertrophic scar). Magani yana ɗaukar watanni, kuma yana aiki sosai idan kana yi kowace rana.',
      care: [
        'Yi amfani da gel ko takardar silicone a kan tabon kowace rana, kamar yadda muka nuna maka.',
        'Sa abin matsi (kamar ɗan kunnen matsi) na awoyin da muka gaya maka.',
        'Dawo bayan kowane mako 4–6 don dubawa da allura ta gaba.',
        'Guji sabon huda, zane-zane a fata ko yanka inda za ka iya.',
        'Kada ka bar rana ta taɓa tabon.',
      ],
      danger: [
        'tabon yana girma da sauri, ya buɗe ko yana zubar jini',
        'ƙuruji, wari mara daɗi ko ja da ke yaɗuwa bayan allura ko tiyata',
        'fatar kewayen tabon ta yi siriri sosai ko ta yi fari sosai',
        'kina tsammanin kina da ciki: ki gaya mana kafin allura ta gaba',
        'zazzaɓi bayan tiyata',
      ],
    },
  },
  // The owner's 12 reviews, stage 1 (28 Dec 2026): English and translations DRAFT.
  hs: {
    en: {
      title: 'Looking after hidradenitis suppurativa (HS)',
      what: 'HS is a long-term skin condition that causes painful lumps, boils and tunnels in the armpits, groin and other skin folds. It is not an infection you caught and it is not caused by poor hygiene. Treatment controls it.',
      care: [
        'Use the skin wash every day, as we showed you.',
        'Take the tablets exactly as prescribed, for the whole course, even when the lumps settle.',
        'Wear loose cotton clothes; do not squeeze the lumps or shave over them.',
        'Stop smoking, and lose weight if you are overweight: both make HS better.',
        'Come back on the date we gave you so we can count the lumps and adjust the treatment.',
      ],
      danger: [
        'a red, hot, very painful area that spreads fast, especially around the private parts',
        'skin that turns dark, grey or black, or crackles when pressed',
        'fever, shivering or feeling very unwell',
        'a sore that does not heal, or a lump that grows or bleeds',
        'yellow eyes, severe diarrhoea or a new rash after starting a medicine',
      ],
    },
    pcm: {
      title: 'How to take care of hidradenitis suppurativa (HS)',
      what: 'HS na skin sickness wey dey last long. E dey cause painful lump, boil and hole for armpit, groin and other place wey skin dey fold. No be infection wey you catch and no be say you dirty. Treatment dey control am.',
      care: [
        'Use the skin wash every day, like we show you.',
        'Take the tablet exactly as we write am, finish the whole course, even when the lump don calm.',
        'Wear loose cotton cloth; no squeeze the lump and no shave for top am.',
        'Stop to smoke, and reduce weight if you too fat: both go make HS better.',
        'Come back for the date wey we give you so we fit count the lump and change the treatment.',
      ],
      danger: [
        'place wey red, hot, dey pain well well and dey spread fast, especially round your private part',
        'skin wey turn dark, grey or black, or dey make sound like crack when you press am',
        'fever, shivering or you dey feel very sick',
        'sore wey no gree heal, or lump wey dey grow or dey bleed',
        'eye wey turn yellow, serious stooling or new rash after you start medicine',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta hidradenitis suppurativa (HS)',
      what: 'HS bụ ọrịa akpụkpọ ahụ na-adị ogologo oge. Ọ na-akpata ọkpụ na-egbu mgbu, etuto na oghere n\'okpuru ogwe aka, n\'ukwu na ebe ndị ọzọ akpụkpọ ahụ na-apịaji. Ọ bụghị ọrịa ọ bụla ị butere, ọ bụghịkwa n\'ihi adịghị ọcha. Ọgwụgwọ na-achịkwa ya.',
      care: [
        'Jiri ihe ịsa akpụkpọ ahụ kwa ụbọchị, dịka anyị gosiri gị.',
        'Ṅụọ mkpụrụ ọgwụ dịka e dere ya, ruo mgbe ọ gwụrụ, ọ bụrụgodị na ọkpụ ahụ dajụrụ.',
        'Yiri uwe owu sara mbara; abịala ọkpụ ahụ, akpụchakwala isi n\'elu ya.',
        'Kwụsị ise siga, ma belata ibu ma ọ bụrụ na ị buru oke ibu: ha abụọ na-eme ka HS ka mma.',
        'Bịaghachi n\'ụbọchị anyị nyere gị ka anyị gụọ ọkpụ ahụ ma gbanwee ọgwụgwọ.',
      ],
      danger: [
        'ebe na-acha ọbara ọbara, na-ekpo ọkụ, na-egbu mgbu nke ukwuu ma na-agbasa ngwa ngwa, karịsịa gburugburu akụkụ nzuzo',
        'akpụkpọ ahụ na-agba oji, ntụ ntụ ma ọ bụ ojii, ma ọ bụ na-ada ụda mgbe a pịrị ya',
        'ahụ ọkụ, ịma jijiji ma ọ bụ inwe ahụ ọjọọ nke ukwuu',
        'ọnya na-adịghị agwọ, ma ọ bụ ọkpụ na-eto ma ọ bụ na-agba ọbara',
        'anya na-acha odo odo, afọ ọsịsa siri ike ma ọ bụ ọkọ ọhụrụ mgbe ị malitere ọgwụ',
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú hidradenitis suppurativa (HS)',
      what: 'HS jẹ́ àìsàn awọ ara tó máa ń pẹ́. Ó ń fa kókó tó ń dunni, oówo àti ihò ní abíyá, ní ìtan àti àwọn ibi tí awọ ara ti ń ká. Kì í ṣe àkóràn tí o kó, kì í sì í ṣe nítorí ìdọ̀tí. Ìtọ́jú ń kápá rẹ̀.',
      care: [
        'Lo ọṣẹ awọ ara náà lójoojúmọ́, bí a ṣe fi hàn ọ́.',
        'Lo òògùn gẹ́gẹ́ bí a ṣe kọ ọ́, títí yóò fi tán, kódà tí kókó náà bá rọlẹ̀.',
        'Wọ aṣọ òwú tó fẹ̀; má ṣe fún kókó náà, má sì fá irun lórí rẹ̀.',
        'Jáwọ́ nínú sìgá mímu, kí o sì dín ìwúwo kù tí o bá sanra jù: méjèèjì ń mú HS sàn.',
        'Padà wá ní ọjọ́ tí a fún ọ kí a lè ka àwọn kókó náà kí a sì ṣe àtúnṣe ìtọ́jú.',
      ],
      danger: [
        'ibi tó pupa, tó gbóná, tó ń dunni gan-an tó sì ń tàn kálẹ̀ kíákíá, pàápàá yí ẹ̀yà ìkọ̀kọ̀ ká',
        'awọ ara tó di dúdú, eérú tàbí dúdú kẹ́ẹ́, tàbí tó ń dún bí a bá tẹ̀ ẹ́',
        'ibà, gìrìgìrì tàbí àìlera tó pọ̀',
        'egbò tí kò jinná, tàbí kókó tó ń dàgbà tàbí tó ń ṣẹ̀jẹ̀',
        'ojú tó pọ́n, ìgbẹ́ gbuuru tó le tàbí èèlò tuntun lẹ́yìn tí o bẹ̀rẹ̀ òògùn',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da hidradenitis suppurativa (HS)',
      what: 'HS cuta ce ta fata da ke daɗewa. Tana kawo ƙuraje masu zafi, maruru da ramuka a hammata, a maƙwaƙwalwa da sauran wuraren da fata ke ninkawa. Ba cuta ce da ka kamu da ita ba, kuma ba don rashin tsafta ba ne. Magani yana shawo kanta.',
      care: [
        'Yi amfani da sabulun wanke fata kowace rana, kamar yadda muka nuna maka.',
        'Sha ƙwayoyin magani daidai yadda aka rubuta, har su ƙare, ko da ƙurajen sun lafa.',
        'Sa tufafin auduga masu faɗi; kada ka matse ƙurajen ko ka aske a kansu.',
        'Daina shan taba, ka rage nauyi idan ka yi ƙiba: duka biyun suna sa HS ta yi sauƙi.',
        'Dawo a ranar da muka ba ka don mu ƙirga ƙurajen mu daidaita magani.',
      ],
      danger: [
        'wuri mai ja, mai zafi, mai ciwo sosai da ke yaɗuwa da sauri, musamman kusa da al\'aura',
        'fatar da ta yi duhu, toka ko baƙi, ko take ƙara idan an danna ta',
        'zazzaɓi, rawar sanyi ko jin rashin lafiya sosai',
        'gyambo da baya warkewa, ko ƙari da ke girma ko zubar da jini',
        'idanu masu rawaya, zawo mai tsanani ko sabon ƙaiƙayi bayan fara magani',
      ],
    },
  },
  fournier: {
    en: {
      title: 'After Fournier\'s gangrene: looking after yourself',
      what: 'Fournier\'s gangrene is a serious infection of the skin around the private parts. It needs operations to remove dead tissue, strong antibiotics, and later closure of the wound.',
      care: [
        'Keep the dressing clean and dry; let the nurse change it as planned.',
        'Keep the catheter bag below your waist and the tube free of kinks.',
        'If you have a stoma bag, empty it when it is one-third full.',
        'Eat well: extra protein (beans, eggs, fish, meat) helps the wound heal.',
        'If you have diabetes, check your sugar as advised and take your diabetes medicines.',
      ],
      danger: [
        'new redness, swelling or black skin spreading from the wound',
        'fever, shivering, fast breathing or confusion',
        'severe pain that is getting worse',
        'no urine for 6 hours, or the catheter stops draining',
        'bleeding that soaks through the dressing',
      ],
    },
    pcm: {
      title: 'After Fournier\'s gangrene: how to take care of yourself',
      what: 'Fournier\'s gangrene na serious infection for the skin round your private part. E need operation to comot the dead flesh, strong antibiotic, and later dem go close the wound.',
      care: [
        'Keep the dressing clean and dry; make the nurse change am as dem plan.',
        'Keep the catheter bag under your waist and make sure the tube no fold.',
        'If you get stoma bag, empty am when e reach one-third full.',
        'Chop well: extra protein (beans, egg, fish, meat) dey help the wound heal.',
        'If you get diabetes, check your sugar as dem tell you and take your diabetes medicine.',
      ],
      danger: [
        'new redness, swelling or black skin wey dey spread from the wound',
        'fever, shivering, fast breathing or confusion',
        'serious pain wey dey increase',
        'no urine for 6 hours, or the catheter stop to drain',
        'blood wey soak pass the dressing',
      ],
    },
    ig: {
      title: 'Mgbe Fournier\'s gangrene gasịrị: otú ị ga-esi lekọta onwe gị',
      what: 'Fournier\'s gangrene bụ ọrịa dị njọ nke akpụkpọ ahụ gburugburu akụkụ nzuzo. Ọ chọrọ ịwa ahụ iji wepụ anụ nwụrụ anwụ, ọgwụ nje siri ike, ma emechaa mechie ọnya ahụ.',
      care: [
        'Mee ka ihe mkpuchi ọnya dị ọcha ma kpọọ nkụ; hapụ nọọsụ ka ọ gbanwee ya dịka e zubere.',
        'Debe akpa catheter n\'okpuru úkwù gị ma hụ na tube ahụ apịajighị.',
        'Ọ bụrụ na ị nwere akpa stoma, wụpụ ya mgbe ọ juru otu ụzọ n\'ụzọ atọ.',
        'Rie nri nke ọma: protein ọzọ (agwa, akwa, azụ, anụ) na-enyere ọnya aka ịgwọ.',
        'Ọ bụrụ na ị nwere ọrịa shuga, lelee shuga gị dịka a gwara gị ma ṅụọ ọgwụ shuga gị.',
      ],
      danger: [
        'ọbara ọbara ọhụrụ, ọzịza ma ọ bụ akpụkpọ ojii na-agbasa site n\'ọnya ahụ',
        'ahụ ọkụ, ịma jijiji, iku ume ngwa ngwa ma ọ bụ mgbagwoju anya',
        'mgbu siri ike na-aka njọ',
        'enweghị mamịrị ruo awa 6, ma ọ bụ catheter akwụsị ịgbapụ',
        'ọbara na-agbaba n\'ihe mkpuchi ọnya',
      ],
    },
    yo: {
      title: 'Lẹ́yìn Fournier\'s gangrene: bí o ṣe máa tọ́jú ara rẹ',
      what: 'Fournier\'s gangrene jẹ́ àkóràn tó le ní awọ ara yí ẹ̀yà ìkọ̀kọ̀ ká. Ó nílò iṣẹ́ abẹ láti yọ ẹran ara tó ti kú, òògùn apakòkòrò tó lágbára, àti dídi ọgbẹ́ náà nígbà tó bá yá.',
      care: [
        'Jẹ́ kí aṣọ ọgbẹ́ mọ́ kí ó sì gbẹ; jẹ́ kí nọ́ọ̀sì pààrọ̀ rẹ̀ bí a ṣe ṣètò.',
        'Jẹ́ kí àpò catheter wà ní ìsàlẹ̀ ìbàdí rẹ kí ọ̀pá rẹ̀ má sì ká.',
        'Tí o bá ní àpò stoma, da á nù nígbà tí ó bá kún ìdá mẹ́ta.',
        'Jẹun dáadáa: protein àfikún (ẹ̀wà, ẹyin, ẹja, ẹran) ń ran ọgbẹ́ lọ́wọ́ láti jinná.',
        'Tí o bá ní àtọ̀gbẹ, ṣàyẹ̀wò ṣúgà rẹ bí a ṣe sọ, kí o sì lo òògùn àtọ̀gbẹ rẹ.',
      ],
      danger: [
        'pupa tuntun, wíwú tàbí awọ dúdú tó ń tàn kálẹ̀ láti ọgbẹ́ náà',
        'ibà, gìrìgìrì, mímí kíákíá tàbí ìdàrúdàpọ̀ ọkàn',
        'ìrora líle tó ń burú sí i',
        'kò sí ìtọ̀ fún wákàtí 6, tàbí catheter dúró láti ṣàn',
        'ẹ̀jẹ̀ tó rin aṣọ ọgbẹ́ kọjá',
      ],
    },
    ha: {
      title: 'Bayan Fournier\'s gangrene: yadda za ka kula da kanka',
      what: 'Fournier\'s gangrene cuta ce mai tsanani ta fata a kewayen al\'aura. Tana buƙatar tiyata don cire mataccen nama, magungunan ƙwayoyin cuta masu ƙarfi, sannan daga baya a rufe raunin.',
      care: [
        'Kiyaye bandejin ya kasance da tsabta kuma a bushe; bari ma\'aikaciyar jinya ta canza shi kamar yadda aka tsara.',
        'Ajiye jakar catheter ƙasa da kugunka kuma kada bututun ya ninke.',
        'Idan kana da jakar stoma, ka zubar da ita idan ta cika kashi ɗaya cikin uku.',
        'Ci abinci mai kyau: ƙarin furotin (wake, ƙwai, kifi, nama) yana taimaka wa rauni ya warke.',
        'Idan kana da ciwon suga, auna sugarka kamar yadda aka faɗa maka kuma ka sha maganin suga.',
      ],
      danger: [
        'sabon ja, kumburi ko baƙar fata da ke yaɗuwa daga raunin',
        'zazzaɓi, rawar sanyi, numfashi da sauri ko ruɗewa',
        'ciwo mai tsanani da ke ƙaruwa',
        'babu fitsari na awa 6, ko catheter ya daina fitarwa',
        'jinin da ya jiƙa bandejin',
      ],
    },
  },
  scalp_tumour: {
    en: {
      title: 'Looking after yourself with a scalp tumour',
      what: 'You have a growth on the scalp. We will find out exactly what it is and remove it completely; the wound may stay covered for a few days while the laboratory checks the edges.',
      care: [
        'Keep the dressing clean and dry until we tell you to wash your hair.',
        'Wear a wide-brimmed hat whenever you are outdoors.',
        'Ask a family member to look at your scalp every month: you cannot see it yourself.',
        'Come back for the test results on the date we gave you.',
        'Bring your scan results and any old reports to each visit.',
      ],
      danger: [
        'bleeding that does not stop after 10 minutes of firm pressure',
        'pus, a bad smell or spreading redness around the wound',
        'fever',
        'a severe headache, a fit, weakness or new confusion',
        'a new lump on the scalp, in front of the ear or in the neck',
      ],
    },
    pcm: {
      title: 'How to take care of yourself with tumour for your scalp',
      what: 'You get growth for your scalp. We go find out wetin e be exactly and remove am finish; the wound fit stay covered for some days while laboratory dey check the edge.',
      care: [
        'Keep the dressing clean and dry until we tell you make you wash your hair.',
        'Wear hat wey get wide brim anytime you dey outside.',
        'Make one family member look your scalp every month: you no fit see am yourself.',
        'Come back for the test result for the date wey we give you.',
        'Bring your scan result and any old report every time you come.',
      ],
      danger: [
        'blood wey no stop after you press am well for 10 minutes',
        'pus, bad smell or redness wey dey spread round the wound',
        'fever',
        'serious headache, fit (convulsion), weakness or new confusion',
        'new lump for scalp, for front of ear or for neck',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta onwe gị mgbe ị nwere etuto n\'isi',
      what: 'I nwere etuto n\'akpụkpọ isi. Anyị ga-achọpụta kpọmkwem ihe ọ bụ ma wepụ ya kpamkpam; enwere ike ikpuchi ọnya ahụ ụbọchị ole na ole ka ụlọ nyocha na-enyocha akụkụ ya.',
      care: [
        'Mee ka ihe mkpuchi ọnya dị ọcha ma kpọọ nkụ ruo mgbe anyị gwara gị ka ị saa isi.',
        'Kpụọ okpu nwere ọnụ sara mbara mgbe ọ bụla ị nọ n\'èzí.',
        'Rịọ onye ezinụlọ ka ọ na-ele isi gị kwa ọnwa: ị gaghị ahụ ya n\'onwe gị.',
        'Bịaghachi maka nsonaazụ nyocha n\'ụbọchị anyị nyere gị.',
        'Weta nsonaazụ scan gị na akụkọ ochie ọ bụla mgbe ọ bụla ị bịara.',
      ],
      danger: [
        'ọbara na-adịghị akwụsị mgbe ịpịrị ya ike nkeji 10',
        'nsị, isi ọjọọ ma ọ bụ ọbara ọbara na-agbasa gburugburu ọnya',
        'ahụ ọkụ',
        'isi ọwụwa siri ike, ọdịdọ, adịghị ike ma ọ bụ mgbagwoju anya ọhụrụ',
        'ọkpụ ọhụrụ n\'isi, n\'ihu ntị ma ọ bụ n\'olu',
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú ara rẹ pẹ̀lú èèyàn lórí orí',
      what: 'O ní nǹkan tó hù sórí awọ orí rẹ. A máa wádìí ohun tí ó jẹ́ gan-an, a ó sì yọ ọ́ pátápátá; ọgbẹ́ náà lè wà ní bíbò fún ọjọ́ díẹ̀ nígbà tí ilé ìwádìí ń ṣàyẹ̀wò etí rẹ̀.',
      care: [
        'Jẹ́ kí aṣọ ọgbẹ́ mọ́ kí ó sì gbẹ títí a ó fi sọ pé kí o fọ irun rẹ.',
        'Dé fìlà tó ní etí fífẹ̀ nígbàkígbà tí o bá wà níta.',
        'Ní kí ẹnìkan nínú ẹbí rẹ wo orí rẹ lóṣooṣù: o kò lè rí i fúnra rẹ.',
        'Padà wá gba èsì àyẹ̀wò ní ọjọ́ tí a fún ọ.',
        'Mú èsì scan rẹ àti ìwé ìròyìn àtijọ́ wá nígbàkígbà tí o bá wá.',
      ],
      danger: [
        'ẹ̀jẹ̀ tí kò dúró lẹ́yìn tí o tẹ̀ ẹ́ dáadáa fún ìṣẹ́jú 10',
        'ọyún, òórùn burúkú tàbí pupa tó ń tàn kálẹ̀ yí ọgbẹ́ ká',
        'ibà',
        'orí fífọ́ tó le, gìrì, àìlágbára tàbí ìdàrúdàpọ̀ ọkàn tuntun',
        'kókó tuntun lórí orí, níwájú etí tàbí ní ọrùn',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da kanka idan kana da ƙari a fatar kai',
      what: 'Kana da ƙari a fatar kanka. Za mu gano ainihin abin da yake mu cire shi gaba ɗaya; raunin zai iya kasancewa a rufe na ƴan kwanaki yayin da ɗakin gwaji ke duba gefunansa.',
      care: [
        'Kiyaye bandejin da tsabta kuma a bushe har sai mun ce ka wanke gashinka.',
        'Sa hula mai faɗin baki duk lokacin da kake waje.',
        'Ka roƙi wani ɗan iyali ya riƙa duba kanka kowane wata: ba za ka iya gani da kanka ba.',
        'Dawo don sakamakon gwaje-gwaje a ranar da muka ba ka.',
        'Kawo sakamakon hoton ciki (scan) da tsofaffin rahotanni duk lokacin da ka zo.',
      ],
      danger: [
        'jinin da bai tsaya ba bayan danna shi da ƙarfi na minti 10',
        'ƙuruji, wari mara daɗi ko ja da ke yaɗuwa a kewayen raunin',
        'zazzaɓi',
        'ciwon kai mai tsanani, farfaɗiya, rauni ko sabon ruɗewa',
        'sabon ƙari a kai, a gaban kunne ko a wuya',
      ],
    },
  },
  albinism_skin: {
    en: {
      title: 'Protecting your skin with albinism',
      what: 'Your skin has no protective colour, so the sun damages it easily. Rough patches and skin cancers are common, but they can be found early and treated.',
      care: [
        'Put on SPF 50+ sunscreen every morning on all uncovered skin, and again every 2 hours when outside.',
        'Wear a wide-brimmed hat, long sleeves, trousers and sunglasses outdoors.',
        'Stay in the shade between 10 in the morning and 4 in the afternoon.',
        'Ask a family member to check the skin you cannot see, every month.',
        'Come for a full skin check on the date we gave you, even if you feel well.',
      ],
      danger: [
        'a sore that has not healed in 4 weeks',
        'a lump that is growing, raised or bleeding',
        'a new pink, red or changing spot',
        'a lump in the neck, armpit or groin',
        'you run out of sunscreen: tell us so we can help you get more',
      ],
    },
    pcm: {
      title: 'How to protect your skin if you be albino',
      what: 'Your skin no get the colour wey dey protect am, so sun dey damage am quick. Rough patch and skin cancer dey common, but dem fit find am early and treat am.',
      care: [
        'Rub SPF 50+ sunscreen every morning for all the skin wey no cover, and rub am again every 2 hours when you dey outside.',
        'Wear hat wey get wide brim, long sleeve, trouser and sunglasses when you dey outside.',
        'Stay for shade from 10 for morning reach 4 for afternoon.',
        'Make one family member check the skin wey you no fit see, every month.',
        'Come for full skin check for the date wey we give you, even if you dey feel fine.',
      ],
      danger: [
        'sore wey never heal after 4 weeks',
        'lump wey dey grow, wey rise or wey dey bleed',
        'new pink, red or spot wey dey change',
        'lump for neck, armpit or groin',
        'your sunscreen finish: tell us make we help you get more',
      ],
    },
    ig: {
      title: 'Ichebe akpụkpọ ahụ gị mgbe ị bụ onye ọcha (albinism)',
      what: 'Akpụkpọ ahụ gị enweghị agba na-echebe ya, ya mere anwụ na-emebi ya ngwa ngwa. Ebe siri ike na kansa akpụkpọ ahụ na-adịkarị, mana enwere ike ịchọpụta ha n\'oge ma gwọọ ha.',
      care: [
        'Tee sunscreen SPF 50+ kwa ụtụtụ n\'akpụkpọ ahụ niile a na-ekpuchighị, ma tee ọzọ kwa awa 2 mgbe ị nọ n\'èzí.',
        'Kpụọ okpu nwere ọnụ sara mbara, yiri uwe aka ogologo, traụza na ugogbe anya anwụ mgbe ị nọ n\'èzí.',
        'Nọrọ na ndò site n\'elekere 10 nke ụtụtụ ruo elekere 4 nke ehihie.',
        'Rịọ onye ezinụlọ ka ọ na-ele akpụkpọ ahụ ị na-adịghị ahụ, kwa ọnwa.',
        'Bịa maka nyocha akpụkpọ ahụ zuru oke n\'ụbọchị anyị nyere gị, ọ bụrụgodị na ahụ dị gị mma.',
      ],
      danger: [
        'ọnya na-agwọbeghị n\'ime izu 4',
        'ọkpụ na-eto, na-ebuli elu ma ọ bụ na-agba ọbara',
        'ntụpọ ọhụrụ na-acha pink, ọbara ọbara ma ọ bụ na-agbanwe',
        'ọkpụ n\'olu, n\'okpuru ogwe aka ma ọ bụ n\'ukwu',
        'sunscreen gị agwụla: gwa anyị ka anyị nyere gị aka inweta ọzọ',
      ],
    },
    yo: {
      title: 'Bí o ṣe máa dáàbò bo awọ ara rẹ pẹ̀lú àìsí àwọ̀ (albinism)',
      what: 'Awọ ara rẹ kò ní àwọ̀ tó ń dáàbò bò ó, nítorí náà oòrùn ń bà á jẹ́ kíákíá. Ibi tó le àti jẹjẹrẹ awọ ara wọ́pọ̀, ṣùgbọ́n a lè rí wọn ní kùtùkùtù kí a sì tọ́jú wọn.',
      care: [
        'Fi sunscreen SPF 50+ pa gbogbo awọ ara tí kò bò láràárọ̀, kí o sì tún un pa ní gbogbo wákàtí 2 nígbà tí o bá wà níta.',
        'Dé fìlà tó ní etí fífẹ̀, wọ aṣọ apá gígùn, ṣòkòtò àti gíláàsì oòrùn nígbà tí o bá wà níta.',
        'Dúró sí ibòji láàárín aago 10 òwúrọ̀ sí aago 4 ọ̀sán.',
        'Ní kí ẹnìkan nínú ẹbí rẹ ṣàyẹ̀wò awọ ara tí o kò lè rí, lóṣooṣù.',
        'Wá fún àyẹ̀wò awọ ara kíkún ní ọjọ́ tí a fún ọ, kódà tí ara rẹ bá yá.',
      ],
      danger: [
        'egbò tí kò tíì jinná láàárín ọ̀sẹ̀ 4',
        'kókó tó ń dàgbà, tó gbé sókè tàbí tó ń ṣẹ̀jẹ̀',
        'àmì tuntun tó jẹ́ pínkì, pupa tàbí tó ń yí padà',
        'kókó ní ọrùn, abíyá tàbí ìtan',
        'sunscreen rẹ tán: sọ fún wa kí a lè ràn ọ́ lọ́wọ́ láti rí òmíràn',
      ],
    },
    ha: {
      title: 'Kare fatarka idan kai zabiya ne (albinism)',
      what: 'Fatarka ba ta da launin da ke kare ta, don haka rana tana lalata ta da sauri. Ƙaƙƙarfan faci da cutar daji ta fata sun zama ruwan dare, amma ana iya gano su da wuri a yi musu magani.',
      care: [
        'Shafa sunscreen SPF 50+ kowace safiya a duk fatar da ba a rufe ba, kuma ka sake shafawa kowane awa 2 idan kana waje.',
        'Sa hula mai faɗin baki, riga mai dogon hannu, wando da tabarau na rana idan kana waje.',
        'Zauna a inuwa tsakanin ƙarfe 10 na safe zuwa ƙarfe 4 na yamma.',
        'Ka roƙi wani ɗan iyali ya riƙa duba fatar da ba za ka iya gani ba, kowane wata.',
        'Zo don cikakken binciken fata a ranar da muka ba ka, ko da kana jin lafiya.',
      ],
      danger: [
        'gyambo da bai warke ba cikin mako 4',
        'ƙari da ke girma, ya tashi ko yana zubar da jini',
        'sabon tabo mai ruwan hoda, ja ko mai canzawa',
        'ƙari a wuya, hammata ko maƙwaƙwalwa',
        'sunscreen ɗinka ya ƙare: gaya mana don mu taimaka maka ka sami ƙari',
      ],
    },
  },
  sjs_ten: {
    en: {
      title: 'Stevens-Johnson syndrome and TEN',
      what: 'A rare, serious reaction to a medicine that makes the skin and the lining of the mouth, eyes and genitals blister and peel. The skin grows back over 2 to 4 weeks once the medicine is stopped.',
      care: [
        'Never take the medicine that caused this again, or any medicine in the same family. Carry your allergy card always.',
        'Show your allergy card to every doctor, nurse, pharmacist and chemist before you take any medicine, including herbal medicine.',
        'Use the eye drops and mouth wash exactly as you were shown, and keep the eye appointment.',
        'Keep new skin moist with the cream we gave you and protect it from the sun for some months.',
        'Come back on the date we gave you, even if the skin has healed.',
      ],
      danger: [
        'new blisters or peeling skin',
        'red, painful or sticky eyes, or blurred vision',
        'fever, shivering or feeling very unwell',
        'you cannot eat, drink or pass urine',
        'pain or difficulty passing urine, or sores that will not heal',
      ],
    },
    pcm: {
      title: 'Stevens-Johnson syndrome and TEN',
      what: 'Na rare and serious reaction to medicine wey dey make skin, and inside mouth, eye and private part, blister and peel. The skin go grow back for 2 to 4 weeks once dem stop the medicine.',
      care: [
        'No ever take the medicine wey cause am again, or any medicine for the same family. Carry your allergy card everywhere.',
        'Show your allergy card to every doctor, nurse, pharmacist and chemist before you take any medicine, even herbal medicine.',
        'Use the eye drop and mouth wash exactly how dem show you, and no miss your eye appointment.',
        'Keep the new skin moist with the cream wey we give you and cover am from sun for some months.',
        'Come back for the date wey we give you, even if the skin don heal.',
      ],
      danger: [
        'new blister or skin wey dey peel',
        'eye wey red, dey pain or dey stick, or your eye no dey see well',
        'fever, body dey shake or you dey feel very sick',
        'you no fit chop, drink or piss',
        'pain when you dey piss, or sore wey no gree heal',
      ],
    },
    ig: {
      title: 'Stevens-Johnson syndrome na TEN',
      what: 'Ọ bụ mmeghachi omume dị ụkọ ma dị njọ na ọgwụ nke na-eme ka akpụkpọ ahụ na ime ọnụ, anya na akụkụ nzuzo nwee ọkụkụ ma na-afụ. Akpụkpọ ahụ ga-eto azụ n\'ime izu 2 ruo 4 ozugbo a kwụsịrị ọgwụ ahụ.',
      care: [
        'Ewerela ọgwụ kpatara nke a ọzọ, ma ọ bụ ọgwụ ọ bụla dị n\'otu ezinụlọ ya. Na-ebu kaadị allergy gị mgbe niile.',
        'Gosi dọkịta, nọọsụ na onye na-ere ọgwụ ọ bụla kaadị allergy gị tupu ị ṅụọ ọgwụ ọ bụla, gụnyere ọgwụ ndị obodo.',
        'Jiri ọgwụ anya na ihe ịsa ọnụ dịka e gosiri gị, ma gaa ọhụhụ anya a kara aka.',
        'Mee ka akpụkpọ ahụ ọhụrụ dị mmiri mmiri site n\'ude anyị nyere gị, ma chebe ya n\'anwụ ruo ọnwa ole na ole.',
        'Lọghachi n\'ụbọchị anyị nyere gị, ọ bụrụgodị na akpụkpọ ahụ agwọọla.',
      ],
      danger: [
        'ọkụkụ ọhụrụ ma ọ bụ akpụkpọ ahụ na-afụ',
        'anya na-acha ọbara ọbara, na-egbu mgbu ma ọ bụ na-arapara, ma ọ bụ ọhụhụ anya adịghị nke ọma',
        'ahụ ọkụ, ịma jijiji ma ọ bụ ahụ adịghị gị mma nke ukwuu',
        'ị nweghị ike iri nri, ṅụọ mmiri ma ọ bụ nyụọ mamịrị',
        'mgbu mgbe ị na-anyụ mamịrị, ma ọ bụ ọnya na-agaghị agwọ',
      ],
    },
    yo: {
      title: 'Àrùn Stevens-Johnson àti TEN',
      what: 'Ó jẹ́ ìhùwàsí ara tó ṣọ̀wọ́n tó sì léwu sí oògùn, tó ń mú kí awọ ara àti inú ẹnu, ojú àti ẹ̀yà ìkọ̀kọ̀ wú róro kí ó sì bó. Awọ ara yóò hù padà láàárín ọ̀sẹ̀ 2 sí 4 lẹ́yìn tí a bá dá oògùn náà dúró.',
      care: [
        'Má ṣe lo oògùn tó fa èyí mọ́ láé, tàbí oògùn mìíràn nínú ìdílé kan náà. Máa gbé káàdì àlẹ́jì rẹ nígbà gbogbo.',
        'Fi káàdì àlẹ́jì rẹ han gbogbo dókítà, nọ́ọ̀sì àti oníṣòwò oògùn kí o tó lo oògùn èyíkéyìí, títí kan oògùn ìbílẹ̀.',
        'Lo oògùn ojú àti omi ìfọ ẹnu gẹ́gẹ́ bí a ti fi hàn ọ́, kí o sì lọ sí àyẹ̀wò ojú.',
        'Jẹ́ kí awọ ara tuntun rọ̀ pẹ̀lú ìpara tí a fún ọ, kí o sì dáàbò bò ó lọ́wọ́ oòrùn fún oṣù díẹ̀.',
        'Padà wá ní ọjọ́ tí a fún ọ, kódà tí awọ ara bá ti jinná.',
      ],
      danger: [
        'róro tuntun tàbí awọ ara tó ń bó',
        'ojú tó pọ́n, tó ń dun tàbí tó ń lẹ̀, tàbí ojú tí kò ríran dáadáa',
        'ibà, gbígbọ̀n tàbí àìlera tó pọ̀',
        'o kò lè jẹun, mu omi tàbí tọ̀',
        'ìrora nígbà tí o bá ń tọ̀, tàbí egbò tí kò jinná',
      ],
    },
    ha: {
      title: 'Cutar Stevens-Johnson da TEN',
      what: 'Wani martani ne da ba kasafai ake gani ba kuma mai tsanani ga magani, wanda ke sa fata da cikin baki, ido da al\'aura su yi kumburi su bare. Fata za ta sake girma cikin mako 2 zuwa 4 da zarar an daina maganin.',
      care: [
        'Kada ka sake shan maganin da ya jawo wannan, ko wani magani a cikin iyali ɗaya. Ka riƙa ɗaukar katin rashin lafiyarka koyaushe.',
        'Nuna katin rashin lafiyarka ga kowane likita, ma\'aikaciyar jinya da mai sayar da magani kafin ka sha kowane magani, har da maganin gargajiya.',
        'Yi amfani da maganin ido da na wanke baki kamar yadda aka nuna maka, ka kuma je ganin likitan ido.',
        'Ka riƙa shafa man da muka ba ka a sabuwar fata, ka kuma kare ta daga rana na wasu watanni.',
        'Dawo a ranar da muka ba ka, ko da fatar ta warke.',
      ],
      danger: [
        'sabbin kumburi ko fata da ke barewa',
        'ido mai ja, mai ciwo ko mai manne, ko rashin gani sosai',
        'zazzaɓi, rawar jiki ko jin rashin lafiya sosai',
        'ba za ka iya ci, sha ko yin fitsari ba',
        'ciwo lokacin fitsari, ko gyambon da ba ya warkewa',
      ],
    },
  },
  drug_reaction: {
    en: {
      title: 'A skin reaction to a medicine',
      what: 'Your skin reacted to a medicine. Most rashes settle within 1 to 2 weeks once the medicine is stopped. The same medicine can cause a worse reaction next time.',
      care: [
        'Do not take the medicine we stopped until a doctor tells you it is safe. Carry your allergy card always.',
        'Tell every doctor, nurse, pharmacist and chemist about this reaction before you take any medicine, including herbal medicine.',
        'Use the cream and the antihistamine tablets as written. The tablets can make you sleepy: do not drive if they do.',
        'Keep the skin cool, wash with plain water and use a moisturiser. Do not scratch.',
        'Come back on the date we gave you.',
      ],
      danger: [
        'swelling of the lips, tongue or throat, or difficulty breathing: go to the emergency room at once',
        'blisters, peeling skin, or sores in the mouth, eyes or genitals',
        'fever with the rash',
        'the skin becomes painful, or the rash spreads quickly',
        'yellow eyes, dark urine or very little urine',
      ],
    },
    pcm: {
      title: 'Skin reaction to medicine',
      what: 'Your skin react to one medicine. Most rash dey settle for 1 to 2 weeks once you stop the medicine. The same medicine fit cause worse reaction next time.',
      care: [
        'No take the medicine wey we stop until doctor tell you say e safe. Carry your allergy card everywhere.',
        'Tell every doctor, nurse, pharmacist and chemist about this reaction before you take any medicine, even herbal medicine.',
        'Use the cream and the antihistamine tablet as dem write am. The tablet fit make you sleep: no drive if e do you so.',
        'Keep the skin cool, wash with plain water and rub moisturiser. No scratch am.',
        'Come back for the date wey we give you.',
      ],
      danger: [
        'lip, tongue or throat dey swell, or you no fit breathe well: go emergency room sharp sharp',
        'blister, skin wey dey peel, or sore for mouth, eye or private part',
        'fever with the rash',
        'the skin start to pain, or the rash dey spread fast',
        'eye turn yellow, urine dark or urine no dey come well',
      ],
    },
    ig: {
      title: 'Mmeghachi omume akpụkpọ ahụ na ọgwụ',
      what: 'Akpụkpọ ahụ gị meghachiri omume na otu ọgwụ. Ọtụtụ ọkụkọ na-akwụsị n\'ime izu 1 ruo 2 ozugbo a kwụsịrị ọgwụ ahụ. Otu ọgwụ ahụ nwere ike ịkpata mmeghachi omume ka njọ oge ọzọ.',
      care: [
        'Ewerela ọgwụ anyị kwụsịrị ruo mgbe dọkịta gwara gị na ọ dị mma. Na-ebu kaadị allergy gị mgbe niile.',
        'Gwa dọkịta, nọọsụ na onye na-ere ọgwụ ọ bụla banyere mmeghachi omume a tupu ị ṅụọ ọgwụ ọ bụla, gụnyere ọgwụ ndị obodo.',
        'Jiri ude na mkpụrụ ọgwụ antihistamine dịka e dere ya. Mkpụrụ ọgwụ ahụ nwere ike ime ka ụra tụọ gị: anyala ụgbọ ala ma ọ bụrụ otu a.',
        'Mee ka akpụkpọ ahụ dị jụụ, jiri mmiri nkịtị saa ya ma tee ude mmiri. Akọla ya.',
        'Lọghachi n\'ụbọchị anyị nyere gị.',
      ],
      danger: [
        'egbugbere ọnụ, ire ma ọ bụ akpịrị na-aza, ma ọ bụ iku ume siri ike: gaa ụlọ mberede ozugbo',
        'ọkụkụ, akpụkpọ ahụ na-afụ, ma ọ bụ ọnya n\'ọnụ, anya ma ọ bụ akụkụ nzuzo',
        'ahụ ọkụ na ọkụkọ ahụ',
        'akpụkpọ ahụ amalite na-egbu mgbu, ma ọ bụ ọkụkọ ahụ na-agbasa ngwa ngwa',
        'anya na-acha odo odo, mamịrị gbara ọchịchịrị ma ọ bụ mamịrị dị ntakịrị',
      ],
    },
    yo: {
      title: 'Ìhùwàsí awọ ara sí oògùn',
      what: 'Awọ ara rẹ hùwà sí oògùn kan. Ọ̀pọ̀ ẹ̀yìn-ara máa ń lọ láàárín ọ̀sẹ̀ 1 sí 2 lẹ́yìn tí a bá dá oògùn náà dúró. Oògùn kan náà lè fa ìhùwàsí tó burú jù nígbà mìíràn.',
      care: [
        'Má ṣe lo oògùn tí a dá dúró títí dókítà yóò fi sọ pé kò léwu. Máa gbé káàdì àlẹ́jì rẹ nígbà gbogbo.',
        'Sọ fún gbogbo dókítà, nọ́ọ̀sì àti oníṣòwò oògùn nípa ìhùwàsí yìí kí o tó lo oògùn èyíkéyìí, títí kan oògùn ìbílẹ̀.',
        'Lo ìpara àti oògùn antihistamine gẹ́gẹ́ bí a ti kọ ọ́. Oògùn náà lè mú oorun kùn ọ́: má ṣe wa ọkọ̀ tó bá rí bẹ́ẹ̀.',
        'Jẹ́ kí awọ ara tutù, fi omi lásán wẹ̀ ẹ́ kí o sì fi ìpara rọ̀ ọ́. Má ṣe hó o.',
        'Padà wá ní ọjọ́ tí a fún ọ.',
      ],
      danger: [
        'ètè, ahọ́n tàbí ọ̀fun tó ń wú, tàbí ìṣòro mímí: lọ sí ibi ìtọ́jú pàjáwìrì lẹ́sẹ̀kẹsẹ̀',
        'róro, awọ ara tó ń bó, tàbí egbò ní ẹnu, ojú tàbí ẹ̀yà ìkọ̀kọ̀',
        'ibà pẹ̀lú ẹ̀yìn-ara náà',
        'awọ ara bẹ̀rẹ̀ sí í dun, tàbí ẹ̀yìn-ara ń tàn kálẹ̀ kíákíá',
        'ojú tó ń pọ́n ṣíá, ìtọ̀ tó dúdú tàbí ìtọ̀ tó kéré púpọ̀',
      ],
    },
    ha: {
      title: 'Martanin fata ga magani',
      what: 'Fatarka ta yi martani ga wani magani. Yawancin kuraje suna lafawa cikin mako 1 zuwa 2 da zarar an daina maganin. Maganin ɗaya zai iya jawo martani mafi muni a gaba.',
      care: [
        'Kada ka sha maganin da muka dakatar har sai likita ya ce maka babu laifi. Ka riƙa ɗaukar katin rashin lafiyarka koyaushe.',
        'Faɗa wa kowane likita, ma\'aikaciyar jinya da mai sayar da magani game da wannan martani kafin ka sha kowane magani, har da maganin gargajiya.',
        'Yi amfani da man shafawa da ƙwayoyin antihistamine kamar yadda aka rubuta. Ƙwayoyin na iya sa barci: kada ka tuƙa mota idan sun yi maka haka.',
        'Ka sa fatar ta yi sanyi, ka wanke da ruwa kawai ka kuma shafa mai. Kada ka sosa.',
        'Dawo a ranar da muka ba ka.',
      ],
      danger: [
        'kumburin leɓe, harshe ko maƙogwaro, ko wahalar numfashi: je ɗakin gaggawa nan take',
        'kumburi, fata da ke barewa, ko gyambo a baki, ido ko al\'aura',
        'zazzaɓi tare da kurajen',
        'fatar ta fara ciwo, ko kurajen suna yaɗuwa da sauri',
        'idanu masu rawaya, fitsari mai duhu ko fitsari kaɗan sosai',
      ],
    },
  },
  abdominal_wound: {
    en: {
      title: 'Caring for an open tummy wound',
      what: 'The wound from your operation has opened. Most open wounds heal from the bottom up over some weeks with dressings, or with a wound pump. Some need another operation.',
      care: [
        'Keep the dressing or the wound pump on and dry. Do not remove it yourself.',
        'Support your tummy with a pillow or your hands when you cough, sneeze or get up.',
        'Eat protein at every meal (eggs, fish, beans, meat) and drink plenty unless told otherwise.',
        'Do not lift anything heavy for at least 3 months.',
        'Come for every dressing change and review on the dates we gave you.',
      ],
      danger: [
        'something coming out through the wound, such as bowel',
        'fluid that looks like bowel content or smells like stool',
        'fever, shivering, or redness spreading around the wound',
        'heavy bleeding from the wound',
        'severe tummy pain, vomiting, or no stool or wind',
      ],
    },
    pcm: {
      title: 'How to care for belle wound wey open',
      what: 'The wound wey your operation leave don open. Most open wound dey heal from bottom go up for some weeks with dressing, or with wound pump. Some go need another operation.',
      care: [
        'Keep the dressing or the wound pump on and dry. No remove am by yourself.',
        'Hold your belle with pillow or your hand when you dey cough, sneeze or dey get up.',
        'Chop protein for every meal (egg, fish, beans, meat) and drink plenty water unless dem tell you otherwise.',
        'No carry anything heavy for at least 3 months.',
        'Come for every dressing change and review for the date wey we give you.',
      ],
      danger: [
        'something dey comot through the wound, like intestine',
        'water wey be like wetin dey inside intestine or e dey smell like shit',
        'fever, body dey shake, or redness dey spread round the wound',
        'plenty blood dey comot from the wound',
        'strong belle pain, vomiting, or you no dey shit or fart',
      ],
    },
    ig: {
      title: 'Ilekọta ọnya afọ meghere emeghe',
      what: 'Ọnya nke ịwa ahụ gị emeghewo. Ọtụtụ ọnya meghere emeghe na-agwọ site n\'ala gaa n\'elu n\'ime izu ole na ole site na ịkpa ọnya, ma ọ bụ site na igwe ọnya. Ụfọdụ chọrọ ịwa ahụ ọzọ.',
      care: [
        'Debe ihe ekpuchi ọnya ma ọ bụ igwe ọnya ka ọ dị n\'ọnọdụ ya ma kpọọ nkụ. Ewepụla ya n\'onwe gị.',
        'Jiri ohiri isi ma ọ bụ aka gị kwado afọ gị mgbe ị na-ụkwara, na-ezere ma ọ bụ na-ebili.',
        'Rie protein na nri ọ bụla (akwa, azụ, agwa, anụ) ma ṅụọ mmiri nke ọma ma ọ bụrụ na a gwaghị gị ihe ọzọ.',
        'Ebulila ihe dị arọ ma ọ dịkarịa ala ọnwa 3.',
        'Bịa maka mgbanwe ihe ekpuchi ọnya na nyocha ọ bụla n\'ụbọchị anyị nyere gị.',
      ],
      danger: [
        'ihe na-apụta site n\'ọnya, dịka eriri afọ',
        'mmiri yiri ihe dị n\'ime eriri afọ ma ọ bụ na-esi ka nsị',
        'ahụ ọkụ, ịma jijiji, ma ọ bụ ọbara ọbara na-agbasa gburugburu ọnya',
        'ọbara na-agba nke ukwuu site n\'ọnya',
        'mgbu afọ siri ike, ọgbụgbọ, ma ọ bụ enweghị nsị ma ọ bụ ikuku',
      ],
    },
    yo: {
      title: 'Títọ́jú ọgbẹ́ ikùn tó ṣí sílẹ̀',
      what: 'Ọgbẹ́ iṣẹ́ abẹ rẹ ti ṣí. Ọ̀pọ̀ ọgbẹ́ tó ṣí máa ń jinná láti ìsàlẹ̀ sókè láàárín ọ̀sẹ̀ díẹ̀ pẹ̀lú ìdì ọgbẹ́, tàbí pẹ̀lú ẹ̀rọ ọgbẹ́. Àwọn kan nílò iṣẹ́ abẹ mìíràn.',
      care: [
        'Jẹ́ kí ìdì ọgbẹ́ tàbí ẹ̀rọ ọgbẹ́ wà níbẹ̀ kí ó sì gbẹ. Má ṣe yọ ọ́ fúnra rẹ.',
        'Fi ìrọ̀rí tàbí ọwọ́ rẹ ti ikùn rẹ nígbà tí o bá ń wúkọ́, sín tàbí dìde.',
        'Jẹ protein ní gbogbo oúnjẹ (ẹyin, ẹja, ẹ̀wà, ẹran) kí o sì mu omi dáadáa àyàfi tí a bá sọ bẹ́ẹ̀ kọ́.',
        'Má ṣe gbé ohun tó wúwo fún ó kéré tán oṣù 3.',
        'Wá fún gbogbo ìyípadà ìdì ọgbẹ́ àti àyẹ̀wò ní ọjọ́ tí a fún ọ.',
      ],
      danger: [
        'ohun kan ń jáde láti inú ọgbẹ́, bí ìfun',
        'omi tó dà bí ohun inú ìfun tàbí tó ń rùn bí ìgbẹ́',
        'ibà, gbígbọ̀n, tàbí pípọ́n tó ń tàn kálẹ̀ yí ọgbẹ́ ká',
        'ẹ̀jẹ̀ púpọ̀ láti inú ọgbẹ́',
        'ìrora ikùn tó le, èébì, tàbí àìsí ìgbẹ́ tàbí afẹ́fẹ́',
      ],
    },
    ha: {
      title: 'Kula da raunin ciki da ya buɗe',
      what: 'Raunin aikin tiyatarka ya buɗe. Yawancin raunuka da suka buɗe suna warkewa daga ƙasa zuwa sama cikin wasu makonni da bandeji, ko da injin rauni. Wasu suna buƙatar wani aikin tiyata.',
      care: [
        'Bar bandeji ko injin raunin a wurin kuma a bushe. Kada ka cire shi da kanka.',
        'Riƙe cikinka da matashin kai ko hannunka idan kana tari, atishawa ko tashi.',
        'Ci abinci mai gina jiki a kowane abinci (ƙwai, kifi, wake, nama) ka kuma sha ruwa sosai sai dai idan an ce maka kada.',
        'Kada ka ɗaga wani abu mai nauyi na aƙalla watanni 3.',
        'Zo don kowane canjin bandeji da dubawa a ranakun da muka ba ka.',
      ],
      danger: [
        'wani abu yana fitowa ta raunin, kamar hanji',
        'ruwa mai kama da abin da ke cikin hanji ko mai warin kashi',
        'zazzaɓi, rawar jiki, ko ja da ke yaɗuwa a kewayen raunin',
        'zubar jini mai yawa daga raunin',
        'ciwon ciki mai tsanani, amai, ko rashin bayan gida ko tusa',
      ],
    },
  },
  open_fracture: {
    en: {
      title: 'Caring for an open fracture',
      what: 'The broken bone came through the skin, so there is a high risk of infection. You have had antibiotics and an operation to clean the wound and fix the bone. Bones take 3 to 6 months or more to heal.',
      care: [
        'Keep the dressing, cast or frame clean and dry. Clean around frame pins as you were shown.',
        'Keep the limb raised on pillows to reduce swelling.',
        'Put weight on the limb only as much as the surgeon told you.',
        'Do not smoke: smoking slows bone healing and raises the risk of infection.',
        'Come for every review and X-ray on the dates we gave you.',
      ],
      danger: [
        'pain that keeps getting worse, or is not eased by your painkillers',
        'numbness, pins and needles, or cold, pale or blue fingers or toes',
        'pus, a bad smell, or redness spreading from the wound or pins',
        'fever or shivering',
        'a wound that opens, or bone or metal you can see',
      ],
    },
    pcm: {
      title: 'How to care for open fracture',
      what: 'The bone wey break comot through the skin, so infection fit easily enter. You don take antibiotic and do operation to clean the wound and fix the bone. Bone dey take 3 to 6 months or more to heal.',
      care: [
        'Keep the dressing, cast or frame clean and dry. Clean round the frame pin how dem show you.',
        'Put the leg or hand up for pillow to reduce swelling.',
        'Put weight for the leg only as the surgeon tell you.',
        'No smoke: smoking dey slow bone healing and e dey bring infection.',
        'Come for every review and X-ray for the date wey we give you.',
      ],
      danger: [
        'pain wey dey increase, or wey your pain medicine no fit calm',
        'numbness, pins and needles, or finger or toe wey cold, pale or blue',
        'pus, bad smell, or redness wey dey spread from the wound or pin',
        'fever or body dey shake',
        'wound wey open, or bone or metal wey you fit see',
      ],
    },
    ig: {
      title: 'Ilekọta ọkpụkpụ gbajiri agbaji meghere emeghe',
      what: 'Ọkpụkpụ gbajiri agbaji pụtara site n\'akpụkpọ ahụ, ya mere ihe ize ndụ ọrịa dị elu. I nwetala ọgwụ nje na ịwa ahụ iji hichaa ọnya ma dozie ọkpụkpụ. Ọkpụkpụ na-ewe ọnwa 3 ruo 6 ma ọ bụ karịa iji gwọọ.',
      care: [
        'Debe ihe ekpuchi ọnya, cast ma ọ bụ frame ka ọ dị ọcha ma kpọọ nkụ. Hichaa gburugburu ntụtụ frame dịka e gosiri gị.',
        'Bulie aka ma ọ bụ ụkwụ n\'elu ohiri isi iji belata ọzịza.',
        'Tinye ibu n\'ụkwụ naanị dịka dọkịta na-awa ahụ gwara gị.',
        'Aṅụla sịga: sịga na-eme ka ọkpụkpụ ghara ịgwọ ngwa ngwa ma na-ebute ọrịa.',
        'Bịa maka nyocha na X-ray ọ bụla n\'ụbọchị anyị nyere gị.',
      ],
      danger: [
        'mgbu na-akawanye njọ, ma ọ bụ nke ọgwụ mgbu gị anaghị ebelata',
        'ịgbanye, ntụtụ na agịga, ma ọ bụ mkpịsị aka ma ọ bụ ụkwụ jụrụ oyi, chacha ma ọ bụ na-acha anụnụ anụnụ',
        'ọnyụ, isi ọjọọ, ma ọ bụ ọbara ọbara na-agbasa site n\'ọnya ma ọ bụ ntụtụ',
        'ahụ ọkụ ma ọ bụ ịma jijiji',
        'ọnya na-emeghe, ma ọ bụ ọkpụkpụ ma ọ bụ ígwè ị na-ahụ anya',
      ],
    },
    yo: {
      title: 'Títọ́jú egungun tó ṣẹ́ tó yọ síta',
      what: 'Egungun tó ṣẹ́ yọ jáde láti inú awọ ara, nítorí náà ewu àkóràn ga. O ti gba oògùn apakòkòrò àti iṣẹ́ abẹ láti fọ ọgbẹ́ náà kí a sì tún egungun ṣe. Egungun máa ń gba oṣù 3 sí 6 tàbí jù bẹ́ẹ̀ lọ láti jinná.',
      care: [
        'Jẹ́ kí ìdì ọgbẹ́, cast tàbí frame mọ́ kí ó sì gbẹ. Fọ àyíká àwọn pin frame gẹ́gẹ́ bí a ti fi hàn ọ́.',
        'Gbé ẹsẹ̀ tàbí apá sókè lórí ìrọ̀rí láti dín wíwú kù.',
        'Fi ìwúwo sí ẹsẹ̀ náà bí oníṣẹ́ abẹ ti sọ fún ọ nìkan.',
        'Má ṣe mu sìgá: sìgá ń dá jíjinná egungun dúró ó sì ń mú ewu àkóràn pọ̀ sí i.',
        'Wá fún gbogbo àyẹ̀wò àti X-ray ní ọjọ́ tí a fún ọ.',
      ],
      danger: [
        'ìrora tó ń burú sí i, tàbí tí oògùn ìrora rẹ kò dín kù',
        'kíkú ara, bí abẹ́rẹ́ ṣe ń gún ni, tàbí ìka ọwọ́ tàbí ẹsẹ̀ tó tutù, tó funfun tàbí tó di aró',
        'ọyún, òórùn burúkú, tàbí pípọ́n tó ń tàn láti ọgbẹ́ tàbí pin',
        'ibà tàbí gbígbọ̀n',
        'ọgbẹ́ tó ṣí, tàbí egungun tàbí irin tí o lè rí',
      ],
    },
    ha: {
      title: 'Kula da karayar ƙashi da ta fito waje',
      what: 'Ƙashin da ya karye ya fito ta fata, don haka haɗarin kamuwa da cuta yana da yawa. An ba ka maganin ƙwayoyin cuta kuma an yi maka tiyata don tsaftace raunin da gyara ƙashin. Ƙashi yana ɗaukar watanni 3 zuwa 6 ko fiye kafin ya warke.',
      care: [
        'Ka sa bandeji, cast ko frame su kasance da tsabta da bushe. Tsaftace kewayen ƙusoshin frame kamar yadda aka nuna maka.',
        'Ɗaga ƙafar ko hannun a kan matashin kai don rage kumburi.',
        'Sa nauyi a ƙafar kawai kamar yadda likitan tiyata ya faɗa maka.',
        'Kada ka sha taba: taba tana jinkirta warkewar ƙashi kuma tana ƙara haɗarin kamuwa da cuta.',
        'Zo don kowane dubawa da X-ray a ranakun da muka ba ka.',
      ],
      danger: [
        'ciwo da ke ƙara tsananta, ko wanda maganin ciwonka ba ya rage shi',
        'rashin ji, tsikar jiki, ko yatsun hannu ko ƙafa masu sanyi, fari ko shuɗi',
        'ƙuruji, wari mara daɗi, ko ja da ke yaɗuwa daga raunin ko ƙusoshi',
        'zazzaɓi ko rawar jiki',
        'raunin da ya buɗe, ko ƙashi ko ƙarfe da kake iya gani',
      ],
    },
  },
  cleft: {
    en: {
      title: 'Caring for your baby with a cleft lip or palate',
      what: 'A cleft is a gap in the lip, the roof of the mouth, or both, that formed before birth. It is repaired with operations at set ages, and the cleft team follows your child as they grow.',
      care: [
        'Feed your baby sitting up, in small amounts, often, and burp them often.',
        'Use the special squeezable bottle, cup or spoon you were shown; breast milk is best when possible.',
        'Weigh your baby at every visit so we can check they are growing.',
        'Keep every appointment for ears, speech and teeth as well as the operations.',
        'Nothing you did caused the cleft; ask us about support groups.',
      ],
      danger: [
        'noisy breathing, pauses in breathing, or blue lips',
        'choking or coughing with most feeds, or milk going into the chest',
        'not feeding, or fewer than 6 wet nappies a day',
        'weight going down',
        'fever with fast breathing',
      ],
    },
    pcm: {
      title: 'How to take care of your pikin wey get cleft lip or palate',
      what: 'Cleft na opening for lip, for top of mouth, or both, wey form before the pikin born. Dem dey repair am with operation for some age, and the cleft team go dey follow your pikin as e dey grow.',
      care: [
        'Make your pikin siddon up when you dey feed am, give small small and many times, and make am belch well.',
        'Use the special bottle wey you fit squeeze, cup or spoon wey we show you; breast milk best when e possible.',
        'Make dem weigh your pikin every time you come, so we go know say e dey grow.',
        'Come for every appointment for ear, talk and teeth, plus the operations.',
        'No be anything wey you do cause the cleft; ask us about support group.',
      ],
      danger: [
        'noise when e dey breathe, e stop to breathe, or lips turn blue',
        'e dey choke or cough for most feeds, or milk dey enter chest',
        'e no dey feed, or e no wet nappy reach 6 times for one day',
        'e weight dey go down',
        'fever with fast breathing',
      ],
    },
    ig: {
      title: 'Ilekọta nwa gị nwere egbugbere ọnụ ma ọ bụ elu ọnụ gbawara agbawa',
      what: 'Cleft bụ oghere dị n\'egbugbere ọnụ, n\'elu ọnụ, ma ọ bụ ha abụọ, nke malitere tupu a mụọ nwa. A na-arụzi ya site n\'ịwa ahụ n\'afọ ndị akọwapụtara, ndị otu cleft ga-esokwa nwa gị ka ọ na-etolite.',
      care: [
        'Nye nwa gị nri ka ọ nọ ọdụ, obere obere, ọtụtụ mgbe, ma mee ka ọ na-agbapụ ikuku mgbe niile.',
        'Jiri karama a na-afụgharị, iko ma ọ bụ ngaji e gosiri gị; mmiri ara kacha mma mgbe o kwere omume.',
        'Tụọ nwa gị ibu n\'oge nleta ọ bụla ka anyị mara na ọ na-eto.',
        'Bịa maka oge nleta ọ bụla maka ntị, okwu na ezé, tinyere ịwa ahụ.',
        'Ọ bụghị ihe ị mere kpatara cleft a; jụọ anyị maka otu nkwado.',
      ],
      danger: [
        'iku ume na-eme mkpọtụ, ikwụsị iku ume, ma ọ bụ egbugbere ọnụ na-acha anụnụ anụnụ',
        'ịgbagbu ma ọ bụ ụkwara n\'ọtụtụ nri, ma ọ bụ mmiri ara na-abanye n\'obi',
        'anaghị eri nri, ma ọ bụ nappy anaghị ekpo mmiri ugboro 6 n\'ụbọchị',
        'ibu na-agbada',
        'ahụ ọkụ na iku ume ọsọ ọsọ',
      ],
    },
    yo: {
      title: 'Títọ́jú ọmọ rẹ tí ó ní ètè tàbí àjà ẹnu tó là',
      what: 'Cleft jẹ́ àlàfo ní ètè, ní àjà ẹnu, tàbí méjèèjì, tí ó ṣẹ̀dá kí a tó bí ọmọ. A máa ń tún un ṣe pẹ̀lú iṣẹ́ abẹ ní ọjọ́ orí kan, ẹgbẹ́ cleft yóò sì máa tẹ̀lé ọmọ rẹ bí ó ti ń dàgbà.',
      care: [
        'Fún ọmọ rẹ lóúnjẹ ní ìjókòó, díẹ̀díẹ̀, lọ́pọ̀ ìgbà, kí o sì máa jẹ́ kí ó gbé afẹ́fẹ́ jáde.',
        'Lo ìgò tí a lè fún pọ̀, ife tàbí ṣíbí tí a fi hàn ọ́; wàrà ọmú ló dára jù nígbà tí ó bá ṣeé ṣe.',
        'Wọn ọmọ rẹ ní gbogbo ìgbà tí o bá wá kí a lè mọ̀ pé ó ń dàgbà.',
        'Wá fún gbogbo àyẹ̀wò etí, ọ̀rọ̀ sísọ àti eyín, pẹ̀lú àwọn iṣẹ́ abẹ.',
        'Kò sí ohun tí o ṣe tó fa cleft yìí; béèrè lọ́wọ́ wa nípa àwọn ẹgbẹ́ ìrànlọ́wọ́.',
      ],
      danger: [
        'mímí tó ń pariwo, dídúró mímí, tàbí ètè tó ń di aláwọ̀ búlúù',
        'fífún tàbí wíkọ́ nígbà ọ̀pọ̀ oúnjẹ, tàbí wàrà tó ń wọ inú àyà',
        'kò jẹun, tàbí kò tọ̀ sí nappy tó ìgbà mẹ́fà lójúmọ́',
        'ìwúwo tó ń dín kù',
        'ibà pẹ̀lú mímí kíákíá',
      ],
    },
    ha: {
      title: 'Kula da jaririnka mai tsagewar leɓe ko rufin baki',
      what: 'Cleft wani gibi ne a leɓe, a rufin baki, ko duka biyun, wanda ya samu kafin haihuwa. Ana gyara shi da aikin tiyata a wasu shekaru, kuma ƙungiyar cleft za ta riƙa bin ɗanka yayin da yake girma.',
      care: [
        'Ka ciyar da jaririnka a zaune, kaɗan-kaɗan, sau da yawa, ka kuma sa shi gyatsa sau da yawa.',
        'Yi amfani da kwalbar da ake matsewa, kofi ko cokali da aka nuna maka; nonon uwa ya fi kyau idan zai yiwu.',
        'A auna jaririnka a kowace ziyara domin mu ga yana girma.',
        'Zo don kowane alƙawari na kunne, magana da haƙora, da kuma aikin tiyata.',
        'Ba wani abu da ka yi ya jawo cleft ɗin ba; tambaye mu game da ƙungiyoyin tallafi.',
      ],
      danger: [
        'numfashi mai hayaniya, tsayawar numfashi, ko leɓe masu shuɗi',
        'shaƙewa ko tari a yawancin shayarwa, ko madara tana shiga ƙirji',
        'ba ya sha, ko jiƙa nappy ƙasa da sau 6 a rana',
        'nauyi yana raguwa',
        'zazzaɓi da saurin numfashi',
      ],
    },
  },
  congenital_hand: {
    en: {
      title: 'Caring for your child\'s hand difference',
      what: 'Your child was born with a difference in the hand, such as joined or extra fingers. It formed early in pregnancy and is not caused by anything the parents did. Many can be improved with an operation at the right age.',
      care: [
        'Let your child use the hand freely in play; it helps the hand develop.',
        'Do the stretching or splint exercises you were taught, every day.',
        'After an operation, keep the dressing or cast clean, dry and on until the review.',
        'Keep every review: the hand changes as your child grows.',
        'Ask us about the tests for other conditions and about support for the family.',
      ],
      danger: [
        'fingers swollen, cold, pale or blue beyond a dressing, cast or tight ring',
        'dressing or cast wet, loose, slipped off or smelly',
        'fever or increasing pain after an operation',
        'a tied thread on an extra finger that is swollen, dark or oozing',
        'bleeding that does not stop',
      ],
    },
    pcm: {
      title: 'How to take care of your pikin hand wey different',
      what: 'Your pikin born with hand wey different, like finger wey join or extra finger. E form early for belle and no be anything wey papa or mama do cause am. Many of dem fit better with operation for the correct age.',
      care: [
        'Make your pikin use the hand free for play; e dey help the hand grow well.',
        'Do the stretching or splint exercise wey we teach you, every day.',
        'After operation, keep the dressing or cast clean, dry and on until review.',
        'Come for every review: the hand dey change as your pikin dey grow.',
        'Ask us about the test for other sickness and support for the family.',
      ],
      danger: [
        'finger swell, cold, white or blue pass the dressing, cast or tight ring',
        'dressing or cast wet, loose, comot or dey smell',
        'fever or pain wey dey increase after operation',
        'thread wey dem tie for extra finger and e swell, black or dey bring water',
        'blood wey no gree stop',
      ],
    },
    ig: {
      title: 'Ilekọta aka nwa gị dị iche',
      what: 'A mụrụ nwa gị na aka dị iche, dịka mkpịsị aka jikọtara ọnụ ma ọ bụ mkpịsị aka ndị ọzọ. Ọ malitere n\'oge mbụ ime ma ọ bụghị ihe nne na nna mere kpatara ya. Ọtụtụ n\'ime ha nwere ike ịka mma site n\'ịwa ahụ n\'afọ kwesịrị ekwesị.',
      care: [
        'Hapụ nwa gị ka o jiri aka ahụ egwuri egwu nke ọma; ọ na-enyere aka ahụ aka itolite.',
        'Na-eme mmega ahụ ịgbatị ma ọ bụ splint a kụziiri gị, kwa ụbọchị.',
        'Mgbe ịwa ahụ gasịrị, debe ihe ekpuchi ma ọ bụ cast ka ọ dị ọcha, kpọọ nkụ ma nọrọ ruo nyocha.',
        'Bịa maka nyocha ọ bụla: aka na-agbanwe ka nwa gị na-etolite.',
        'Jụọ anyị maka ule maka ọrịa ndị ọzọ na nkwado maka ezinụlọ.',
      ],
      danger: [
        'mkpịsị aka zara aza, oyi, chachaa ọcha ma ọ bụ anụnụ anụnụ karịa ihe ekpuchi, cast ma ọ bụ mgbanaka siri ike',
        'ihe ekpuchi ma ọ bụ cast mmiri, tọrọ atọ, sụrụ apụ ma ọ bụ na-esi ísì',
        'ahụ ọkụ ma ọ bụ mgbu na-abawanye mgbe ịwa ahụ gasịrị',
        'eri e kere na mkpịsị aka ọzọ nke zara aza, gbachiri agba ma ọ bụ na-ezo mmiri',
        'ọbara na-anaghị akwụsị',
      ],
    },
    yo: {
      title: 'Títọ́jú ọwọ́ ọmọ rẹ tó yàtọ̀',
      what: 'A bí ọmọ rẹ pẹ̀lú ọwọ́ tó yàtọ̀, bí ìka tó so pọ̀ tàbí ìka àfikún. Ó ṣẹ̀dá ní ìbẹ̀rẹ̀ oyún, kì í sì í ṣe ohun tí òbí ṣe ló fà á. Ọ̀pọ̀ nínú wọn lè dára sí i pẹ̀lú iṣẹ́ abẹ ní ọjọ́ orí tó tọ́.',
      care: [
        'Jẹ́ kí ọmọ rẹ lo ọwọ́ náà fàlàlà nínú eré; ó ń ran ọwọ́ lọ́wọ́ láti dàgbà.',
        'Ṣe eré ìdárayá nínà tàbí splint tí a kọ́ ọ, lójoojúmọ́.',
        'Lẹ́yìn iṣẹ́ abẹ, jẹ́ kí ìdì tàbí cast mọ́, gbẹ, kí ó sì wà níbẹ̀ títí di àyẹ̀wò.',
        'Wá fún gbogbo àyẹ̀wò: ọwọ́ máa ń yípadà bí ọmọ rẹ ti ń dàgbà.',
        'Béèrè lọ́wọ́ wa nípa àwọn àyẹ̀wò fún àrùn mìíràn àti ìrànlọ́wọ́ fún ìdílé.',
      ],
      danger: [
        'ìka tó wú, tutù, funfun tàbí búlúù kọjá ìdì, cast tàbí òrùka tó há',
        'ìdì tàbí cast tó tutù, tú, yọ tàbí tó ń rùn',
        'ibà tàbí ìrora tó ń pọ̀ sí i lẹ́yìn iṣẹ́ abẹ',
        'okùn tí a so mọ́ ìka àfikún tó wú, dúdú tàbí tó ń sun omi',
        'ẹ̀jẹ̀ tí kò dá',
      ],
    },
    ha: {
      title: 'Kula da hannun ɗanka da ya bambanta',
      what: 'An haifi ɗanka da hannu da ya bambanta, kamar yatsun da suka haɗe ko ƙarin yatsa. Ya samu a farkon ciki kuma ba wani abu da iyaye suka yi ya jawo shi ba. Da yawa za su iya ingantuwa da aikin tiyata a shekarun da suka dace.',
      care: [
        'Bar ɗanka ya yi amfani da hannun a wasa yadda ya so; yana taimaka wa hannun ya girma.',
        'Yi aikin miƙewa ko splint da aka koya maka, kowace rana.',
        'Bayan aikin tiyata, bar bandeji ko cast a tsabta, a bushe kuma a wurinsa har zuwa dubawa.',
        'Zo don kowace dubawa: hannun yana canzawa yayin da ɗanka yake girma.',
        'Tambaye mu game da gwaje-gwajen wasu cututtuka da tallafi ga iyali.',
      ],
      danger: [
        'yatsu sun kumbura, sanyi, fari ko shuɗi bayan bandeji, cast ko zobe mai matsewa',
        'bandeji ko cast ya jiƙe, ya saki, ya fita ko yana wari',
        'zazzaɓi ko ciwo da ke ƙaruwa bayan aikin tiyata',
        'zaren da aka ɗaure a ƙarin yatsa da ya kumbura, ya yi baƙi ko yana zubar ruwa',
        'zubar jini da ba ya tsayawa',
      ],
    },
  },
  spina_bifida: {
    en: {
      title: 'Caring for your baby with open spina bifida',
      what: 'Open spina bifida is a gap in the backbone where the spinal cord and its covering are exposed. It is closed by an operation soon after birth. Many babies also need treatment for fluid on the brain, and care for the bladder, bowel, legs and skin as they grow.',
      care: [
        'Use only latex-free gloves, teats and equipment, at home and in hospital.',
        'Measure and check your baby\'s head and the soft spot as you were shown.',
        'Check the skin of the legs, feet and bottom every day; numb skin gets sores and burns easily.',
        'Empty the bladder with a catheter as taught, if your baby needs it.',
        'Before any future pregnancy, the mother should take folic acid 5 mg daily, as we explained.',
      ],
      danger: [
        'fever, very sleepy, very irritable, or not feeding',
        'the soft spot on the head bulging, the head growing fast, or vomiting',
        'clear fluid or pus leaking from the back',
        'noisy breathing, pauses in breathing, or choking with feeds',
        'new weakness of the legs, or urine that smells or has blood',
      ],
    },
    pcm: {
      title: 'How to take care of your pikin wey get open spina bifida',
      what: 'Open spina bifida na opening for back bone wey the spinal cord and wetin cover am dey outside. Dem dey close am with operation soon after the pikin born. Many pikin go also need treatment for water for brain, and care for bladder, shit, leg and skin as dem dey grow.',
      care: [
        'Use only gloves, teat and equipment wey no get latex, for house and hospital.',
        'Measure and check your pikin head and the soft place for head as we show you.',
        'Check the skin for leg, feet and yansh every day; skin wey no dey feel dey get sore and burn quick.',
        'Comot urine with catheter as we teach you, if your pikin need am.',
        'Before any other belle, the mama suppose take folic acid 5 mg every day, as we explain.',
      ],
      danger: [
        'fever, e dey sleep too much, e dey vex too much, or e no dey feed',
        'the soft place for head dey push out, head dey grow fast, or e dey vomit',
        'clear water or pus dey comot from the back',
        'noise when e dey breathe, e stop to breathe, or e dey choke when e dey feed',
        'leg wey just start to weak, or urine wey dey smell or get blood',
      ],
    },
    ig: {
      title: 'Ilekọta nwa gị nwere open spina bifida',
      what: 'Open spina bifida bụ oghere n\'ọkpụkpụ azụ ebe eriri azụ na ihe na-ekpuchi ya pụtara ìhè. A na-emechi ya site n\'ịwa ahụ obere oge ka a mụsịrị nwa. Ọtụtụ ụmụaka chọkwara ọgwụgwọ maka mmiri n\'ụbụrụ, na nlekọta maka eriri afọ mamịrị, nsị, ụkwụ na akpụkpọ ahụ ka ha na-etolite.',
      care: [
        'Jiri naanị uwe aka, teat na ngwa na-enweghị latex, n\'ụlọ na n\'ụlọ ọgwụ.',
        'Tụọ ma lelee isi nwa gị na ebe dị nro n\'isi dịka e gosiri gị.',
        'Lelee akpụkpọ ụkwụ, ụkwụ na ike kwa ụbọchị; akpụkpọ na-anaghị enwe mmetụta na-enweta ọnya na ọkụ ngwa ngwa.',
        'Wepụ mamịrị site na catheter dịka a kụziiri gị, ma ọ bụrụ na nwa gị chọrọ ya.',
        'Tupu ime ọ bụla n\'ọdịnihu, nne kwesịrị ịṅụ folic acid 5 mg kwa ụbọchị, dịka anyị kọwara.',
      ],
      danger: [
        'ahụ ọkụ, na-ehi ụra nke ukwuu, iwe nke ukwuu, ma ọ bụ anaghị eri nri',
        'ebe dị nro n\'isi na-afụli elu, isi na-eto ngwa ngwa, ma ọ bụ ọgbụgbọ',
        'mmiri doro anya ma ọ bụ ọnyụ na-apụta n\'azụ',
        'iku ume na-eme mkpọtụ, ikwụsị iku ume, ma ọ bụ ịgbagbu mgbe ọ na-eri nri',
        'adịghị ike ọhụrụ n\'ụkwụ, ma ọ bụ mamịrị na-esi ísì ma ọ bụ nwere ọbara',
      ],
    },
    yo: {
      title: 'Títọ́jú ọmọ rẹ tí ó ní open spina bifida',
      what: 'Open spina bifida jẹ́ àlàfo ní egungun ẹ̀yìn níbi tí okùn ẹ̀yìn àti ìbòrí rẹ̀ wà ní gbangba. A máa ń pa á dé pẹ̀lú iṣẹ́ abẹ láìpẹ́ lẹ́yìn ìbí. Ọ̀pọ̀ ọmọ tún nílò ìtọ́jú fún omi lórí ọpọlọ, àti ìtọ́jú àpò ìtọ̀, ìgbẹ́, ẹsẹ̀ àti awọ ara bí wọ́n ti ń dàgbà.',
      care: [
        'Lo ìbọ̀wọ́, ọmú ìgò àti ohun èlò tí kò ní latex nìkan, nílé àti ní ilé ìwòsàn.',
        'Wọn kí o sì yẹ orí ọmọ rẹ àti ibi rírọ̀ orí wò bí a ti fi hàn ọ́.',
        'Yẹ awọ ẹsẹ̀, àtẹ́lẹsẹ̀ àti ìdí wò lójoojúmọ́; awọ tí kò mọ̀ nǹkan lára máa ń ní egbò àti ìjóná kíákíá.',
        'Fi catheter mú ìtọ̀ jáde bí a ti kọ́ ọ, tí ọmọ rẹ bá nílò rẹ̀.',
        'Kí oyún mìíràn tó wáyé, ìyá gbọ́dọ̀ máa lo folic acid 5 mg lójoojúmọ́, bí a ti ṣàlàyé.',
      ],
      danger: [
        'ibà, oorun tó pọ̀ jù, ìbínú tó pọ̀ jù, tàbí kò jẹun',
        'ibi rírọ̀ orí tó ń wú jáde, orí tó ń tóbi kíákíá, tàbí èébì',
        'omi tó mọ́ tàbí ọyún tó ń jáde láti ẹ̀yìn',
        'mímí tó ń pariwo, dídúró mímí, tàbí fífún nígbà oúnjẹ',
        'àìlágbára tuntun ní ẹsẹ̀, tàbí ìtọ̀ tó ń rùn tàbí tó ní ẹ̀jẹ̀',
      ],
    },
    ha: {
      title: 'Kula da jaririnka mai open spina bifida',
      what: 'Open spina bifida gibi ne a ƙashin baya inda laka da abin da ke rufe ta suke a waje. Ana rufe shi da aikin tiyata jim kaɗan bayan haihuwa. Jarirai da yawa kuma suna buƙatar magani don ruwa a ƙwaƙwalwa, da kula da mafitsara, bayan gida, ƙafafu da fata yayin da suke girma.',
      care: [
        'Yi amfani da safar hannu, nonon kwalba da kayan aiki marasa latex kawai, a gida da asibiti.',
        'Auna kuma duba kan jaririnka da wurin da ke da laushi kamar yadda aka nuna maka.',
        'Duba fatar ƙafafu, tafin ƙafa da ɗuwawu kowace rana; fatar da ba ta ji tana samun gyambo da ƙuna da sauri.',
        'Fitar da fitsari da catheter kamar yadda aka koya maka, idan jaririnka yana buƙata.',
        'Kafin kowane ciki na gaba, uwa ta riƙa shan folic acid 5 mg kowace rana, kamar yadda muka bayyana.',
      ],
      danger: [
        'zazzaɓi, barci da yawa, haushi da yawa, ko rashin sha',
        'wurin mai laushi a kai yana kumbura, kai yana girma da sauri, ko amai',
        'ruwa mai tsabta ko maƙarƙashiya yana fitowa daga baya',
        'numfashi mai hayaniya, tsayawar numfashi, ko shaƙewa lokacin shayarwa',
        'sabon raunin ƙafafu, ko fitsari mai wari ko mai jini',
      ],
    },
  },
  vaginal_atresia: {
    en: {
      title: 'Care for a closed or narrow vagina (vaginal atresia)',
      what: 'The vagina is absent, closed or narrowed, either from birth or after an injury or illness. Treatment depends on the cause and on what you want; many people do well with dilators alone, and some need an operation.',
      care: [
        'Use your dilators exactly as taught, in private, with plenty of lubricant.',
        'Take the pain relief we advised before dilating if needed.',
        'Keep every review so we can check progress and adjust the plan.',
        'Talk to the counsellor or psychologist; your feelings matter as much as the treatment.',
        'You decide when you are ready; ask us anything, in private.',
      ],
      danger: [
        'severe lower tummy pain, especially every month',
        'cannot pass urine',
        'heavy bleeding',
        'fever or a smelly discharge',
        'urine or stool leaking from the vagina',
      ],
    },
    pcm: {
      title: 'Care for vagina wey close or narrow (vaginal atresia)',
      what: 'The vagina no dey, e close or e narrow, from birth or after injury or sickness. The treatment depend on wetin cause am and wetin you want; many people dey do well with dilator alone, and some need operation.',
      care: [
        'Use your dilator exactly as we teach you, for private, with plenty lubricant.',
        'Take the pain medicine wey we advise before you use the dilator if you need am.',
        'Come for every review so we go check how e dey go and change the plan.',
        'Talk with the counsellor or psychologist; how you dey feel matter like the treatment.',
        'Na you go decide when you ready; ask us anything, for private.',
      ],
      danger: [
        'strong pain for lower belle, especially every month',
        'you no fit piss',
        'plenty blood',
        'fever or discharge wey dey smell',
        'urine or shit dey comot from the vagina',
      ],
    },
    ig: {
      title: 'Nlekọta ikpu mechiri emechi ma ọ bụ dị warara (vaginal atresia)',
      what: 'Ikpu adịghị, mechiri emechi ma ọ bụ dị warara, site na ọmụmụ ma ọ bụ mgbe mmerụ ahụ ma ọ bụ ọrịa gasịrị. Ọgwụgwọ dabere n\'ihe kpatara ya na ihe ị chọrọ; ọtụtụ ndị na-eme nke ọma site na dilator naanị, ụfọdụ chọkwara ịwa ahụ.',
      care: [
        'Jiri dilator gị dịka a kụziiri gị, na nzuzo, na ọtụtụ ihe na-eme ka ọ na-amị amị.',
        'Ṅụọ ọgwụ mgbu anyị dụrụ ọdụ tupu iji dilator ma ọ dị mkpa.',
        'Bịa maka nyocha ọ bụla ka anyị lelee ọganihu ma gbanwee atụmatụ.',
        'Gwa onye ndụmọdụ ma ọ bụ onye ọkà mmụta uche okwu; mmetụta gị dị mkpa dịka ọgwụgwọ.',
        'Ọ bụ gị ga-ekpebi mgbe ị dị njikere; jụọ anyị ihe ọ bụla, na nzuzo.',
      ],
      danger: [
        'mgbu siri ike n\'afọ ala, karịsịa kwa ọnwa',
        'enweghị ike ịgba mamịrị',
        'ọbara na-agba nke ukwuu',
        'ahụ ọkụ ma ọ bụ mmiri na-esi ísì',
        'mamịrị ma ọ bụ nsị na-apụta n\'ikpu',
      ],
    },
    yo: {
      title: 'Ìtọ́jú òbò tó dí tàbí tó há (vaginal atresia)',
      what: 'Òbò kò sí, ó dí tàbí ó há, láti ìbí tàbí lẹ́yìn ìpalára tàbí àìsàn. Ìtọ́jú dá lórí ohun tó fà á àti ohun tí o fẹ́; ọ̀pọ̀ ènìyàn máa ń ṣe dáadáa pẹ̀lú dilator nìkan, àwọn kan sì nílò iṣẹ́ abẹ.',
      care: [
        'Lo dilator rẹ gẹ́gẹ́ bí a ti kọ́ ọ, ní ìkọ̀kọ̀, pẹ̀lú ọ̀pọ̀ ohun ìrọ̀rùn.',
        'Lo oògùn ìrora tí a gbà ọ́ nímọ̀ràn kí o tó lo dilator tí ó bá pọndandan.',
        'Wá fún gbogbo àyẹ̀wò kí a lè ṣàyẹ̀wò ìlọsíwájú kí a sì yí ètò padà.',
        'Bá olùdámọ̀ràn tàbí onímọ̀ ìjìnlẹ̀ ọkàn sọ̀rọ̀; ìmọ̀lára rẹ ṣe pàtàkì bí ìtọ́jú.',
        'Ìwọ ni yóò pinnu ìgbà tí o bá ṣetán; béèrè ohunkóhun lọ́wọ́ wa, ní ìkọ̀kọ̀.',
      ],
      danger: [
        'ìrora tó le ní ìsàlẹ̀ ikùn, pàápàá lóṣooṣù',
        'kò lè tọ̀',
        'ẹ̀jẹ̀ púpọ̀',
        'ibà tàbí ìtújáde tó ń rùn',
        'ìtọ̀ tàbí ìgbẹ́ tó ń jáde láti òbò',
      ],
    },
    ha: {
      title: 'Kula da farji da ya rufe ko ya ƙunta (vaginal atresia)',
      what: 'Farji ba ya nan, ya rufe ko ya ƙunta, tun daga haihuwa ko bayan rauni ko rashin lafiya. Magani ya dogara da abin da ya jawo shi da abin da kike so; mutane da yawa suna samun sauƙi da dilator kaɗai, wasu kuma suna buƙatar aikin tiyata.',
      care: [
        'Yi amfani da dilator ɗinki daidai yadda aka koya miki, a ɓoye, da man shafawa mai yawa.',
        'Sha maganin ciwo da muka ba da shawara kafin amfani da dilator idan ya cancanta.',
        'Zo don kowace dubawa domin mu duba ci gaba mu kuma gyara shirin.',
        'Yi magana da mai ba da shawara ko masanin halayyar ɗan Adam; yadda kike ji yana da muhimmanci kamar magani.',
        'Ke ce za ki yanke shawarar lokacin da kika shirya; tambaye mu komai, a ɓoye.',
      ],
      danger: [
        'ciwon ƙasan ciki mai tsanani, musamman kowane wata',
        'rashin iya yin fitsari',
        'zubar jini mai yawa',
        'zazzaɓi ko fitar ruwa mai wari',
        'fitsari ko bayan gida yana fitowa ta farji',
      ],
    },
  },
  // Chronic leg ulcer, any cause (30 Dec 2026): English wording owner sign-off pending.
  chronic_leg_ulcer: {
    en: {
      title: 'Looking after your leg ulcer',
      what: 'You have a sore on your leg that has not healed. Leg ulcers have many causes: poor veins, poor blood flow, diabetes, sickle cell, infection and, rarely, skin cancer. We are finding the cause, because the right treatment depends on it.',
      care: [
        'Keep the dressing, bandage or stocking on as the nurse told you. Do not take it off or change it yourself.',
        'Do the tests we asked for, including any blood test, scan or small skin sample (biopsy).',
        'Do not put herbs, powders, hot water or anything else on the sore.',
        'Eat well, and take your medicines as prescribed, including for diabetes or blood pressure.',
        'Keep every review so we can measure the sore and change the treatment if it is not healing.',
      ],
      danger: [
        'your toes go blue, white, cold or numb, especially under a bandage',
        'much worse pain, or pain in the leg at night or at rest',
        'redness that spreads around the sore, or a fever',
        'the sore gets bigger, bleeds easily or smells bad',
        'a new lump or raised edge grows in or around the sore',
      ],
    },
    pcm: {
      title: 'How to take care of the sore for your leg',
      what: 'Sore dey your leg wey never heal. Leg sore get many causes: bad vein, poor blood flow, diabetes, sickle cell, infection and, sometimes, skin cancer. We dey find wetin cause am, because the correct treatment depend on am.',
      care: [
        'Leave the dressing, bandage or stocking as nurse talk. No remove am or change am by yourself.',
        'Do the test wey we ask, plus any blood test, scan or small piece of skin (biopsy).',
        'No put herbs, powder, hot water or any other thing for the sore.',
        'Chop well, and take your medicine as we write am, plus the one for diabetes or BP.',
        'Come for every review so we go measure the sore and change the treatment if e no dey heal.',
      ],
      danger: [
        'your toe dey blue, white, cold or numb, especially under bandage',
        'pain wey don worse well well, or pain for leg for night or when you rest',
        'redness wey dey spread around the sore, or fever',
        'the sore dey big pass before, e dey bleed easily or e dey smell',
        'new lump or raised edge dey grow inside or around the sore',
      ],
    },
    ig: {
      title: 'Otú ị ga-esi lekọta ọnya ụkwụ gị',
      what: "I nwere ọnya n'ụkwụ gị nke na-agwọbeghị. Ọnya ụkwụ nwere ọtụtụ ihe na-akpata ya: akwara na-adịghị mma, ọbara anaghị eru nke ọma, ọrịa shuga, sickle cell, ọrịa nje na, mgbe ụfọdụ, kansa akpụkpọ. Anyị na-achọpụta ihe kpatara ya, n'ihi na ọgwụgwọ ziri ezi dabere na ya.",
      care: [
        "Hapụ ihe nkedo, bandeeji ma ọ bụ sọks otú nọọsụ kwuru. Ewepụla ya ma ọ bụ gbanwee ya n'onwe gị.",
        'Mee nyocha anyị rịọrọ, gụnyere nyocha ọbara, foto ime ahụ ma ọ bụ obere akpụkpọ (biopsy).',
        "Etinyela ọgwụ ọdịnala, ntụ ntụ, mmiri ọkụ ma ọ bụ ihe ọzọ n'ọnya ahụ.",
        'Rie nri nke ọma, ma ṅụọ ọgwụ gị otú e dere ya, gụnyere nke ọrịa shuga ma ọ bụ ọbara mgbali elu.',
        'Bịa maka nyocha ọ bụla ka anyị tụọ ọnya ahụ ma gbanwee ọgwụgwọ ma ọ bụrụ na ọ naghị agwọ.',
      ],
      danger: [
        "mkpịsị ụkwụ gị na-acha anụnụ anụnụ, ọcha, ajụ oyi ma ọ bụ nwụrụ ahụ, karịsịa n'okpuru bandeeji",
        "ụfụ ka njọ nke ukwuu, ma ọ bụ ụfụ n'ụkwụ n'abalị ma ọ bụ mgbe ị na-ezu ike",
        'ọbara ọbara na-agbasa gburugburu ọnya ahụ, ma ọ bụ ahụ ọkụ',
        'ọnya ahụ na-ebuwanye ibu, na-agba ọbara ngwa ngwa ma ọ bụ na-esi ísì ọjọọ',
        "akpụ ọhụrụ ma ọ bụ ọnụ ọnya bilitere elu na-eto n'ime ma ọ bụ gburugburu ọnya ahụ",
      ],
    },
    yo: {
      title: 'Bí o ṣe máa tọ́jú egbò ẹsẹ̀ rẹ',
      what: 'O ní egbò ní ẹsẹ̀ rẹ tí kò jinná. Egbò ẹsẹ̀ ní ọ̀pọ̀ ohun tó ń fà á: iṣan tí kò ṣiṣẹ́ dáadáa, ẹ̀jẹ̀ tí kò ṣàn dáadáa, àtọ̀gbẹ, sickle cell, àkóràn àti, nígbà míì, jẹjẹrẹ awọ. A ń wá ohun tó fà á, nítorí ìtọ́jú tó tọ́ dá lé e lórí.',
      care: [
        'Fi aṣọ ọgbẹ́, bándéèjì tàbí ìbọ̀sẹ̀ sílẹ̀ bí nọ́ọ̀sì ṣe sọ. Má ṣe bọ́ ọ tàbí pààrọ̀ rẹ̀ fúnra rẹ.',
        'Ṣe àwọn àyẹ̀wò tí a béèrè, títí kan àyẹ̀wò ẹ̀jẹ̀, àwòrán inú ara tàbí ẹ̀yà awọ kékeré (biopsy).',
        'Má ṣe fi egbòogi ìbílẹ̀, lúbúlúbú, omi gbígbóná tàbí ohunkóhun míì sí egbò náà.',
        'Jẹun dáadáa, kí o sì lo oògùn rẹ bí a ṣe kọ ọ́, títí kan ti àtọ̀gbẹ tàbí ẹ̀jẹ̀ ríru.',
        'Wá fún gbogbo àyẹ̀wò kí a lè wọn egbò náà kí a sì yí ìtọ́jú padà tí kò bá ń jinná.',
      ],
      danger: [
        'ọmọ ìka ẹsẹ̀ rẹ di aláwọ̀ búlúù, funfun, tutù tàbí kú, pàápàá lábẹ́ bándéèjì',
        'ìrora tó burú sí i gidigidi, tàbí ìrora ẹsẹ̀ ní òru tàbí nígbà ìsinmi',
        'pupa tó ń tàn yí egbò náà ká, tàbí ibà',
        'egbò náà ń tóbi sí i, ó ń ṣẹ̀jẹ̀ ní ìrọ̀rùn tàbí ó ń rùn',
        'kókó tuntun tàbí etí tó ga sókè ń hù nínú tàbí yí egbò náà ká',
      ],
    },
    ha: {
      title: 'Yadda za ka kula da gyambon ƙafarka',
      what: 'Kana da gyambo a ƙafarka wanda bai warke ba. Gyambon ƙafa yana da dalilai da yawa: jijiyoyin da ba su aiki da kyau, rashin isasshen gudun jini, ciwon sukari, sikila, kamuwa da cuta da kuma, wani lokaci, ciwon dajin fata. Muna neman dalilin, domin magani mai kyau ya dogara da shi.',
      care: [
        'Bar bandeji, kayan rufe gyambo ko safa kamar yadda nas ta faɗa. Kada ka cire shi ko ka canza shi da kanka.',
        'Yi gwaje-gwajen da muka nema, har da gwajin jini, hoton ciki ko ɗan guntun fata (biopsy).',
        'Kada ka sa magungunan gargajiya, gari, ruwan zafi ko wani abu a kan gyambon.',
        'Ci abinci mai kyau, kuma sha magungunanka yadda aka rubuta, har da na ciwon sukari ko hawan jini.',
        'Zo don kowace dubawa domin mu auna gyambon mu canza magani idan ba ya warkewa.',
      ],
      danger: [
        'yatsun ƙafarka sun yi shuɗi, fari, sanyi ko sun mutu, musamman a ƙarƙashin bandeji',
        'ciwo da ya ƙara tsanani sosai, ko ciwon ƙafa da dare ko lokacin hutu',
        'ja da ke yaɗuwa kewaye da gyambon, ko zazzaɓi',
        'gyambon yana ƙara girma, yana zubar da jini da sauƙi ko yana wari',
        'sabon kumburi ko gefe mai tasowa yana girma a ciki ko kewaye da gyambon',
      ],
    },
  },
};
