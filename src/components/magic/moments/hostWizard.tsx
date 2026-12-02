/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Presentational pieces for this stream's moments, plus their gallery
 * samples (see ./types). Props only: no data hooks, no supabase.
 *
 * The setup wizard (pages/host/wizard) wears the event's theme: the pack's
 * painting dimmed behind the one-card shell with a quiet particle field, a
 * Beamy loader while the event loads, and at Launch a burst in the event's
 * own particles with Beamy saying it is live. The card, its tabs and the
 * live preview always sit ON TOP of the ambience, never under a tint.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { BeamyLoader, BeamyNote, MagicBurst, MagicField, type KitMagic } from '../Magic';
import BeamyBuddy from '../../host/create/BeamyBuddy';
import ThemePackBackdrop, { hasThemeBackdrop } from '../../theme/ThemePackBackdrop';
import { usePrefersReducedMotion } from '../../wall/wallHooks';
import { motionAttrs } from '../../../lib/beamyMotion';
import type { EventTheme } from '../../../lib/themePacks';
import type { MagicSample } from './types';
import '../../../styles/magicWizard.css';

/** Particles behind a page people work in: atmosphere, not an event. */
export const WIZARD_PARTICLES = 12;

/**
 * The event's ambience behind the wizard: its pack's painting (the small
 * still cut, no motion of its own) under a dark scrim, and a quiet field of
 * its particles. An event with no pack keeps the platform background and
 * gets only the particles in its colours. `contained` = absolute in a
 * positioned box (the gallery) instead of fixed to the screen.
 */
export function WizardAmbience({ theme, magic, contained = false }: { theme: EventTheme | undefined; magic: KitMagic; contained?: boolean }) {
  const reduced = usePrefersReducedMotion();
  const painted = theme !== undefined && hasThemeBackdrop(theme);
  return (
    <div
      aria-hidden
      {...motionAttrs(reduced)}
      className={`${contained ? 'absolute' : 'fixed'} inset-0 -z-10 pointer-events-none overflow-hidden`}
      style={magic.vars}
    >
      {painted && <ThemePackBackdrop theme={theme} compact />}
      {painted && <div className="wz-magic-shade absolute inset-0" />}
      <MagicField magic={magic} count={WIZARD_PARTICLES} glimmers={false} />
    </div>
  );
}

/**
 * The wizard before its event has loaded (or when it could not): the
 * ambience, and Beamy in place of a spinner. `children` replaces the loader
 * (the "couldn't load" card).
 */
export function WizardLoading({ theme, magic, label = 'Loading your event…', contained = false, children }: {
  theme: EventTheme | undefined;
  magic: KitMagic;
  label?: string;
  contained?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      data-platform
      data-wz-themed={theme !== undefined ? '' : undefined}
      className={`qc-root isolate grid place-items-center px-6 text-center text-white ${contained ? 'relative min-h-[420px] w-full' : 'wz-root app-bg'}`}
      style={magic.vars}
    >
      <WizardAmbience theme={theme} magic={magic} contained={contained} />
      {children ?? <BeamyLoader label={label} size="md" />}
    </div>
  );
}

/**
 * Beamy with a speech bubble beside a block of text (Launch's live state,
 * the concierge's "created" card). On a desktop success moment (`live3d`)
 * the 3D Beamy dances once per `beat`; phones keep the 17 KB still.
 */
export function BeamyBeside({ line, live3d = false, beat = 0, className = '', children }: {
  line: string;
  live3d?: boolean;
  beat?: number;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`flex items-center gap-3 sm:gap-4 ${className}`}>
      <BeamyBuddy clip="Dance" beat={beat} live3d={live3d} className="w-[84px] sm:w-[104px] shrink-0" />
      <div className="min-w-0 flex-1">
        <p key={line} className="qc-bubble relative mb-2 w-fit max-w-full !px-3 !py-1.5 !text-[14px]" data-tail="left">{line}</p>
        {children}
      </div>
    </div>
  );
}

/** How long the go-live burst stays mounted (its animation is 1.6-1.8 s). */
const BURST_MS = 2200;

/**
 * A one-shot burst of the event's own particles over the whole screen when
 * the event goes live. Fixed, aria-hidden, no pointer events. Each new
 * non-zero `fire` plays it once; 0 never plays. Softened, never removed,
 * under reduced motion.
 */
export function GoLiveBurst({ fire, magic, count = 40 }: { fire: number; magic: KitMagic; count?: number }) {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (fire === 0) return;
    setShown(fire);
    const t = window.setTimeout(() => setShown(0), BURST_MS);
    return () => window.clearTimeout(t);
  }, [fire]);
  if (shown === 0) return null;
  return (
    <div {...motionAttrs(reduced)} className="qc-root mg-celebrate" style={magic.vars} aria-hidden>
      <MagicBurst key={shown} magic={magic} count={count} />
    </div>
  );
}

/** Launch's "you're live" block: Beamy says so, then the title and the next step. */
export function LaunchLiveHead({ justLive, beat }: { justLive: boolean; beat: number }) {
  return (
    <BeamyBeside line={justLive ? 'Ta-da! Your booth is live.' : 'Your booth is live. Time to share it!'} live3d={justLive} beat={beat}>
      <p className="wz-display text-[22px] leading-tight">You’re live</p>
      <p className="text-[13.5px] text-white/75">Share the QR or put the live wall up. Guests need no app.</p>
    </BeamyBeside>
  );
}

