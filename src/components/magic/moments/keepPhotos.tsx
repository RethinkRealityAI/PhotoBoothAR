/**
 * Guest moments for keeping photos in an account (lib/keepPhotos). Props only,
 * so /magic-preview?only=keep-account shows what guests see.
 *
 *   • KeepCard         on an event's My photos page, above the photos.
 *   • YoursCheck       "12 photos on this phone. Yours?" after any sign-in
 *                      that did not start from that page (a shared phone).
 *   • EventShelf       one event's photos in the account (/photos).
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Loader2, Play } from 'lucide-react';
import PostImage from '../../ui/PostImage';
import { authHref, countLabel, type KeepPhoto, type MyPhoto } from '../../../lib/keepPhotos';
import { LivelyBeamy, MagicScope, BEAMY_STILL, type KitMagic } from '../Magic';
import type { MagicSample } from './types';

export const KEEP_MAIN = 'pressable inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-foil px-5 font-sans text-[15px] font-semibold text-[color:var(--on-accent)] glow-accent disabled:opacity-60';
export const KEEP_QUIET = 'pressable inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.07] px-5 font-sans text-[15px] font-medium text-brand-fg disabled:opacity-60';

type Shot = { id: string; url: string; isVideo: boolean };

/** A photo, or a clip's first picture with a play mark. */
export function ShotPicture({ shot, width }: { shot: Shot; width: number }) {
  return shot.isVideo ? (
    <>
      <video src={`${shot.url}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" aria-hidden />
      <span className="absolute bottom-1.5 left-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/55 text-white" aria-hidden>
        <Play size={12} fill="currentColor" />
      </span>
    </>
  ) : <PostImage src={shot.url} alt="" whole displayWidth={width} className="h-full w-full object-cover" />;
}

/* ── My photos, in an event ──────────────────────────────────────────── */

export type KeepCardState = 'signed-out' | 'ready' | 'saving' | 'failed' | 'kept';

export function KeepCard({ magic, state, slug, shots, email, total, onKeep, onGo, className = '' }: {
  magic: KitMagic;
  state: KeepCardState;
  slug: string;
  /** The photos waiting (none once kept). */
  shots: readonly Shot[];
  email: string | null;
  /** How many of this phone's photos from the event are kept. */
  total: number;
  onKeep: () => void;
  /** Leaving for the sign-in pages. */
  onGo: () => void;
  className?: string;
}) {
  if (state === 'kept') {
    return (
      <p role="status" className={`flex flex-wrap items-center justify-center gap-x-2 text-center font-sans text-[14px] text-brand-muted ${className}`}>
        <Check className="h-4 w-4 shrink-0 text-[color:var(--color-accent)]" strokeWidth={2.5} aria-hidden />
        {total === 1 ? 'Kept in your account.' : 'All kept in your account.'}
        <Link to="/photos" className="inline-flex min-h-11 items-center gap-1 px-1 font-semibold text-brand-fg underline underline-offset-4">
          See all my photos
        </Link>
      </p>
    );
  }
  const many = shots.length > 1;
  return (
    <MagicScope magic={magic} className={`liquid-glass rounded-2xl p-4 text-left ${className}`}>
      <div className="flex items-center gap-4">
        <div className="relative h-[84px] w-[92px] shrink-0" aria-hidden>
          {shots.slice(0, 3).map((s, i, all) => (
            <span
              key={s.id}
              className="absolute top-0 block h-[80px] w-[54px] overflow-hidden rounded-lg border-2 border-white bg-black/30 shadow-lg"
              style={{ left: 19, zIndex: all.length - i, transform: all.length === 1 ? 'rotate(-3deg)' : `translateX(${[0, -18, 18][i]}px) rotate(${[0, -9, 9][i]}deg)` }}
            >
              <ShotPicture shot={s} width={54} />
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-sans text-[16px] font-semibold leading-snug text-brand-fg">
            Keep {many ? `these ${countLabel(shots)}` : `this ${shots[0]?.isVideo ? 'clip' : 'photo'}`}
          </h2>
          <p className="mt-0.5 font-sans text-[14px] leading-snug text-brand-muted">
            {state === 'failed'
              ? 'That did not go through. They are still safe on this phone.'
              : state === 'signed-out'
                ? 'Save them to a free account and open them on any phone.'
                : <>Save them to <span className="break-all text-brand-fg">{email ?? 'your account'}</span>.</>}
          </p>
        </div>
      </div>
      {state === 'signed-out' ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to={authHref('/signup', slug)} onClick={onGo} className={`${KEEP_MAIN} flex-1 whitespace-nowrap`}>Keep in my account</Link>
          <Link to={authHref('/login', slug)} onClick={onGo} className={KEEP_QUIET}>Sign in</Link>
        </div>
      ) : (
        <button type="button" onClick={onKeep} disabled={state === 'saving'} className={`${KEEP_MAIN} mt-3 w-full`}>
          {state === 'saving' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {state === 'saving' ? 'Saving…' : state === 'failed' ? 'Try again' : 'Keep in my account'}
        </button>
      )}
    </MagicScope>
  );
}

/* ── After any other sign-in: ask ────────────────────────────────────── */

export function YoursCheck({ eventName, photos, busy, failed, onKeep, onNotMine }: {
  eventName: string | null;
  photos: readonly KeepPhoto[];
  busy: boolean;
  failed: boolean;
  onKeep: (chosen: KeepPhoto[], rest: KeepPhoto[]) => void;
  onNotMine: () => void;
}) {
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set());
  const chosen = photos.filter((p) => !off.has(p.id));
  const toggle = (id: string) => setOff((cur) => {
    const next = new Set(cur);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  return (
    <section className="liquid-glass rounded-3xl p-5 sm:p-6">
      <div className="flex items-center gap-4">
        <LivelyBeamy className="shrink-0">
          <img src={BEAMY_STILL} alt="" aria-hidden width={360} height={330} className="h-16 w-auto" />
        </LivelyBeamy>
        <div className="min-w-0">
          <h2 className="font-serif text-[22px] leading-tight text-brand-fg">
            {photos.length === 1 ? 'Is this one yours?' : 'Are these yours?'}
          </h2>
          <p className="mt-1 font-sans text-[15px] leading-snug text-brand-muted">
            {countLabel(photos)} on this phone{eventName ? <> from <span className="text-brand-fg">{eventName}</span></> : null}.
            {photos.length > 1 && ' Tap any that are not.'}
          </p>
        </div>
      </div>
      <ul className="mt-4 grid max-h-[46vh] grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2 overflow-y-auto p-1">
        {photos.map((p, i) => {
          const on = !off.has(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                aria-label={`${p.isVideo ? 'Clip' : 'Photo'} ${i + 1} is mine`}
                onClick={() => toggle(p.id)}
                className={`pressable relative block aspect-[3/4] w-full overflow-hidden rounded-xl transition-opacity ${on ? '' : 'opacity-40'}`}
                style={on ? { boxShadow: '0 0 0 2px var(--color-accent)' } : undefined}
              >
                <ShotPicture shot={p} width={110} />
                {on && (
                  <span className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-foil text-[color:var(--on-accent)]" aria-hidden>
                    <Check className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {failed && <p role="alert" className="mt-3 font-sans text-[14px] text-brand-fg">That did not go through. They are still safe on this phone, so please try again.</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || chosen.length === 0}
          onClick={() => onKeep(chosen, photos.filter((p) => off.has(p.id)))}
          className={KEEP_MAIN}
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Yes, keep {countLabel(chosen)}
        </button>
        <button type="button" disabled={busy} onClick={onNotMine} className={KEEP_QUIET}>Not mine</button>
      </div>
    </section>
  );
}

/* ── The account: one event ──────────────────────────────────────────── */

export function EventShelf({ name, slug, open, photos, onOpen }: {
  name: string;
  slug: string;
  open: boolean;
  photos: readonly MyPhoto[];
  onOpen: (p: MyPhoto) => void;
}) {
  return (
    <section>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-serif text-[24px] leading-tight text-brand-fg">{name}</h2>
          <p className="font-sans text-[14px] text-brand-muted">{countLabel(photos)}</p>
        </div>
        {open && (
          <Link to={`/e/${slug}/wall`} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 font-sans text-[14px] font-medium text-brand-fg underline underline-offset-4">
            Open the event <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(42%,170px),1fr))] gap-3">
        {photos.map((p, i) => (
          <li key={p.id} className="max-w-[260px]">
            <button
              type="button"
              onClick={() => onOpen(p)}
              aria-label={`Open ${p.isVideo ? 'clip' : 'photo'} ${i + 1} of ${photos.length} from ${name}`}
              className="pressable relative block aspect-[9/16] w-full overflow-hidden rounded-2xl liquid-glass"
            >
              <ShotPicture shot={p} width={220} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ── Gallery samples ─────────────────────────────────────────────────── */
export const SAMPLES: MagicSample[] = (() => {
  const art = ['/events/lynxxx/wall/lynxxx-1.jpg', '/events/lynxxx/wall/lynxxx-2.jpg', '/events/lynxxx/wall/lynxxx-3.jpg'];
  const shots: KeepPhoto[] = Array.from({ length: 7 }, (_, i) => ({ id: `s${i}`, token: '', slug: 'sample', url: art[i % 3], isVideo: false, createdAt: i }));
  const mine: MyPhoto[] = shots.slice(0, 5).map((s) => ({ ...s, message: null, takenAt: s.createdAt, eventName: 'Ada’s 30th', eventOpen: true, onWall: true }));
  const stage = (node: ReactNode, wide = false) => <div className={`mx-auto w-full px-4 py-8 ${wide ? 'max-w-3xl' : 'max-w-md'}`}>{node}</div>;
  const none = () => {};
  const card = (state: KeepCardState, magic: KitMagic) => stage(
    <KeepCard magic={magic} state={state} slug="sample" shots={shots} email="ada@example.com" total={7} onKeep={none} onGo={none} />);
  return [
    { id: 'keep-account', title: 'Keep these photos, signed out', where: '/e/:slug/me', audience: 'guest', render: ({ magic }) => card('signed-out', magic) },
    { id: 'keep-account-signed-in', title: 'Keep these photos, signed in', where: '/e/:slug/me', audience: 'guest', render: ({ magic }) => card('ready', magic) },
    { id: 'keep-account-failed', title: 'Keep these photos, it failed', where: '/e/:slug/me', audience: 'guest', render: ({ magic }) => card('failed', magic) },
    { id: 'keep-account-kept', title: 'Kept in the account', where: '/e/:slug/me', audience: 'guest', render: ({ magic }) => card('kept', magic) },
    { id: 'keep-yours', title: '“Are these yours?” (a shared phone)', where: '/photos after any other sign-in', audience: 'guest',
      render: ({ magic }) => stage(<MagicScope magic={magic}><YoursCheck eventName="New Year 2027" photos={shots} busy={false} failed={false} onKeep={none} onNotMine={none} /></MagicScope>, true) },
    { id: 'keep-shelf', title: 'My photos: one event', where: '/photos', audience: 'guest',
      render: () => stage(<EventShelf name="Ada’s 30th" slug="sample" open photos={mine} onOpen={none} />, true) },
  ];
})();
