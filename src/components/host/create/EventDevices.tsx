/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The host's own event on a laptop (the live wall) and a phone (the guest
 * welcome page), dressed in the template they picked. Owner, 2026-12-01: "we
 * should show laptop and phone with their event splash, based on whatever
 * theme they selected".
 *
 * Painted from the SAME pieces the guest pages use (ThemePackBackdrop /
 * SceneBackdrop + the pack's tokens and fonts), laid out at the real page
 * sizes (phone 390×844, wall 1440×900) and scaled to fit, so the painted
 * backdrop picks its portrait or landscape cut exactly as it does live. The
 * words and buttons are a faithful sketch. Instant and local: no iframe, no
 * extra app boot, nothing fetched but the pack's own art.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { themePackById, themePackVars } from '../../../lib/themePacks';
import { resolveScene } from '../../../lib/sceneThemes';
import { wallSamples } from '../../../lib/wizard/createMagic';
import type { EventKit } from '../../../lib/wizard/eventKits';
import ThemePackBackdrop from '../../theme/ThemePackBackdrop';
import SceneBackdrop from '../../theme/SceneBackdrop';
import FrontDoorSketch from '../../theme/FrontDoorSketch';

export const PHONE_W = 390;
export const PHONE_H = 844;
export const WALL_W = 1440;
export const WALL_H = 900;

/** Phone build stages while the event is being made; 'live' = finished. */
export type BuildStage = 'sketch' | 'dressed' | 'live';

/** Width of `ref`'s box divided by `designW` (re-measured on resize). */
function useFitScale(designW: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const measure = () => setScale(el.clientWidth / designW);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [designW]);
  return { ref, scale };
}

/** The pack's self-hosted font sheet, once per page (guest pages load it the same way). */
function usePackFonts(href: string | undefined) {
  useEffect(() => {
    if (!href || document.querySelector(`link[data-qc-fonts="${href}"]`)) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.qcFonts = href;
    document.head.appendChild(link);
  }, [href]);
}

interface Look {
  themed: boolean;
  vars: CSSProperties;
  display: CSSProperties;
  accent: CSSProperties;
  cta: CSSProperties;
  ink: string;
  muted: string;
  glass: string;
  glow: string;
}

/** Everything the two screens need to wear the kit's look. */
function useKitLook(kit: EventKit): Look {
  const pack = themePackById(kit.pack);
  usePackFonts(pack?.fonts.href);
  if (!pack) {
    return {
      themed: false,
      vars: {},
      display: { fontFamily: 'var(--font-serif)', fontWeight: 700, letterSpacing: '-0.03em' },
      accent: { fontFamily: 'var(--font-sans)', fontWeight: 600, letterSpacing: '0.14em', textTransform: 'uppercase' },
      cta: { background: '#D4D6FF', color: '#1A1740', boxShadow: '0 0 40px -6px rgba(212,214,255,0.8)' },
      ink: '#FFFFFF',
      muted: 'rgba(255,255,255,0.82)',
      glass: 'rgba(255,255,255,0.12)',
      glow: '#B9B6FF',
    };
  }
  const vars = (themePackVars({ pack: pack.id }) ?? {}) as CSSProperties;
  return {
    themed: true,
    vars,
    display: { fontFamily: pack.fonts.display, fontWeight: pack.fonts.displayWeight, letterSpacing: pack.fonts.displayTracking, lineHeight: 1.12 },
    accent: { fontFamily: pack.fonts.accent, fontStyle: 'italic' },
    cta: { background: pack.chrome.ctaBg, color: pack.chrome.ctaInk, boxShadow: `0 0 44px -6px ${pack.chrome.ctaGlow}` },
    ink: pack.colors.brandFg,
    muted: pack.colors.brandMuted,
    glass: pack.chrome.glass,
    glow: kit.wall?.glowColor ?? pack.colors.accent,
  };
}

function Backdrop({ kit }: { kit: EventKit }) {
  return kit.pack
    ? <ThemePackBackdrop theme={{ pack: kit.pack }} />
    : <SceneBackdrop scene={resolveScene(undefined)} className="absolute inset-0" />;
}

/* ── Phone: the guest welcome page ──────────────────────────────────── */

