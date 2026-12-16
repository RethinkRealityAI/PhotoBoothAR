/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Their page" — what opens when a reader taps a signature on a Pop-up card.
 *
 * The card itself shows only each person's handwritten line and small icons
 * for what else they left. This sheet is where the rest lives: their photo or
 * video large, their voice note with a waveform, and their whole message in
 * their own hand. Arrows, keys and a sideways swipe move to the next person,
 * so a reader can go round the whole card without closing it.
 *
 * Portalled to <body> (a fixed overlay inside the card's stage would be
 * trapped by any transformed or filtered ancestor), so the card's look is
 * carried over as CSS variables from the palette the template read.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Mic, Pause, Play, X } from 'lucide-react';
import type { CardViewContribution } from '../../../lib/cards';
import { useDialog } from '../../../lib/useDialog';
import {
  attachmentKinds,
  effectiveInk,
  normalizeSignStyle,
  signFont,
  waveformPeaks,
} from '../../../lib/popupCard';
import type { NotePalette } from './noteCanvas';
import { Avatar, CardPhoto, CardVideo, useSwipe } from './cardParts';

const BARS = 44;

export interface SignerModalProps {
  contributions: readonly CardViewContribution[];
  /** Contribution index on show. */
  index: number;
  palette: NotePalette;
  /** Showpiece unlocked: foil inks render as foil. */
  showpiece: boolean;
  reducedMotion: boolean;
  onGo: (i: number) => void;
  onClose: () => void;
}

export default function SignerModal(props: SignerModalProps) {
  const { contributions, index, palette, showpiece, reducedMotion, onGo, onClose } = props;
  const c = contributions[index];
  const name = c?.contributorName?.trim() || 'A friend';
  const { panelRef, dialogProps } = useDialog<HTMLDivElement>(onClose, `What ${name} left`);

  const hasPrev = index > 0;
  const hasNext = index < contributions.length - 1;
  const prev = useCallback(() => hasPrev && onGo(index - 1), [hasPrev, index, onGo]);
  const next = useCallback(() => hasNext && onGo(index + 1), [hasNext, index, onGo]);
  const swipe = useSwipe(next, prev);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev]);

  // Background stays put while the sheet is open.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  if (!c) return null;

  const style = normalizeSignStyle(c.style);
  const ink = effectiveInk(style, showpiece);
  const font = signFont(style.font);
  const kinds = attachmentKinds(c);
  const message = c.message?.trim() ?? '';

  const vars = {
    '--color-brand-bg': palette.bg,
    '--color-brand-fg': palette.fg,
    '--color-accent': palette.accent,
    '--accent-rgb': palette.accentRgb,
    '--font-serif': palette.fontDisplay,
    '--font-sans': palette.fontText,
  } as React.CSSProperties;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center"
      style={vars}
      data-platform
    >
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-sm"
        onClick={onClose}
        tabIndex={-1}
      />
      <div
        ref={panelRef}
        {...dialogProps}
        {...swipe}
        className="relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[1.8rem] text-brand-fg shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] outline-none sm:rounded-[1.8rem]"
        style={{
          background: `linear-gradient(180deg, color-mix(in srgb, ${palette.bg} 92%, white 8%), ${palette.bg})`,
          boxShadow: `inset 0 0 0 1px rgba(255,255,255,0.14), 0 0 60px -20px rgba(${palette.accentRgb},0.7)`,
          touchAction: 'pan-y',
        }}
      >
        {/* Who */}
        <div className="flex items-center gap-3 px-5 pb-3 pt-5">
          <Avatar name={c.contributorName} size={44} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-serif text-[19px] font-semibold leading-tight">{name}</p>
            <p className="mt-0.5 flex items-center gap-2 text-[12px] text-brand-fg/65">
              <span>
                {index + 1} of {contributions.length}
              </span>
              {kinds.length > 0 && <span aria-hidden>·</span>}
              {kinds.map((k) => (
                <span key={k}>{k === 'photo' ? 'Photo' : k === 'video' ? 'Video' : 'Voice note'}</span>
              ))}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-brand-fg hover:bg-white/15"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4" key={c.id}>
          {c.mediaType === 'photo' && c.url && (
            <CardPhoto
              c={c}
              reducedMotion={reducedMotion}
              className="aspect-[4/5] w-full rounded-[1.3rem] shadow-[0_18px_40px_-18px_rgba(0,0,0,0.8)]"
            />
          )}
          {c.mediaType === 'video' && c.url && (
            <CardVideo c={c} fit="contain" className="aspect-[9/14] max-h-[52dvh] w-full rounded-[1.3rem] bg-black" />
          )}

          {c.voiceUrl && (
            <VoicePlayer url={c.voiceUrl} seconds={c.voiceSeconds ?? null} accentRgb={palette.accentRgb} name={name} />
          )}

          {/* Their words, in their hand, on a slip of the card's paper. */}
          {(c.inkUrl || message) && (
            <div
              className="relative rounded-[1.2rem] px-5 py-5"
              style={{
                background: 'linear-gradient(180deg,#fbf6ea,#f3ead6)',
                boxShadow: 'inset 0 0 0 1px rgba(120,90,40,0.18), 0 10px 30px -16px rgba(0,0,0,0.6)',
              }}
            >
              {c.inkUrl && (
                <img
                  src={c.inkUrl}
                  alt={message ? `Signed by hand: ${message}` : `${name}'s signature`}
                  className="mx-auto block max-h-56 w-full object-contain"
                  draggable={false}
                />
              )}
              {message && (
                <p
                  className={`${c.inkUrl ? 'sr-only' : ''} whitespace-pre-wrap break-words`}
                  style={{
                    fontFamily: font.family,
                    fontWeight: font.weight,
                    fontSize: `${Math.round(24 * font.scale)}px`,
                    lineHeight: 1.3,
                    color: ink.hex,
                    ...(ink.foil
                      ? {
                          background: `linear-gradient(100deg, ${ink.hex}, #fff6d6 45%, ${ink.hex} 70%)`,
                          WebkitBackgroundClip: 'text',
                          backgroundClip: 'text',
                          WebkitTextFillColor: 'transparent',
                        }
                      : null),
                  }}
                >
                  {message}
                </p>
              )}
              <p
                className="mt-3 text-right"
                style={{ fontFamily: font.family, fontWeight: font.weight, color: ink.hex, fontSize: `${Math.round(20 * font.scale)}px` }}
              >
                — {name}
              </p>
            </div>
          )}
        </div>

        {/* Round the card */}
        {contributions.length > 1 && (
          <div className="flex items-center justify-between gap-2 border-t border-white/10 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <NavButton dir="prev" disabled={!hasPrev} onClick={prev} label={hasPrev ? contributions[index - 1].contributorName : null} />
            <NavButton dir="next" disabled={!hasNext} onClick={next} label={hasNext ? contributions[index + 1].contributorName : null} />
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function NavButton({
  dir,
  disabled,
  onClick,
  label,
}: {
  dir: 'prev' | 'next';
  disabled: boolean;
  onClick: () => void;
  label: string | null | undefined;
}) {
  const text = label?.trim() || 'A friend';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === 'prev' ? `Previous: ${text}` : `Next: ${text}`}
      className={`inline-flex min-h-[44px] min-w-0 max-w-[48%] items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-brand-fg transition-opacity disabled:opacity-0 ${
        dir === 'next' ? 'ml-auto flex-row-reverse' : ''
      }`}
      style={{ background: 'rgba(255,255,255,0.08)' }}
    >
      {dir === 'prev' ? <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />}
      <span className="truncate">{text}</span>
    </button>
  );
}

