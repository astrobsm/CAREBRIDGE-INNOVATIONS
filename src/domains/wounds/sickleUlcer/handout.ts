/**
 * Sickle cell leg ulcer module, protocol section 12: the one-page patient
 * handout, at a reading age of about 11.
 *
 * Built by rules, not drafted: the goals come from the engine (this week's
 * fluid cups only when the engine set a target; never a calculated figure for
 * a child or in pregnancy), the danger signs from the protocol's red flags and
 * stop-and-call signs, and no drug dose unless the clinician ticked that the
 * doses are confirmed. The clinic contact is a blank line for the clinic to
 * fill.
 *
 * WORDING: DRAFT in every language (HANDOUT_WORDING_CONFIRMED). The Nigerian
 * Pidgin, Igbo, Yoruba and Hausa versions were not written by a fluent
 * speaker: each prints "Have a fluent speaker check this before use." until
 * every line has been checked on the translation check link (approved
 * corrections replace their lines; translation-check/checks.ts, keys
 * "sickle.<path>").
 *
 * Pure.
 */
import type { ScuResult } from './engine';
import { FLUENT_SPEAKER_CHECK, HANDOUT_LANGUAGES, type HandoutLanguage } from './draft';
import { allLinesChecked, withApproved } from '../../translation-check/checks';

export const HANDOUT_WORDING_CONFIRMED = false;
export const HANDOUT_DRAFT_NOTE = 'Draft wording: check it before giving it to the patient.';

export interface HandoutText {
  title: string;
  intro: string;
  dailyTitle: string;
  daily: string[];
  goalsTitle: string;
  protein: string;
  fruitVeg: string;
  /** {cups} is replaced. */
  fluidTarget: string;
  fluidAsk: string;
  chartTitle: string;
  /** {n} is replaced. */
  dayLabel: string;
  dressingTitle: string;
  dressing: string[];
  compression: string;
  medsTitle: string;
  medsDefault: string;
  dangerTitle: string;
  danger: string[];
  contact: string;
  nextVisit: string;
}

