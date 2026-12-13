/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Guest moments for KEEPING the night: the album email offer and the
 * "scan to get this photo" hand-off. Props only, so the magic gallery
 * (/magic-preview?only=album-optin) renders exactly what guests see.
 *
 *   • AlbumOptInCard  the "Get the album by email" card. One component for
 *                     the Sent screen (look 'booth'), the guest welcome page
 *                     (look 'scene') and My photos (look 'page'); the state
 *                     lives in components/booth/AlbumOptIn.
 *   • HandoffQrCard   a QR that opens this one photo on another phone (a
 *                     staffed booth phone hands each guest their own shot).
 *
 * Platform surfaces only: every caller gates on `source === 'db'`.
 */
import { forwardRef, useId, type FormEvent, type ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertCircle, Loader2, Mail, MailCheck, Smartphone } from 'lucide-react';
import { BEAMY_STILL, MagicScope, type KitMagic } from '../Magic';
import type { MagicSample } from './types';

export type OptInPhase = 'idle' | 'saving' | 'done' | 'error';
/** booth = the Sent screen's dark glass · scene = the welcome page's scene
 *  ink (light or dark) · page = My photos' theme tokens. */
export type OptInLook = 'booth' | 'scene' | 'page';

const LOOKS: Record<OptInLook, { card: string; ink: string; muted: string; field: string; cta: string; chip: string }> = {
  booth: {
    card: 'glass',
    ink: 'text-ivory',
    muted: 'text-champagne/75',
    field: 'border border-gold-400/25 bg-noir-800/70 text-ivory placeholder:text-champagne/35 focus:border-gold-400/70',
    cta: 'bg-foil text-[color:var(--on-accent)] glow-accent',
    chip: 'bg-black/30 text-ivory',
  },
  scene: {
    card: 'sc-glass',
    ink: 'sc-ink',
    muted: 'sc-muted',
    field: 'sc-chip border border-transparent sc-ink placeholder:opacity-60 focus:border-[color:var(--sc-accent)]',
    cta: 'sc-cta',
    chip: 'sc-chip sc-ink',
  },
  page: {
    card: 'liquid-glass',
    ink: 'text-brand-fg',
    muted: 'text-brand-muted',
    field: 'border border-white/15 bg-black/25 text-brand-fg placeholder:text-brand-muted/50 focus:border-[color:var(--color-accent)]',
    cta: 'bg-foil text-[color:var(--on-accent)] glow-accent',
    chip: 'bg-black/25 text-brand-fg',
  },
};

const ICON_BG = { background: 'color-mix(in srgb, var(--color-accent) 22%, transparent)', color: 'var(--color-accent)' };

export interface AlbumOptInCardProps {
  look: OptInLook;
  phase: OptInPhase;
  email: string;
  /** The error line (phase 'error'), already in guest words. */
  note?: string;
  onEmail: (v: string) => void;
  onSubmit: (e: FormEvent) => void;
  /** Event name for the headline ("…from Ada & Tunde"). */
  eventName?: string;
  className?: string;
  /** One row (icon, title, field, button) for a wide page with room to
   *  spare: the welcome page from tablets up. */
  inline?: boolean;
}

/**
 * "Get the album by email". The button answers the instant it is pressed (a
 * spinner, and the field locks), an address that is plainly incomplete is
 * caught before anything is sent, and an error is a full-size line with an
 * icon, never a faint footnote: one guest pressed "Send me the album" over and
 * over because nothing seemed to happen.
 */
