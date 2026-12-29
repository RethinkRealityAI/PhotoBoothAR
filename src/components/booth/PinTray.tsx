/**
 * The little note over the live camera that says where the guest's photos got
 * to (lib/pinQueue), on the map or the live wall: on its way, there, or not sent. Beamed away on
 * its own once everything landed; a photo that did NOT land stays until the
 * guest tries again, saves it or lets it go.
 *
 * DOM only, above the stage: captures come from StageCanvas's own canvas, so
 * this never lands in a photo or clip.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Link } from 'react-router-dom';
import { ChevronRight, Download, MapPin, RefreshCw, Send, X } from 'lucide-react';
import { haptic } from '../../lib/haptics';
import { canRetry, pinQueue, settled, trayView, unsafeToLeave, type PinJob } from '../../lib/pinQueue';
import { mapPhotoHref } from '../../lib/guestFlow';

/** Long enough to read the place and tap it, short enough to clear the next pose. */
const DONE_MS = 5200;

export default function PinTray({ eventId, mapWall, wallHref, visible, busyLine, onOpen }: {
  eventId: string;
  mapWall: string | null;
  wallHref: string;
  visible: boolean;
  /** What to say while photos are on their way, outside the booth. */
  busyLine?: string;
  /** Already on the map: show the photo there instead of following a link. */
  onOpen?: (job: PinJob) => void;
}) {
  const jobs = useSyncExternalStore(pinQueue.subscribe, pinQueue.jobs, pinQueue.jobs);
  const reduce = useReducedMotion() ?? false;
  const view = trayView(jobs);
  const tone = view?.tone ?? null;
  const unsafe = unsafeToLeave(jobs);
  const doneCount = jobs.filter(settled).length;

  useEffect(() => { if (doneCount > 0) haptic('success'); }, [doneCount]);
  useEffect(() => { if (tone === 'failed') haptic('error'); }, [tone]);
  // Only counts down while the guest can see it (not under the review screen).
  useEffect(() => {
    if (tone !== 'done' || !visible) return;
    const t = window.setTimeout(pinQueue.clearDone, DONE_MS);
    return () => window.clearTimeout(t);
  }, [tone, visible, doneCount]);
  // Venue and ship Wi-Fi comes and goes: pick the queue up when it is back.
  useEffect(() => {
    window.addEventListener('online', pinQueue.resumeAll);
    return () => window.removeEventListener('online', pinQueue.resumeAll);
  }, []);
  useEffect(() => {
    if (!unsafe) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsafe]);

  return (
    <AnimatePresence>
      {visible && view && (
        <motion.div
          key="pin-tray"
          role="status"
          aria-live="polite"
          data-pin-tray={view.tone}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          className="pointer-events-auto mx-3 w-max max-w-[min(22rem,calc(100%-1.5rem))] rounded-3xl p-1.5 liquid-glass-raised"
        >
          <div className="flex items-center gap-3 pr-2">
            <span className="relative h-12 w-9 shrink-0">
              {/* The photo flies up from where the guest just saw it. */}
              <motion.span
                key={view.job.id}
                initial={reduce || view.tone !== 'busy' ? false : { scale: 5, y: 260, opacity: 0.95 }}
                animate={{ scale: 1, y: 0, opacity: 1 }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                className="absolute inset-0 overflow-hidden rounded-xl ring-1 ring-white/40"
              >
                {view.job.isVideo
                  ? <video src={view.job.thumbUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                  : <img src={view.job.thumbUrl} alt="" className="h-full w-full object-cover" />}
              </motion.span>
              <span
                aria-hidden
                className={`absolute -bottom-1 -right-1.5 grid h-5 w-5 place-items-center rounded-full ${view.tone === 'busy' && !reduce ? 'animate-bounce' : ''}`}
                style={{ background: view.tone === 'failed' ? '#ffb4b4' : 'var(--color-accent)', color: view.tone === 'failed' ? '#4a0d0d' : 'var(--on-accent)' }}
              >
                {view.job.place === null ? <Send className="h-3 w-3" /> : <MapPin className="h-3 w-3" />}
              </span>
            </span>
            {view.onMap && onOpen ? (
              <button type="button" onClick={() => { haptic('tap'); onOpen(view.job); }} className="flex min-h-12 min-w-0 items-center gap-2 text-left">
                <Words title={view.title} line="Tap to see it" />
                <ChevronRight className="h-4 w-4 shrink-0 text-brand-fg/70" aria-hidden />
              </button>
            ) : view.onMap || view.onWall ? (
              <Link
                to={view.onWall ? wallHref : mapPhotoHref(eventId, mapWall, view.job.placeKey, view.job.postId)}
                onClick={() => haptic('tap')}
                className="flex min-h-12 min-w-0 items-center gap-2"
              >
                <Words title={view.title} line={view.line} />
                <ChevronRight className="h-4 w-4 shrink-0 text-brand-fg/70" aria-hidden />
              </Link>
            ) : (
              <Words title={view.title} line={view.tone === 'busy' && busyLine !== undefined ? busyLine : view.line} />
            )}
          </div>
          {view.tone === 'failed' && (
            <div className="mt-1.5 flex gap-1.5">
              {canRetry(view.job) && (
                <button
                  type="button"
                  onClick={() => { haptic('tap'); pinQueue.retryAll(); }}
                  className="pressable flex min-h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-foil px-4 font-sans text-[13px] font-semibold text-[color:var(--on-accent)]"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden />Try again
                </button>
              )}
              <button
                type="button"
                onClick={() => { haptic('tap'); view.job.save(); }}
                className="pressable flex min-h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 font-sans text-[13px] font-semibold text-brand-fg"
              >
                <Download className="h-4 w-4" aria-hidden />Save
              </button>
              <button
                type="button"
                onClick={() => { haptic('tap'); pinQueue.dismiss(view.job.id); }}
                aria-label={view.job.postId === null ? 'Discard this photo' : 'Dismiss'}
                className="pressable grid min-h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/10 text-brand-fg"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Words({ title, line }: { title: string; line: string }) {
  return (
    <span className="min-w-0">
      <span className="block truncate font-sans text-[14px] font-semibold leading-tight text-brand-fg">{title}</span>
      <span className="block font-sans text-[12px] leading-snug text-brand-fg/80">{line}</span>
    </span>
  );
}
