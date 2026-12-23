/**
 * Booth entrance. Gates the camera start behind a tap (more reliable on iOS,
 * and a more magical arrival than jumping straight to a permission prompt).
 *
 * The hero sits inside an ornate card with an animated accent sheen border that
 * slowly sweeps light around the frame — a premium, magical first impression.
 */
import { useEffect, useMemo, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Album, Camera, Globe2, Images } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Wordmark } from '../ui/EventLogo';
import GoldFrameCard from '../ui/GoldFrameCard';
import { MediaStackIcon } from '../ui/MediaIcons';
import { useEvent } from '../../events/EventContext';
import { useStore } from '../../store';
import { resolveScene } from '../../lib/sceneThemes';
import { themeTone } from '../../lib/themePacks';
import { WALL_FIELD_SAMPLES } from '../theme/samplePhotos';
import { frontNameClass, FrontBackdrop, FrontBar, FrontCta, type FrontLink } from '../theme/FrontDoor';
import PrintDeck from '../theme/PrintDeck';
import { hasThemeBackdrop, useBackdropReplay } from '../theme/ThemePackBackdrop';
import { usePrintDeck } from '../theme/useBoothShot';
import { wallFieldPhotos } from '../../lib/scenePage';
import { BOOTH_KIND } from '../../lib/boothPitch';
import { isPrivateTry } from '../../lib/privateTry';
import { mapHref } from '../../lib/guestFlow';

/** Platform legal routes (/privacy, /terms) only exist in runtime multi-tenant
 *  builds — legacy single-event builds (VITE_EVENT set) keep their microcopy
 *  byte-identical and never link to a route that would redirect to "/". */
const IS_LEGACY_BUILD = (((import.meta.env.VITE_EVENT as string | undefined) ?? '')).trim() !== '';

/** Platform events get the scene-dressed splash; coded legacy events keep
 *  the gold-framed card below exactly as it shipped. */
export default function Welcome(props: { onStart: () => void }) {
  const { source } = useEvent();
  return source === 'db' ? <SceneWelcome {...props} /> : <LegacyWelcome {...props} />;
}

/**
 * The booth's front door on a platform event: the same calm page as the
 * welcome screen (theme/FrontDoor), down to one thing to do. The event's name,
 * a deck of prints from its booth, "Step inside", and two quiet ways out.
 * Everything follows the event's own theme; there are no splash-only settings.
 */
