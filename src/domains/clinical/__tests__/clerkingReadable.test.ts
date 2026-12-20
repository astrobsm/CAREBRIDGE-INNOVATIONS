import { describe, it, expect } from 'vitest';
import { emptyClerking, generateNarrative } from '../clerking/engine';
import { summariseClerking } from '../clerking/summary';
import {
  emphasiseNumbers, parseField, readableClerking, readableHtml, sentenceLine, splitSentences, splitTop,
  type ReadableLine, type ReadableSection,
} from '../clerking/readable';

/** All the words of the layout, in order, to prove nothing is dropped. */
function words(sections: ReadableSection[]): string {
  const line = (l: ReadableLine) => l.kind === 'text'
    ? l.runs.map(r => r.text).join('')
    : `${l.lead ?? ''} ${l.fields.map(f => `${f.label ?? ''} ${f.value.map(r => r.text).join('')}`).join(' ')}`;
  return sections.map(s => `${s.title ?? ''} ${s.lines.map(line).join(' ')}`).join(' ').replace(/[^a-z0-9]+/gi, ' ').trim();
}

// Fictional, in the shape of the stored app summary.
const SUMMARY = [
  'A 70-year-old man presented with pressure sore / bed sore for 3 months. The history was obtained from a relative and was considered reliable. '
  + 'Pressure sore / bed sore — how quickly it appeared: Gradual (over days to weeks); course since onset: Worsening; site: Sacrum (lower back). '
  + 'Relevant to the presentation: sickle cell disease: No; diabetes: Yes (diet controlled).',
  'Past medical history includes hypertension. No known drug allergies.',
  'On examination, the vital signs were temperature 37.9 °C, pulse 104 bpm and blood pressure 130/80 mmHg. Skin: dry; pale.',
  'Impression: Category 3 sacral pressure injury. Problem list: (1) Pressure injury; (2) Hypertension.',
  'The agreed plan is as follows. Key investigations: Full blood count; wound swab. Treatment: Daily dressing.',
].join('\n\n');

describe('readable clerking — prose summary', () => {
  const sections = readableClerking(SUMMARY);

  it('captions each paragraph', () => {
    expect(sections.map(s => s.title)).toEqual(['Presentation', 'Background history', 'Examination', 'Impression and problems', 'Plan']);
  });

  it('turns "Heading — label: value; …" into a bold lead with label/value fields', () => {
    const line = sections[0].lines.find(l => l.kind === 'fields' && l.lead === 'Pressure sore / bed sore');
    expect(line).toBeTruthy();
    if (line?.kind !== 'fields') throw new Error('not fields');
    expect(line.fields.map(f => f.label)).toEqual(['how quickly it appeared', 'course since onset', 'site']);
    expect(line.fields[0].value).toEqual([{ text: 'Gradual (over days to weeks)', strong: true }]);
    expect(line.fields[1].value[0].strong).toBe(true);
  });

  it('keeps a nested "label: value" inside the lead-in sentence', () => {
    const line = sections[0].lines.find(l => l.kind === 'fields' && l.lead === 'Relevant to the presentation');
    if (line?.kind !== 'fields') throw new Error('not fields');
    expect(line.fields.map(f => [f.label, f.value[0].text])).toEqual([['sickle cell disease', 'No'], ['diabetes', 'Yes (diet controlled)']]);
  });

  it('does not split inside brackets', () => {
    expect(splitTop('a: 1 (x; y); b: 2', '; ')).toEqual(['a: 1 (x; y)', 'b: 2']);
  });

  it('bolds numbers in ordinary sentences', () => {
    const exam = sections[2].lines[0];
    expect(exam.kind).toBe('text');
    if (exam.kind !== 'text') return;
    const bold = exam.runs.filter(r => r.strong).map(r => r.text);
    expect(bold).toEqual(['37.9 °C', '104 bpm', '130/80 mmHg']);
  });

  it('drops only the plan lead-in sentence, which the caption replaces', () => {
    const plan = sections[4];
    expect(plan.lines.map(l => (l.kind === 'fields' ? l.lead : 'text'))).toEqual(['Key investigations', 'Treatment']);
    const all = words(sections);
    for (const w of ['Gradual', 'Sacrum', 'diet controlled', 'hypertension', 'Daily dressing', 'wound swab', 'Category 3']) expect(all).toContain(w);
  });

  it('reads the real app summary without losing its words', () => {
    const d = emptyClerking();
    d.source = { informant: 'Relative', reliability: 'Reliable' };
    d.complaints = [{ uid: '1', complaintId: 'burn', label: 'Burn', duration: { value: 1, unit: 'days' }, answers: { onset: 'Sudden (seconds–minutes)' } }];
    d.allergyStatus = 'nkda';
    d.medicationStatus = 'none';
    d.vitals = { temperature: 38.4, pulse: 132 };
    d.impression = 'Scald, 12% TBSA';
    const text = summariseClerking({ ctx: { ageYears: 30, sex: 'female' }, data: d });
    const sections = readableClerking(text);
    expect(sections[0].title).toBe('Presentation');
    expect(sections.some(s => s.title === 'Examination')).toBe(true);
    const source = text.replace('The agreed plan is as follows.', '').replace(/[^a-z0-9]+/gi, ' ').trim();
    const got = words(sections);
    for (const w of source.split(' ')) expect(got).toContain(w);
  });
});

