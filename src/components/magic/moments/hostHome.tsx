/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Presentational pieces for this stream's moments, plus their gallery
 * samples (see ./types). Props only: no data hooks, no supabase.
 *
 * Host home, plans and support: the payment return, going live from the
 * events list, the themed event covers, the loaders, the support desk's
 * empty and sent states, the toasts and the upgrade bar.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowUpRight, Images, Plus } from 'lucide-react';
import { BEAMY_STILL, BeamyLoader, BeamyNote, LivelyBeamy, MagicBurst, MagicCelebration, MagicScope, kitMagic, type KitMagic } from '../Magic';
import ThemePackBackdrop, { PAINTED_SCENES } from '../../theme/ThemePackBackdrop';
import { themePackVars, type EventTheme } from '../../../lib/themePacks';
import { checkoutAnnouncement, checkoutCopy, type CheckoutOutcome, type CheckoutScope } from '../../../lib/checkoutReturn';
import { ToastView } from '../../ui/Toast';
import type { MagicSample, SampleContext } from './types';

/* ── Payment return ───────────────────────────────────────────────────── */

/**
 * Stripe has sent the host back. Success: a burst of the theme's particles
 * and a card where Beamy says thank you and what happens next (the plan and
 * credits land when Stripe's webhook does, so the card never says they are
 * active). Cancelled: the same card, calm, no burst.
 *
 * One Beamy, in the card. MagicCelebration brings its own rising Beamy, and
 * two of him on one screen read as a glitch, so this plays the kit's burst
 * on its own layer instead.
 *
 * The sentence a screen reader hears sits in a live region that is mounted
 * before the outcome arrives (the old toast text, word for word), so it is
 * announced exactly as the toast was.
 *
 * `contained` keeps it inside its parent (the preview gallery); the pages
 * float it over the bottom of the screen, clear of the assistant button.
 */
export function PaymentCelebration({ outcome, fire, scope, magic, theme, onDismiss, contained = false }: {
  outcome: CheckoutOutcome | null;
  /** A new value plays the burst again. */
  fire: number | string | null | undefined;
  scope: CheckoutScope;
  magic?: KitMagic;
  /** The event's theme pack, for a purchase made from inside an event. */
  theme?: EventTheme;
  onDismiss: () => void;
  contained?: boolean;
}) {
  const m = magic ?? kitMagic({ pack: null });
  const packVars = theme ? themePackVars(theme) : null;
  const themed = packVars !== null;
  const copy = outcome ? checkoutCopy(outcome, scope) : null;
  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">{outcome ? checkoutAnnouncement(outcome, scope) : ''}</p>
      {outcome === 'success' && (
        <MagicScope magic={m} className="mg-celebrate" style={contained ? { position: 'absolute' } : undefined}>
          <MagicBurst key={String(fire)} magic={m} count={34} />
        </MagicScope>
      )}
      {copy && (
        <div className={contained ? 'relative mx-auto w-full max-w-md' : 'fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+6rem)] z-[88] mx-auto max-w-md md:bottom-8'}>
          <MagicScope
            magic={m}
            style={(packVars ?? undefined) as CSSProperties | undefined}
            className={`qc-rise rounded-[24px] ${themed ? 'qc-card' : 'liquid-glass-raised'} p-4 sm:p-5 text-brand-fg shadow-[0_30px_60px_-30px_rgba(6,4,30,0.9)]`}
          >
            <section aria-label={copy.title} className="flex items-start gap-3 sm:gap-4">
              <LivelyBeamy className="shrink-0 pt-1" glow={<div className="qc-beamy-glow" />}>
                <img src={BEAMY_STILL} alt="" aria-hidden width={360} height={330} decoding="async" className="qc-beamy relative h-16 w-auto sm:h-20 drop-shadow-[0_12px_20px_rgba(10,8,40,0.45)]" />
              </LivelyBeamy>
              <div className="min-w-0 flex-1">
                <p key={`${outcome}-${String(fire)}`} className="qc-bubble relative mb-2.5 inline-block !px-3 !py-1.5 !text-[14px]" data-tail="left">{copy.line}</p>
                <p className="font-display text-[18px] font-semibold leading-snug">{copy.title}</p>
                <p className="mt-1 text-[14px] leading-relaxed text-brand-fg/80">{copy.body}</p>
                <button
                  type="button"
                  onClick={onDismiss}
                  className={`pressable mt-3 inline-flex min-h-11 items-center rounded-full px-5 text-[14px] font-semibold ${themed ? 'qc-cta' : 'bg-foil'}`}
                >
                  Got it
                </button>
              </div>
            </section>
          </MagicScope>
        </div>
      )}
    </>
  );
}

