/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Unknown platform address. Used to redirect silently to "/", which told a
 * visitor nothing — a mistyped event link looked like the event did not exist
 * and a guessed "/pricing" dropped them at the top of the homepage. Plausible
 * guesses now go straight to the real page (lib/notFound.ts); everything else
 * gets this page: what happened, the likely fix, and the ways on.
 *
 * Runtime (platform) builds only — legacy single-event builds keep their
 * redirect to "/". Netlify still answers 200 for SPA routes, so the page marks
 * itself noindex instead.
 */
import { Navigate, useLocation } from 'react-router-dom';
import { notFoundAlias } from '../lib/notFound';
import { usePageTitle } from '../lib/usePageTitle';
import { useNoIndex } from './sales/components/pageMeta';
import { NotFoundView } from '../components/magic/moments/platform';

export default function NotFound() {
  const { pathname } = useLocation();
  const alias = notFoundAlias(pathname);
  if (alias !== null) return <Navigate to={alias} replace />;
  return <NotFoundPage pathname={pathname} />;
}

function NotFoundPage({ pathname }: { pathname: string }) {
  usePageTitle('Page not found — Beamwall');
  useNoIndex();
  return <NotFoundView pathname={pathname} />;
}