/** A voice note: one big play button and a waveform that fills as it plays. */
function VoicePlayer({
  url,
  seconds,
  accentRgb,
  name,
}: {
  url: string;
  seconds: number | null;
  accentRgb: string;
  name: string;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const [failed, setFailed] = useState(false);

  // Decode the note once for its real shape; a gentle made-up shape stands in
  // until then (or if the browser cannot decode it), so the player never
  // looks empty.
  useEffect(() => {
    let cancelled = false;
    const Ctx: typeof AudioContext | undefined =
      typeof window !== 'undefined'
        ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!Ctx) return;
    const ctx = new Ctx();
    fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`http ${r.status}`))))
      .then((buf) => ctx.decodeAudioData(buf))
      .then((audio) => {
        if (!cancelled) setPeaks(waveformPeaks(audio.getChannelData(0), BARS));
      })
      .catch(() => {
        /* keep the stand-in shape */
      })
      .finally(() => {
        void ctx.close().catch(() => undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const shape = useMemo(
    () => peaks ?? Array.from({ length: BARS }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.55) * Math.cos(i * 0.21))),
    [peaks],
  );

  useEffect(() => {
    const a = audioRef.current;
    return () => a?.pause();
  }, []);

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) {
      a.pause();
      return;
    }
    void a.play().catch(() => setFailed(true));
  };

  const total = seconds !== null && Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : null;
  const label = total !== null ? `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}` : null;

  return (
    <div
      className="flex items-center gap-3 rounded-[1.2rem] px-3 py-3"
      style={{ background: `rgba(${accentRgb},0.14)`, boxShadow: `inset 0 0 0 1px rgba(${accentRgb},0.35)` }}
    >
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(1);
        }}
        onTimeUpdate={(e) => {
          const a = e.currentTarget;
          const d = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : (total ?? 0);
          setProgress(d > 0 ? Math.min(1, a.currentTime / d) : 0);
        }}
        onError={() => setFailed(true)}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Pause voice note' : `Play ${name}'s voice note`}
        className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white"
        style={{ background: `rgb(${accentRgb})`, boxShadow: `0 0 22px -6px rgba(${accentRgb},0.9)` }}
      >
        {playing ? <Pause className="h-5 w-5" aria-hidden /> : <Play className="ml-0.5 h-5 w-5" aria-hidden />}
      </button>
      <div className="flex h-10 min-w-0 flex-1 items-center gap-[2px]" aria-hidden>
        {shape.map((h, i) => (
          <span
            key={i}
            className="flex-1 rounded-full"
            style={{
              height: `${Math.round(h * 100)}%`,
              background: i / shape.length <= progress ? `rgb(${accentRgb})` : 'rgba(255,255,255,0.28)',
            }}
          />
        ))}
      </div>
      <span className="flex shrink-0 items-center gap-1 text-[12px] tabular-nums text-brand-fg/70">
        <Mic className="h-3.5 w-3.5" aria-hidden />
        {failed ? 'Can’t play' : (label ?? 'Voice')}
      </span>
    </div>
  );
}
