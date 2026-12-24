/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * One photo waiting for a person: held back by the safety check (blurred
 * until you tap it, or for as long as you hold it), or simply waiting for the
 * host's yes. Shared by the event's Moderation and /admin/photo-ai.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, EyeOff, Loader2, Maximize2, ShieldAlert } from 'lucide-react';
import Modal from '../ui/Modal';

export interface WaitingPhoto {
  id: string;
  url: string;
  video: boolean;
  guest: string | null;
  message: string | null;
  createdAt: string;
  /** Why it was held, in a host's words. Null = it only waits for a yes. */
  reason: string | null;
  /** Blurred until looked at. */
  veiled: boolean;
}

/** A press this long is a peek: letting go covers the photo again. A shorter
 *  one is a tap. Nothing shows before that, so scrolling past never uncovers. */
const PEEK_MS = 350;

function when(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!Number.isFinite(s)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function Media({ photo, className, play = false, controls = false }: { photo: WaitingPhoto; className: string; play?: boolean; controls?: boolean }) {
  return photo.video ? (
    <video key={String(play)} src={photo.url} muted loop playsInline autoPlay={play} controls={controls} preload="metadata" className={className} />
  ) : (
    <img src={photo.url} alt="" draggable={false} loading="lazy" decoding="async" className={className} />
  );
}

function Decide({ busy, onDecide }: { busy: boolean; onDecide: (show: boolean) => void }) {
  return (
    <div className="flex gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => onDecide(true)}
        className="pressable flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#5FD9A8] px-3 font-sans text-[13px] font-semibold text-[#0B3B2C] transition-colors hover:bg-[#74E2B6] disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}Show it
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => onDecide(false)}
        className="pressable flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-white/20 bg-white/[0.08] px-3 font-sans text-[13px] font-semibold text-brand-fg transition-colors hover:bg-white/[0.14] disabled:opacity-50"
      >
        <EyeOff className="h-4 w-4" aria-hidden />Leave it out
      </button>
    </div>
  );
}

export default function WaitingCard({ photo, onDecide, event }: {
  photo: WaitingPhoto;
  /** True once the database has it. */
  onDecide: (id: string, show: boolean) => Promise<boolean>;
  /** Which event it came from (the platform's list). */
  event?: ReactNode;
}) {
  const [open, setOpen] = useState(!photo.veiled);
  const [large, setLarge] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const press = useRef<{ timer: number; peeking: boolean } | null>(null);
  useEffect(() => () => window.clearTimeout(press.current?.timer), []);

  const decide = async (show: boolean) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const ok = await onDecide(photo.id, show);
    // On success the list drops this card, so there is nothing left to reset.
    if (!ok) { setBusy(false); setFailed(true); }
  };
  const down = () => {
    const p = { peeking: false, timer: window.setTimeout(() => { p.peeking = true; setOpen(true); }, PEEK_MS) };
    press.current = p;
  };
  const up = (tapped: boolean) => {
    const p = press.current;
    if (!p) return;
    window.clearTimeout(p.timer);
    press.current = null;
    if (p.peeking) setOpen(false);
    else if (tapped) setOpen((v) => !v);
  };

  return (
    <li className="glass-strong flex flex-col gap-3 rounded-2xl p-3 text-brand-fg animate-rise-in">
      <div className="flex gap-3">
        <div className="relative h-[164px] w-[123px] shrink-0 overflow-hidden rounded-xl bg-black/40">
          <Media photo={photo} play={open} className={`h-full w-full object-cover transition-[filter,transform] duration-300 ${open ? '' : 'scale-125 blur-2xl'}`} />
          {photo.veiled ? (
            <button
              type="button"
              aria-pressed={open}
              aria-label={open ? 'Cover this photo again' : 'Look at this photo'}
              onPointerDown={(e) => { if (e.button === 0) down(); }}
              onPointerUp={() => up(true)}
              onPointerCancel={() => up(false)}
              onPointerLeave={() => up(false)}
              onContextMenu={(e) => e.preventDefault()}
              // The pointer handlers above own taps; this is the keyboard's.
              onClick={(e) => { if (e.detail === 0) setOpen((v) => !v); }}
              className="absolute inset-0 flex touch-manipulation select-none flex-col items-center justify-center gap-1.5 text-white outline-none focus-visible:ring-2 focus-visible:ring-white [-webkit-touch-callout:none]"
            >
              {!open && (
                <>
                  <ShieldAlert className="h-6 w-6 drop-shadow" aria-hidden />
                  <span className="rounded-full bg-black/45 px-2.5 py-1 font-sans text-xs font-medium">Tap to look</span>
                </>
              )}
            </button>
          ) : null}
          {open && (
            <button
              type="button"
              aria-label="See it larger"
              onClick={() => setLarge(true)}
              className="absolute bottom-0 right-0 grid h-11 w-11 place-items-center text-white"
            >
              <span className="grid h-8 w-8 place-items-center rounded-full bg-black/55"><Maximize2 className="h-4 w-4" aria-hidden /></span>
            </button>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
          <p className="font-sans text-[15px] font-semibold leading-snug">{photo.reason ?? 'Waiting for your yes'}</p>
          <p className="truncate font-sans text-[13px] text-brand-muted/90">{photo.guest || 'A guest'}, {when(photo.createdAt)}</p>
          {event}
          {photo.message && <p className="mt-1 line-clamp-3 break-words font-sans text-[13px] leading-snug text-brand-muted">“{photo.message}”</p>}
        </div>
      </div>
      <Decide busy={busy} onDecide={(s) => void decide(s)} />
      {failed && <p role="alert" className="font-sans text-[13px] text-amber-300">That did not go through. Nothing changed, try again.</p>}
      {large && createPortal(
        <div data-platform data-surface="night">
          <Modal title={photo.reason ?? 'Waiting for your yes'} onClose={() => setLarge(false)} zClass="z-[80]">
            <Media photo={photo} play controls className="mx-auto mb-4 max-h-[56vh] w-auto max-w-full rounded-2xl object-contain" />
            <Decide busy={busy} onDecide={(s) => void decide(s)} />
          </Modal>
        </div>,
        document.body,
      )}
    </li>
  );
}

/** As many cards side by side as fit, never one stretched across the room. */
export const WAITING_GRID = 'grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,290px),1fr))]';