export function PhoneSplash({ kit, name, stage = 'live', className = '' }: {
  kit: EventKit;
  name: string;
  stage?: BuildStage;
  className?: string;
}) {
  const look = useKitLook(kit);
  const { ref, scale } = useFitScale(PHONE_W);
  return (
    <div className={`qc-phone ${className}`}>
      <div ref={ref} className="qc-phone-screen" style={look.vars}>
        <span className="qc-phone-island" />
        {scale > 0 && (
          <div className="qc-device-scaled" style={{ width: PHONE_W, height: PHONE_H, transform: `scale(${scale})` }}>
            <div className="qc-build-screen absolute inset-0" data-stage={stage === 'sketch' ? 'sketch' : 'dressed'}>
              <Backdrop kit={kit} />
            </div>
            <div className="qc-phone-veil" style={{ '--qc-veil': look.themed ? 'var(--color-brand-bg)' : '#0E0C30' } as CSSProperties} />
            <FrontDoorSketch
              name={name}
              tagline={kit.tagline.trim() || null}
              prints={wallSamples(kit.id).slice(0, 3).map((photo) => ({ photo }))}
              ink={look.ink}
              muted={look.muted}
              accent={look.glow}
              glass={look.glass}
              cta={look.cta}
              display={look.display}
              taglineStyle={look.themed ? { ...look.accent, fontSize: '4.6cqw' } : undefined}
              top="14cqw"
              stage={stage === 'sketch' ? 'words' : stage === 'dressed' ? 'prints' : 'live'}
            />
            {stage === 'sketch' && <div className="qc-shimmer" />}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Laptop: the live wall ──────────────────────────────────────────── */

export function LaptopWall({ kit, name, url, className = '' }: {
  kit: EventKit;
  name: string;
  /** The guest link, drawn as the wall's real QR. */
  url?: string;
  className?: string;
}) {
  const look = useKitLook(kit);
  const { ref, scale } = useFitScale(WALL_W);
  const shots = wallSamples(kit.id);
  const tiles = [...shots, ...shots].slice(0, 12);
  const tile: CSSProperties = {
    background: look.glass,
    boxShadow: `inset 0 0 0 1.5px rgba(255,255,255,0.22), 0 0 34px -6px ${look.glow}`,
  };
  return (
    <div className={className}>
      <div className="qc-laptop-lid">
        <div ref={ref} className="qc-laptop-screen" style={look.vars}>
          {scale > 0 && (
            <div className="qc-device-scaled" style={{ width: WALL_W, height: WALL_H, transform: `scale(${scale})` }}>
              <Backdrop kit={kit} />
              <div className="absolute inset-0 bg-black/15" />
              <div className="absolute inset-x-10 top-8 flex items-center gap-6 rounded-[28px] px-8 py-5" style={{ background: look.glass, backdropFilter: 'blur(16px)', color: look.ink, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.2)' }}>
                <span className="flex items-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-[18px] font-semibold tracking-[0.12em]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#6EF0A8]" /> LIVE
                </span>
                <p className="min-w-0 flex-1 truncate text-[48px] leading-tight" style={look.display}>{name || 'Your event'}</p>
                <div className="flex items-center gap-4">
                  <p className="text-right text-[20px] leading-tight" style={{ color: look.muted }}>Scan to join<br />the photo booth</p>
                  <span className="rounded-xl bg-[#faf6ef] p-2">
                    {url ? <QRCodeSVG value={url} size={92} bgColor="#faf6ef" fgColor="#1a1108" level="M" /> : <span className="block h-[92px] w-[92px] rounded bg-[#1a1108]/80" />}
                  </span>
                </div>
              </div>
              <div className="absolute inset-x-10 bottom-10 top-[200px] grid grid-cols-6 grid-rows-2 gap-6">
                {tiles.map((src, i) => (
                  <div key={i} className={`relative rounded-[22px] p-2 ${i === 0 ? 'qc-wall-arrive' : ''}`} style={tile}>
                    {i === 0 && <span className="qc-wall-beam" />}
                    <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full rounded-[16px] object-cover" />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="qc-laptop-base" />
    </div>
  );
}

/**
 * Laptop with the phone in front of it, bottom-right. Each device opens the
 * real page when the event is live (`links`). `perch` sits on top of the
 * laptop's lid, left (Beamy); leave room above the stage for it.
 */
export function DeviceStage({ kit, name, url, links, perch }: {
  kit: EventKit;
  name: string;
  url?: string;
  links?: { welcome: string; wall: string };
  perch?: ReactNode;
}) {
  const wrap = (node: ReactNode, href: string | undefined, label: string) => href
    ? <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className="qc-device-link">{node}</a>
    : node;
  return (
    <div className="relative w-full pb-[8%] pr-[9%]">
      {wrap(<LaptopWall kit={kit} name={name} url={url} />, links?.wall, `Open the live wall for ${name} in a new tab`)}
      <div className="absolute bottom-0 right-0 w-[27%] min-w-[96px]">
        {wrap(<PhoneSplash kit={kit} name={name} />, links?.welcome, `Open the guest welcome page for ${name} in a new tab`)}
      </div>
      {perch && <div className="absolute left-[5%] top-0 z-10 w-[17%] min-w-[80px] -translate-y-[56%]">{perch}</div>}
    </div>
  );
}