function SceneWelcome({ onStart }: { onStart: () => void }) {
  const reduced = useReducedMotion() ?? false;
  const { basePath, config, source, eventId } = useEvent();
  const eventName = useStore((s) => s.copy.eventName);
  const posts = useStore((s) => s.posts);
  const postsLoaded = useStore((s) => s.postsLoaded);
  const fetchPosts = useStore((s) => s.fetchPosts);
  useEffect(() => {
    if (!postsLoaded) void fetchPosts();
  }, [postsLoaded, fetchPosts]);
  const theme = source === 'db' && hasThemeBackdrop(config.theme) ? config.theme : undefined;
  const backdrop = useBackdropReplay();
  const scene = !theme && config.scene ? resolveScene(config.scene) : null;
  const tone = themeTone(theme) ?? scene?.tone ?? 'dark';
  const vars = { '--sc-accent': scene?.accent ?? 'var(--color-accent)' } as CSSProperties;
  const wallPhotos = useMemo(() => wallFieldPhotos(posts), [posts]);
  // Until the first photo lands the wall shows stand-ins, never bare glass.
  const fieldPhotos = wallPhotos.length > 0 ? wallPhotos : WALL_FIELD_SAMPLES;
  const prints = usePrintDeck();
  // Map events (Wanderwall): the map is this event's wall.
  const map = config.mapEnabled === true;
  // Ways out before the camera, so this gate is never a dead end.
  const links: FrontLink[] = [
    map
      ? { icon: Globe2, short: 'See the map', title: 'See the map', to: mapHref(eventId, config.mapWall) }
      : { icon: Images, short: 'See the live wall', title: 'See the live wall', to: `${basePath}/wall` },
    { icon: Album, short: 'My photos', title: 'My photos', to: `${basePath}/me` },
  ];
  const at = (delay: number) => ({
    initial: { opacity: 0, y: reduced ? 0 : 12 },
    animate: { opacity: 1, y: 0 },
    transition: reduced ? { duration: 0.2 } : { delay, duration: 0.6, ease: [0.16, 1, 0.3, 1] as const },
  });
  return (
    <motion.div
      data-scene-ui={tone}
      style={vars}
      className="absolute inset-0 z-40 overflow-hidden bg-noir-900"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      {/* Opaque and full-bleed, so the booth's stage box never shows through. */}
      <FrontBackdrop theme={theme} replay={backdrop} border={config.scene?.border} photos={fieldPhotos} fresh={NO_FRESH} />
      {theme && backdrop.chip('fd-replay absolute right-2 top-[calc(env(safe-area-inset-top)+4px)] z-50')}

      <div className="relative z-40 h-full overflow-y-auto overflow-x-hidden">
        {/* Phones: name, prints (the height left over), button, ways out.
            Desktop: the words and the button beside the prints. */}
        <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-4 px-5 pt-safe-top pb-safe-bottom [--safe-top:1.25rem] [--safe-bottom:0.75rem] sm:px-10 lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:grid-rows-[1fr_auto_auto_1fr] lg:gap-x-12 lg:gap-y-0 lg:[--safe-top:2rem] lg:[--safe-bottom:1.75rem]">
          <motion.div className="flex min-w-0 flex-col items-center text-center lg:col-start-1 lg:row-start-2 lg:items-start lg:text-left" {...at(0.04)}>
            <p className="font-sans text-[13px] font-medium sc-muted sm:text-[16px] lg:text-[18px]">{BOOTH_KIND}</p>
            <h1 className={frontNameClass(eventName)}>{eventName}</h1>
          </motion.div>

          <div className="relative min-h-[300px] flex-1 lg:col-start-2 lg:row-span-4 lg:row-start-1 lg:my-6">
            <PrintDeck prints={prints} onOpen={onStart} />
          </div>

          <motion.div className="mx-auto flex w-full max-w-[420px] flex-col gap-3 lg:col-start-1 lg:row-start-3 lg:mx-0 lg:mt-10" {...at(0.16)}>
            <FrontCta onClick={onStart}>Step inside</FrontCta>
            <FrontBar links={links} />
            <div className="text-center lg:mt-2 lg:text-left [&_p]:max-w-none [&_p]:text-[11px] [&_p]:leading-snug sm:[&_p]:text-[12px]">
              <PrivacyLine />
            </div>
          </motion.div>
        </div>
      </div>
    </motion.div>
  );
}

const NO_FRESH: ReadonlySet<string> = new Set();

/** The pre-camera disclosure — same promise as the original card, plus where a
 *  sent photo goes. Platform events only (this splash is the `source === 'db'`
 *  one): a sent photo plays on the projector wall AND in the public post-event
 *  album at /r/<slug>, which anyone holding the link can open — guests should
 *  hear that before their first shot, not discover it afterwards. Also shown
 *  by the welcome page beside its booth CTA, which skips this splash. */
/** The private demo's promise, said once on the welcome page and the booth. */
export const PRIVATE_TRY_LINE =
  'This is a private demo. Your photos stay on this phone, nobody else sees them, and they are gone when you close the page.';

export function PrivacyLine() {
  const { eventId } = useEvent();
  if (!IS_LEGACY_BUILD && isPrivateTry(eventId)) {
    // The private demo (lib/privateTry): nothing leaves the phone at all.
    return (
      <p className="sc-privacy max-w-[40ch] font-sans text-[12px] leading-relaxed sc-faint">
        {PRIVATE_TRY_LINE}{' '}
        <Link to="/privacy" className="underline underline-offset-2 sc-muted">
          Privacy policy
        </Link>
        .
      </p>
    );
  }
  return (
    <p className="sc-privacy max-w-[40ch] font-sans text-[12px] leading-relaxed sc-faint">
      {/* The same promise in fewer words on the platform (2026-12-12, so the
          welcome page fits a phone without scrolling); legacy keeps its line. */}
      {IS_LEGACY_BUILD
        ? 'The camera runs on your device. Your photo only leaves it when you send it to the wall.'
        : 'Nothing leaves your phone until you send it.'}
      {!IS_LEGACY_BUILD && (
        <>
          {' '}Sent photos show on the big screen and in the event’s online album, open to anyone with the link.
          {' '}By continuing you agree to our{' '}
          <Link to="/privacy" className="underline underline-offset-2 sc-muted">
            privacy policy
          </Link>
          .
        </>
      )}
    </p>
  );
}

