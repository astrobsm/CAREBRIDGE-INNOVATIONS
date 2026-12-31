/**
 * Protocol section 12 on the review: the one-page patient handout, built by
 * the rules in the language chosen. The PDF embeds a Noto Sans subset, so it
 * prints the full spelling too (letters with a dot below, ṅ, tone marks and
 * the Hausa hooked letters).
 */
import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Download, Languages } from 'lucide-react';
import type { ScuResult } from './engine';
import { FLUENT_SPEAKER_CHECK, HANDOUT_LANGUAGES, type HandoutLanguage } from './draft';
import { buildHandout } from './handout';
import { useTranslationChecks } from '../../translation-check/useTranslationChecks';

export const SickleUlcerHandoutPanel: React.FC<{ result: ScuResult }> = ({ result }) => {
  const [language, setLanguage] = useState<HandoutLanguage>('en');
  const [confirmed, setConfirmed] = useState(false);
  const [medText, setMedText] = useState('');
  const checks = useTranslationChecks();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const handout = useMemo(() => buildHandout(result, language, { confirmed, lines: medText.split('\n') }), [result, language, confirmed, medText, checks]);

  const download = async () => {
    try {
      const { renderHandoutPdf, handoutFileName } = await import('./handoutPdf');
      renderHandoutPdf(handout).save(handoutFileName(handout));
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not make the handout'); }
  };

  return (
    <div className="border rounded-lg p-2.5 space-y-2 bg-white" data-testid="scu-handout">
      <p className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><Languages className="w-4 h-4 text-teal-600" /> Patient handout (one page)</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs">
          <span className="block text-gray-600 mb-0.5">Language</span>
          <select value={language} onChange={e => setLanguage(e.target.value as HandoutLanguage)} className="border rounded-lg px-2 py-1.5 text-sm" data-testid="scu-handout-language">
            {HANDOUT_LANGUAGES.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </label>
        <button type="button" onClick={download} className="px-3 py-2 rounded-lg bg-teal-700 text-white text-sm inline-flex items-center gap-1.5" data-testid="scu-handout-pdf">
          <Download className="w-4 h-4" /> Handout PDF
        </button>
      </div>
      <label className="block text-xs">
        <span className="block text-gray-600 mb-0.5">Medicines to print (one per line, as you want the patient to read them)</span>
        <textarea value={medText} onChange={e => setMedText(e.target.value)} rows={2} className="w-full border rounded-lg p-2 text-sm" data-testid="scu-handout-meds" />
      </label>
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} className="mt-0.5" data-testid="scu-handout-confirm" />
        <span>I have confirmed these doses. Without this tick the handout prints no doses.</span>
      </label>
      {handout.notes.includes(FLUENT_SPEAKER_CHECK) && <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded p-1.5">{FLUENT_SPEAKER_CHECK}</p>}
      <div className="border rounded-lg p-2 text-xs space-y-1.5 bg-gray-50 max-h-72 overflow-y-auto" data-testid="scu-handout-preview">
        <p className="font-semibold text-sm">{handout.title}</p>
        <p>{handout.intro}</p>
        {handout.sections.map((s, i) => (
          <div key={i}>
            <p className="font-semibold">{s.title}</p>
            <ul className="list-disc pl-4">{s.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>
            {i === 1 && handout.chartCups != null && <p className="text-gray-600">{handout.chartTitle}: {handout.chartCups} × 7</p>}
          </div>
        ))}
        <p className="font-semibold">{handout.contact}</p>
        <p className="font-semibold">{handout.nextVisit}</p>
        {handout.notes.map(n => <p key={n} className="text-gray-500">{n}</p>)}
      </div>
    </div>
  );
};

export default SickleUlcerHandoutPanel;