export const AlbumOptInCard = forwardRef<HTMLInputElement, AlbumOptInCardProps>(function AlbumOptInCard(
  { look, phase, email, note, onEmail, onSubmit, eventName, className = '', inline = false },
  inputRef,
) {
  const L = LOOKS[look];
  const saving = phase === 'saving';
  const errorId = useId();
  if (inline && phase === 'done') {
    return (
      <div role="status" className={`${L.card} relative flex min-h-[60px] items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left animate-rise-in ${className}`}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={ICON_BG}>
          <MailCheck className="h-[18px] w-[18px]" aria-hidden />
        </span>
        <span className={`min-w-0 flex-1 font-sans text-[14px] leading-snug ${L.muted}`}>
          <span className={`font-semibold ${L.ink}`}>You’re on the list.</span> The album lands in your inbox after the event.
        </span>
      </div>
    );
  }
  if (inline) {
    return (
      <form
        noValidate
        onSubmit={onSubmit}
        aria-busy={saving}
        className={`${L.card} relative rounded-2xl px-2.5 py-2.5 text-left ${className}`}
      >
        <div className="flex items-center gap-3">
          <span className="ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={ICON_BG}>
            <Mail className="h-[18px] w-[18px]" aria-hidden />
          </span>
          <span className={`hidden shrink-0 whitespace-nowrap font-sans text-[14px] font-semibold ${L.ink} md:block`}>
            Get every photo by email
          </span>
          <input
            ref={inputRef}
            type="email"
            name="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            placeholder="you@example.com"
            aria-label={eventName ? `Your email for the album from ${eventName}` : 'Your email address for the album'}
            aria-invalid={phase === 'error' ? true : undefined}
            aria-describedby={phase === 'error' && note ? errorId : undefined}
            value={email}
            readOnly={saving}
            onChange={(e) => onEmail(e.target.value.slice(0, 320))}
            maxLength={320}
            // 16px: iOS zooms the page into any smaller field.
            className={`min-h-11 w-full min-w-0 flex-1 rounded-xl px-3.5 font-sans text-[16px] outline-none transition-colors ${L.field}`}
          />
          <button
            type="submit"
            aria-disabled={saving}
            className={`pressable inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 font-label text-[12px] font-semibold uppercase tracking-wide transition-all active:scale-95 ${L.cta} ${saving ? 'brightness-95' : 'hover:brightness-110'}`}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {saving ? 'Saving…' : 'Send me the album'}
          </button>
        </div>
        {phase === 'error' && note && (
          <p
            id={errorId}
            role="alert"
            className={`mt-2 flex items-start gap-2 rounded-xl px-3 py-2 font-sans text-[13px] font-medium leading-snug ${L.chip}`}
          >
            <AlertCircle className="mt-px h-4 w-4 shrink-0" style={{ color: 'var(--color-accent)' }} aria-hidden />
            {note}
          </p>
        )}
      </form>
    );
  }
  if (phase === 'done') {
    return (
      <div role="status" className={`${L.card} relative flex items-center gap-3 rounded-2xl px-4 py-4 text-left animate-rise-in ${className}`}>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" style={ICON_BG}>
          <MailCheck className="h-5 w-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block font-sans text-[15px] font-semibold leading-snug ${L.ink}`}>You’re on the list</span>
          <span className={`mt-0.5 block font-sans text-[13px] leading-snug ${L.muted}`}>
            The album lands in your inbox after the event.
          </span>
        </span>
        <img src={BEAMY_STILL} alt="" aria-hidden width={360} height={330} className="h-12 w-auto shrink-0 drop-shadow-[0_8px_14px_rgba(10,8,40,0.4)]" />
      </div>
    );
  }
  return (
    <form
      noValidate
      onSubmit={onSubmit}
      aria-busy={saving}
      className={`${L.card} relative overflow-hidden rounded-2xl px-4 pb-4 pt-3.5 text-left ${className}`}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full" style={ICON_BG}>
          <Mail className="h-[18px] w-[18px]" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block font-sans text-[15px] font-semibold leading-snug ${L.ink}`}>
            Get every photo by email
          </span>
          <span className={`mt-0.5 block font-sans text-[13px] leading-snug ${L.muted}`}>
            {eventName ? `One email after ${eventName} with the whole album.` : 'One email after the event with the whole album.'}
            {' '}Unsubscribe anytime.
          </span>
        </span>
      </div>
      <div className="mt-3 flex flex-col gap-2 min-[400px]:flex-row">
        <input
          ref={inputRef}
          type="email"
          name="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          placeholder="you@example.com"
          aria-label="Your email address for the album"
          aria-invalid={phase === 'error' ? true : undefined}
          aria-describedby={phase === 'error' && note ? errorId : undefined}
          value={email}
          readOnly={saving}
          onChange={(e) => onEmail(e.target.value.slice(0, 320))}
          maxLength={320}
          // 16px: iOS zooms the page into any smaller field.
          className={`min-h-12 w-full min-w-0 flex-1 rounded-xl px-4 font-sans text-[16px] outline-none transition-colors ${L.field}`}
        />
        <button
          type="submit"
          aria-disabled={saving}
          className={`pressable inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl px-5 font-label text-[12px] font-semibold uppercase tracking-wide transition-all active:scale-95 ${L.cta} ${saving ? 'brightness-95' : 'hover:brightness-110'}`}
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {saving ? 'Saving…' : 'Send me the album'}
        </button>
      </div>
      {phase === 'error' && note && (
        <p
          id={errorId}
          role="alert"
          className={`mt-2.5 flex items-start gap-2 rounded-xl px-3 py-2 font-sans text-[13px] font-medium leading-snug ${L.chip}`}
        >
          <AlertCircle className="mt-px h-4 w-4 shrink-0" style={{ color: 'var(--color-accent)' }} aria-hidden />
          {note}
        </p>
      )}
    </form>
  );
});

export interface HandoffQrCardProps {
  url: string;
  /** Lead with it (a shared booth phone): a bigger code and a firmer line. */
  prominent?: boolean;
  /** The post waits for the host's OK; the page will say so too. */
  pending?: boolean;
  className?: string;
}

/**
 * "Scan to get this photo": opens this one photo on the guest's own phone,
 * where they can keep it and join the album. Compact on the guest's own
 * phone (a friend can grab it), leading on a shared booth phone.
 */
export function HandoffQrCard({ url, prominent = false, pending = false, className = '' }: HandoffQrCardProps) {
  const size = prominent ? 132 : 84;
  return (
    <div
      className={`glass flex items-center gap-4 rounded-2xl p-3 pr-4 text-left ${className}`}
      style={prominent ? { boxShadow: 'inset 0 0 0 1px rgba(var(--accent-rgb),0.5), 0 12px 30px -14px rgba(var(--accent-rgb),0.7)' } : undefined}
    >
      <div className="shrink-0 rounded-xl bg-white p-1.5" data-ph-block>
        <QRCodeSVG value={url} size={size} bgColor="#FFFFFF" fgColor="#0B0A14" level="M" title="QR code for this photo" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 font-label text-[10px] uppercase tracking-wide text-gold-300">
          <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {prominent ? 'Your photo, your phone' : 'Not your phone?'}
        </p>
        <p className={`mt-1 font-sans font-semibold leading-snug text-ivory ${prominent ? 'text-[17px]' : 'text-[15px]'}`}>
          Scan to get this photo
        </p>
        <p className="mt-0.5 font-sans text-[12px] leading-snug text-champagne/70">
          {pending
            ? 'It opens once the hosts approve it, with the album sign-up.'
            : 'Save it on your own phone and get the album by email.'}
        </p>
      </div>
    </div>
  );
}

/* ── Gallery samples ─────────────────────────────────────────────────── */

const noop = () => {};
const SAMPLE_URL = 'https://beamwall.app/e/ada-and-tunde/me?post=3f2b8c1e-9a4d-4c7e-8f00-1b2c3d4e5f60';

function OnStage({ magic, children }: { magic: KitMagic; children: ReactNode }) {
  return (
    <MagicScope magic={magic} className="flex justify-center px-4 py-8">
      <div className="w-full max-w-xs">{children}</div>
    </MagicScope>
  );
}

export const SAMPLES: MagicSample[] = [
  {
    id: 'album-optin',
    title: 'Album email offer (Sent!, welcome page, My photos)',
    where: '/e/:slug/booth after a send · /e/:slug/welcome · /e/:slug/me',
    audience: 'guest',
    render: ({ magic }) => (
      <OnStage magic={magic}>
        <AlbumOptInCard look="booth" phase="idle" email="" onEmail={noop} onSubmit={(e) => e.preventDefault()} eventName="Ada & Tunde’s Wedding" />
      </OnStage>
    ),
  },
  {
    id: 'album-optin-saving',
    title: 'Album email offer, saving',
    where: '/e/:slug/booth after a send',
    audience: 'guest',
    render: ({ magic }) => (
      <OnStage magic={magic}>
        <AlbumOptInCard look="booth" phase="saving" email="ada@example.com" onEmail={noop} onSubmit={(e) => e.preventDefault()} />
      </OnStage>
    ),
  },
  {
    id: 'album-optin-error',
    title: 'Album email offer, address incomplete',
    where: '/e/:slug/booth after a send',
    audience: 'guest',
    render: ({ magic }) => (
      <OnStage magic={magic}>
        <AlbumOptInCard look="booth" phase="error" email="ada@example" note="That address looks incomplete — mind checking it?" onEmail={noop} onSubmit={(e) => e.preventDefault()} />
      </OnStage>
    ),
  },
  {
    id: 'album-optin-done',
    title: 'Album email offer, saved',
    where: '/e/:slug/booth · /welcome · /me',
    audience: 'guest',
    render: ({ magic }) => (
      <OnStage magic={magic}>
        <AlbumOptInCard look="booth" phase="done" email="" onEmail={noop} onSubmit={(e) => e.preventDefault()} />
      </OnStage>
    ),
  },
  {
    id: 'handoff-qr',
    title: 'Scan to get this photo (guest’s own phone)',
    where: '/e/:slug/booth after a send',
    audience: 'guest',
    render: ({ magic }) => (
      <OnStage magic={magic}><HandoffQrCard url={SAMPLE_URL} /></OnStage>
    ),
  },
  {
    id: 'handoff-qr-shared',
    title: 'Scan to get this photo (a shared booth phone)',
    where: '/e/:slug/booth after a send, 6+ sends from one phone',
    audience: 'guest',
    render: ({ magic }) => (
      <OnStage magic={magic}><HandoffQrCard url={SAMPLE_URL} prominent /></OnStage>
    ),
  },
];
