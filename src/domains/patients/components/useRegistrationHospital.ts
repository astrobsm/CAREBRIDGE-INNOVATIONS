import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database/db';
import { useAuth } from '../../../contexts/AuthContext';
import { registrationHospital } from '../registration';

/**
 * The hospital a quick registration is made at: the one the calling screen is
 * scoped to, else the default the New Patient page uses (the practice's only
 * active hospital, else the user's own). Undefined when there is none.
 */
export function useRegistrationHospital(contextHospitalId?: string) {
  const { user } = useAuth();
  const hospitals = useLiveQuery(() => db.hospitals.toArray(), []);
  const fallback = hospitals ? registrationHospital(hospitals, user?.hospitalId).defaultId : user?.hospitalId;
  const hospitalId = contextHospitalId || fallback || undefined;
  const hospitalName = hospitalId ? hospitals?.find((h) => h.id === hospitalId)?.name : undefined;
  return { user, hospitalId, hospitalName };
}
