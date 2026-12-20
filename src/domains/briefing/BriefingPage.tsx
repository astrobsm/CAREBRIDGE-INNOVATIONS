/**
 * /briefing/home-care/:id (a home care enrolment) and /briefing/ward/:patientId
 * (a patient with an active admission): the live team briefing slideshow.
 */
import { useNavigate, useParams } from 'react-router-dom';
import { useMemo } from 'react';
import { BriefingDeck } from './components/BriefingDeck';
import { useBriefing, type BriefingTarget } from './useBriefing';
import { useBriefingPublisher } from './useBriefingPublisher';

export default function BriefingPage({ setting }: { setting: 'home_care' | 'ward' }) {
  const params = useParams();
  const navigate = useNavigate();
  const id = setting === 'home_care' ? params.id ?? '' : params.patientId ?? '';
  const target = useMemo<BriefingTarget>(() => (setting === 'home_care' ? { setting, enrolmentId: id } : { setting, patientId: id }), [setting, id]);
  const briefing = useBriefing(target);
  useBriefingPublisher(id ? target : null);
  const close = () => (window.history.length > 1 ? navigate(-1) : navigate(setting === 'home_care' ? `/home-care/${id}` : `/patients/${id}`));

  if (briefing === undefined) return <p className="p-6 text-sm text-gray-500" data-testid="briefing-loading">Building the briefing…</p>;
  if (briefing === null) {
    return (
      <div className="p-6 max-w-lg" data-testid="briefing-missing">
        <p className="font-semibold">No briefing to show.</p>
        <p className="text-sm text-gray-600 mt-1">
          {setting === 'ward' ? 'This patient has no active admission on this device.' : 'This home care enrolment is not on this device.'}
        </p>
        <button type="button" className="btn btn-secondary mt-4" onClick={close}>Go back</button>
      </div>
    );
  }
  return <BriefingDeck briefing={briefing} onClose={close} onDownload={() => import('./pptx').then(m => m.downloadPptx(briefing))} />;
}
