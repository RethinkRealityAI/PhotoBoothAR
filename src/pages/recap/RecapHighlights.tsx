/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The album's Highlights: the best shot of the event big, the rest around it at
 * their own proportions, and one button that saves them all. Only on an event
 * whose Photo AI picked at least four (lib/photoAi/highlights); every other
 * album never mounts this.
 *
 * Where each photo goes is pure and tested (lib/photoAi/highlightLayout): no
 * cropping to tiles, no stretching, on any width. This file measures the
 * space, puts the photos there and brings them in: the lead settles into place
 * while a beam crosses it, then the others land around it.
 *
 * REDUCED MOTION: the photos fade instead of travelling and the beam and the
 * drifting field soften (MagicField handles its own). If there is no
 * IntersectionObserver, nothing is ever hidden: no animation, never no photo.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { Check, Download, Loader2, Share } from 'lucide-react';
import type { Post } from '../../types';
import PostImage from '../../components/ui/PostImage';
import { MagicCelebration, MagicField, MagicScope, type KitMagic } from '../../components/magic/Magic';
import { highlightLayout } from '../../lib/photoAi/highlightLayout';
import { useShapes } from '../../lib/photoAi/useShapes';
import { shareFits } from '../../lib/wallSave';
import { isIos } from '../../lib/pwa/install';
import { Viewer } from './RecapAlbum';
import { useAlbumSave } from './useAlbumSave';
import { K_BODY, K_EYEBROW, K_H2, K_PRIMARY, K_SECONDARY } from './recapStyles';

/** Every photo is measured at this size, and most are drawn at it, so it is fetched once. */
const TILE_WIDTH = 300;
/** The few sizes the bigger ones are asked for at, so turning a phone fetches little. */
const fetchWidth = (w: number) => [TILE_WIDTH, 480, 720].find((step) => w <= step) ?? 1080;

const CSS = `
.hl-tile { box-shadow: 0 18px 40px -24px var(--k-shadow); }
.hl-tile img, .hl-tile video { transition: transform 0.7s cubic-bezier(0.2, 0.7, 0.2, 1); }
.hl-tile:hover img, .hl-tile:hover video, .hl-tile:focus-visible img { transform: scale(1.03); }
.hl-lead { box-shadow: 0 34px 80px -34px rgba(var(--k-accent-rgb), 0.75), 0 24px 50px -30px var(--k-shadow); }
.hl-beam {
  position: absolute; inset: -20% auto -20% 0; width: 46%; pointer-events: none;
  background: linear-gradient(90deg, transparent, rgba(var(--k-glow-rgb), 0.34) 45%, rgba(255, 255, 255, 0.42) 52%, rgba(var(--k-accent-rgb), 0.28) 60%, transparent);
  mix-blend-mode: screen; transform: translateX(-160%) skewX(-16deg);
}
.hl-play .hl-beam { animation: hl-beam 9s 0.5s cubic-bezier(0.4, 0, 0.2, 1) infinite; }
@keyframes hl-beam { 0% { transform: translateX(-160%) skewX(-16deg); } 17%, 100% { transform: translateX(330%) skewX(-16deg); } }
@media (prefers-reduced-motion: reduce) {
  .hl-play .hl-beam { animation: none; }
  .hl-tile:hover img, .hl-tile:hover video, .hl-tile:focus-visible img { transform: none; }
}
`;

