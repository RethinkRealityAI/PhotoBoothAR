/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Presentational pieces for this stream's moments, plus their gallery
 * samples (see ./types). Props only: no data hooks, no supabase.
 *
 * Stream: the tabs a host sees INSIDE one event (/host/events/:id/*). Every
 * caller is a platform mount (or gates on the `/host/` studio base), so the
 * frozen legacy admin never renders any of these.
 */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Plus, Sparkles, Upload, Wand2, Camera, Share2, Gift } from 'lucide-react';
import { BeamyNote, MagicCelebration, MagicScope, type KitMagic } from '../Magic';
import PhotoAiNote from '../../photoAi/PhotoAiNote';
import { readHostSwitches } from '../../../lib/photoAi/spec';
import { PhoneSplash } from '../../host/create/EventDevices';
import { EVENT_KITS, eventKitById, type EventKit } from '../../../lib/wizard/eventKits';
import type { MagicSample } from './types';

/** The tab's primary and secondary buttons (≥44px, the studio's own chrome). */
const CTA = 'inline-flex items-center justify-center gap-1.5 px-5 min-h-11 bg-foil text-[color:var(--on-accent)] font-bold rounded-xl text-[11px] font-label uppercase tracking-widest glow-accent';
const GHOST = 'inline-flex items-center justify-center gap-1.5 px-5 min-h-11 glass rounded-xl text-[11px] font-label uppercase tracking-widest text-white/90 hover:text-white transition-colors';

/* ── Went live ───────────────────────────────────────────────────────── */

/** Beamy's line when a go-live is CONFIRMED by the database write. */
export const WENT_LIVE_LINE = 'You’re live! Guests can join now.';

/**
 * The go-live celebration (Dashboard and Share tab): the event's own
 * particles burst and Beamy pops up. Mount with `fire` = a counter the caller
 * bumps only after the go-live call succeeded.
 */
export function WentLiveCelebration({ fire, magic }: { fire: number; magic?: KitMagic }) {
  // Portalled to <body>: the overlay is position:fixed, and any glass
  // ancestor (backdrop-filter) would otherwise trap it inside that card.
  if (typeof document === 'undefined') return null;
  return createPortal(<MagicCelebration fire={fire} magic={magic} line={WENT_LIVE_LINE} count={38} />, document.body);
}

/* ── What guests see (Dashboard aside, Branding preview) ─────────────── */

/**
 * An EventKit-shaped adapter for PhoneSplash from an event's own config: the
 * pack it wears and its tagline. A pack that no kit uses still dresses the
 * phone (PhoneSplash reads only `pack`, `tagline` and `id` from the kit).
 */
export function kitForEvent(pack: string | null, tagline: string): EventKit {
  const base = EVENT_KITS.find((k) => k.pack === pack) ?? eventKitById(null);
  return { ...base, pack, tagline };
}

/** The guest welcome page on a phone, in the event's theme pack. */
export function EventPhonePreview({ pack, name, tagline, href, caption = 'What guests see when they scan', className = '' }: {
  pack: string;
  name: string;
  tagline: string;
  /** Opens the real welcome page in a new tab. */
  href?: string;
  caption?: string;
  className?: string;
}) {
  return (
    <figure className={`flex flex-col items-center gap-3 ${className}`}>
      <div className="w-full max-w-[230px]">
        <PhoneSplash kit={kitForEvent(pack, tagline)} name={name} />
      </div>
      <figcaption className="text-center text-[13px] leading-snug opacity-80">{caption}</figcaption>
      {href && (
        <a href={href} target="_blank" rel="noopener noreferrer" className={GHOST}>
          Open the welcome page <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </a>
      )}
    </figure>
  );
}

/**
 * The Dashboard's second column on a desktop. With a theme pack: the guest
 * phone, dressed in it. Without one (a custom or brand look the phone sketch
 * cannot paint faithfully): Beamy, saying where the event stands.
 */
export function GuestPreviewPanel({ pack, name, tagline, live, href, magic }: {
  pack: string | null;
  name: string;
  tagline: string;
  live: boolean;
  href?: string;
  magic?: KitMagic;
}) {
  if (pack !== null) {
    return (
      <div style={VEIL} className="liquid-glass rounded-3xl p-5 text-white">
        <EventPhonePreview pack={pack} name={name} tagline={tagline} href={href} />
      </div>
    );
  }
  return (
    <MagicScope magic={magic} style={VEIL} className="liquid-glass overflow-hidden rounded-3xl px-5 py-7 text-white">
      <BeamyNote
        line={live ? 'Your booth is live. Go on, try it!' : 'Tick off the list, then go live in one tap.'}
        title="Your guests’ first look"
        body="They scan your code and land on your welcome page."
      >
        {href && (
          <a href={href} target="_blank" rel="noopener noreferrer" className={GHOST}>
            Open the welcome page <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        )}
      </BeamyNote>
    </MagicScope>
  );
}

