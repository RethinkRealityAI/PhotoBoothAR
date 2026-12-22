/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * GuestNav — the single, shared cross-page navigation on every guest screen
 * (Wall, Challenges, Upload, My Photos, and reachable from the Booth). Every
 * destination is one tap away from anywhere.
 *
 * Responsive shape:
 *   • Desktop (sm+): a centered pill in the page header — never pushed to one
 *     side, shrinks to fit, scrolls rather than clipping.
 *   • Mobile (< sm): a fixed, bottom-center tab bar with a premium liquid-glass
 *     finish, rendered through a portal so it floats above everything and isn't
 *     trapped by an animated/transformed header — like a native app.
 *
 * Links are always prefixed with the event basePath (useEvent), so it works at
 * `/e/<slug>/*` runtime and on legacy root builds. The Challenges tab only
 * appears when the event actually has active challenges.
 *
 * Pass `bottomOnMobile={false}` on task screens whose own controls live at the
 * bottom (e.g. the Upload wizard) so the tab bar never covers them.
 */
import { ReactNode, useEffect, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { UploadCloud, Trophy } from 'lucide-react';
import { useEvent } from '../../events/EventContext';
import { useStore } from '../../store';
import { CameraIcon, GalleryIcon, MediaStackIcon, IconProps } from './MediaIcons';
import { keyForPath, type NavKey } from './navRouting';
import { haptic } from '../../lib/haptics';
import { useRoutePending } from '../../lib/routePending';
import { prefetchRoutesIdle } from '../../lib/routePrefetch';

export type { NavKey };

interface Dest {
  key: NavKey;
  to: string;
  label: string;
  Icon: (p: IconProps) => ReactNode;
}

/** Order: Booth · Wall · Challenges · Photos · Upload. */
const DESTS: Dest[] = [
  { key: 'booth', to: '/booth', label: 'Booth', Icon: CameraIcon },
  { key: 'wall', to: '/wall', label: 'Wall', Icon: GalleryIcon },
  { key: 'challenges', to: '/challenges', label: 'Challenges', Icon: (p) => <Trophy width={p.size} height={p.size} strokeWidth={1.7} /> },
  { key: 'photos', to: '/me', label: 'Photos', Icon: MediaStackIcon },
  { key: 'upload', to: '/upload', label: 'Upload', Icon: (p) => <UploadCloud width={p.size} height={p.size} strokeWidth={1.7} /> },
];

interface Props {
  /** Force the active destination; otherwise inferred from the route. */
  current?: NavKey;
  /** Page-specific controls rendered on the same centered row (desktop). */
  extras?: ReactNode;
  /** When true (default), mobile shows a fixed bottom tab bar instead of the
   *  inline pill. Set false on screens with their own bottom controls. */
  bottomOnMobile?: boolean;
  /** When false, no inline pill is drawn at any width: the page shows its
   *  own compact menu of the same destinations (see useGuestDests) and keeps
   *  only the mobile bottom tab bar from here. */
  inline?: boolean;
  /** Tapping the destination already showing calls this instead of a
   *  no-op link to the same page (the booth's Sent! screen: Booth = take
   *  another). */
  onActiveTap?: () => void;
  /** z-index class of the portalled phone tab bar (default z-40); raise it
   *  when the page puts a full-screen overlay above its content. */
  barLayer?: string;
  className?: string;
}

/**
 * The destinations this event's guest nav shows, and which one is active.
 * Shared by GuestNav and any compact menu of the same pages (the live wall's
 * header), so the two lists can never disagree.
 */
export function useGuestDests(current?: NavKey) {
  const { pathname } = useLocation();
  const { basePath } = useEvent();

  // Challenges tab only shows when the event has them enabled + authored.
  const showChallengesSetting = useStore((s) => s.wallSettings.showChallenges);
  const challenges = useStore((s) => s.challenges);
  const challengesLoaded = useStore((s) => s.challengesLoaded);
  const fetchChallenges = useStore((s) => s.fetchChallenges);
  useEffect(() => {
    if (!challengesLoaded) fetchChallenges(true);
  }, [challengesLoaded, fetchChallenges]);
  const hasChallenges = showChallengesSetting !== false && challenges.some((c) => c.active);

  // A tapped tab lights up at once, even while its page is still downloading.
  const to = useRoutePending((s) => s.to);
  const opening = to === null || !to.startsWith(`${basePath}/`) ? null : keyForPath(to, basePath);
  const active = opening ?? current ?? keyForPath(pathname, basePath);
  const dests = DESTS.filter((d) => d.key !== 'challenges' || hasChallenges || active === 'challenges');
  return { dests, active, basePath, opening };
}

export default function GuestNav({ current, extras, bottomOnMobile = true, inline = true, onActiveTap, barLayer = 'z-40', className = '' }: Props) {
  const { dests, active, basePath, opening } = useGuestDests(current);
  // The pages these tabs lead to, while this one sits on screen.
  useEffect(() => prefetchRoutesIdle(['wall', 'me', 'booth', 'upload', 'challenges']), []);
  const onDestClick = (on: boolean) => (e: MouseEvent) => {
    haptic('tap');
    if (on && onActiveTap) {
      e.preventDefault();
      onActiveTap();
    }
  };

  const inlinePill = (
    <nav
      className="liquid-glass rounded-full p-1 flex items-center gap-0.5 max-w-full overflow-x-auto hide-scrollbar"
      aria-label="Primary"
    >
      {dests.map((d) => {
        const on = active === d.key;
        return (
          <Link
            key={d.key}
            to={`${basePath}${d.to}`}
            aria-current={on ? 'page' : undefined}
            title={d.label}
            onClick={onDestClick(on)}
            className={`pressable ${opening === d.key ? 'nav-opening ' : ''}flex items-center gap-1.5 rounded-full px-3 min-h-11 shrink-0 font-label uppercase tracking-luxe text-[10px] transition-all ${
              on ? 'is-selected bg-foil text-[color:var(--on-accent)] glow-accent' : 'text-champagne/70 hover:text-gold-300'
            }`}
          >
            <d.Icon size={15} />
            <span className="hidden sm:inline">{d.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Inline pill — desktop always; also mobile when bottom bar is disabled. */}
      {inline && <div
        className={`${bottomOnMobile ? 'hidden sm:flex' : 'flex'} flex-wrap items-center justify-center gap-2 max-w-full ${className}`}
      >
        {inlinePill}
        {extras}
      </div>}

      {/* Mobile bottom tab bar — liquid glass, portalled to <body>. */}
      {bottomOnMobile && typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`sm:hidden fixed left-1/2 -translate-x-1/2 ${barLayer} w-[calc(100vw-1.25rem)] max-w-md flex justify-center pointer-events-none`}
            style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.6rem)' }}
          >
            <nav
              className="liquid-glass-raised rounded-[1.35rem] px-1.5 py-1.5 flex items-stretch justify-between gap-0.5 w-full pointer-events-auto"
              aria-label="Primary"
            >
              {dests.map((d) => {
                const on = active === d.key;
                return (
                  <Link
                    key={d.key}
                    to={`${basePath}${d.to}`}
                    aria-current={on ? 'page' : undefined}
                    onClick={onDestClick(on)}
                    className={`pressable ${opening === d.key ? 'nav-opening ' : ''}flex-1 min-w-0 flex flex-col items-center justify-center gap-1 rounded-[0.9rem] py-2 px-0.5 min-h-11 transition-all ${
                      on ? 'is-selected bg-foil text-[color:var(--on-accent)] glow-accent' : 'text-champagne/65 hover:text-gold-300'
                    }`}
                  >
                    <d.Icon size={19} />
                    <span className="font-label uppercase tracking-wide text-[10px] leading-none w-full text-center truncate">{d.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>,
          document.body,
        )}
    </>
  );
}