export default function RecapHighlights({ photos, title, filePrefix, magic, play, reducedMotion }: {
  /** Best first, at least four. */
  photos: readonly Post[];
  title: string;
  filePrefix: string;
  /** The event's own particles and colours. */
  magic: KitMagic;
  /** False while the opening still covers the page. */
  play: boolean;
  reducedMotion: boolean;
}) {
  const stageRef = useRef<HTMLUListElement>(null);
  const [space, setSpace] = useState({ width: 0, screen: 800 });
  const [open, setOpen] = useState<Post | null>(null);
  const { shapes, ready } = useShapes(photos, TILE_WIDTH);
  const layout = highlightLayout(shapes, space.width, { gap: space.width < 560 ? 8 : 12, maxLead: space.screen * 0.85 });

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (el === null) return;
    const read = () => setSpace({ width: el.clientWidth, screen: window.innerHeight });
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The arrival: once, when the photos are on screen and measured.
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (stage === null || !play || !ready || typeof IntersectionObserver === 'undefined') return;
    let started = false;
    const ctx = gsap.context(() => {
      gsap.set('[data-hl]', { opacity: 0 });
    }, stage);
    const io = new IntersectionObserver((entries) => {
      if (started || !entries.some((e) => e.isIntersecting)) return;
      started = true;
      io.disconnect();
      setShown(true);
      ctx.add(() => {
        if (reducedMotion) {
          gsap.to('[data-hl]', { opacity: 1, duration: 0.6, ease: 'none', stagger: 0.04 });
          return;
        }
        const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
        tl.fromTo('[data-hl="lead"]', { opacity: 0, y: 46, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 1 });
        // The picture itself settles inside its frame and ends whole.
        tl.fromTo('[data-hl="lead"] [data-hl-picture]', { scale: 1.14 }, { scale: 1, duration: 2, ease: 'power2.out' }, 0);
        tl.fromTo(
          '[data-hl="rest"]',
          { opacity: 0, y: 38, scale: 0.9, rotate: (i: number) => (i % 2 === 0 ? -4 : 4) },
          { opacity: 1, y: 0, scale: 1, rotate: 0, duration: 0.8, stagger: 0.055 },
          0.35,
        );
      });
    }, { threshold: 0.05 });
    io.observe(stage);
    return () => { io.disconnect(); ctx.revert(); };
  }, [play, ready, reducedMotion]);

  /* ── Saving ── */
  const { save, shareable, collect, handOff } = useAlbumSave(photos, { filePrefix, title, zipName: 'highlights' });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);
  const offerShare = save.phase === 'ready' && shareFits(shareable, save.files.length);
  const ios = isIos(navigator.userAgent, navigator.maxTouchPoints ?? 0);

  async function give(mode: 'share' | 'zip') {
    setError(null);
    const out = await handOff(mode);
    setError(out.error);
    if (out.saved) setSaved((n) => n + 1);
  }
  async function start() {
    setError(null);
    // A phone needs a fresh tap for its share sheet; a laptop can simply save.
    if (await collect() && !shareable) await give('zip');
  }

  const line = save.phase === 'error' ? save.message
    : error !== null ? error
      : saved > 0 ? (ios ? 'Saved. Look in Photos, or in Files for the .zip.' : 'Saved. Have a look in your downloads or gallery.')
        : save.phase === 'ready' && save.failed > 0 ? `${save.failed} couldn’t be fetched. The rest are ready.`
          : null;

  return (
    <>
      <section id="highlights" data-reveal aria-labelledby="recap-highlights-heading" className="scroll-mt-6">
        <style>{CSS}</style>
        <MagicScope magic={magic}>
          {/* The event's own particles, across the whole page and fading out at the
              top and bottom so the band has no edges. */}
          <div
            aria-hidden
            className="pointer-events-none absolute -inset-y-16 left-1/2 w-screen -translate-x-1/2 opacity-70"
            style={{ maskImage: 'linear-gradient(transparent, #000 18%, #000 78%, transparent)', WebkitMaskImage: 'linear-gradient(transparent, #000 18%, #000 78%, transparent)' }}
          >
            <MagicField magic={magic} count={16} glimmers={false} />
          </div>

          <div className="relative flex flex-col gap-5 sm:gap-6">
            <header className="flex flex-col gap-1">
              <p className={`${K_EYEBROW} !text-xs`}>Highlights</p>
              <h2 id="recap-highlights-heading" className={`${K_H2} sm:!text-[2.6rem]`}>The best shots</h2>
              <p className={K_BODY}>Tap one to see it big. The whole album is further down.</p>
            </header>

            <ul ref={stageRef} className={`relative ${shown ? 'hl-play' : ''}`} style={{ height: layout.height }}>
              {layout.boxes.map((b, i) => {
                const p = photos[i];
                const lead = i === 0;
                return (
                  <li key={p.id} data-hl={lead ? 'lead' : 'rest'} className="absolute" style={{ left: b.x, top: b.y, width: b.w, height: b.h }}>
                    <button
                      type="button"
                      onClick={() => setOpen(p)}
                      aria-label={`${p.guest_name ? `Open ${p.guest_name}’s highlight` : 'Open this highlight'}${lead ? ', the opening shot' : ''}`}
                      className={`hl-tile relative block h-full w-full overflow-hidden border border-[color:var(--k-line)] bg-black/30 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--k-accent)] ${lead ? 'hl-lead rounded-[1.6rem]' : 'rounded-2xl'}`}
                    >
                      <span data-hl-picture className="absolute inset-0 block">
                        {p.media_type === 'video' ? (
                          <video
                            src={`${p.image_url}#t=0.1`}
                            className="h-full w-full object-cover"
                            preload="metadata"
                            muted
                            playsInline
                            // The opening shot plays by itself, silently, like the clip it is.
                            autoPlay={lead}
                            loop={lead}
                            aria-hidden
                          />
                        ) : (
                          <PostImage src={p.image_url} alt="" whole eager displayWidth={fetchWidth(b.w)} className="h-full w-full object-cover" />
                        )}
                      </span>
                      {p.media_type === 'video' && !lead && (
                        <span className="pointer-events-none absolute bottom-2 left-2 rounded-lg bg-black/65 px-2 py-0.5 font-sans text-xs text-white">Clip</span>
                      )}
                      {lead && <span aria-hidden className="hl-beam" />}
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-col items-center gap-3 text-center">
              <div className="flex w-full flex-wrap items-center justify-center gap-2">
                {save.phase === 'ready' ? (
                  <>
                    {offerShare && (
                      <button type="button" onClick={() => void give('share')} className={`${K_PRIMARY} !text-xs w-full sm:w-auto`}>
                        <Share className="h-4 w-4" aria-hidden /> {ios ? 'Save to Photos' : 'Save or share'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void give('zip')}
                      className={`${offerShare ? K_SECONDARY : K_PRIMARY} !text-xs w-full sm:w-auto`}
                    >
                      {saved > 0 && !offerShare ? <Check className="h-4 w-4" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
                      {saved > 0 && !offerShare ? 'Save again' : 'Download .zip'}
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => void start()} disabled={save.phase === 'collecting'} className={`${K_PRIMARY} !text-xs w-full sm:w-auto`}>
                    {save.phase === 'collecting' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
                    {save.phase === 'collecting' ? `Collecting ${save.done} of ${save.total}…` : 'Save highlights'}
                  </button>
                )}
              </div>
              <p role={save.phase === 'error' || error !== null ? 'alert' : 'status'} className="min-h-5 font-sans text-[13px] leading-relaxed text-[color:var(--k-muted)]">
                {line}
              </p>
            </div>
          </div>
        </MagicScope>
      </section>

      {open !== null && <Viewer post={open} filePrefix={filePrefix} onClose={() => setOpen(null)} />}
      <MagicCelebration fire={saved} magic={magic} line="Saved! Lovely shots." beamy={false} />
    </>
  );
}
