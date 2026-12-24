/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Photo AI's guest moments, props only (docs/PHOTO-AI.md), plus their gallery
 * samples (/magic-preview?only=caption-ideas):
 *
 *   • IdeasButton     the little "Suggest a caption" button
 *   • CaptionIdeas    Beamy thinking for a second or two, then three captions to tap
 *   • CheckNoticeBody the three plain points behind "An AI check looks at your photo first"
 *
 * Platform events only: every caller gates on `source === 'db'` and on what
 * Photo AI has switched on for the event.
 */
import type { ReactNode } from 'react';
import { Check, Eye, Search, Sparkles, UserRoundX } from 'lucide-react';
import { BEAMY_STILL, LivelyBeamy, MagicScope, type KitMagic } from '../Magic';
import { ideasButton, NO_IDEAS, type IdeasState } from '../../../lib/photoAi/captionIdeas';
import { checkNotice, type CheckNotice } from '../../../lib/photoAi/checkNotice';
import type { MagicSample } from './types';

export function IdeasButton({ state, onAsk, disabled = false, className = '' }: {
  state: IdeasState;
  onAsk: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const thinking = state.phase === 'thinking';
  return (
    <button
      type="button"
      onClick={onAsk}
      disabled={disabled}
      aria-busy={thinking}
      className={`pressable glass inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 font-sans text-[13px] font-semibold text-ivory disabled:opacity-50 ${className}`}
      style={{ boxShadow: 'inset 0 0 0 1px rgba(var(--accent-rgb),0.45)' }}
    >
      <Sparkles className={`h-4 w-4 shrink-0 ${thinking ? 'mg-pulse' : ''}`} style={{ color: 'var(--color-accent)' }} aria-hidden />
      {ideasButton(state)}
    </button>
  );
}

const ROWS = ['86%', '68%', '78%'];

/**
 * The room for three captions keeps its height from the first tap, so nothing
 * jumps when they arrive. Renders nothing before that tap.
 */
export function CaptionIdeas({ state, message, onPick, magic, disabled = false, className = '' }: {
  state: IdeasState;
  /** What the field holds now: the matching idea is ticked. */
  message: string;
  onPick: (caption: string) => void;
  magic: KitMagic;
  disabled?: boolean;
  className?: string;
}) {
  if (state.phase === 'idle') return null;
  const thinking = state.phase === 'thinking';
  return (
    <MagicScope magic={magic} className={className}>
      <p role="status" className="sr-only">
        {thinking ? 'Finding words for your photo' : state.note !== '' ? state.note : `${state.ideas.length} caption ideas`}
      </p>
      {thinking ? (
        <div className="flex items-center gap-3" aria-hidden>
          <LivelyBeamy className="shrink-0" glow={<div className="qc-beamy-glow mg-pulse" />}>
            <img src={BEAMY_STILL} alt="" width={360} height={330} className="qc-beamy relative h-14 w-auto" />
          </LivelyBeamy>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {ROWS.map((w, i) => (
              <span
                key={w}
                className="qc-rise relative block h-11 overflow-hidden rounded-2xl"
                style={{ width: w, background: 'rgba(var(--accent-rgb),0.16)', boxShadow: 'inset 0 0 0 1px rgba(var(--accent-rgb),0.25)', ['--qc-delay' as string]: `${i * 0.12}s` }}
              >
                <span className="qc-shimmer" style={{ animationDelay: `${i * 0.18}s` }} />
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {state.ideas.map((idea, i) => {
            const on = message.trim() === idea;
            return (
              <button
                key={`${state.ask}-${idea}`}
                type="button"
                onClick={() => onPick(idea)}
                disabled={disabled}
                aria-pressed={on}
                className="qc-rise pressable flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-4 py-2 text-left font-sans text-[14px] leading-snug text-ivory"
                style={{
                  ['--qc-delay' as string]: `${i * 0.09}s`,
                  background: on ? 'rgba(var(--accent-rgb),0.3)' : 'rgba(var(--accent-rgb),0.12)',
                  boxShadow: `inset 0 0 0 ${on ? 2 : 1}px rgba(var(--accent-rgb),${on ? 0.9 : 0.35})`,
                }}
              >
                <span className="min-w-0 flex-1 text-pretty">{idea}</span>
                {on && <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--color-accent)' }} aria-hidden />}
              </button>
            );
          })}
          {state.note !== '' && (
            <p aria-hidden className="px-1 font-sans text-[13px] leading-snug text-champagne/80">{state.note}</p>
          )}
        </div>
      )}
    </MagicScope>
  );
}

const POINT_ICONS = [Eye, Search, UserRoundX];

/** What the sheet says. `link` = the way to the privacy page. */
export function CheckNoticeBody({ notice, magic, link, onClose }: {
  notice: CheckNotice;
  magic: KitMagic;
  link: ReactNode;
  onClose: () => void;
}) {
  return (
    <MagicScope magic={magic} className="px-6 pb-2 pt-1 sm:p-8">
      <div className="flex items-center gap-4">
        <LivelyBeamy className="shrink-0" glow={<div className="qc-beamy-glow" aria-hidden />}>
          <img src={BEAMY_STILL} alt="" aria-hidden width={360} height={330} className="qc-beamy relative h-16 w-auto" />
        </LivelyBeamy>
        <h2 className="min-w-0 font-serif text-[22px] leading-tight sc-ink">A quick look before it goes up</h2>
      </div>
      <ul className="mt-5 flex flex-col gap-3.5">
        {notice.points.map((point, i) => {
          const Icon = POINT_ICONS[i] ?? Eye;
          return (
            <li key={point} className="flex items-start gap-3">
              <span
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full"
                style={{ background: 'color-mix(in srgb, var(--color-accent) 22%, transparent)', color: 'var(--color-accent)' }}
                aria-hidden
              >
                <Icon className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0 pt-1.5 font-sans text-[15px] leading-snug sc-ink">{point}</span>
            </li>
          );
        })}
      </ul>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onClose}
          className="pressable min-h-12 flex-1 rounded-2xl bg-foil px-6 font-sans text-[15px] font-semibold text-[color:var(--on-accent)]"
        >
          Got it
        </button>
        {link}
      </div>
    </MagicScope>
  );
}

/* ── Gallery samples ─────────────────────────────────────────────────── */

const IDEAS: IdeasState = {
  phase: 'shown', note: '', ask: 1,
  ideas: ['We came for the cake and stayed for the dancing', 'My favourite people under one very pink sky', 'Golden hour on the beach'],
};
const noop = () => {};

export const SAMPLES: MagicSample[] = [
  {
    id: 'caption-ideas-thinking',
    title: 'Suggest a caption: finding words',
    where: 'Booth review screen, upload page',
    audience: 'guest',
    render: ({ magic }) => (
      <div className="mx-auto w-full max-w-sm space-y-3">
        <IdeasButton state={{ ...NO_IDEAS, phase: 'thinking', ask: 1 }} onAsk={noop} />
        <CaptionIdeas state={{ ...NO_IDEAS, phase: 'thinking', ask: 1 }} message="" onPick={noop} magic={magic} />
      </div>
    ),
  },
  {
    id: 'caption-ideas',
    title: 'Suggest a caption: three ideas',
    where: 'Booth review screen, upload page',
    audience: 'guest',
    render: ({ magic, replay }) => (
      <div key={replay} className="mx-auto w-full max-w-sm space-y-3">
        <CaptionIdeas state={IDEAS} message={IDEAS.ideas[1]} onPick={noop} magic={magic} />
        <IdeasButton state={IDEAS} onAsk={noop} />
      </div>
    ),
  },
  {
    id: 'photo-check-notice',
    title: 'What the AI check does',
    where: 'Booth review screen, upload page',
    audience: 'guest',
    render: ({ magic }) => {
      const notice = checkNotice({ safety: true, search: true, highlights: false, captions: true, story: false });
      return notice && (
        <div data-scene-ui="dark" className="sc-glass-strong mx-auto max-w-md rounded-[30px] py-4">
          <CheckNoticeBody notice={notice} magic={magic} onClose={noop} link={<span className="px-4 font-sans text-[14px] underline">Privacy</span>} />
        </div>
      );
    },
  },
];
