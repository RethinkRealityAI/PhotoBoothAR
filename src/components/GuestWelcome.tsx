/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /e/:slug/welcome — the event's guest landing page: what this is, what you
 * can do here, one tap into each surface (booth / wall / upload / challenges),
 * plus a share block with the event QR. Designed to read equally well on a
 * guest's phone and on a venue screen or printed table card (hosts can point
 * signage QR codes at this route so guests land on instructions, not a
 * camera permission prompt).
 */
import { Link, useLocation } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { Album, Camera, Check, ChevronRight, Images, Link2, Mail, Trophy, UploadCloud } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Emblem } from './ui/EventLogo';
import EventBackground from './ui/EventBackground';
import ReportIssueButton from './support/ReportIssueButton';
import { WALL_FIELD_SAMPLES } from './theme/samplePhotos';
import { frontNameClass, FrontBackdrop, FrontBar, FrontCta, type FrontLink } from './theme/FrontDoor';
import PrintDeck from './theme/PrintDeck';
import { hasThemeBackdrop, useBackdropReplay } from './theme/ThemePackBackdrop';
import { usePrintDeck } from './theme/useBoothShot';
import { useEvent } from '../events/EventContext';
import { useStore } from '../store';
import { useEntitlements } from '../lib/entitlements';
import { BOOTH_KIND } from '../lib/boothPitch';
import { resolveScene } from '../lib/sceneThemes';
import { themeTone } from '../lib/themePacks';
import { wallFieldPhotos } from '../lib/scenePage';
import { subscribeToPosts } from '../lib/db';
import { FROM_WELCOME_STATE } from '../lib/guestFlow';
import { PrivacyLine } from './booth/Welcome';
import { isPrivateTry } from '../lib/privateTry';
import { isPlatformBooth, useViewportLock } from '../lib/boothViewport';
import { shouldWarmFaceEngine, warmFaceEngineOnce, WARM_START_DELAY_MS } from '../lib/faceEngine/warmup';
import { loadEngineFile } from '../lib/faceEngine/xr8Download';
import { readFaceEngineOverride } from '../lib/faceEngine/engineSelect';
import { track } from '../lib/telemetry';
import { prefetchRoutesIdle } from '../lib/routePrefetch';
import AlbumOptIn, { useAlbumOptInEligible } from './booth/AlbumOptIn';
import ResponsiveSheet from './ui/ResponsiveSheet';
import type { Post } from '../types';

/** Platform events get the immersive page; coded legacy events keep the
 *  original page below exactly as it shipped. */
export default function GuestWelcome() {
  const { source } = useEvent();
  return source === 'db' ? <SceneGuestWelcome /> : <LegacyGuestWelcome />;
}

const IS_LEGACY_BUILD = ((import.meta.env.VITE_EVENT as string | undefined) ?? '').trim() !== '';

/** Download the booth's face engine while the guest reads this page, so a
 *  slow venue network costs them nothing at the booth (lib/faceEngine/warmup). */
function useFaceEngineWarmup(platformEvent: boolean) {
  useEffect(() => {
    let store: Storage | null = null;
    try { store = window.sessionStorage; } catch { store = null; }
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const warm = shouldWarmFaceEngine({
      legacy: IS_LEGACY_BUILD || !platformEvent,
      saveData: conn?.saveData === true,
      effectiveType: conn?.effectiveType ?? null,
      override: readFaceEngineOverride(window.location.search, store),
    });
    if (!warm) return;
    const timer = window.setTimeout(() => {
      void warmFaceEngineOnce({
        // Shared with the booth: walking in while this runs joins it, never restarts it.
        fetchFile: (url) => loadEngineFile(url).promise,
        importEngine: () => import('../lib/faceEngine/xr8Engine'),
        now: () => performance.now(),
      }).then((r) => {
        if ('error' in r) {
          track('engine_warm', { ok: false, ms: Math.round(r.ms), stage: r.stage, file: r.file ?? null, error: r.error.slice(0, 120) });
        } else {
          track('engine_warm', { ok: true, ms: Math.round(r.ms) });
        }
      });
    }, WARM_START_DELAY_MS);
    // Leaving within the delay (straight into the booth) starts nothing here:
    // the booth downloads the engine itself, as it always has.
    return () => window.clearTimeout(timer);
  }, [platformEvent]);
}