/* ── Empty states ────────────────────────────────────────────────────── */

const VEIL = { background: 'rgba(20, 18, 60, 0.84)' } as const;

/** A themed empty-state card: low-count ambient particles behind Beamy. */
function EmptyStage({ magic, field = true, children }: { magic?: KitMagic; field?: boolean; children: ReactNode }) {
  return (
    // A deeper veil than plain glass: these sit over the event's painted
    // backdrop, which can be light and busy (snowy fields, cream petals).
    <MagicScope magic={magic} field={field} count={12} style={VEIL} className="liquid-glass overflow-hidden rounded-3xl px-5 py-10 sm:px-10 text-white">
      <div className="relative mx-auto max-w-xl">{children}</div>
    </MagicScope>
  );
}

/** Wall tab before the first guest photo. */
export function WallEmptyNote({ magic, boothHref, onShare }: {
  magic?: KitMagic;
  /** The guest booth, opened in a new tab for a test shot. */
  boothHref: string;
  /** Go to the Share tab (platform studio only). */
  onShare?: () => void;
}) {
  return (
    <EmptyStage magic={magic}>
      <BeamyNote
        size="lg"
        line="Take a test shot! It lands here."
        title="No photos yet"
        body="Guest photos and videos show up here the moment they’re taken. You decide what the wall shows."
      >
        <a href={boothHref} target="_blank" rel="noopener noreferrer" className={CTA}>
          <Camera className="h-3.5 w-3.5" aria-hidden /> Take a test shot
        </a>
        {onShare && (
          <button type="button" onClick={onShare} className={GHOST}>
            <Share2 className="h-3.5 w-3.5" aria-hidden /> Share the guest link
          </button>
        )}
      </BeamyNote>
    </EmptyStage>
  );
}

/** Cards tab with no cards yet: the home of remote celebrations. */
export function CardsEmptyNote({ magic, onCreate }: { magic?: KitMagic; onCreate: () => void }) {
  return (
    <EmptyStage magic={magic}>
      <BeamyNote
        size="lg"
        line="Let’s make someone’s day!"
        title="Start your first card"
        body="Share its link and friends and family add messages, photos and videos. You publish it as one keepsake."
      >
        <button type="button" onClick={onCreate} className={CTA}>
          <Gift className="h-3.5 w-3.5" aria-hidden /> Start a card
        </button>
      </BeamyNote>
    </EmptyStage>
  );
}

/** Inside an open card that nobody has added to yet. */
export function ContributionsEmptyNote({ magic }: { magic?: KitMagic }) {
  return (
    <MagicScope magic={magic} className="py-4 text-brand-fg">
      <BeamyNote
        size="sm"
        layout="row"
        line="Share the link and the love pours in."
        body="No messages yet. Send this card’s contribute link to friends and family to start collecting."
      />
    </MagicScope>
  );
}

/** Challenges tab with none yet. */
export function ChallengesEmptyNote({ magic, onAdd }: { magic?: KitMagic; onAdd: () => void }) {
  return (
    <EmptyStage magic={magic}>
      <BeamyNote
        line="Give your guests a mission!"
        title="No challenges yet"
        body="Little photo missions, like a selfie with the hosts. Guests earn points for each one they complete."
      >
        <button type="button" onClick={onAdd} className={CTA}>
          <Plus className="h-3.5 w-3.5" aria-hidden /> Add your first challenge
        </button>
      </BeamyNote>
    </EmptyStage>
  );
}

/** Looks tab, "Your own" shelf, before anything was added for this event. */
export function LibraryOwnEmptyNote({ magic, ai, showAi, showStudio, onAi, onStudio }: {
  magic?: KitMagic;
  /** The host has AI (wording + the AI button). */
  ai: boolean;
  /** Offer "Make a frame with AI" (needs AI and a saved event). */
  showAi: boolean;
  showStudio: boolean;
  onAi?: () => void;
  onStudio?: () => void;
}) {
  return (
    <EmptyStage magic={magic} field={false}>
      <BeamyNote
        layout="row"
        line={ai ? 'Dream up a Frame with AI!' : 'Bring your own Frames and Props!'}
        title="Nothing of your own yet"
        body={ai
          ? 'Make a frame with AI and it lands here, switched on for guests.'
          : 'Frames and Props you bring in for this event land here, switched on for guests.'}
      >
        {showAi && (
          <button type="button" onClick={onAi} className={CTA}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden /> Make a frame with AI
          </button>
        )}
        {showStudio && (
          <button type="button" onClick={onStudio} className={GHOST}>
            <Wand2 className="h-3.5 w-3.5" aria-hidden /> Design in the Studio
          </button>
        )}
      </BeamyNote>
    </EmptyStage>
  );
}