/** Looks › Combos with none on the booth yet: Beamy and the two ways to add one. */
export function CombosEmpty({ onAdd, onMake }: { onAdd: () => void; onMake: () => void }) {
  return (
    <div className="rounded-[20px] bg-white/6 px-5 py-6">
      <BeamyNote
        size="sm"
        layout="row"
        line="One tap dresses a guest in a whole Look."
        title={<span className="text-[15px]">No combos on your booth yet.</span>}
        body="A combo puts on a Frame, Props, Paint and an Effect together."
      >
        <button type="button" onClick={onAdd} className="pressable liquid-glass-raised rounded-full px-4 min-h-11 text-[14px]">Add a ready-made one</button>
        <button type="button" onClick={onMake} className="pressable liquid-glass-raised rounded-full px-4 min-h-11 text-[14px]">Make your own</button>
      </BeamyNote>
    </div>
  );
}

/* ── Gallery samples ─────────────────────────────────────────────────── */

const sampleTheme = (pack: string | null): EventTheme | undefined => (pack ? { pack } : undefined);

/** The wizard's backdrop filling the gallery stage (it pads by 20px), with a glass card on it. */
function OnWizard({ magic, pack, children }: { magic: KitMagic; pack: string | null; children?: ReactNode }) {
  return (
    <div className="-m-5 flex flex-1">
      <WizardLoading contained theme={sampleTheme(pack)} magic={magic}>{children}</WizardLoading>
    </div>
  );
}

/** A stand-in for the wizard's one card, to judge legibility over the ambience. */
function SampleCard({ children }: { children: ReactNode }) {
  return (
    <div className="liquid-glass relative w-full max-w-[560px] rounded-[28px] p-5 text-left text-white">
      <p className="wz-display text-[22px] leading-tight">Pick your Looks</p>
      <p className="mt-0.5 text-[13.5px] text-white/70">Frames, Props, Paint and Effects your guests can try on.</p>
      <div className="wz-tabs mt-4" role="tablist" aria-hidden>
        {['Frames', 'Props', 'Paint', 'Effects'].map((t, i) => (
          <span key={t} role="tab" className="wz-tab" aria-selected={i === 0}>{t}</span>
        ))}
      </div>
      {children}
    </div>
  );
}

export const SAMPLES: MagicSample[] = [
  {
    id: 'wizard-loading',
    title: 'Setup wizard, loading the event',
    where: '/host/setup/:eventId',
    audience: 'host',
    full: true,
    render: ({ magic, pack }) => <OnWizard magic={magic} pack={pack} />,
  },
  {
    id: 'wizard-ambience',
    title: 'Setup wizard, the event’s theme behind the card',
    where: '/host/setup/:eventId/:step',
    audience: 'host',
    full: true,
    render: ({ magic, pack }) => (
      <OnWizard magic={magic} pack={pack}>
        <SampleCard>
          <p className="mt-4 text-[14px] text-white/85">The card, its tabs and the live preview sit on top of the ambience, never under it.</p>
        </SampleCard>
      </OnWizard>
    ),
  },
  {
    id: 'launch-live',
    title: 'Launch, the moment the event goes live (Replay plays it again)',
    where: '/host/setup/:eventId/launch',
    audience: 'host',
    render: ({ magic, pack, replay }) => (
      <OnWizard magic={magic} pack={pack}>
        <div className="liquid-glass w-full max-w-[560px] rounded-[28px] p-4">
          <div className="wz-card-inset text-left">
            <LaunchLiveHead justLive beat={replay} />
            <p className="mt-4 text-[13.5px] text-white/75">Test it now: scan the QR with your phone.</p>
          </div>
        </div>
        <GoLiveBurst fire={replay} magic={magic} />
      </OnWizard>
    ),
  },
  {
    id: 'launch-revisit',
    title: 'Launch, coming back to a live event',
    where: '/host/setup/:eventId/launch',
    audience: 'host',
    render: ({ magic, pack }) => (
      <OnWizard magic={magic} pack={pack}>
        <div className="liquid-glass w-full max-w-[560px] rounded-[28px] p-4">
          <div className="wz-card-inset text-left"><LaunchLiveHead justLive={false} beat={0} /></div>
        </div>
      </OnWizard>
    ),
  },
  {
    id: 'concierge-created',
    title: 'Assistant setup, the event was just made',
    where: '/host/new (assistant, admins only for now)',
    audience: 'host',
    render: ({ magic, replay }) => (
      <div className="qc-root liquid-glass relative w-full max-w-[640px] self-center rounded-2xl p-4 text-left" style={magic.vars}>
        <GoLiveBurst fire={replay} magic={magic} />
        <BeamyBeside line="Ta-da! Your booth is live." live3d beat={replay}>
          <p className="font-serif text-xl text-foil-static">Ada &amp; Tolu’s Wedding</p>
          <p className="mt-0.5 text-[13px] text-emerald-300/90">Live — guests can scan and join right now.</p>
        </BeamyBeside>
      </div>
    ),
  },
  {
    id: 'combos-empty',
    title: 'Looks, no combos on the booth yet',
    where: '/host/setup/:eventId/looks',
    audience: 'host',
    render: () => <div className="w-full text-white"><CombosEmpty onAdd={() => undefined} onMake={() => undefined} /></div>,
  },
];