/**
 * The platform page (Dapo, 2026-12-23: "clean, beautiful and more modern"):
 * the event's name, a deck of prints from its booth, one big button in the
 * event's colours, and everything else in one quiet bar (phones) or panel
 * (tablets up). The scene behind is the event's theme, or its live wall kept
 * far back (theme/FrontDoor).
 */
function SceneGuestWelcome() {
  const { config, basePath, eventId, source } = useEvent();
  const fromLanding = new URLSearchParams(useLocation().search).get('from') === 'beamy-qr';
  // The page scrolls inside its own scroller; pin the DOCUMENT so iOS's
  // 100vh-vs-visible gap can't double-scroll it, and the booth opens from the
  // top. Scroll lock here; zoom is locked for every guest page (App.tsx GuestZoomLock).
  useViewportLock(isPlatformBooth(source), false);
  useFaceEngineWarmup(source === 'db');
  // Then the pages its buttons lead to, once the engine has had its turn.
  useEffect(() => prefetchRoutesIdle(['booth', 'wall'], 4000), []);
  const {
    wallSettings, fetchWallSettings,
    posts, fetchPosts, prependPost, updatePost, removePost,
    challenges, challengesLoaded, fetchChallenges,
    experiencesLoaded, fetchExperiences, fetchPresetOverrides,
  } = useStore();
  useEffect(() => {
    fetchWallSettings();
    void fetchPosts();
  }, [fetchWallSettings, fetchPosts]);
  useEffect(() => {
    if (!challengesLoaded) void fetchChallenges(true);
  }, [challengesLoaded, fetchChallenges]);
  // The booth's catalogue, for the frame drawn over the preview.
  useEffect(() => {
    if (!experiencesLoaded) void fetchExperiences(true);
    void fetchPresetOverrides();
  }, [experiencesLoaded, fetchExperiences, fetchPresetOverrides]);

  // Photos snapped while this page is open beam onto the wall at once.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    const arrive = (p: Post) => {
      if (!p.approved || p.hidden) return;
      setFresh((prev) => new Set(prev).add(p.id));
      prependPost(p);
    };
    return subscribeToPosts(eventId, {
      onInsert: arrive,
      onUpdate: (p) => {
        // A pre-moderated post approved just now is an arrival, not an edit.
        if (useStore.getState().posts.some((x) => x.id === p.id)) updatePost(p);
        else arrive(p);
      },
      onDelete: removePost,
    }, { visibleOnly: true });
  }, [eventId, prependPost, updatePost, removePost]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const eventUrl = `${origin}${basePath || ''}/welcome`;
  // Same gates as the original page (and GuestNav): never a door to an empty room.
  const hasChallenges =
    wallSettings.showChallenges !== false && challenges.some((c) => c.active);
  const slug = /^\/e\/([^/]+)/.exec(basePath)?.[1] ?? null;

  // A full theme pack (lib/themePacks) dresses the whole page: its own
  // paper-cut scene replaces the scene, the living wall and the border.
  const theme = source === 'db' && hasThemeBackdrop(config.theme) ? config.theme : undefined;
  const backdrop = useBackdropReplay();
  // No scene = the event's own background and today's dark ink.
  const scene = !theme && config.scene ? resolveScene(config.scene) : null;
  const tone = themeTone(theme) ?? scene?.tone ?? 'dark';
  const vars = { '--sc-accent': scene?.accent ?? 'var(--color-accent)' } as CSSProperties;
  const wallPhotos = useMemo(() => wallFieldPhotos(posts), [posts]);
  // Until the first photo lands the wall shows stand-ins, never bare glass.
  const fieldPhotos = wallPhotos.length > 0 ? wallPhotos : WALL_FIELD_SAMPLES;
  // The hero: finished prints from this event's booth, never a wall photo.
  const prints = usePrintDeck();
  // The album by email is one row (a sheet holds the form), so the page
  // fits a screen without scrolling (Dapo, 2026-12-12).
  const album = useAlbumOptInEligible();
  const [albumOpen, setAlbumOpen] = useState(false);

  const links: FrontLink[] = [
    { icon: Images, short: 'Live wall', title: 'Live photo wall', to: `${basePath}/wall` },
    { icon: Album, short: 'My photos', title: 'My photos', to: `${basePath}/me` },
    { icon: UploadCloud, short: 'Upload', title: 'Share a photo', to: `${basePath}/upload` },
    ...(hasChallenges ? [{ icon: Trophy, short: 'Challenges', title: 'Photo challenges', to: `${basePath}/challenges` }] : []),
  ];

  // The QR's companion: copy the page link. navigator.clipboard is undefined
  // outside a secure context and writeText rejects when the page is not
  // focused, so a failure shows the link itself to copy by hand.
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (copyState !== 'copied') return;
    const t = setTimeout(() => setCopyState('idle'), 2200);
    return () => clearTimeout(t);
  }, [copyState]);
  const copyLink = () => {
    const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!clip?.writeText) { setCopyState('failed'); return; }
    clip.writeText(eventUrl).then(() => setCopyState('copied'), () => setCopyState('failed'));
  };

  return (
    <>
    <div
      data-scene-ui={tone}
      style={vars}
      className="absolute inset-0 overflow-y-auto overflow-x-hidden bg-noir-900"
    >
      <FrontBackdrop theme={theme} replay={backdrop} border={config.scene?.border} photos={fieldPhotos} fresh={fresh} />
      {theme && backdrop.chip('fd-replay fixed right-2 top-[calc(env(safe-area-inset-top)+4px)] z-30')}
      <div className="relative z-10 mx-auto flex min-h-full w-full max-w-6xl flex-col px-4 sm:px-8 pt-safe-top [--safe-top:1.25rem] pb-safe-bottom [--safe-bottom:0.75rem] lg:[--safe-top:1.5rem] lg:[--safe-bottom:1rem]">

        {(fromLanding || isPrivateTry(eventId)) && (
          <p role="status" className="sc-glass mb-3 rounded-2xl px-4 py-2.5 text-center font-sans text-[13px] leading-snug sc-ink lg:text-[14px]">
            {fromLanding ? 'Oh, you scanned it for real. Thanks for trying it out! ' : ''}
            Step into the booth, then watch your shot land on the wall. It’s private: only you see your photos, and they stay on this phone.
          </p>
        )}

        {/* Phones: name, prints (whatever height is left), the button, one
            bar. Desktop: the words, the button and the panel beside the
            prints. One screen either way, nothing to scroll. */}
        <main className="flex flex-1 flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:grid-rows-[1fr_auto_auto_1fr] lg:gap-x-12 lg:gap-y-0">
          <section className="fd-name flex min-w-0 flex-col items-center text-center animate-rise-in lg:col-start-1 lg:row-start-2 lg:items-start lg:text-left">
            {/* What this is, before anything else: a virtual booth on the
                guest's own phone, not a physical one (Dapo, 2026-11-25). */}
            <p className="font-sans text-[13px] font-medium sc-muted [@media(max-height:680px)]:hidden sm:text-[16px] lg:text-[18px]">{BOOTH_KIND}</p>
            <h1 className={frontNameClass(config.copy.fullName)}>{config.copy.fullName}</h1>
            {config.copy.tagline && (
              <p className="sc-tagline mt-2 line-clamp-2 max-w-[44ch] text-balance font-sans text-[15px] leading-snug sc-muted sm:text-[17px] lg:mt-4 lg:text-[clamp(16px,1.45vw,20px)]">{config.copy.tagline}</p>
            )}
          </section>

          <div className="relative min-h-[215px] flex-1 lg:col-start-2 lg:row-span-4 lg:row-start-1 lg:my-4">
            <PrintDeck prints={prints} to={`${basePath}/booth`} linkState={FROM_WELCOME_STATE} />
          </div>

          <section className="mx-auto flex w-full max-w-[640px] flex-col gap-3 animate-rise-in lg:col-start-1 lg:row-start-3 lg:mx-0 lg:mt-[clamp(18px,3.6vh,36px)] lg:gap-[clamp(14px,2.4vh,24px)]">
            {/* The booth skips its own "Step inside" splash for this tap, so
                the camera line that splash carries is in the footer here. */}
            <FrontCta to={`${basePath}/booth`} linkState={FROM_WELCOME_STATE}>Step into the booth</FrontCta>

            {/* Phones: everything else in one bar; the album opens a sheet. */}
            <FrontBar
              phoneOnly
              links={album.eligible ? [...links, { icon: Mail, short: 'Album', title: 'Get every photo by email', onClick: () => setAlbumOpen(true) }] : links}
            />

            {/* Tablets and up: one panel. The code is for the phones in the
                room, so it never shows on a phone. */}
            <div className="sc-glass fd-panel hidden sm:block">
              <div className="flex items-stretch gap-5">
                <div className="flex shrink-0 flex-col items-center gap-1">
                  <div className="rounded-[16px] bg-white p-2.5">
                    {/* Sized in CSS (the SVG scales from its viewBox): it
                        grows with the screen height (Dapo, 2026-12-13). */}
                    <QRCodeSVG value={eventUrl} size={132} className="block h-auto w-[148px] lg:w-[clamp(112px,calc(100dvh-740px),240px)]" bgColor="#FFFFFF" fgColor={theme ? (config.themeVars?.['--color-brand-bg'] ?? '#1A1740') : '#1A1740'} level="M" title="QR code for this event page" />
                  </div>
                  <button type="button" onClick={copyLink} className="fd-copy pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-3 font-sans text-[14px] font-medium sc-ink">
                    {copyState === 'copied' ? <Check className="h-4 w-4" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />}
                    {copyState === 'copied' ? 'Link copied' : 'Scan or copy link'}
                  </button>
                  <span className="sr-only" aria-live="polite">{copyState === 'copied' ? 'Link copied' : ''}</span>
                </div>
                <nav aria-label="More to do here" className="flex min-w-0 flex-1 flex-col">
                  {links.map((l) => (
                    <Link key={l.short} to={l.to ?? ''} className="fd-row pressable">
                      <l.icon aria-hidden />
                      <span className="truncate">{l.title}</span>
                      <ChevronRight aria-hidden />
                    </Link>
                  ))}
                </nav>
              </div>
              {copyState === 'failed' && (
                <p className="mt-2 select-all break-all font-sans text-[12px] leading-snug sc-muted">{eventUrl}</p>
              )}
              {album.eligible && (
                <div className="fd-album mt-3 border-t border-[color:var(--sc-hair)] pt-4">
                  <AlbumOptIn surface="welcome" look="scene" inline className="w-full" />
                </div>
              )}
            </div>
          </section>
        </main>

        <footer className="mt-3 flex items-center gap-2 lg:mt-2 lg:justify-between lg:gap-8">
          <div className="min-w-0 flex-1 lg:max-w-[760px] [&_p]:max-w-none [&_p]:text-[11px] [&_p]:leading-snug sm:[&_p]:text-[12px] sm:[&_p]:leading-relaxed">
            <PrivacyLine />
          </div>
          {slug !== null && (
            <ReportIssueButton
              label="Report a problem"
              iconSize={16}
              prefill={{ source: 'guest_booth', eventSlug: slug }}
              // Phones: the lifebuoy alone (its aria-label names it), so the
              // privacy line keeps the width.
              className="pressable flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 font-sans text-[13px] sc-faint hover:underline [&>span]:hidden sm:justify-start sm:[&>span]:inline"
            />
          )}
        </footer>
      </div>
    </div>

      <div data-scene-ui={tone} style={vars} className="contents">
      <AnimatePresence>
        {albumOpen && (
          <ResponsiveSheet
            label="Get every photo by email"
            tone={tone}
            onClose={() => { setAlbumOpen(false); album.recheck(); }}
          >
            <div className="px-4 pb-4 sm:p-5">
              <AlbumOptIn surface="welcome" look="scene" className="w-full" />
            </div>
          </ResponsiveSheet>
        )}
      </AnimatePresence>
      </div>
    </>
  );
}