describe('readable clerking — generated note', () => {
  it('uses the UPPER-CASE lines as captions and splits "·" fields', () => {
    const d = emptyClerking();
    d.complaints = [{ uid: '1', complaintId: 'other', label: 'Leg ulcer', duration: { value: 2, unit: 'weeks' }, answers: {} }];
    const note = generateNarrative({ ctx: { ageYears: 45, sex: 'male' }, data: d });
    const sections = readableClerking(note);
    expect(sections[0].title).toBe('Initial patient encounter — structured clerking');
    expect(sections.map(s => s.title)).toContain('Presenting complaints');
    const age = sections[0].lines.find(l => l.kind === 'fields' && l.fields.some(f => f.label === 'Age'));
    if (age?.kind !== 'fields') throw new Error('no age line');
    expect(age.fields.find(f => f.label === 'Age')?.value[0]).toEqual({ text: '45', strong: true });
    const complaint = sections.find(s => s.title === 'Presenting complaints')?.lines[0];
    expect(complaint).toEqual({ kind: 'fields', lead: '1. Leg ulcer', fields: [{ value: [{ text: '2 weeks', strong: true }] }], bullet: false });
  });
});

describe('readable clerking — free text', () => {
  it('handles empty and plain text', () => {
    expect(readableClerking('')).toEqual([]);
    expect(readableClerking(null)).toEqual([]);
    const s = readableClerking('Seen on the ward. Comfortable overnight');
    expect(s).toHaveLength(1);
    expect(s[0].title).toBeUndefined();
    expect(s[0].lines).toHaveLength(2);
  });

  it('does not split sentences at abbreviations or decimals', () => {
    expect(splitSentences('Seen by Dr. Okafor today. Temp 37.5 now.')).toEqual(['Seen by Dr. Okafor today.', 'Temp 37.5 now.']);
  });

  it('does not treat a long clause as a heading', () => {
    const l = sentenceLine('The patient said that the pain had been there for a long while before: then worse');
    expect(l.kind).toBe('text');
  });

  it('leaves long values unbolded but keeps their numbers bold', () => {
    const f = parseField(`Interval history: ${'doing well at home with family support and dressing changes '.repeat(2)}for 2 weeks`);
    expect(f.label).toBe('Interval history');
    expect(f.value.filter(r => r.strong).map(r => r.text)).toEqual(['2 weeks']);
  });

  it('does not bold digits inside words', () => {
    expect(emphasiseNumbers('Vitamin B12 given').filter(r => r.strong)).toEqual([]);
  });

  it('prints escaped HTML', () => {
    const html = readableHtml(readableClerking('Impression: <script>x</script> & more'));
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('<b class="lead">Impression</b>');
  });
});
