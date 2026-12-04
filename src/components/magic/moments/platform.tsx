/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Presentational pieces for this stream's moments, plus their gallery
 * samples (see ./types). Props only: no data hooks, no supabase.
 *
 * Stream "platform": pages outside any event (404, status screens of the
 * recap / card / reveal pages, the card contribution's thank-you). The crash
 * fallback and the route loader live in components/ui/ErrorBoundary (they
 * must paint with no provider and no lazy chunk); their samples are here.
 */
import { type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Heart, Home, LogIn } from 'lucide-react';
import { BEAMY_STILL, BeamyLoader, BeamyNote, kitMagic, LivelyBeamy, MagicCelebration, MagicScope, type KitMagic } from '../Magic';
import GoldFrameCard from '../../ui/GoldFrameCard';
import { CrashFallback, RouteLoading } from '../../ui/ErrorBoundary';
import AuthShell from '../../../pages/auth/AuthShell';
import { THEME_PALETTES } from '../../../lib/reveals/revealModel';
import '../../reveals/reveals.css';
import type { MagicSample } from './types';

/* ── Not found ───────────────────────────────────────────────────────── */

const nfPrimary =
  'flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-foil px-6 py-3 font-label uppercase tracking-luxe text-[11px] font-bold text-[color:var(--on-accent)] glow-accent transition active:scale-[0.98]';
const nfSecondary =
  'flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-6 py-3 font-label uppercase tracking-luxe text-[11px] font-semibold text-brand-fg transition hover:bg-white/[0.08]';

/** The 404 page: Beamy beside the card on desktop, above it on phones. */
export function NotFoundView({ pathname }: { pathname: string }) {
  return (
    <MagicScope field count={12} className="h-full w-full overflow-hidden app-bg">
      <main className="relative h-full w-full overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col items-center justify-center gap-6 px-4 py-10 lg:flex-row lg:gap-16">
          {/* Bigger on desktop: he holds the left half instead of a sea of background. */}
          <BeamyNote size="lg" line="I looked everywhere. Nothing!" className="lg:flex-1 lg:[&_img]:h-56" />
          <div className="w-full max-w-sm animate-rise-in lg:max-w-md">
            <div className="liquid-glass rounded-3xl px-7 py-10 text-center shadow-[0_24px_90px_rgba(0,0,0,0.45)]">
              <Link to="/" className="block font-serif text-4xl font-semibold tracking-wide text-foil-static">
                Beamwall
              </Link>
              <p className="mt-6 font-label uppercase tracking-luxe text-[10px] text-brand-muted/80">Error 404</p>
              <h1 className="mt-2 font-serif text-2xl text-brand-fg">We can’t find that page</h1>
              <p className="mt-3 break-words text-sm leading-relaxed text-brand-muted">
                Nothing lives at <span className="font-mono text-[12px] text-brand-fg/90">{pathname}</span>. It may have
                moved, or the address has a typo.
              </p>
              <p className="mt-3 text-sm leading-relaxed text-brand-muted">
                Looking for an event’s photo booth? Scan its QR code again, or ask the host for the link.
              </p>
              <nav aria-label="Ways on" className="mt-8 flex flex-col gap-3">
                <Link to="/" className={nfPrimary}>
                  <Home className="h-4 w-4" aria-hidden />
                  Go to the homepage
                </Link>
                <Link to="/guides" className={nfSecondary}>
                  <BookOpen className="h-4 w-4" aria-hidden />
                  Browse the guides
                </Link>
                <Link to="/login" className={nfSecondary}>
                  <LogIn className="h-4 w-4" aria-hidden />
                  Sign in
                </Link>
              </nav>
            </div>
          </div>
        </div>
      </main>
    </MagicScope>
  );
}

/* ── Status screens (recap, card viewer) ─────────────────────────────── */

/**
 * A full-page wait or "not here" state: Beamy over a quiet field instead of
 * an empty ring that read as a stuck loader. Loading = Beamy bobbing over a
 * pulsing glow; anything else = Beamy with a bubble beside the words on
 * desktop. `magic` = the event's, once it is known.
 */
export function StatusScreen({ eyebrow, title, body, line, loading = false, magic, onRetry }: {
  eyebrow?: string;
  title: string;
  body?: string;
  /** Beamy's bubble (not while loading). */
  line?: string;
  loading?: boolean;
  magic?: KitMagic;
  onRetry?: () => void;
}) {
  return (
    <div className="absolute inset-0 overflow-y-auto app-bg">
      <MagicScope magic={magic} field count={12} className="flex min-h-full flex-col">
        <div
          className={`relative mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center gap-5 px-6 py-10 text-center ${
            loading ? '' : 'lg:flex-row lg:gap-14 lg:text-left'
          }`}
        >
          {loading ? <BeamyLoader size="lg" label={eyebrow ?? 'Loading…'} /> : <BeamyNote size="lg" line={line} />}
          <div className={`flex max-w-sm flex-col items-center gap-3 animate-rise-in ${loading ? '' : 'lg:items-start'}`}>
            {!loading && eyebrow !== undefined && (
              <p className="font-label uppercase tracking-luxe text-[10px] text-brand-muted/80">{eyebrow}</p>
            )}
            <h1 className="font-serif italic text-3xl text-foil-static">{title}</h1>
            {body !== undefined && <p className="font-sans text-sm leading-relaxed text-brand-muted">{body}</p>}
            {onRetry !== undefined && (
              <button
                type="button"
                onClick={onRetry}
                className="mt-2 min-h-11 rounded-full bg-foil px-6 font-label uppercase tracking-luxe text-[11px] text-[color:var(--on-accent)]"
              >
                Try again
              </button>
            )}
          </div>
        </div>
      </MagicScope>
    </div>
  );
}

/** The recap album with no photos: Beamy points at the phone they used. Text inherits the keepsake ink. */
export function RecapEmpty({ magic }: { magic?: KitMagic }) {
  return (
    <MagicScope magic={magic} className="mx-auto w-full max-w-2xl">
      <BeamyNote
        layout="row"
        line="Took photos? Check the phone you used!"
        body="No photos made it to the wall at this one. If you were there and took some on the booth, they are still saved on the device you took them with."
      />
    </MagicScope>
  );
}

/* ── Card contribution sent ──────────────────────────────────────────── */

/** The thank-you after a guest adds to a card: a one-shot burst in the card's colours. */
export function ContributionDone({ recipient, magic, fire, onAddAnother }: {
  recipient: string;
  magic?: KitMagic;
  /** Each new truthy value plays the burst once. */
  fire: number | string;
  onAddAnother: () => void;
}) {
  return (
    <>
      <MagicCelebration fire={fire} magic={magic} line="Sent with love! Thank you." />
      <GoldFrameCard contentClassName="px-8 py-12">
        <div className="w-14 h-14 rounded-full bg-foil glow-accent flex items-center justify-center">
          <Heart className="w-6 h-6 text-[color:var(--on-accent)]" />
        </div>
        <h1 className="mt-5 font-serif italic text-3xl text-foil-static">Beautifully done</h1>
        <p className="mt-3 font-sans text-sm text-brand-muted/70 leading-relaxed">
          Your message is on its way to {recipient}.
        </p>
        <button
          onClick={onAddAnother}
          className="mt-7 min-h-11 rounded-full liquid-glass-raised px-6 py-2.5 font-label uppercase tracking-luxe text-[10px] text-brand-fg transition"
        >
          Add another
        </button>
      </GoldFrameCard>
    </>
  );
}

/* ── Reveal states ───────────────────────────────────────────────────── */

export type RevealStatusKind = 'loading' | 'missing' | 'failed';

/**
 * Beamy and a bubble inside the reveal's own styling. The bubble is a <span>:
 * reveals.css paints every `.rv-state p` muted, which would grey it out.
 */
function RevealBeamy({ line }: { line?: string }) {
  return (
    <MagicScope className="flex flex-col items-center">
      {line && <span className="qc-bubble relative mb-3 block max-w-[260px] text-center !text-[14px]" aria-hidden>{line}</span>}
      <BeamyNote size="md" />
    </MagicScope>
  );
}

/** The reveal page before its doc is ready: fetching, gone, or unreachable. */
export function RevealStatus({ kind, onRetry, contained = false }: {
  kind: RevealStatusKind;
  onRetry: () => void;
  /** Gallery only: stay inside the box (.rv-root is fixed to the viewport). */
  contained?: boolean;
}) {
  const p = THEME_PALETTES.periwinkle;
  const style = {
    '--rv-bg-top': p.bgTop, '--rv-bg-bottom': p.bgBottom, '--rv-panel': p.panel, '--rv-fg': p.fg,
    '--rv-muted': p.muted, '--rv-accent': p.accent, '--rv-on-accent': p.onAccent, '--rv-core': p.core,
    ...(contained ? { position: 'absolute' } : {}),
  } as CSSProperties;
  return (
    <div className="rv-root" data-platform data-brand="2" style={style}>
      <div className="rv-state">
        {kind === 'loading' && (
          <div className="rv-state-box" role="status" aria-live="polite">
            <RevealBeamy />
            <p>Beamy is fetching your reveal...</p>
          </div>
        )}
        {kind === 'missing' && (
          <div className="rv-state-box">
            <RevealBeamy line="Back in my box it went. Sorry!" />
            <h1 className="rv-display">This reveal has gone back in its box</h1>
            <p>The link may be old, or it was taken down. There is plenty more to see on Beamwall.</p>
            <Link to="/" className="rv-chipbtn rv-focus">Go to Beamwall</Link>
          </div>
        )}
        {kind === 'failed' && (
          <div className="rv-state-box" role="alert">
            <RevealBeamy line="I can’t get through right now." />
            <h1 className="rv-display">We could not reach Beamy</h1>
            <p>Check your connection and try again.</p>
            <button type="button" className="rv-chipbtn rv-focus" onClick={onRetry}>Try again</button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Gallery ─────────────────────────────────────────────────────────── */

const noop = () => {};
const MAILTO = 'mailto:support@example.com';

/** A fixed-height box for page-sized samples (they fill their parent). */
function Page({ children, h = 'h-[640px]' }: { children: ReactNode; h?: string }) {
  return <div className={`relative w-full overflow-hidden rounded-2xl ${h}`}>{children}</div>;
}

function SampleCard({ title }: { title: string }) {
  return (
    <div className="glass-strong rounded-3xl px-6 py-7 text-center shadow-[0_24px_90px_rgba(0,0,0,0.6)] sm:px-8 sm:py-10">
      <p className="font-serif text-4xl font-semibold tracking-wide text-foil-static">Beamwall</p>
      <h2 className="mt-6 font-serif text-2xl text-brand-fg">{title}</h2>
      <p className="mt-3 text-sm leading-relaxed text-brand-muted/80">Sample card: the real page keeps its own copy and resend button.</p>
    </div>
  );
}

/** Beamy's four idle antics side by side, each in its own theme's colours. */
const ANTIC_KITS: readonly { label: string; does: string; pack: string | null }[] = [
  { label: 'Christmas', does: 'catches snowflakes', pack: 'christmas-village' },
  { label: 'Wedding', does: 'tosses petals', pack: 'garden-romance' },
  { label: 'Birthday', does: 'juggles confetti', pack: 'balloon-party' },
  { label: 'Holiday party and Beamwall', does: 'twirls with sparkles', pack: 'midnight-sparkle' },
];

function BeamyAntics() {
  return (
    <div className="grid w-full grid-cols-2 gap-4 lg:grid-cols-4">
      {ANTIC_KITS.map((k) => {
        const m = kitMagic({ pack: k.pack });
        return (
          <MagicScope key={k.label} magic={m} className="flex flex-col items-center overflow-hidden rounded-2xl bg-black/35 px-3 pb-4 pt-14">
            <LivelyBeamy pace range="34%" glow={<div className="qc-beamy-glow" aria-hidden />}>
              <img src={BEAMY_STILL} alt="" aria-hidden width={360} height={330} className="qc-beamy relative h-24 w-auto sm:h-32" />
            </LivelyBeamy>
            <p className="mt-4 text-center text-sm font-semibold text-white">{k.label}</p>
            <p className="text-center text-xs text-white/70">He {k.does}</p>
          </MagicScope>
        );
      })}
    </div>
  );
}

export const SAMPLES: MagicSample[] = [
  {
    id: 'beamy-antics',
    title: 'Beamy’s idle antics, one per theme',
    where: 'everywhere Beamy appears; he also paces on the waiting live wall',
    audience: 'everyone',
    full: true,
    render: () => <BeamyAntics />,
  },
  {
    id: 'crash-full',
    title: 'App crash, full screen',
    where: 'any platform page (root error boundary)',
    audience: 'everyone',
    full: true,
    render: () => (
      <Page>
        <CrashFallback label="app" fullScreen contained onRetry={noop} onReport={noop} mailtoHref={MAILTO} />
      </Page>
    ),
  },
  {
    id: 'crash-inline',
    title: 'A panel crashed (inline)',
    where: '3D view, preview, QR code',
    audience: 'everyone',
    render: () => (
      <Page h="h-[340px]">
        <CrashFallback label="3D view" onRetry={noop} onReport={noop} mailtoHref={MAILTO} />
      </Page>
    ),
  },
  {
    id: 'route-loading',
    title: 'Page loading (after a beat)',
    where: 'every lazy platform route (not /e/**)',
    audience: 'everyone',
    render: (ctx) => (
      <Page h="h-[340px]">
        <RouteLoading key={ctx.replay} contained />
      </Page>
    ),
  },
  {
    id: 'not-found',
    title: 'Page not found',
    where: 'any unknown address',
    audience: 'everyone',
    full: true,
    render: () => (
      <Page h="h-[760px]">
        <NotFoundView pathname="/this-page-does-not-exist" />
      </Page>
    ),
  },
  {
    id: 'signup-sent',
    title: 'Sign up sent: check your email',
    where: '/signup',
    audience: 'host',
    full: true,
    render: (ctx) => (
      <Page h="h-[680px]">
        <AuthShell key={ctx.replay} page="signup" moment="signupSent">
          <SampleCard title="Check your email" />
        </AuthShell>
      </Page>
    ),
  },
  {
    id: 'reset-sent',
    title: 'Password reset sent',
    where: '/forgot-password',
    audience: 'host',
    full: true,
    render: (ctx) => (
      <Page h="h-[680px]">
        <AuthShell key={ctx.replay} page="reset" moment="resetSent">
          <SampleCard title="Check your email" />
        </AuthShell>
      </Page>
    ),
  },
  {
    id: 'recap-loading',
    title: 'Album opening',
    where: '/r/:slug',
    audience: 'guest',
    render: () => (
      <Page h="h-[420px]">
        <StatusScreen loading eyebrow="Event album" title="Opening the album…" />
      </Page>
    ),
  },
  {
    id: 'recap-not-ready',
    title: 'Album not ready yet',
    where: '/r/:slug (event still a draft)',
    audience: 'guest',
    render: (ctx) => (
      <Page h="h-[480px]">
        <StatusScreen
          magic={ctx.magic}
          eyebrow="Sam and Alex’s wedding"
          title="This album isn’t ready yet"
          line="Not yet! The party comes first."
          body="The host is still setting this event up. Once the night has happened, this link is where the photos live."
        />
      </Page>
    ),
  },
  {
    id: 'recap-missing',
    title: 'No album at this link',
    where: '/r/:slug',
    audience: 'guest',
    render: () => (
      <Page h="h-[480px]">
        <StatusScreen
          eyebrow="Event album"
          title="No album here"
          line="I checked twice. No album at this link."
          body="We couldn’t find an event at this address. Double-check the link you were given."
        />
      </Page>
    ),
  },
  {
    id: 'recap-empty',
    title: 'Album with no photos',
    where: '/r/:slug',
    audience: 'guest',
    // On the album's own keepsake surface (the default "midnight" palette).
    render: (ctx) => (
      <div className="rounded-2xl px-5 py-10" style={{ background: '#07060f', color: '#f5f3ff' }}>
        <RecapEmpty magic={ctx.magic} />
      </div>
    ),
  },
  {
    id: 'card-loading',
    title: 'Card opening',
    where: '/c/:publicId',
    audience: 'guest',
    render: () => (
      <Page h="h-[420px]">
        <StatusScreen loading title="Opening your card…" />
      </Page>
    ),
  },
  {
    id: 'card-missing',
    title: 'Card not available',
    where: '/c/:publicId',
    audience: 'guest',
    render: () => (
      <Page h="h-[480px]">
        <StatusScreen
          title="This card isn't available"
          line="Hmm, this card isn’t here."
          body="It may not be published yet, or the link is incorrect. Double-check the link you were given."
        />
      </Page>
    ),
  },
  {
    id: 'card-contributed',
    title: 'Added to a card (tap Replay)',
    where: '/c/:publicId/contribute',
    audience: 'guest',
    render: (ctx) => (
      <div className="mx-auto w-full max-w-md">
        <ContributionDone recipient="Grandma Rose" magic={ctx.magic} fire={ctx.replay} onAddAnother={noop} />
      </div>
    ),
  },
  {
    id: 'reveal-loading',
    title: 'Reveal: fetching',
    where: '/reveal/:slug',
    audience: 'everyone',
    render: () => (
      <Page h="h-[420px]">
        <RevealStatus kind="loading" onRetry={noop} contained />
      </Page>
    ),
  },
  {
    id: 'reveal-missing',
    title: 'Reveal: gone back in its box',
    where: '/reveal/:slug',
    audience: 'everyone',
    render: () => (
      <Page h="h-[520px]">
        <RevealStatus kind="missing" onRetry={noop} contained />
      </Page>
    ),
  },
  {
    id: 'reveal-failed',
    title: 'Reveal: could not reach it',
    where: '/reveal/:slug',
    audience: 'everyone',
    render: () => (
      <Page h="h-[480px]">
        <RevealStatus kind="failed" onRetry={noop} contained />
      </Page>
    ),
  },
  {
    id: 'qr-loading',
    title: 'QR card generator loading',
    where: '/host/events/:id/qr-cards',
    audience: 'host',
    render: () => (
      <div className="grid min-h-[260px] place-items-center">
        <MagicScope><BeamyLoader size="md" label="Loading" /></MagicScope>
      </div>
    ),
  },
];
