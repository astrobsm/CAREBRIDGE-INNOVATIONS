/**
 * Step 2 of the discharge form: the results taken during this admission, to
 * pick for the summary, plus free text. Abnormal results are flagged as the
 * record's own interpretation marks them (dischargeInvestigations.ts); the
 * form ticks those when the list first loads (owner, 7 Dec 2026).
 */
import { format } from 'date-fns';
import { FlaskConical } from 'lucide-react';
import { LAB_SOURCE_LABEL } from '../../patient-record';
import { isAbnormalFlag, namesNeedingSex, type DischargeInvestigation } from '../utils/dischargeInvestigations';

interface Props {
  candidates: DischargeInvestigation[] | undefined;
  selected: string[];
  onSelectedChange: (ids: string[]) => void;
  note: string;
  onNoteChange: (v: string) => void;
  admissionDate: Date | string;
}

export default function DischargeInvestigationsPicker({ candidates, selected, onSelectedChange, note, onNoteChange, admissionDate }: Props) {
  const chosen = new Set(selected);
  const toggle = (id: string) => onSelectedChange(chosen.has(id) ? selected.filter(x => x !== id) : [...selected, id]);
  const abnormalIds = (candidates ?? []).filter(c => c.abnormal > 0).map(c => c.id);
  const sexNeeded = namesNeedingSex(candidates);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label className="label flex items-center gap-2 mb-0"><FlaskConical className="w-4 h-4 text-indigo-500" /> Investigations</label>
        {candidates && candidates.length > 0 && (
          <div className="flex gap-2 text-xs">
            {abnormalIds.length > 0 && (
              <button type="button" className="text-indigo-600 hover:underline" onClick={() => onSelectedChange([...new Set([...selected, ...abnormalIds])])}>Select abnormal</button>
            )}
            <button type="button" className="text-indigo-600 hover:underline" onClick={() => onSelectedChange(candidates.map(c => c.id))}>Select all</button>
            {selected.length > 0 && <button type="button" className="text-gray-500 hover:underline" onClick={() => onSelectedChange([])}>Clear</button>}
          </div>
        )}
      </div>
      <p className="text-xs text-gray-500">
        Results taken since admission ({format(new Date(admissionDate), 'd MMM yyyy')}). Those with an abnormal result are ticked; untick any you do not want on the summary, tick any others to add.
      </p>
      {sexNeeded.length > 0 && (
        <p className="text-xs text-amber-700" data-testid="discharge-sex-not-recorded">
          Sex not recorded: {sexNeeded.join(', ')} {sexNeeded.length === 1 ? 'was' : 'were'} checked against a range that covers both men and women, so a value abnormal for one sex only is not flagged. Record the sex for an exact flag.
        </p>
      )}
      {candidates === undefined ? (
        <p className="text-sm text-gray-500">Reading the results…</p>
      ) : candidates.length === 0 ? (
        <p className="text-sm text-gray-500">No results are recorded for this admission.</p>
      ) : (
        <ul className="border rounded-lg divide-y max-h-64 overflow-y-auto">
          {candidates.map(c => (
            <li key={c.id} className="p-2 text-sm">
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" className="mt-1" checked={chosen.has(c.id)} onChange={() => toggle(c.id)} aria-label={`Include ${c.name} of ${format(new Date(c.at), 'd MMM yyyy')}`} />
                <span>
                  <span className="font-medium">{c.name}</span>
                  <span className="text-gray-500"> · {format(new Date(c.at), 'd MMM yyyy')} · {LAB_SOURCE_LABEL[c.source]}</span>
                  {c.abnormal > 0 && <span className="ml-2 text-xs font-medium text-red-700">{c.abnormal} abnormal</span>}
                  <span className="block text-xs text-gray-700">
                    {c.results.map((r, i) => (
                      <span key={i} className={isAbnormalFlag(r.flag) ? 'text-red-700 font-medium' : ''}>
                        {i > 0 ? ', ' : ''}{r.name} {r.value}{r.unit ? ` ${r.unit}` : ''}{isAbnormalFlag(r.flag) ? ` (${r.flag === 'abnormal' ? 'abnormal' : r.flag!.replace('critical_', 'critical ')})` : ''}
                      </span>
                    ))}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <textarea
        className="input w-full"
        rows={2}
        value={note}
        onChange={e => onNoteChange(e.target.value)}
        placeholder="Other investigations (imaging, histology, results from elsewhere)…"
        aria-label="Other investigations"
      />
    </div>
  );
}