export const HANDOUT_TEXT: Record<HandoutLanguage, HandoutText> = {
  en: {
    title: "Looking after your leg ulcer",
    intro: "Your clinic made this page for you. Keep it at home.",
    dailyTitle: "What to do each day",
    daily: [
      "Wash your hands before you touch the dressing.",
      "Keep the dressing clean and dry. Change it the way the nurse showed you.",
      "When you sit or lie down, rest your leg up on a pillow.",
      "Walk a little every day. Move your ankle up and down often.",
      "Wear closed shoes and socks. Do not scratch or cut the skin near the ulcer.",
    ],
    goalsTitle: "Your goals this week",
    protein: "Eat a protein food at every meal, such as eggs, fish, beans, chicken, soya or groundnuts.",
    fruitVeg: "Eat at least 5 handfuls of fruit and vegetables every day.",
    fluidTarget: "Drink {cups} cups of water or other drinks every day. One cup is 250 mL. Spread them from morning to evening.",
    fluidAsk: "Drink the amount your doctor told you.",
    chartTitle: "Tick a box for each cup you drink",
    dayLabel: "Day {n}",
    dressingTitle: "Your dressing",
    dressing: [
      "Do not put herbs, oils or powders on the ulcer.",
      "Leave the bandage on until the next change.",
    ],
    compression: "If you have a tight bandage on your leg, take it off and call the clinic if your toes go numb, cold or blue, or hurt more.",
    medsTitle: "Your medicines",
    medsDefault: "Take your medicines the way your doctor told you. Do not start or stop a medicine on your own.",
    dangerTitle: "Get help the same day if you have",
    danger: [
      "a fever, shivering, or confusion",
      "redness or swelling that is spreading, or much worse pain",
      "chest pain or trouble breathing",
      "new weakness, a drooping face, trouble speaking, or a fit",
      "a painful erection that lasts more than 2 hours",
      "vomiting so you cannot keep drinks down, very little urine, or fainting",
      "a lump, bleeding or a new dark patch at the edge of the ulcer",
    ],
    contact: "Clinic phone:",
    nextVisit: "Next visit:",
  },
  pcm: {
    title: "How to take care of your leg sore",
    intro: "Your clinic make this paper for you. Keep am for house.",
    dailyTitle: "Wetin to do every day",
    daily: [
      "Wash your hand before you touch the dressing.",
      "Make sure say the dressing clean and dry. Change am the way nurse show you.",
      "When you sidon or lie down, put your leg up for pillow.",
      "Waka small every day. Dey move your ankle up and down well well.",
      "Wear shoe wey cover your leg, plus socks. No scratch or cut the skin near the sore.",
    ],
    goalsTitle: "Wetin you go do this week",
    protein: "Chop protein food for every meal, like egg, fish, beans, chicken, soya or groundnut.",
    fruitVeg: "Chop at least 5 handful of fruit and vegetable every day.",
    fluidTarget: "Drink {cups} cup of water or other drink every day. One cup na 250 mL. Share am from morning reach evening.",
    fluidAsk: "Drink the amount wey your doctor tell you.",
    chartTitle: "Tick one box for every cup wey you drink",
    dayLabel: "Day {n}",
    dressingTitle: "Your dressing",
    dressing: [
      "No put herbs, oil or powder for the sore.",
      "Leave the bandage until the next change.",
    ],
    compression: "If you get tight bandage for your leg, comot am and call the clinic if your toe dey numb, cold or blue, or e dey pain you pass before.",
    medsTitle: "Your medicine",
    medsDefault: "Take your medicine the way your doctor talk. No start or stop any medicine by yourself.",
    dangerTitle: "Go hospital the same day if you get",
    danger: [
      "fever, body dey shake, or your mind no dey correct",
      "redness or swelling wey dey spread, or pain wey don worse well well",
      "chest pain or you no fit breathe well",
      "new weakness, your face don shift, you no fit talk well, or you dey convulse",
      "your manhood stand and e dey pain you pass 2 hours",
      "you dey vomit and drink no dey stay, you dey piss small, or you faint",
      "lump, bleeding or new black spot for the edge of the sore",
    ],
    contact: "Clinic phone:",
    nextVisit: "Next visit:",
  },
  ig: {
    title: "Otú ị ga-esi lekọta ọnya ụkwụ gị",
    intro: "Ụlọ ọgwụ gị mere akwụkwọ a maka gị. Debe ya n'ụlọ.",
    dailyTitle: "Ihe ị ga-eme kwa ụbọchị",
    daily: [
      "Saa aka gị tupu ị metụ ákwà ọnya aka.",
      "Mee ka ákwà ọnya dị ọcha ma kpọọ nkụ. Gbanwee ya otú nọọsụ si gosi gị.",
      "Mgbe ị nọdụrụ ala ma ọ bụ dinara, bulie ụkwụ gị elu n'ohiri isi.",
      "Jee ije ntakịrị kwa ụbọchị. Na-ebuli nkwonkwo ụkwụ gị elu na ala ugboro ugboro.",
      "Yiri akpụkpọ ụkwụ kpuchiri ụkwụ na sọks. Akọla ma ọ bụ bee akpụkpọ ahụ dị nso n'ọnya ahụ.",
    ],
    goalsTitle: "Ihe mgbaru ọsọ gị n'izu a",
    protein: "Rie nri protein na nri ọ bụla, dịka akwa, azụ, agwa, ọkụkọ, soya ma ọ bụ ahụekere.",
    fruitVeg: "Rie mkpụrụ osisi na akwụkwọ nri opekata mpe aka ise kwa ụbọchị.",
    fluidTarget: "Ṅụọ iko {cups} mmiri ma ọ bụ ihe ọṅụṅụ ndị ọzọ kwa ụbọchị. Otu iko bụ 250 mL. Kesaa ya site n'ụtụtụ ruo mgbede.",
    fluidAsk: "Ṅụọ ọnụọgụ dọkịta gị gwara gị.",
    chartTitle: "Kaa akara n'igbe maka iko ọ bụla ị ṅụrụ",
    dayLabel: "Ụbọchị {n}",
    dressingTitle: "Ákwà ọnya gị",
    dressing: [
      "Etinyela mkpa akwụkwọ, mmanụ ma ọ bụ ntụ n'ọnya ahụ.",
      "Hapụ bandeji ahụ ruo mgbe a ga-agbanwe ya ọzọ.",
    ],
    compression: "Ọ bụrụ na i nwere bandeji siri ike n'ụkwụ gị, wepụ ya ma kpọọ ụlọ ọgwụ ma ọ bụrụ na mkpịsị ụkwụ gị nwụrụ ahụ, dị oyi, ghọọ acha anụnụ anụnụ, ma ọ bụ na-afụ ụfụ karịa.",
    medsTitle: "Ọgwụ gị",
    medsDefault: "Ṅụọ ọgwụ gị otú dọkịta gị si kwuo. Ebidola ma ọ bụ kwụsị ọgwụ ọ bụla n'onwe gị.",
    dangerTitle: "Chọọ enyemaka n'otu ụbọchị ahụ ma ọ bụrụ na i nwere",
    danger: [
      "ahụ ọkụ, ịma jijiji, ma ọ bụ mgbagwoju anya",
      "ọbara ọbara ma ọ bụ ọzịza na-agbasa, ma ọ bụ ụfụ ka njọ nke ukwuu",
      "mgbu obi ma ọ bụ nsogbu iku ume",
      "adịghị ike ọhụrụ, ihu dara ada, nsogbu ikwu okwu, ma ọ bụ akwụkwụ",
      "amụ siri ike na-afụ ụfụ karịa awa 2",
      "agbọ na-egbochi ihe ọṅụṅụ ịnọ, mamịrị dị ntakịrị, ma ọ bụ ịda mbà",
      "ọkpụ, ọbara ma ọ bụ ntụpọ ojii ọhụrụ na nsọtụ ọnya ahụ",
    ],
    contact: "Ekwentị ụlọ ọgwụ:",
    nextVisit: "Nleta ọzọ:",
  },
  yo: {
    title: "Bí o ṣe máa tọ́jú egbò ẹsẹ̀ rẹ",
    intro: "Ilé-ìwòsàn rẹ ṣe ìwé yìí fún ọ. Fi pamọ́ sí ilé.",
    dailyTitle: "Ohun tí o máa ṣe lójoojúmọ́",
    daily: [
      "Fọ ọwọ́ rẹ kí o tó fọwọ́ kan aṣọ egbò náà.",
      "Jẹ́ kí aṣọ egbò náà mọ́, kí ó sì gbẹ. Pààrọ̀ rẹ̀ bí nọ́ọ̀sì ṣe fi hàn ọ́.",
      "Tí o bá jókòó tàbí dùbúlẹ̀, gbé ẹsẹ̀ rẹ sókè lórí ìrọ̀rí.",
      "Rìn díẹ̀ lójoojúmọ́. Máa gbé kókósẹ̀ rẹ sókè àti sísàlẹ̀ nígbàkúgbà.",
      "Wọ bàtà tó bo ẹsẹ̀ àti ìbọ̀sẹ̀. Má ṣe họ tàbí gé awọ ara nítòsí egbò náà.",
    ],
    goalsTitle: "Àfojúsùn rẹ ní ọ̀sẹ̀ yìí",
    protein: "Jẹ oúnjẹ protein ní gbogbo oúnjẹ, bí ẹyin, ẹja, ẹ̀wà, adìẹ, soya tàbí ẹ̀pà.",
    fruitVeg: "Jẹ èso àti ẹ̀fọ́ ó kéré tán ìkúnwọ́ márùn-ún lójoojúmọ́.",
    fluidTarget: "Mu ife {cups} omi tàbí ohun mímu mìíràn lójoojúmọ́. Ife kan jẹ́ 250 mL. Pín in láti àárọ̀ di ìrọ̀lẹ́.",
    fluidAsk: "Mu iye tí dókítà rẹ sọ fún ọ.",
    chartTitle: "Fi àmì sí àpótí kan fún ife kọ̀ọ̀kan tí o bá mu",
    dayLabel: "Ọjọ́ {n}",
    dressingTitle: "Aṣọ egbò rẹ",
    dressing: [
      "Má ṣe fi egbògi ìbílẹ̀, epo tàbí ìyẹ̀fun sí egbò náà.",
      "Fi bandeji sílẹ̀ títí di ìgbà ìpààrọ̀ tó kàn.",
    ],
    compression: "Tí o bá ní bandeji tó há mọ́ ẹsẹ̀ rẹ, bọ́ ọ kúrò kí o sì pe ilé-ìwòsàn tí ìka ẹsẹ̀ rẹ bá kú, tutù, di aláwọ̀ búlúù, tàbí tí ó bá ń dùn ọ́ jù.",
    medsTitle: "Àwọn oògùn rẹ",
    medsDefault: "Lo oògùn rẹ bí dókítà rẹ ṣe sọ. Má ṣe bẹ̀rẹ̀ tàbí dá oògùn kankan dúró fúnra rẹ.",
    dangerTitle: "Wá ìrànlọ́wọ́ ní ọjọ́ kan náà tí o bá ní",
    danger: [
      "ibà, gbígbọ̀n, tàbí ìdàrúdàpọ̀ ọkàn",
      "pupa tàbí wíwú tó ń tàn kálẹ̀, tàbí ìrora tó burú sí i gidigidi",
      "ìrora àyà tàbí ìṣòro mímí",
      "àìlera tuntun, ojú tó wó, ìṣòro sísọ̀rọ̀, tàbí gìrì",
      "okó tó le tó sì ń dunni fún ju wákàtí méjì lọ",
      "èébì tí kò jẹ́ kí ohun mímu dúró, ìtọ̀ díẹ̀ gan-an, tàbí dídákú",
      "kókó, ẹ̀jẹ̀ tàbí àbàwọ́n dúdú tuntun ní etí egbò náà",
    ],
    contact: "Fóònù ilé-ìwòsàn:",
    nextVisit: "Ìbẹ̀wò tó kàn:",
  },
  ha: {
    title: "Yadda za ka kula da gyambon ƙafarka",
    intro: "Asibitinka ya yi maka wannan takarda. Ajiye ta a gida.",
    dailyTitle: "Abin da za ka yi kowace rana",
    daily: [
      "Wanke hannunka kafin ka taɓa bandeji.",
      "Ka tabbata bandeji yana da tsabta kuma a bushe. Canza shi kamar yadda nas ta nuna maka.",
      "Idan ka zauna ko ka kwanta, ɗaga ƙafarka a kan matashin kai.",
      "Yi tafiya kaɗan kowace rana. Riƙa motsa idon sawunka sama da ƙasa akai-akai.",
      "Sa takalmi mai rufe ƙafa da safa. Kada ka sosa ko ka yanke fata kusa da gyambon.",
    ],
    goalsTitle: "Burinka a wannan makon",
    protein: "Ci abinci mai gina jiki (protein) a kowane abinci, kamar ƙwai, kifi, wake, kaza, waken soya ko gyaɗa.",
    fruitVeg: "Ci 'ya'yan itace da kayan lambu aƙalla tafi biyar kowace rana.",
    fluidTarget: "Sha kofi {cups} na ruwa ko wani abin sha kowace rana. Kofi ɗaya shi ne 250 mL. Raba su daga safe zuwa yamma.",
    fluidAsk: "Sha adadin da likitanka ya faɗa maka.",
    chartTitle: "Yi alama a akwati ɗaya don kowane kofi da ka sha",
    dayLabel: "Rana ta {n}",
    dressingTitle: "Bandejinka",
    dressing: [
      "Kada ka sa magungunan gargajiya, mai ko hoda a kan gyambon.",
      "Bar bandejin har zuwa canji na gaba.",
    ],
    compression: "Idan kana da bandeji mai matsewa a ƙafarka, cire shi ka kira asibiti idan yatsun ƙafarka sun mutu, sun yi sanyi, sun koma shuɗi, ko suna ƙara ciwo.",
    medsTitle: "Magungunanka",
    medsDefault: "Sha magungunanka kamar yadda likitanka ya faɗa. Kada ka fara ko ka daina wani magani da kanka.",
    dangerTitle: "Nemi taimako a ranar idan kana da",
    danger: [
      "zazzaɓi, rawar jiki, ko ruɗewar hankali",
      "ja ko kumburi da ke yaɗuwa, ko ciwo da ya ƙara tsanani sosai",
      "ciwon ƙirji ko wahalar numfashi",
      "sabon rauni, karkacewar fuska, wahalar magana, ko farfaɗiya",
      "tashin azzakari mai ciwo da ya wuce awa 2",
      "amai da ba ya barin abin sha ya zauna, ƙarancin fitsari sosai, ko suma",
      "kumburi, zubar jini ko sabon baƙin tabo a gefen gyambon",
    ],
    contact: "Lambar wayar asibiti:",
    nextVisit: "Ziyara ta gaba:",
  },
};

