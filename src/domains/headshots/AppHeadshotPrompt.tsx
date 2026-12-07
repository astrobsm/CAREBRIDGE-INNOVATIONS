/**
 * Signed-in app users: when the app opens and the user has no photo, ask for
 * a headshot. "Not now" lasts for this session (sessionStorage): asked again
 * the next time the app is opened. Mounted in MainLayout only, so never on
 * the public link pages or before sign-in.
 *
 * The photo is saved on the user's own record (users.avatar, as a data URL)
 * through AuthContext.updateUser, which writes the device copy and syncs it
 * (a user may push their own users row: userSyncRules.canPushUserRow).
 */
import { useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';
import HeadshotPrompt from './HeadshotPrompt';
import { headshotDismissKey, headshotToDataUrl, shouldAskForHeadshot, userHeadshot, type HeadshotPayload } from './headshotRules';

export const APP_HEADSHOT_INTRO = 'Add a photo of your face to your profile. It shows colleagues who you are and will be used for your staff ID card. You can change it any time in Settings → Profile.';

const readDismissed = (userId: string) => {
  try { return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(headshotDismissKey(userId)) === '1'; } catch { return false; }
};

export default function AppHeadshotPrompt() {
  const { user, updateUser } = useAuth();
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  if (!user) return null;
  const dismissed = dismissedFor === user.id || readDismissed(user.id);
  if (!shouldAskForHeadshot({ onFile: !!userHeadshot(user), dismissed })) return null;

  const dismiss = () => {
    try { sessionStorage.setItem(headshotDismissKey(user.id), '1'); } catch { /* private mode: this render only */ }
    setDismissedFor(user.id);
  };
  const save = async (p: HeadshotPayload): Promise<string | null> => {
    await updateUser({ avatar: headshotToDataUrl(p) });
    toast.success('Photo saved');
    return null;
  };
  return <HeadshotPrompt intro={APP_HEADSHOT_INTRO} onSave={save} onDismiss={dismiss} testId="app-headshot-prompt" />;
}
