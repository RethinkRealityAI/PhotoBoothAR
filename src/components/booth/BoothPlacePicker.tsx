/**
 * The map's "Where was this?" sheet, opened over the booth so a guest picks or
 * changes a photo's place without leaving the camera. Lazy (Booth.tsx): only
 * events whose photos go to the map ever load it.
 */
import { createPortal } from 'react-dom';
import { useEffect } from 'react';
import PlacePicker from '../../wanderwall/PlacePicker';
import type { PickedPlace } from '../../wanderwall/geo';

interface Props {
  eventSlug: string;
  photoUrl: string;
  isVideo: boolean;
  hint: string | null;
  place: PickedPlace | null;
  confirmLabel: string;
  onClose: () => void;
  onPick: (place: PickedPlace) => void;
}

export default function BoothPlacePicker({ eventSlug, photoUrl, isVideo, hint, place, confirmLabel, onClose, onPick }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // On <body>: the booth's own layers must neither clip the sheet nor trap it.
  return createPortal(
    <div className="ww is-over" data-brand="2">
      <PlacePicker
        eventSlug={eventSlug}
        shots={[{ id: 'now', imageUrl: photoUrl, isVideo }]}
        initialShotId="now"
        hint={hint}
        initialPlace={place}
        confirmLabel={confirmLabel}
        busyLabel={confirmLabel}
        onClose={onClose}
        onConfirm={async (p) => { onPick(p); return null; }}
      />
    </div>,
    document.body,
  );
}
