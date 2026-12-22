/**
 * The patient's pages when the EMR's router answers /teleconsult/* (a saved
 * copy of the app, a local preview). Normally src/main.tsx starts them with
 * their own light boot (./boot.tsx) and the EMR never loads.
 */

import { useLocation } from 'react-router-dom';
import { teleconsultTokenFromPath } from '../route';
import BookApp from './BookApp';
import VisitApp from './VisitApp';

export default function PublicTeleconsultApp() {
  const { pathname } = useLocation();
  const token = teleconsultTokenFromPath(pathname);
  return token || pathname.toLowerCase().startsWith('/teleconsult/visit') ? <VisitApp token={token ?? undefined} /> : <BookApp />;
}