/** Assets tab with no files yet. */
export function AssetsEmptyNote({ magic, onUpload }: { magic?: KitMagic; onUpload: () => void }) {
  return (
    <EmptyStage magic={magic}>
      <BeamyNote
        line="Your files will live here."
        title="No files yet"
        body="Upload artwork for Frames or 3D models for Props (PNG, JPG, WebP, SVG, GLB). Files you upload while designing a Look land here too."
      >
        <button type="button" onClick={onUpload} className={CTA}>
          <Upload className="h-3.5 w-3.5" aria-hidden /> Upload a file
        </button>
      </BeamyNote>
    </EmptyStage>
  );
}

/** Manager access tab with no staff links yet. */
export function StaffLinksEmptyNote({ magic }: { magic?: KitMagic }) {
  return (
    <MagicScope magic={magic} className="py-2 text-brand-fg">
      <BeamyNote
        size="sm"
        layout="row"
        line="Bring in some helpers!"
        body="No staff links yet. Make one above and send it to whoever runs the wall on the night."
      />
    </MagicScope>
  );
}

/* ── Gallery samples ─────────────────────────────────────────────────── */

const noop = () => {};

export const SAMPLES: MagicSample[] = [
  {
    id: 'host-event-went-live',
    title: 'Dashboard: went live (also the Share tab’s Go live)',
    where: '/host/events/:id and /host/events/:id/share',
    audience: 'host',
    render: (ctx) => (
      <div style={VEIL} className="liquid-glass mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl p-6 text-center text-white">
        <p className="text-sm opacity-80">Plays once when the go-live call succeeds. Tap Replay effects to see it again.</p>
        <span className="inline-flex min-h-11 items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-6 font-label text-[11px] uppercase tracking-luxe text-emerald-300">Live now</span>
        <WentLiveCelebration fire={ctx.replay} magic={ctx.magic} />
      </div>
    ),
  },
  {
    id: 'host-event-guest-preview',
    title: 'Dashboard: what guests see (desktop second column)',
    where: '/host/events/:id (1024px and up)',
    audience: 'host',
    render: (ctx) => (
      <div className="mx-auto w-full max-w-[320px]">
        <GuestPreviewPanel pack={ctx.pack} name="Maya’s 30th" tagline={eventKitById(ctx.kitId).tagline} live={false} href="#" magic={ctx.magic} />
      </div>
    ),
  },
  {
    id: 'host-event-photo-ai',
    title: 'Dashboard: Photo AI says hello, and photos held back',
    where: '/host/events/:id (events that have Photo AI)',
    audience: 'host',
    render: (ctx) => (
      <div className="mx-auto grid w-full max-w-2xl gap-4">
        <PhotoAiNote kind="hello" waiting={0} on={readHostSwitches({})} magic={ctx.magic} base="/host" onDismiss={noop} />
        <PhotoAiNote kind="waiting" waiting={2} on={null} magic={ctx.magic} base="/host" />
      </div>
    ),
  },
  {
    id: 'host-event-wall-empty',
    title: 'Wall tab, no photos yet',
    where: '/host/events/:id/moderation',
    audience: 'host',
    render: (ctx) => <WallEmptyNote magic={ctx.magic} boothHref="#" onShare={noop} />,
  },
  {
    id: 'host-event-cards-empty',
    title: 'Cards tab, no cards yet',
    where: '/host/events/:id/cards',
    audience: 'host',
    render: (ctx) => <CardsEmptyNote magic={ctx.magic} onCreate={noop} />,
  },
  {
    id: 'host-event-contributions-empty',
    title: 'An open card with no messages yet',
    where: '/host/events/:id/cards',
    audience: 'host',
    // In the tab it sits inside the open card's panel; the sample gives it one.
    render: (ctx) => <div style={VEIL} className="liquid-glass rounded-2xl px-4 text-white"><ContributionsEmptyNote magic={ctx.magic} /></div>,
  },
  {
    id: 'host-event-challenges-empty',
    title: 'Challenges tab, none yet',
    where: '/host/events/:id/challenges',
    audience: 'host',
    render: (ctx) => <ChallengesEmptyNote magic={ctx.magic} onAdd={noop} />,
  },
  {
    id: 'host-event-library-empty',
    title: 'Looks tab, nothing of your own yet',
    where: '/host/events/:id/library',
    audience: 'host',
    render: (ctx) => <LibraryOwnEmptyNote magic={ctx.magic} ai={false} showAi={false} showStudio onStudio={noop} />,
  },
  {
    id: 'host-event-assets-empty',
    title: 'Assets tab, no files yet',
    where: '/host/events/:id/assets',
    audience: 'host',
    render: (ctx) => <AssetsEmptyNote magic={ctx.magic} onUpload={noop} />,
  },
  {
    id: 'host-event-staff-empty',
    title: 'Manager access, no staff links yet',
    where: '/host/events/:id/access',
    audience: 'host',
    // In the tab it sits inside the "Active links" glass section.
    render: (ctx) => <div style={VEIL} className="liquid-glass rounded-2xl p-6 text-white"><StaffLinksEmptyNote magic={ctx.magic} /></div>,
  },
];