/* ── Went live ────────────────────────────────────────────────────────── */

export const WENT_LIVE_LINE = 'You’re live! Guests can scan now';

/** Going live from the events list: a burst in the event's own theme and
 *  Beamy cheering. The toast still carries the words for screen readers. */
export function WentLiveCelebration({ fire, magic }: { fire: number | string | null | undefined; magic?: KitMagic }) {
  return <MagicCelebration fire={fire} magic={magic} line={WENT_LIVE_LINE} />;
}

/* ── Event covers in the theme ────────────────────────────────────────── */

/** A small ambient field over the spotlight's cover (never a list card: a
 *  page of 100 events must not run 100 fields). */
export function CoverMagic({ magic }: { magic?: KitMagic }) {
  return <MagicScope magic={magic} field count={10} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />;
}

/**
 * The cover of an event with no photos yet, painted in its theme pack.
 * List cards and rows get the pack's small still (the same thumb the theme
 * picker shows, static); the one spotlight gets the sharp landscape cut and,
 * with `field`, the pack's particles. Decorative: the card's text carries
 * the meaning.
 */
export function ThemedEventCover({ theme, size = 'md', field = false, magic, className = '' }: {
  theme: EventTheme;
  size?: 'sm' | 'md' | 'lg';
  field?: boolean;
  magic?: KitMagic;
  className?: string;
}) {
  const scene = PAINTED_SCENES[theme.pack];
  const sharp = size === 'lg' && scene !== undefined;
  return (
    <div aria-hidden className={`relative isolate overflow-hidden ${className}`} style={themePackVars(theme) ?? undefined}>
      {sharp ? (
        <img src={`/theme-packs/${scene.dir}/landscape.webp`} alt="" decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <ThemePackBackdrop theme={theme} compact />
      )}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_40%,rgba(8,6,28,0.6))]" />
      {field && <CoverMagic magic={magic} />}
      {size !== 'sm' && (
        <span className="absolute bottom-2.5 left-3 flex items-center gap-1.5 text-[12px] text-white/90 [text-shadow:0_1px_6px_rgba(0,0,0,0.6)]">
          <Images className="w-3.5 h-3.5" /> Photos appear here once guests post
        </span>
      )}
    </div>
  );
}

/* ── Loaders ──────────────────────────────────────────────────────────── */

/** The full-screen wait before the host shell or an event's studio paints. */
export function HostLoader({ label }: { label: string }) {
  return (
    <div data-platform className="absolute inset-0 app-bg flex items-center justify-center text-brand-fg">
      <MagicScope>
        <BeamyLoader label={label} size="md" />
      </MagicScope>
    </div>
  );
}

/* ── Support desk ─────────────────────────────────────────────────────── */

/**
 * /host/support with nothing to show. `none`: the host has never filed a
 * request (the good outcome). `pick`: there are requests, none open yet.
 */
export function SupportEmptyNote({ variant, onNew, compact = false }: {
  variant: 'none' | 'pick';
  onNew: () => void;
  compact?: boolean;
}) {
  const none = variant === 'none';
  return (
    <BeamyNote
      line={none ? 'All quiet here. That’s a good sign!' : 'Pick a request to read it'}
      title={none ? 'No requests yet' : 'Your conversations'}
      body={none
        ? 'If something breaks or you have a question, tell us. A real person reads every one, and the reply shows up here.'
        : 'Choose a request on the left to read the conversation, or start a new one.'}
      size={compact ? 'sm' : 'md'}
    >
      <button
        type="button"
        onClick={onNew}
        className="pressable inline-flex min-h-11 items-center gap-2 rounded-full bg-foil px-5 text-[14px] font-semibold text-[color:var(--on-accent)]"
      >
        <Plus className="w-4 h-4" /> New request
      </button>
    </BeamyNote>
  );
}

