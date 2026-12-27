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
 * and keloid handouts on 27 Dec 2026; the others are still DRAFT. The Pidgin, Igbo, Yoruba and Hausa text was not written by a
 * fluent speaker: each printed handout says "Have a fluent speaker check
 * this before use."
 */
import type { HandoutLanguage } from '../../../wounds/sickleUlcer/draft';

export type ConditionHandoutKey = 'dfu' | 'pressure_sore' | 'hand_infection' | 'tendon_upper' | 'tendon_lower' | 'venous_ulcer' | 'cellulitis' | 'burns' | 'keloid';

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
};

/**
 * Owner sign-off of each condition's handout wording (English). A translated
 * handout always also carries the fluent-speaker check note.
 */
export const CONDITION_HANDOUT_WORDING_CONFIRMED: Record<ConditionHandoutKey, boolean> = {
  dfu: false, pressure_sore: false, hand_infection: false, tendon_upper: false, tendon_lower: false, venous_ulcer: true, cellulitis: true, burns: true, keloid: true,
};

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
};
