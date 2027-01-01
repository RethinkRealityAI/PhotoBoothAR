/** Your events: a host (or a guest who already had an account) signed in on a
 *  phone holding guest photos nobody has answered for. One line, never a save. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Images } from 'lucide-react';
import { getSession } from '../../lib/auth';
import { safeLocalStorage } from '../../lib/guestFlow';
import { addHandled, countLabel, photosOnDevice, readHandled, unanswered, type KeepPhoto } from '../../lib/keepPhotos';

export default function PhotosOnPhone({ ownSlugs }: { ownSlugs: readonly string[] }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [photos, setPhotos] = useState<KeepPhoto[]>([]);
  const own = ownSlugs.join(' ');
  useEffect(() => {
    let live = true;
    void getSession().then((s) => {
      if (!live || !s) return;
      // A host's test shots at their own events are not worth a line.
      const mine = new Set(own.split(' '));
      setUserId(s.user.id);
      setPhotos(unanswered(photosOnDevice(safeLocalStorage()), readHandled(safeLocalStorage(), s.user.id)).filter((p) => !mine.has(p.slug)));
    });
    return () => { live = false; };
  }, [own]);
  if (userId === null || photos.length === 0) return null;
  return (
    <div className="glass mb-6 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl px-4 py-2.5">
      <Images className="h-5 w-5 shrink-0 text-[color:var(--color-accent)]" aria-hidden />
      <p className="min-w-0 flex-1 basis-52 text-[15px] text-brand-fg">{countLabel(photos)} on this phone from events you went to. Yours?</p>
      <Link to="/photos" className="inline-flex min-h-11 items-center px-2 text-[15px] font-semibold text-brand-fg underline underline-offset-4">Take a look</Link>
      <button
        type="button"
        onClick={() => { addHandled(safeLocalStorage(), userId, photos.map((p) => p.id)); setPhotos([]); }}
        className="inline-flex min-h-11 items-center px-2 text-[15px] text-brand-muted hover:text-brand-fg"
      >
        Not mine
      </button>
    </div>
  );
}