/**
 * The report dialog's sent state on the platform: Beamy and a one-shot
 * burst where a green tick was. Every word below the art is the dialog's
 * own (the `emailed` wording is load-bearing: it never implies a delivery
 * the server did not confirm). The art is a plain <img>: this dialog lives
 * outside the app's error boundary and must paint when a chunk will not.
 */
export function SupportSentBody({ emailed, signedIn, refCode, onDone, fire = 1 }: {
  emailed: boolean;
  signedIn: boolean;
  refCode: string | null;
  onDone: () => void;
  fire?: number | string;
}) {
  return (
    <MagicScope className="text-center py-2">
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
        <MagicBurst key={String(fire)} magic={kitMagic({ pack: null })} count={22} />
      </div>
      <div className="relative mb-3 flex flex-col items-center">
        <p className="qc-bubble relative mb-3 !text-[14px]">Thanks for telling us!</p>
        <LivelyBeamy glow={<div className="qc-beamy-glow" aria-hidden />}>
          <img src={BEAMY_STILL} alt="" aria-hidden width={360} height={330} className="qc-beamy relative h-20 w-auto drop-shadow-[0_14px_22px_rgba(10,8,40,0.45)]" />
        </LivelyBeamy>
      </div>
      <h2 className="relative font-serif text-xl text-foil-static mb-2">We've got it.</h2>
      <p className="relative font-sans text-sm text-brand-muted/70 leading-relaxed mb-4">
        A real person reads every one of these.{' '}
        {emailed
          ? 'A copy is on its way to your inbox.'
          : signedIn
            ? "You'll find the conversation under Support."
            : "We'll get back to you as soon as we've looked into it."}
      </p>
      {refCode !== null && (
        <p className="relative font-label uppercase tracking-luxe text-[10px] text-brand-muted/70 mb-6">
          Reference {refCode}
        </p>
      )}
      <button
        onClick={onDone}
        className="pressable relative w-full min-h-11 rounded-xl bg-foil text-[color:var(--on-accent)] font-label uppercase tracking-luxe text-[10px]"
      >
        Done
      </button>
    </MagicScope>
  );
}

/* ── Billing, Concierge and Import empty states ───────────────────────── */

/** Billing's ledger before anything has been bought or spent. */
export function LedgerEmptyNote({ action }: { action?: ReactNode }) {
  return (
    <BeamyNote
      layout="row"
      size="sm"
      line="Fresh start, nothing spent yet"
      title="No credit activity yet"
      body="Top-ups, plan credits and every AI frame or 3D prop you make show up here."
      className="py-2"
    >
      {action}
    </BeamyNote>
  );
}

/** "No events yet" on a page that needs one (Concierge, Import). */
export function NoEventsNote({ line, body, action }: { line: string; body: ReactNode; action: ReactNode }) {
  return <BeamyNote line={line} title="No events yet" body={body}>{action}</BeamyNote>;
}

/* ── Upgrade bar ──────────────────────────────────────────────────────── */

/**
 * The studio's upgrade strip: an invitation in the event's colours with
 * Beamy, not a grey warning. Prices and plan words come from the caller.
 */
export function UpgradeInviteBar({ magic, pill, pitch, onUpgrade }: {
  magic?: KitMagic;
  pill: ReactNode;
  pitch: string;
  onUpgrade: () => void;
}) {
  return (
    <MagicScope
      magic={magic}
      className="shrink-0 flex items-center gap-3 px-4 py-2 border-b border-accent/10 overflow-hidden"
      style={{ background: 'linear-gradient(90deg, color-mix(in srgb, var(--qc-a) 26%, transparent), color-mix(in srgb, var(--qc-b) 12%, transparent) 55%, transparent)' }}
    >
      <div className="relative hidden sm:block shrink-0 -my-1" aria-hidden>
        <div className="qc-beamy-glow" />
        <img src={BEAMY_STILL} alt="" width={360} height={330} className="relative h-10 w-auto" />
      </div>
      {pill}
      <p className="flex-1 min-w-0 font-sans text-[12px] text-brand-fg/80 truncate">{pitch}</p>
      <button
        onClick={onUpgrade}
        className="shrink-0 flex items-center gap-1.5 rounded-full bg-foil px-4 min-h-11 font-label uppercase tracking-luxe text-[11px] font-bold text-white glow-accent transition active:scale-[0.98]"
      >
        Upgrade <ArrowUpRight className="w-3 h-3" />
      </button>
    </MagicScope>
  );
}

