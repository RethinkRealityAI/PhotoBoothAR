/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Sign the card" — the Pop-up card's part of the contribute page.
 *
 * Two ways to sign: TYPE (their message set in a handwriting face they pick,
 * shown live on a slip of the card's paper) or DRAW (a signature pad). Then
 * an ink (foil inks only when the host unlocked the showpiece designs) and
 * an optional voice note. Photo and video stay on the page's existing tabs.
 *
 * State is lifted to the page (one object) so the page's submit reads it,
 * and the pad is reached through a handle to export its PNG on send.
 */
import type { Ref } from 'react';
import { PenLine, Signature, Sparkles } from 'lucide-react';
import {
  SIGN_FONTS,
  availableInks,
  effectiveInk,
  signFont,
  signatureLine,
  type SignStyle,
} from '../../../lib/popupCard';
import SignPad, { type SignPadHandle } from './SignPad';
import VoiceNote, { type VoiceClip } from './VoiceNote';

export interface PopupSignState {
  style: SignStyle;
  /** The pad has strokes on it. */
  hasInk: boolean;
  voice: VoiceClip | null;
}

const label = 'font-label uppercase tracking-luxe text-[10px] text-brand-muted/70';

export default function PopupSignPanel({
  name,
  message,
  showpiece,
  state,
  onState,
  padRef,
}: {
  name: string;
  message: string;
  showpiece: boolean;
  state: PopupSignState;
  onState: (fn: (prev: PopupSignState) => PopupSignState) => void;
  padRef: Ref<SignPadHandle>;
}) {
  const { style } = state;
  const ink = effectiveInk(style, showpiece);
  const font = signFont(style.font);
  const inks = availableInks(showpiece);
  const set = (patch: Partial<SignStyle>) => onState((p) => ({ ...p, style: { ...p.style, ...patch } }));
  const { line } = signatureLine(message);
  const who = name.trim() || 'Your name';

  const foilText = ink.foil
    ? {
        background: `linear-gradient(100deg, ${ink.hex}, #fff6d6 45%, ${ink.hex} 70%)`,
        WebkitBackgroundClip: 'text' as const,
        backgroundClip: 'text' as const,
        WebkitTextFillColor: 'transparent',
      }
    : null;

  return (
    <section className="flex flex-col gap-3" aria-label="Sign the card">
      <div className="flex items-center justify-between gap-2">
        <span className={label}>Sign the card</span>
        <div className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] p-1" role="radiogroup" aria-label="How to sign">
          {(
            [
              { id: 'type', text: 'Type it', icon: PenLine },
              { id: 'ink', text: 'Draw it', icon: Signature },
            ] as const
          ).map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={style.kind === o.id}
              onClick={() => set({ kind: o.id })}
              className={`flex min-h-11 items-center gap-1.5 rounded-full px-4 font-label text-[10px] uppercase tracking-luxe transition ${
                style.kind === o.id ? 'bg-white/[0.14] text-brand-fg' : 'text-brand-muted/60'
              }`}
            >
              <o.icon className="h-3.5 w-3.5" aria-hidden /> {o.text}
            </button>
          ))}
        </div>
      </div>

      {style.kind === 'type' ? (
        <>
          {/* Live preview on a slip of the card's paper. */}
          <div
            className="rounded-2xl px-5 py-4"
            style={{ background: 'linear-gradient(180deg,#fbf6ea,#f3ead6)', boxShadow: 'inset 0 0 0 1px rgba(120,90,40,0.2)' }}
            aria-label="How your signature will look"
          >
            <p
              className="min-h-[2.6em] break-words"
              style={{
                fontFamily: font.family,
                fontWeight: font.weight,
                fontSize: `${Math.round(22 * font.scale)}px`,
                lineHeight: 1.25,
                color: line ? ink.hex : 'rgba(110,95,70,0.55)',
                ...(line ? foilText : null),
              }}
            >
              {line || 'Your message appears here in your chosen hand'}
            </p>
            <p
              className="mt-1 pl-6"
              style={{ fontFamily: font.family, fontWeight: font.weight, fontSize: `${Math.round(18 * font.scale)}px`, color: ink.hex, ...foilText }}
            >
              — {who}
            </p>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label="Handwriting">
            {SIGN_FONTS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={style.font === f.id}
                onClick={() => set({ font: f.id })}
                className={`flex min-h-11 shrink-0 flex-col items-center justify-center rounded-xl border px-3 py-1 transition ${
                  style.font === f.id ? 'border-[color:var(--color-accent)] bg-white/[0.1]' : 'border-white/10 bg-white/[0.03]'
                }`}
              >
                <span style={{ fontFamily: f.family, fontWeight: f.weight, fontSize: `${Math.round(18 * f.scale)}px`, lineHeight: 1.1 }} className="text-brand-fg">
                  {name.trim().split(/\s+/)[0] || 'Hello'}
                </span>
                <span className="font-sans text-[10px] text-brand-muted/70">{f.label}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <SignPad ref={padRef} ink={ink} onInkChange={(has) => onState((p) => ({ ...p, hasInk: has }))} />
      )}

      {/* Ink */}
      <div className="flex flex-col gap-1.5">
        <span className={label}>Ink</span>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Ink colour">
          {inks.map((i) => (
            <button
              key={i.id}
              type="button"
              role="radio"
              aria-checked={ink.id === i.id}
              aria-label={i.label}
              title={i.label}
              onClick={() => set({ ink: i.id })}
              className="relative h-11 w-11 rounded-full transition-transform"
              style={{
                background: i.foil ? `linear-gradient(135deg, ${i.hex}, #fff6d6 50%, ${i.hex})` : i.hex,
                // Selected: a white gap then a bright ring, readable on any theme.
                boxShadow:
                  ink.id === i.id
                    ? '0 0 0 3px rgba(255,255,255,0.95), 0 0 0 5px rgba(0,0,0,0.35)'
                    : 'inset 0 0 0 1px rgba(255,255,255,0.25)',
                transform: ink.id === i.id ? 'scale(0.88)' : undefined,
              }}
            >
              {i.foil && <Sparkles className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 text-white drop-shadow" aria-hidden />}
            </button>
          ))}
        </div>
      </div>

      <VoiceNote clip={state.voice} onClip={(voice) => onState((p) => ({ ...p, voice }))} />
    </section>
  );
}
