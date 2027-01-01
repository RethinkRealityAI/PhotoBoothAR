/**
 * /photos: everything a person kept, from every event, on any phone. Also
 * where a guest sign-up or sign-in lands: what they asked to keep is saved
 * here, and anything else on the phone is asked about first (lib/keepPhotos).
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Download, LogOut, Trash2, X } from 'lucide-react';
import { signOut, useSession } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { deleteMyPost } from '../lib/db';
import { forgetSavedPhotos } from '../lib/session';
import { safeLocalStorage } from '../lib/guestFlow';
import { dropFromAccount, fetchAccountPhotos, savePhotosToAccount, settleAfterSignIn } from '../lib/keepPhotosClient';
import { addHandled, byEvent, photosOnDevice, readHandled, unanswered, type KeepPhoto, type MyPhoto } from '../lib/keepPhotos';
import { track } from '../lib/telemetry';
import { keepSaved } from '../lib/funnelEvents';
import { useDialog } from '../lib/useDialog';
import { usePageTitle } from '../lib/usePageTitle';
import { useNoIndex } from './sales/components/pageMeta';
import ConfirmModal from '../components/ui/ConfirmModal';
import FetchFailed from '../components/ui/FetchFailed';
import { BeamyLoader, BeamyNote, kitMagic, MagicCelebration, MagicScope } from '../components/magic/Magic';
import { EventShelf, KEEP_MAIN, KEEP_QUIET, YoursCheck } from '../components/magic/moments/keepPhotos';

const SaveSheet = lazy(() => import('../components/wall/WallSaveSheet').then((m) => ({ default: m.SaveSheet })));
const NONE: ReadonlySet<string> = new Set();
const MAGIC = kitMagic({ pack: null });
const ROUND = 'pressable grid h-12 w-12 place-items-center rounded-full bg-black/55 text-white backdrop-blur-md disabled:opacity-30';

function Viewer({ photos, startId, covered, onClose, onSave, onRemove }: {
  photos: readonly MyPhoto[];
  startId: string;
  covered: boolean;
  onClose: () => void;
  onSave: (p: MyPhoto) => void;
  onRemove: (p: MyPhoto) => void;
}) {
  const [id, setId] = useState(startId);
  const at = Math.max(0, photos.findIndex((p) => p.id === id));
  const p = photos[at];
  const { panelRef, dialogProps } = useDialog<HTMLDivElement>(onClose, 'Photo', !covered);
  const go = useCallback((by: number) => {
    const next = photos[at + by];
    if (next) setId(next.id);
  }, [photos, at]);
  useEffect(() => {
    if (covered) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [covered, go]);
  const touch = useRef<number | null>(null);
  return (
    <div ref={panelRef} {...dialogProps} className="fixed inset-0 z-50 flex flex-col bg-black/90 outline-none backdrop-blur-md">
      <div className="flex items-center gap-3 px-4 pt-safe-top [--safe-top:0.75rem]">
        <p className="min-w-0 flex-1 truncate font-sans text-[15px] text-white">{p.eventName}</p>
        <button type="button" onClick={onClose} aria-label="Close" className={ROUND}><X className="h-5 w-5" /></button>
      </div>
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center p-3"
        onPointerDown={(e) => { touch.current = e.clientX; }}
        onPointerUp={(e) => {
          const from = touch.current;
          touch.current = null;
          if (from !== null && Math.abs(e.clientX - from) > 50) go(e.clientX < from ? 1 : -1);
        }}
        style={{ touchAction: 'pan-y' }}
      >
        {p.isVideo
          ? <video key={p.id} src={p.url} controls playsInline autoPlay className="max-h-full max-w-full rounded-2xl" />
          : <img key={p.id} src={p.url} alt={p.message ?? `Your photo from ${p.eventName}`} draggable={false} className="max-h-full max-w-full rounded-2xl object-contain" />}
        {photos.length > 1 && (
          <>
            <button type="button" disabled={at === 0} onClick={() => go(-1)} aria-label="Newer" className={`${ROUND} absolute left-3 max-sm:hidden`}><ArrowLeft className="h-5 w-5" /></button>
            <button type="button" disabled={at === photos.length - 1} onClick={() => go(1)} aria-label="Older" className={`${ROUND} absolute right-3 max-sm:hidden`}><ArrowRight className="h-5 w-5" /></button>
          </>
        )}
      </div>
      <div className="flex flex-col items-center gap-3 px-4 pb-safe-bottom [--safe-bottom:1rem]">
        {(p.message !== null || !p.onWall) && (
          <p className="max-w-md text-center font-sans text-[15px] text-white/85">{p.message ?? 'Only you can see this one here. It is not on the event’s wall.'}</p>
        )}
        <div className="flex gap-2">
          <button type="button" onClick={() => onSave(p)} className={KEEP_MAIN}><Download className="h-4 w-4" aria-hidden />Download</button>
          <button type="button" onClick={() => onRemove(p)} className={KEEP_QUIET}><Trash2 className="h-4 w-4" aria-hidden />Remove</button>
        </div>
      </div>
    </div>
  );
}

export default function AccountPhotos() {
  usePageTitle('My photos · Beamwall');
  useNoIndex();
  const navigate = useNavigate();
  const { session, loading } = useSession();
  const userId = session?.user.id ?? null;
  /** null = not read yet. */
  const [photos, setPhotos] = useState<MyPhoto[] | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [asks, setAsks] = useState<KeepPhoto[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [failedSlug, setFailedSlug] = useState<string | null>(null);
  const [party, setParty] = useState(0);
  const [viewing, setViewing] = useState<string | null>(null);
  const [saving, setSaving] = useState<{ picked: string[] } | null>(null);
  const [removing, setRemoving] = useState<MyPhoto | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeFailed, setRemoveFailed] = useState(false);

  const load = useCallback(async () => {
    const mine = await fetchAccountPhotos();
    setReadFailed(mine === null);
    if (mine !== null) setPhotos(mine);
  }, []);

  /* On arrival, once: save what was asked for, then read, then ask about the
     rest. Keyed on the id: a token refresh is not a new arrival. */
  const userRef = useRef(session?.user);
  userRef.current = session?.user;
  useEffect(() => {
    if (userId === null || userRef.current === undefined) return;
    let live = true;
    void (async () => {
      const settled = await settleAfterSignIn(userRef.current!);
      if (!live) return;
      if (settled !== null) {
        track(...keepSaved('signin', settled.ok, settled.saved, 0));
        if (settled.saved > 0) setParty((n) => n + 1);
      }
      await load();
      if (!live) return;
      const store = safeLocalStorage();
      setAsks(unanswered(photosOnDevice(store), readHandled(store, userId)));
    })();
    return () => { live = false; };
  }, [userId, load]);

  const askSlugs = useMemo(() => [...new Set(asks.map((a) => a.slug))], [asks]);
  const askKey = askSlugs.join(',');
  useEffect(() => {
    if (askKey === '') return;
    let live = true;
    void supabase.from('events').select('slug, name').in('slug', askKey.split(',')).then(({ data }) => {
      if (live && data) setNames(Object.fromEntries((data as { slug: string; name: string }[]).map((e) => [e.slug, e.name])));
    });
    return () => { live = false; };
  }, [askKey]);

  const groups = useMemo(() => byEvent(photos ?? []), [photos]);
  const flat = useMemo(() => groups.flatMap((g) => g.photos), [groups]);

  if (loading) return <Page><BeamyLoader label="Finding your photos…" size="md" className="py-24" /></Page>;
  if (userId === null) return <Navigate to="/login" replace state={{ from: '/photos' }} />;

  const answered = (slug: string, list: readonly KeepPhoto[]) => {
    addHandled(safeLocalStorage(), userId, list.map((p) => p.id));
    setAsks((cur) => cur.filter((a) => a.slug !== slug));
  };
  const keep = async (slug: string, chosen: KeepPhoto[], rest: KeepPhoto[]) => {
    setBusySlug(slug);
    setFailedSlug(null);
    const res = await savePhotosToAccount(userId, chosen);
    setBusySlug(null);
    track(...keepSaved('asked', res.ok, res.saved.length, res.taken.length));
    if (!res.ok) { setFailedSlug(slug); return; }
    answered(slug, rest);
    if (res.saved.length > 0) setParty((n) => n + 1);
    await load();
  };
  const gone = (p: MyPhoto) => {
    setPhotos((cur) => (cur ?? []).filter((x) => x.id !== p.id));
    setRemoving(null);
    setViewing(null);
  };
  const remove = async (p: MyPhoto, everywhere: boolean) => {
    setRemoveBusy(true);
    setRemoveFailed(false);
    let ok: boolean;
    if (everywhere && p.token !== null) {
      const res = await deleteMyPost(p.slug, p.id, p.token);
      ok = res.deleted || res.error === 'post_not_found';
      if (ok) forgetSavedPhotos(p.slug, [p.id]);
    } else {
      ok = await dropFromAccount([p.id]);
    }
    setRemoveBusy(false);
    if (ok) gone(p); else setRemoveFailed(true);
  };

  return (
    <Page
      right={
        <button type="button" onClick={() => void signOut().then(() => navigate('/'))} className="inline-flex min-h-11 items-center gap-2 px-2 font-sans text-[15px] text-brand-muted hover:text-brand-fg">
          <LogOut className="h-4 w-4" aria-hidden />Sign out
        </button>
      }
    >
      <MagicCelebration fire={party} magic={MAGIC} line="Safe and sound!" />
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-serif text-[36px] leading-none text-brand-fg md:text-[44px]">My photos</h1>
          <p className="mt-2 break-all font-sans text-[15px] text-brand-muted">{session?.user.email}</p>
        </div>
        {flat.length > 0 && (
          <button type="button" onClick={() => setSaving({ picked: [] })} className={KEEP_QUIET}><Download className="h-4 w-4" aria-hidden />Download photos</button>
        )}
      </header>

      <div className="flex flex-col gap-10">
        {askSlugs.map((slug) => {
          const list = asks.filter((a) => a.slug === slug);
          return (
            <YoursCheck
              key={slug}
              eventName={names[slug] ?? null}
              photos={list}
              busy={busySlug === slug}
              failed={failedSlug === slug}
              onKeep={(chosen, rest) => void keep(slug, chosen, rest)}
              onNotMine={() => answered(slug, list)}
            />
          );
        })}

        {readFailed && photos === null ? <FetchFailed what="your photos" onRetry={() => void load()} />
          : photos === null ? <BeamyLoader label="Finding your photos…" size="md" className="py-16" />
          : groups.length === 0 ? askSlugs.length === 0 && (
            <BeamyNote
              size="lg"
              className="py-10"
              line="Your photos will live here!"
              title="Nothing kept yet"
              body={<span className="block max-w-sm">Open your event on the phone that took the photos, go to My photos and tap Keep in my account.</span>}
            />
          ) : groups.map((g) => <EventShelf key={g.slug} name={g.name} slug={g.slug} open={g.open} photos={g.photos} onOpen={(p) => setViewing(p.id)} />)}

        {groups.length > 0 && (
          <p className="max-w-xl font-sans text-[14px] leading-relaxed text-brand-muted">
            Your photos stay here for as long as the event’s album is kept. Save the ones you love to your phone too. If a host deletes the event or a photo, it leaves this page as well.
          </p>
        )}
        {photos !== null && (
          <p className="font-sans text-[15px] text-brand-muted">
            Planning something?{' '}
            <Link to="/host/new" className="inline-flex min-h-11 items-center font-semibold text-brand-fg underline underline-offset-4">Create your own event</Link>
          </p>
        )}
      </div>

      {viewing !== null && flat.some((p) => p.id === viewing) && (
        <Viewer
          photos={flat}
          startId={viewing}
          covered={saving !== null || removing !== null}
          onClose={() => setViewing(null)}
          onSave={(p) => setSaving({ picked: [p.id] })}
          onRemove={(p) => { setRemoveFailed(false); setRemoving(p); }}
        />
      )}
      {saving !== null && createPortal(
        <div data-platform data-surface="night" className="relative z-[80]">
          <Suspense fallback={null}>
            <SaveSheet
              posts={flat.map((p) => ({ id: p.id, image_url: p.url, media_type: p.isVideo ? 'video' as const : 'image' as const, guest_name: null, created_at: new Date(p.takenAt).toISOString() }))}
              mineIds={NONE}
              preselect={saving.picked}
              viewportWidth={window.innerWidth}
              onClose={() => setSaving(null)}
              magic={MAGIC}
              filePrefix="my-photos"
              shareTitle="My photos"
              from="page"
              archive="photos"
            />
          </Suspense>
        </div>,
        document.body,
      )}
      {removing !== null && (
        <div className="relative z-[90]">
          <ConfirmModal
            title={removing.isVideo ? 'Remove this clip?' : 'Remove this photo?'}
            busy={removeBusy}
            body={
              <>
                Taking it out of your account leaves it with the event.
                {removing.token !== null && ' Deleting it everywhere also takes it off the event’s wall, and that cannot be undone.'}
                {removeFailed && <span role="alert" className="mt-2 block text-brand-fg">That did not go through. Please try again.</span>}
              </>
            }
            confirmLabel="From my account"
            onConfirm={() => void remove(removing, false)}
            onCancel={() => setRemoving(null)}
            extraAction={removing.token !== null ? { label: 'Delete it everywhere', onClick: () => void remove(removing, true) } : undefined}
          />
        </div>
      )}
    </Page>
  );
}

function Page({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div data-platform data-surface="night" className="app-bg h-full overflow-y-auto text-brand-fg">
      <MagicScope magic={MAGIC} field count={10} className="min-h-full">
        <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-safe-top [--safe-top:1rem] md:px-10">
          <div className="mb-6 flex items-center justify-between gap-4">
            <Link to="/" className="inline-flex min-h-11 items-center font-serif text-2xl font-semibold text-foil-static">Beamwall</Link>
            {right}
          </div>
          <main>{children}</main>
        </div>
      </MagicScope>
    </div>
  );
}