/* ── Gallery samples ──────────────────────────────────────────────────── */

function themeOf(ctx: SampleContext): EventTheme | undefined {
  return ctx.pack ? { pack: ctx.pack } : undefined;
}

/** Replays bring a dismissed card back. */
function PaymentSample({ ctx, outcome, scope }: { ctx: SampleContext; outcome: CheckoutOutcome; scope: CheckoutScope }) {
  const [open, setOpen] = useState(true);
  useEffect(() => { setOpen(true); }, [ctx.replay]);
  return (
    <div className="relative flex min-h-[230px] w-full items-end justify-center">
      <PaymentCelebration
        contained
        outcome={open ? outcome : null}
        fire={ctx.replay}
        scope={scope}
        magic={scope === 'event' ? ctx.magic : undefined}
        theme={scope === 'event' ? themeOf(ctx) : undefined}
        onDismiss={() => setOpen(false)}
      />
      {!open && <p className="text-sm opacity-70">Dismissed. Tap Replay effects to see it again.</p>}
    </div>
  );
}

function SpotlightSample({ ctx }: { ctx: SampleContext }) {
  const theme = themeOf(ctx);
  return (
    <section className="liquid-glass rounded-[28px] grid w-full md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] overflow-hidden">
      {theme ? (
        <ThemedEventCover theme={theme} size="lg" field magic={ctx.magic} className="h-[220px] md:h-[300px] w-full" />
      ) : (
        <div className="h-[220px] md:h-[300px] grid place-items-center bg-white/5 text-sm opacity-70">No theme pack: today’s accent cover</div>
      )}
      <div className="flex flex-col gap-3 p-6">
        <p className="text-[14px] font-medium text-accent-2">Up next</p>
        <h2 className="font-serif text-[30px] leading-[1.04] text-brand-fg">Ada’s birthday</h2>
        <p className="text-[13px] text-brand-muted">Sat 14 Dec · In 12 days</p>
        <div className="mt-auto flex gap-2">
          <span className="bg-foil inline-flex min-h-12 items-center rounded-full px-6 text-[15px] font-semibold">Go live</span>
        </div>
      </div>
    </section>
  );
}

function CardsSample({ ctx }: { ctx: SampleContext }) {
  const theme = themeOf(ctx);
  if (!theme) return <p className="text-sm opacity-70">Pick a themed kit (Birthday, Wedding, Christmas, Holiday party) to see list covers.</p>;
  return (
    <div className="grid w-full gap-4 sm:grid-cols-2">
      <div className="liquid-glass rounded-[22px] overflow-hidden">
        <ThemedEventCover theme={theme} className="aspect-[16/10] w-full" />
        <p className="p-4 font-serif text-[19px]">Grid card</p>
      </div>
      <div className="liquid-glass rounded-[22px] flex items-center gap-3 p-3 self-start">
        <ThemedEventCover theme={theme} size="sm" className="h-12 w-[4.5rem] rounded-xl" />
        <p className="text-[15px] font-medium">List row thumbnail</p>
      </div>
    </div>
  );
}

function ToastsSample() {
  return (
    <div className="flex w-full flex-col items-end gap-2">
      <ToastView tone="success" message="Link copied" />
      <ToastView tone="info" message="“Ada’s birthday” was already deleted" />
      <ToastView tone="error" message="Couldn’t update “Ada’s birthday”. Check your connection and try again." onDismiss={() => {}} />
    </div>
  );
}