function LegacyGuestWelcome() {
  const { config, basePath } = useEvent();
  /** Arrived from the landing page's real QR code (its Easter egg): say hello. */
  const fromLanding = new URLSearchParams(useLocation().search).get('from') === 'beamy-qr';
  const { videoEnabled } = useEntitlements();
  const {
    wallSettings, fetchWallSettings,
    posts, fetchPosts,
    challenges, challengesLoaded, fetchChallenges,
  } = useStore();
  useEffect(() => {
    fetchWallSettings();
    // Powers the live "N moments so far" line under the booth CTA.
    void fetchPosts();
  }, [fetchWallSettings, fetchPosts]);
  useEffect(() => {
    if (!challengesLoaded) void fetchChallenges(true);
  }, [challengesLoaded, fetchChallenges]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const eventUrl = `${origin}${basePath || ''}/welcome`;
  /** Same gate as GuestNav: the setting must not be off AND the event must
   *  actually have authored, active challenges — never a door to an empty room. */
  const hasChallenges =
    wallSettings.showChallenges !== false && challenges.some((c) => c.active);
  /** `/e/<slug>` → slug; only platform events have a support desk. */
  const slug = /^\/e\/([^/]+)/.exec(basePath)?.[1] ?? null;

  const actions = [
    {
      to: `${basePath}/wall`,
      icon: Images,
      title: 'Live Photo Wall',
      blurb: 'Watch everyone’s moments appear on the big screen in real time.',
    },
    {
      // The one thing a guest comes BACK for. /e/:slug/me was reachable only
      // from inside the review panel and the send-off screen, i.e. only in the
      // ~30 seconds after taking a shot — so a guest who closed the tab and
      // returned later had no route to their own photos from the hub at all.
      to: `${basePath}/me`,
      icon: Album,
      // Same capability as the booth sentence below: a photos-only plan must
      // not promise videos (legacy resolves video on → the old title).
      title: videoEnabled ? 'My Photos & Videos' : 'My Photos',
      blurb: 'Everything you’ve taken here — save it, share it, or send more.',
    },
    {
      to: `${basePath}/upload`,
      icon: UploadCloud,
      title: 'Share a Photo',
      blurb: 'Already took one? Send any photo from your camera roll to the wall.',
    },
    ...(hasChallenges
      ? [{
          to: `${basePath}/challenges`,
          icon: Trophy,
          title: 'Photo Challenges',
          blurb: 'Complete the event’s photo missions — every shot counts.',
        }]
      : []),
  ];

  return (
    <div className="absolute inset-0 overflow-y-auto bg-noir-900">
      <EventBackground density={40} sparkle={0.6} />
      <div className="relative z-10 max-w-md mx-auto px-5 pt-safe-top [--safe-top:2.5rem] pb-safe-bottom [--safe-bottom:3.5rem] flex flex-col items-center gap-7">

        {fromLanding && (
          <p role="status" className="w-full glass rounded-2xl px-4 py-3 text-center font-sans text-[13px] leading-relaxed text-ivory">
            Oh, you scanned it for real. Thanks for trying it out! This is a live demo event: step into the booth, then watch your shot land on the wall.
          </p>
        )}

        <div className="flex flex-col items-center gap-3 text-center animate-rise-in">
          <Emblem size={56} className="drop-shadow-[0_0_14px_rgba(var(--accent-rgb),0.4)]" />
          <div>
            <p className="font-label uppercase tracking-luxe text-[10px] text-champagne/50">Welcome to</p>
            <h1 className="mt-1 font-serif text-3xl leading-tight text-foil-static">{config.copy.fullName}</h1>
            {config.copy.tagline && (
              <p className="mt-1.5 font-sans text-[13px] text-champagne/60">{config.copy.tagline}</p>
            )}
          </div>
          <p className="font-sans text-[13px] leading-relaxed text-champagne/70 max-w-xs">
            {/* Generated/host-edited intro (DB events with config.copy.welcomeIntro);
                legacy coded events have no such key and keep the exact literal. */}
            {typeof config.copy.welcomeIntro === 'string' && config.copy.welcomeIntro.trim() !== '' ? (
              config.copy.welcomeIntro
            ) : (
              <>
                This event has its own AR photo booth and live photo wall — everything runs
                right here in your browser. No app to install.
              </>
            )}
          </p>
        </div>

        {/* THE thing to do here — one big primary door into the booth, with a
            live pulse of the room underneath it. */}
        <div className="w-full flex flex-col gap-2">
          <Link
            to={`${basePath}/booth`}
            className="pressable w-full bg-foil text-[color:var(--on-accent)] rounded-2xl px-5 py-4 flex items-center justify-center gap-3 glow-accent font-label uppercase tracking-luxe text-[12px] font-bold active:scale-[0.99] transition-all"
          >
            <Camera className="w-5 h-5" />
            Step into the AR Photo Booth
          </Link>
          <p className="text-center font-sans text-[12.5px] text-champagne/70">
            {/* Same capability the booth reads (Booth.tsx videoAllowed): a
                photos-only plan must not promise video. Legacy sites resolve
                LEGACY_ENTITLEMENTS (video on), so their copy is unchanged. */}
            {videoEnabled
              ? <>Try on frames, props, face paint &amp; effects — snap a photo or video.</>
              : <>Try on frames, props, face paint &amp; effects — and snap a photo.</>}
            {posts.length > 0 && (
              <>
                {' '}
                <span className="text-[color:var(--color-accent)]">
                  {posts.length} {posts.length === 1 ? 'moment' : 'moments'} on the wall so far.
                </span>
              </>
            )}
          </p>
        </div>

        <div className="w-full flex flex-col gap-3">
          {actions.map((a) => (
            <Link
              key={a.to}
              to={a.to}
              className="group flex items-center gap-4 glass rounded-2xl p-4 border border-transparent hover:border-gold-400/30 transition-all active:scale-[0.99]"
            >
              <div className="w-11 h-11 shrink-0 rounded-full bg-foil glow-accent flex items-center justify-center">
                <a.icon className="w-5 h-5 text-noir-900" />
              </div>
              <div className="min-w-0">
                <p className="font-label uppercase tracking-wide text-[11px] text-ivory group-hover:text-gold-300 transition-colors">{a.title}</p>
                <p className="mt-0.5 font-sans text-[12.5px] leading-snug text-champagne/70">{a.blurb}</p>
              </div>
            </Link>
          ))}
        </div>

        <div className="w-full glass rounded-2xl p-5 flex items-center gap-4">
          <div className="rounded-xl p-2 bg-ivory/95 shrink-0">
            <QRCodeSVG value={eventUrl} size={92} bgColor="#faf6ef" fgColor="#1a1108" level="M" />
          </div>
          <div className="min-w-0">
            <p className="font-label uppercase tracking-wide text-[10px] text-champagne/70">Bring a friend in</p>
            <p className="mt-1 font-sans text-[12.5px] leading-relaxed text-champagne/70">
              Have them point their camera at this code — it opens this page on their phone.
            </p>
          </div>
        </div>

        {/* Footer — a quiet human way out when something's broken. Only
            platform events have a support desk (same gate as BoothTopBar). */}
        {slug !== null && (
          <ReportIssueButton
            label="Something not working? Report a problem"
            iconSize={13}
            prefill={{ source: 'guest_booth', eventSlug: slug }}
            className="pressable flex min-h-11 items-center gap-2 font-label uppercase tracking-luxe text-[10px] text-champagne/45 hover:text-ivory transition-colors"
          />
        )}

      </div>
    </div>
  );
}
