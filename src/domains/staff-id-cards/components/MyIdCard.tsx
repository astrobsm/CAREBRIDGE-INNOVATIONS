/**
 * Settings → Profile: your own staff ID card, when one has been issued to
 * you: see it and download it (true size or the A4 print sheet).
 */
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import { modelFromCard } from '../model';
import { STATUS_TEXT, cardDate, cardStatus, currentCard, type StaffCardRow } from '../rules';
import { DEFAULT_CARD_SETTINGS, type IdCardSettings } from '../settings';
import { cardErrorMessage, cardToken, cardsFor, loadCardSettings } from '../service';
import { CardDownloads, CardPreview, STATUS_TONE } from './StaffCardSheet';

export default function MyIdCard() {
  const { user } = useAuth();
  const online = useOnline();
  const [card, setCard] = useState<StaffCardRow | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<IdCardSettings>(DEFAULT_CARD_SETTINGS);
  const [token, setToken] = useState<{ token: string | null; error?: string } | null>(null);

  useEffect(() => {
    if (!user || !online) return;
    let live = true;
    cardsFor('staff', user.id).then(rows => { if (live) { setCard(currentCard(rows)); setError(null); } })
      .catch(e => { if (live) { setCard(null); setError(cardErrorMessage(e)); } });
    void loadCardSettings(user.hospitalId).then(r => { if (live) setSettings(r.settings); });
    return () => { live = false; };
  }, [user, online]);

  useEffect(() => {
    if (!card) return;
    let live = true;
    cardToken(card.id).then(t => { if (live) setToken({ token: t }); }).catch(e => { if (live) setToken({ token: null, error: cardErrorMessage(e) }); });
    return () => { live = false; };
  }, [card]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const model = useMemo(() => (card ? modelFromCard(card, settings, { token: token?.token ?? null, origin }) : null), [card, settings, token, origin]);
  if (!user) return null;
  const status = card ? cardStatus(card) : null;

  return (
    <div className="space-y-3" data-testid="my-id-card">
      <h3 className="text-lg font-semibold text-gray-900">Your staff ID card</h3>
      {!online && card === undefined && <p className="text-sm text-gray-600">Connect to the internet to see your ID card.</p>}
      {online && card === undefined && <p className="text-sm text-gray-600">Loading…</p>}
      {error && <p className="text-sm text-gray-600">Your ID card could not be read now. {error}</p>}
      {card === null && !error && <p className="text-sm text-gray-600">No ID card has been issued to you yet. A coordinator or an administrator issues it (it needs your photo above).</p>}
      {card && model && status && (
        <>
          <p className="text-sm">
            Staff ID <strong>{card.staff_id}</strong> · <span className={`text-xs rounded-full px-2 py-0.5 ${STATUS_TONE[status]}`}>{STATUS_TEXT[status]}</span> · valid until {cardDate(card.expires_at)}
          </p>
          <CardPreview model={model} />
          {status === 'valid'
            ? <CardDownloads model={model} card={card} disabledReason={!token ? 'Getting the QR code…' : !token.token ? (token.error ?? 'The QR code is not available.') : null} />
            : <p className="text-sm text-amber-800">This card is no longer valid. Ask a coordinator or an administrator for a new one.</p>}
        </>
      )}
    </div>
  );
}
