/**
 * Settings → Profile: see and change your own headshot (users.avatar).
 */
import { useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';
import HeadshotCapture from './HeadshotCapture';
import { headshotToDataUrl, userHeadshot, type HeadshotPayload } from './headshotRules';

export default function ProfilePhotoCard() {
  const { user, updateUser } = useAuth();
  const [photo, setPhoto] = useState<HeadshotPayload | null>(null);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const current = userHeadshot(user);

  const save = async () => {
    if (!photo) return;
    setBusy(true);
    try {
      await updateUser({ avatar: headshotToDataUrl(photo) });
      setPhoto(null);
      toast.success('Photo saved');
    } catch {
      toast.error('The photo could not be saved. Try again.');
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3" data-testid="profile-photo">
      <h3 className="text-lg font-semibold text-gray-900">Your photo</h3>
      <p className="text-sm text-gray-600">A clear headshot identifies you to colleagues and will be used for your staff ID card.</p>
      <HeadshotCapture value={photo} onChange={setPhoto} current={current} label={current ? 'Current photo' : 'No photo yet'} testId="profile-photo-capture" />
      {photo && (
        <div className="flex gap-2">
          <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save photo'}</button>
          <button type="button" className="btn btn-secondary" onClick={() => setPhoto(null)} disabled={busy}>Cancel</button>
        </div>
      )}
    </div>
  );
}