export const SAMPLES: MagicSample[] = [
  {
    id: 'payment-success',
    title: 'Payment received (back from Stripe)',
    where: '/host/billing, /host?checkout=success',
    audience: 'host',
    render: (ctx) => <PaymentSample ctx={ctx} outcome="success" scope="billing" />,
  },
  {
    id: 'payment-success-event',
    title: 'Payment received inside an event (wears its theme)',
    where: '/host/events/:id?checkout=success',
    audience: 'host',
    render: (ctx) => <PaymentSample ctx={ctx} outcome="success" scope="event" />,
  },
  {
    id: 'payment-cancelled',
    title: 'Checkout cancelled',
    where: '/host/billing?checkout=cancelled',
    audience: 'host',
    render: (ctx) => <PaymentSample ctx={ctx} outcome="cancelled" scope="billing" />,
  },
  {
    id: 'went-live',
    title: 'Went live from the events list',
    where: '/host (Go live)',
    audience: 'host',
    render: (ctx) => (
      <div className="flex w-full flex-col items-center gap-2 text-center">
        <WentLiveCelebration fire={ctx.replay} magic={ctx.magic} />
        <p className="text-sm opacity-75">The burst and Beamy play over the whole screen. Tap Replay effects.</p>
      </div>
    ),
  },
  {
    id: 'spotlight-themed',
    title: 'Spotlight card in the event’s theme (no photos yet)',
    where: '/host',
    audience: 'host',
    full: true,
    render: (ctx) => <SpotlightSample ctx={ctx} />,
  },
  {
    id: 'cards-themed',
    title: 'Event cards and list rows in the theme (static, cheap)',
    where: '/host',
    audience: 'host',
    render: (ctx) => <CardsSample ctx={ctx} />,
  },
  {
    id: 'host-loader',
    title: 'Loading the host shell or a studio',
    where: '/host, /host/events/:id',
    audience: 'host',
    render: () => <div className="relative min-h-[240px] w-full overflow-hidden rounded-2xl"><HostLoader label="Opening your event…" /></div>,
  },
  {
    id: 'support-empty',
    title: 'Support, no requests yet',
    where: '/host/support',
    audience: 'host',
    render: () => <div className="liquid-glass rounded-2xl p-6"><SupportEmptyNote variant="none" onNew={() => {}} /></div>,
  },
  {
    id: 'support-pick',
    title: 'Support, nothing open (desktop pane)',
    where: '/host/support',
    audience: 'host',
    render: () => <div className="liquid-glass rounded-2xl p-6"><SupportEmptyNote variant="pick" onNew={() => {}} /></div>,
  },
  {
    id: 'support-sent',
    title: 'Report sent',
    where: 'Support dialog (everywhere on the platform)',
    audience: 'everyone',
    render: (ctx) => (
      <div className="glass-strong mx-auto w-full max-w-md rounded-3xl p-6 md:p-8">
        <SupportSentBody emailed={false} signedIn refCode="BW-4821" onDone={() => {}} fire={ctx.replay} />
      </div>
    ),
  },
  {
    id: 'billing-ledger-empty',
    title: 'Billing, no credit activity yet',
    where: '/host/billing',
    audience: 'host',
    render: () => <div className="liquid-glass rounded-2xl p-5 w-full"><LedgerEmptyNote /></div>,
  },
  {
    id: 'no-events',
    title: 'No events yet (Concierge, Import)',
    where: '/host/concierge, /host/import',
    audience: 'host',
    render: () => (
      <div className="liquid-glass rounded-3xl p-8">
        <NoEventsNote
          line="Let’s dream up your first one!"
          body="Describe your celebration to the Concierge and it designs the whole event."
          action={<span className="inline-flex min-h-11 items-center rounded-full bg-foil px-6 text-[13px] font-bold">Start with the Concierge</span>}
        />
      </div>
    ),
  },
  {
    id: 'upgrade-bar',
    title: 'Upgrade invitation in the studio',
    where: '/host/events/:id',
    audience: 'host',
    render: (ctx) => (
      <div className="w-full overflow-hidden rounded-2xl [contain:inline-size]">
        <UpgradeInviteBar
          magic={ctx.magic}
          pill={<span className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-label uppercase tracking-widest bg-white/[0.08] text-brand-muted/70">Free</span>}
          pitch="Free: 500 photos & videos with the Beamwall badge. Event Pass: unlimited, no badge, kept a year."
          onUpgrade={() => {}}
        />
      </div>
    ),
  },
  {
    id: 'toasts',
    title: 'Toasts with an icon per tone',
    where: 'Every host and admin page',
    audience: 'host',
    render: () => <ToastsSample />,
  },
];