export interface HandoutMedicines {
  /** The clinician ticked "I have confirmed these doses". */
  confirmed: boolean;
  /** As the clinician typed them, one per line. */
  lines: string[];
}

export interface Handout {
  language: HandoutLanguage;
  languageLabel: string;
  title: string;
  intro: string;
  sections: {
    title: string;
    bullets: string[];
    /** Start this section on a new page (the condition handouts' meal plan). */
    newPage?: boolean;
    /** A plain line under the title, before the bullets. */
    lead?: string;
  }[];
  /** Cups a day for the tick chart; null = no chart (no target set). */
  chartCups: number | null;
  chartTitle: string;
  dayLabels: string[];
  contact: string;
  nextVisit: string;
  /** English notes for the clinic, printed small at the foot. */
  notes: string[];
  /** Allow more than one page at full size (the sickle cell handout shrinks to one page). */
  flow?: boolean;
  /** The cup chart follows this section (default 1, the goals). */
  chartAfter?: number;
  /** File name start (default leg-ulcer-handout). */
  fileStem?: string;
  /** Large print for low vision (albinism): bigger type, more pages. */
  largePrint?: boolean;
}

/** The handout wording with the owner-approved corrections in place (keys "sickle.<path>"). */
export const handoutTextFor = (lang: HandoutLanguage): HandoutText => withApproved(HANDOUT_TEXT.en, HANDOUT_TEXT[lang], 'sickle', lang);

