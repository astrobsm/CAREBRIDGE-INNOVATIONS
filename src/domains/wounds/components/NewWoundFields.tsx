/**
 * The fields that register a monitored wound: acute or chronic and the type,
 * the site and side, the dates and the cause.
 *
 * Moved out of NewWoundModal unchanged, so a wound registered from the batch
 * flow ("Measure several wounds") is recorded exactly as one registered alone.
 * What must be filled in is newWoundProblem (services/woundRegistration).
 */

import React from 'react';
import GroupedSelect from '../../../components/common/GroupedSelect';
import WoundClassificationPicker from '../../../components/common/WoundClassificationPicker';
import { ANATOMICAL_SITES } from '../../../data/anatomy';
import { BODY_SIDES, type NewWoundDetails } from '../services/woundRegistration';
import { Field } from './monitorUi';

export const NewWoundFields: React.FC<{
  form: NewWoundDetails;
  onChange: (patch: Partial<NewWoundDetails>) => void;
}> = ({ form, onChange: set }) => (
  <>
    <WoundClassificationPicker
      chronicity={form.woundChronicity}
      woundType={form.woundType}
      onChange={({ chronicity, woundType }) => set({ woundChronicity: chronicity, woundType })}
      required
    />
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      {/* Site is picked from a list so the same wound is written the same
          way at every visit. "Left heel", "L heel" and "lt. heel" are one
          site to a clinician and three to a database. */}
      <div className="sm:col-span-2">
        <Field label="Anatomical location *">
          <GroupedSelect
            value={form.anatomicalLocation || ''}
            onChange={v => set({ anatomicalLocation: v })}
            groups={ANATOMICAL_SITES}
            placeholder="Select the site…"
            otherPlaceholder="Describe the site"
          />
        </Field>
      </div>
      <Field label="Body side">
        <select value={form.bodySide} onChange={e => set({ bodySide: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm">
          {BODY_SIDES.map(s => <option key={s}>{s}</option>)}
        </select>
      </Field>
    </div>
    <div className="grid grid-cols-2 gap-3">
      <Field label="Date first seen"><input type="date" value={form.dateFirstSeen || ''} onChange={e => set({ dateFirstSeen: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm" /></Field>
      <Field label="Date of injury"><input type="date" value={form.dateOfInjury || ''} onChange={e => set({ dateOfInjury: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm" /></Field>
    </div>
    <Field label="Cause / circumstances (optional)">
      <input
        type="text"
        value={form.cause || ''}
        onChange={e => set({ cause: e.target.value })}
        placeholder="e.g. motorcycle accident 3 days ago; known sickle cell disease"
        className="w-full border rounded-lg px-3 py-2 text-sm"
      />
    </Field>
  </>
);

export default NewWoundFields;
