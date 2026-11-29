/** "Save to the patient's record" for the standalone Caprini and Braden calculators (context 'calculator'). */
import { useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../../contexts/AuthContext';
import { saveRiskAssessment } from '../service';
import { RISK_SHORT, type RiskScoreType } from '../records';

interface Props {
  patientId?: string | null;
  type: RiskScoreType;
  score: number;
  inputs: Record<string, number | string | boolean>;
  recommendations?: string[];
}

export default function SaveRiskToPatient({ patientId, type, score, inputs, recommendations }: Props) {
  const { user } = useAuth();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!patientId) return <p className="text-xs text-gray-500 text-center">Pick a registered patient above to save this {RISK_SHORT[type]} to their record and trend.</p>;
  return (
    <button type="button" disabled={busy || saved} data-testid="save-risk-to-patient"
      onClick={async () => {
        setBusy(true);
        const row = await saveRiskAssessment({ type, score, patientId, context: 'calculator', at: new Date().toISOString(), inputs, recommendations }, user);
        setBusy(false);
        if (row) { setSaved(true); toast.success(`${RISK_SHORT[type]} ${score} saved to the patient's record`); } else toast.error('Could not save');
      }}
      className="w-full border border-indigo-600 text-indigo-700 font-semibold py-2.5 rounded-lg disabled:opacity-60">
      {saved ? 'Saved to the patient record' : busy ? 'Saving…' : "Save to the patient's record"}
    </button>
  );
}
