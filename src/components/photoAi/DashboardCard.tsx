/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The event dashboard's word about Photo AI. Beamy says hello once (the host
 * can send him away on this device); photos held back right now always come
 * first, dismissed or not, because guests are waiting on them.
 */
import { useEffect, useState } from 'react';
import type { KitMagic } from '../magic/Magic';
import { fetchPhotoAi, fetchPhotoAiOffered } from '../../lib/photoAi/client';
import { dashboardNote, helloKey } from '../../lib/photoAi/moderation';
import type { PhotoAiFeatures } from '../../lib/photoAi/spec';
import PhotoAiNote from './PhotoAiNote';
import { useHeldPhotos } from './useHeldPhotos';

function wasDismissed(slug: string): boolean {
  try { return localStorage.getItem(helloKey(slug)) !== null; } catch { return false; }
}

export default function PhotoAiDashboardCard({ slug, base, magic }: { slug: string; base: string; magic?: KitMagic }) {
  const { held } = useHeldPhotos(slug);
  const [offer, setOffer] = useState<{ offered: boolean; on: PhotoAiFeatures } | null>(null);
  const [dismissed, setDismissed] = useState(() => wasDismissed(slug));

  useEffect(() => {
    let live = true;
    setOffer(null);
    setDismissed(wasDismissed(slug));
    void Promise.all([fetchPhotoAiOffered(slug), fetchPhotoAi(slug)]).then(([offered, on]) => { if (live) setOffer({ offered, on }); });
    return () => { live = false; };
  }, [slug]);

  // Nothing is drawn until both answers are in, so the card never swaps its words.
  if (offer === null || held === null) return null;
  const kind = dashboardNote({ offered: offer.offered, dismissed, waiting: held.length });
  if (kind === null) return null;
  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(helloKey(slug), '1'); } catch { /* private mode: it stays away for this visit */ }
  };
  return <PhotoAiNote kind={kind} waiting={held.length} on={offer.on} magic={magic} base={base} onDismiss={dismiss} />;
}