/** Every line of this handout checked by a fluent speaker in this language (English: always). */
export const sickleTranslationChecked = (lang: HandoutLanguage): boolean =>
  allLinesChecked(lang, [{ prefix: 'sickle', english: HANDOUT_TEXT.en, translated: HANDOUT_TEXT[lang] }]);

/** dd/mm/yyyy, language-neutral. */
export const handoutDate = (iso: string | null | undefined) =>
  iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '';

/** The handout for this patient. Pure. */
export function buildHandout(e: ScuResult, language: HandoutLanguage, meds: HandoutMedicines = { confirmed: false, lines: [] }): Handout {
  const t = handoutTextFor(language);
  const cups = e.numbersAllowed && e.fluids.gate === 'target' && e.fluids.cups ? e.fluids.cups[0] : null;
  const medLines = meds.confirmed ? meds.lines.map(l => l.trim()).filter(Boolean) : [];
  const sections = [
    { title: t.dailyTitle, bullets: t.daily },
    { title: t.goalsTitle, bullets: [t.protein, t.fruitVeg, cups != null ? t.fluidTarget.replace('{cups}', String(cups)) : t.fluidAsk] },
    { title: t.dressingTitle, bullets: [...t.dressing, ...(e.abpi.band === 'strong' ? [t.compression] : [])] },
    // Doses only when the clinician confirmed them; otherwise the general line.
    { title: t.medsTitle, bullets: medLines.length ? [...medLines, t.medsDefault] : [t.medsDefault] },
    { title: t.dangerTitle, bullets: t.danger },
  ];
  const date = handoutDate(e.nextReview.date);
  return {
    language,
    languageLabel: HANDOUT_LANGUAGES.find(l => l.id === language)!.label,
    title: t.title,
    intro: t.intro,
    sections,
    chartCups: cups,
    chartTitle: t.chartTitle,
    dayLabels: Array.from({ length: 7 }, (_, k) => t.dayLabel.replace('{n}', String(k + 1))),
    contact: `${t.contact} ______________________________`,
    nextVisit: `${t.nextVisit} ${date || '______________'}`,
    notes: [
      ...(sickleTranslationChecked(language) ? [] : [FLUENT_SPEAKER_CHECK]),
      ...(HANDOUT_WORDING_CONFIRMED ? [] : [HANDOUT_DRAFT_NOTE]),
      ...(meds.confirmed ? [] : ['No medicine doses: the clinician has not confirmed them.']),
    ],
  };
}