function LegacyWelcome({ onStart }: { onStart: () => void }) {
  const reduced = useReducedMotion() ?? false;
  const { basePath } = useEvent();
  /* The staged reveal used to span ~1.85s, which read as an empty dark frame
     while it played. It now completes in ~0.7s (and is instant under
     prefers-reduced-motion), so the card never lingers half-built. */
  const at = (delay: number) =>
    reduced
      ? { delay: 0, duration: 0.2 }
      : { delay, duration: 0.55, ease: [0.16, 1, 0.3, 1] as const };
  return (
    <motion.div
      className="absolute inset-0 z-40 flex items-center justify-center px-5"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      {/* Themed ambience behind the card — the entrance previously sat on a
          flat near-black field, which guests read as a broken black box. */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(85% 60% at 50% 38%, rgba(var(--accent-rgb), 0.16), transparent 62%),' +
            'radial-gradient(120% 50% at 50% 112%, rgba(var(--accent-rgb), 0.10), transparent 65%)',
        }}
      />
      <motion.div
        className="relative w-full max-w-sm"
        initial={reduced ? { opacity: 0 } : { y: 20, opacity: 0, scale: 0.95 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        transition={{ duration: reduced ? 0.2 : 0.6, ease: [0.16, 1, 0.3, 1] }}
      >
        <GoldFrameCard>
          <motion.div
            initial={reduced ? { opacity: 0 } : { y: 14, opacity: 0, scale: 0.92 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            transition={at(0.08)}
          >
            <Wordmark size="lg" />
          </motion.div>

          <motion.p
            className="mt-7 max-w-xs font-serif italic text-lg text-brand-muted/80 leading-relaxed"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={at(0.2)}
          >
            Step into the booth and capture a moment to remember.
          </motion.p>

          <motion.button
            onClick={onStart}
            whileTap={{ scale: 0.96 }}
            className="mt-9 flex items-center gap-3 px-9 py-4 bg-foil text-[color:var(--on-accent)] rounded-full font-label uppercase tracking-luxe text-[11px] font-bold glow-accent animate-pulse-glow"
            initial={{ opacity: 0, y: reduced ? 0 : 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={at(0.32)}
          >
            <Camera className="w-4 h-4" />
            Step Inside
          </motion.button>

          {/* Ways out BEFORE the camera. This gate used to be a dead end: a
              guest who didn't want to turn a camera on had nowhere to go. */}
          <motion.div
            className="mt-4 flex items-center justify-center gap-5"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={at(0.38)}
          >
            <Link
              to={`${basePath}/wall`}
              className="pressable flex min-h-11 items-center gap-1.5 font-label uppercase tracking-luxe text-[10px] text-brand-muted/70 hover:text-brand-fg transition-colors"
            >
              <Images className="w-3.5 h-3.5" />
              See the live wall
            </Link>
            <Link
              to={`${basePath}/me`}
              className="pressable flex min-h-11 items-center gap-1.5 font-label uppercase tracking-luxe text-[10px] text-brand-muted/70 hover:text-brand-fg transition-colors"
            >
              <MediaStackIcon size={14} />
              My photos
            </Link>
          </motion.div>

          {/* The pre-camera disclosure. This was 8px uppercase at 30% opacity
              with 0.28em tracking — not a legible disclosure by any measure,
              on the one screen where a guest decides whether to turn on their
              camera. Now sentence case at a readable size and contrast.
              The claim itself was also softened from "only shared when you
              choose": on a photo challenge the shot is uploaded for an
              automatic check as soon as the guest presses send, so "leaves
              this device when you send it" is what actually happens. */}
          <motion.p
            className="mt-6 max-w-xs font-sans text-[13px] text-brand-muted/75 leading-relaxed"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={at(0.44)}
          >
            The camera runs on your device. Your photo only leaves it when you send it to the wall.
            {!IS_LEGACY_BUILD && (
              <>
                {' '}By continuing you agree to our{' '}
                <Link to="/privacy" className="underline underline-offset-2 text-brand-fg/80 hover:text-brand-fg">
                  privacy policy
                </Link>
                .
              </>
            )}
          </motion.p>
        </GoldFrameCard>
      </motion.div>
    </motion.div>
  );
}
