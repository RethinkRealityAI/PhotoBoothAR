/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The picture at the top of each booth-intro step. Real platform imagery over
 * generic icons (Dapo, 2026-11-26): Beamy himself, the event's OWN looks
 * fanned out over a guest, the event's own frame standing up in a room, and a
 * live drawing of the booth's real buttons that points at each one in turn.
 *
 * Content animation always plays (brand rule: the owner's machine reports
 * prefers-reduced-motion and story motion must still read); reduced motion
 * only drops the decorative float.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Aperture, Camera, ChevronLeft, EyeOff, Film, Hand, Heart, LayoutGrid, Send, Sparkles, SwitchCamera, Trophy, Video } from 'lucide-react';
import type { IntroArt as Art, IntroLook } from '../../../lib/boothIntro';
import type { LookTab } from '../../../lib/lookTerms';
import beamyHello from '../../../assets/sales/v2/beamy-hello.webp';
import beamyCrown from '../../../assets/sales/v2/beamy-crown.webp';
import beamyBlast from '../../../assets/sales/beamy-blast.webp';
import trophy from '../../../assets/landing/trophy-cutout.webp';
import wallBirthday from '../../../assets/booth-intro/wall-birthday.webp';
import wallConference from '../../../assets/booth-intro/wall-conference.webp';
import wallGala from '../../../assets/booth-intro/wall-gala.webp';
import wallStandin from '../../../assets/booth-intro/wall-standin.webp';
import wallTradeshow from '../../../assets/booth-intro/wall-tradeshow.webp';
import wallWedding from '../../../assets/booth-intro/wall-wedding.webp';
import touchupPhoto from '../../../assets/booth-intro/touchup-photo.webp';
import { RETOUCH_LOOKS, type RetouchLookId } from '../../../lib/retouch';
import worldRoom from '../../../assets/landing/wall-scene.webp';
import { useStandin } from '../../theme/useStandin';

/** Beamy's little face for the step label (public/, served as-is). */
export const beamyGreet = '/mascot/beamy-greet.webp';

const TAB_NOUN: Record<LookTab, string> = { frames: 'Frame', props: 'Prop', paint: 'Paint', effects: 'Effect' };

/** A soft accent glow behind the art. */
function Glow({ className = 'inset-6' }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`absolute ${className} rounded-full blur-2xl`}
      style={{ background: 'radial-gradient(closest-side, color-mix(in srgb, var(--sc-accent) 45%, transparent), transparent)' }}
    />
  );
}

function Floating({ children, delay = 0, amp = 6, style, className = '' }: { children: ReactNode; delay?: number; amp?: number; style?: CSSProperties; className?: string }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.div
      className={className}
      style={style}
      animate={reduced ? undefined : { y: [0, -amp, 0] }}
      transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut', delay }}
    >
      {children}
    </motion.div>
  );
}

const BEAMY = { hello: beamyHello, crown: beamyCrown, blast: beamyBlast } as const;

function BeamyArt({ pose }: { pose: keyof typeof BEAMY }) {
  // The blast is a lit scene, not a cutout: it fills the stage edge to edge.
  if (pose === 'blast') {
    return (
      <motion.img
        src={beamyBlast}
        alt=""
        draggable={false}
        className="absolute inset-0 h-full w-full object-cover"
        style={{ objectPosition: '50% 58%' }}
        initial={{ scale: 1.12, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
      />
    );
  }
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <Glow className="inset-4" />
      <Floating className="relative h-[92%]">
        <motion.img
          src={BEAMY[pose]}
          alt=""
          draggable={false}
          className="h-full w-auto object-contain drop-shadow-[0_18px_30px_rgba(10,8,40,0.45)]"
          initial={{ scale: 0.86, opacity: 0, rotate: pose === 'hello' ? -6 : 0 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 220, damping: 16 }}
        />
      </Floating>
    </div>
  );
}

/** A look card: a frame drawn over a guest (frames are see-through), anything else its own picture. */
function LookCard({ look, className = '', style }: { look: IntroLook; className?: string; style?: CSSProperties }) {
  const boothStandin = useStandin();
  return (
    <div className={`relative overflow-hidden rounded-[18px] bg-black/30 ${className}`} style={{ boxShadow: '0 16px 30px -14px rgba(10,8,40,0.7), inset 0 0 0 1px rgba(255,255,255,0.28)', ...style }}>
      {look.tab === 'frames' && <img src={boothStandin} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />}
      {look.thumb && (
        <img
          src={look.thumb}
          alt=""
          draggable={false}
          className={`absolute inset-0 h-full w-full ${look.tab === 'frames' ? 'object-fill' : 'object-cover'}`}
        />
      )}
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-5 text-left font-sans text-[11px] font-semibold text-white">
        {TAB_NOUN[look.tab]}
      </span>
    </div>
  );
}

function LooksArt({ looks }: { looks: IntroLook[] }) {
  const n = looks.length;
  const spread = n === 1 ? [0] : n === 2 ? [-7, 7] : [-10, 0, 10];
  const shift = n === 1 ? [0] : n === 2 ? [-46, 46] : [-84, 0, 84];
  return (
    <div className="relative h-full w-full">
      <Glow className="inset-8" />
      {looks.map((l, i) => (
        <motion.div
          key={l.id}
          className="absolute left-1/2 top-1/2"
          initial={{ x: '-50%', y: '-40%', rotate: 0, opacity: 0 }}
          animate={{ x: `calc(-50% + ${shift[i]}px)`, y: '-50%', rotate: spread[i], opacity: 1 }}
          transition={{ type: 'spring', stiffness: 170, damping: 18, delay: 0.08 * i }}
          style={{ zIndex: i === Math.floor(n / 2) ? 2 : 1 }}
        >
          <Floating delay={i * 0.6} amp={5}>
            <LookCard look={l} className="h-[164px] w-[110px]" />
          </Floating>
        </motion.div>
      ))}
    </div>
  );
}

/** The event's frame standing life-size in a room, a placement ring on the floor, Beamy beside it. */
function WorldArt({ frame }: { frame: IntroLook | null }) {
  return (
    <div className="relative h-full w-full overflow-hidden rounded-[inherit]">
      {frame?.thumb ? (
        <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, #120f33 0%, #241d5c 58%, #0b0926 59%, #1a1547 100%)' }}>
          <svg viewBox="0 0 340 220" preserveAspectRatio="none" className="absolute inset-0 h-full w-full opacity-40">
            {[-160, -100, -40, 20, 80, 140, 200, 260, 320, 380, 440, 500].map((x) => (
              <line key={x} x1={170} y1={128} x2={x} y2={220} stroke="var(--sc-accent)" strokeWidth={0.7} />
            ))}
            {[140, 156, 178, 206].map((y) => <line key={y} x1={0} y1={y} x2={340} y2={y} stroke="var(--sc-accent)" strokeWidth={0.6} />)}
          </svg>
        </div>
      ) : (
        <img src={worldRoom} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" draggable={false} />
      )}
      {/* Placement ring: the same "tap to place" reticle the booth draws on the floor. */}
      <motion.div
        aria-hidden
        className="absolute left-[38%] top-[80%] h-[26px] w-[120px] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2"
        style={{ borderColor: 'color-mix(in srgb, var(--sc-accent) 80%, white)' }}
        animate={{ scale: [0.8, 1.08, 0.8], opacity: [0.5, 1, 0.5] }}
        transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
      />
      {frame?.thumb && (
        <div className="absolute left-[38%] top-[12%] h-[70%] -translate-x-1/2" style={{ perspective: 600 }}>
          <motion.div
            className="relative h-full overflow-hidden rounded-[6px]"
            style={{ aspectRatio: '9 / 16', transformStyle: 'preserve-3d', boxShadow: '0 22px 30px -16px rgba(0,0,0,0.8), inset 0 0 0 1px rgba(255,255,255,0.35)' }}
            initial={{ rotateY: -50, y: 30, opacity: 0 }}
            animate={{ rotateY: -18, y: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 90, damping: 14 }}
          >
            <div className="absolute inset-0" style={{ background: 'linear-gradient(160deg, rgba(255,255,255,0.22), rgba(255,255,255,0.05) 45%, color-mix(in srgb, var(--sc-accent) 22%, transparent))' }} />
            <img src={frame.thumb} alt="" className="absolute inset-0 h-full w-full object-fill" draggable={false} />
          </motion.div>
        </div>
      )}
      <Floating className="absolute bottom-[6%] right-[9%] h-[56%]" amp={4} delay={0.4}>
        <img src={beamyHello} alt="" className="h-full w-auto object-contain drop-shadow-[0_14px_20px_rgba(0,0,0,0.5)]" draggable={false} />
      </Floating>
      <span className="absolute left-3 top-3 rounded-full px-2.5 py-1 font-sans text-[11px] font-bold tracking-wide text-white" style={{ background: 'color-mix(in srgb, var(--sc-accent) 70%, #1a1740)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.4)' }}>
        AR
      </span>
    </div>
  );
}

function CutoutArt({ src, badge }: { src: string; badge?: string }) {
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <Glow className="inset-5" />
      <Floating className="relative h-[94%]" amp={5}>
        <motion.img
          src={src}
          alt=""
          draggable={false}
          className="h-full w-auto object-contain"
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 200, damping: 18 }}
        />
      </Floating>
      {badge && (
        <span className="absolute right-[22%] top-[14%] flex h-9 min-w-9 items-center justify-center gap-1 rounded-full px-2.5 font-sans text-[15px] font-bold sc-cta">
          <Trophy className="h-4 w-4" aria-hidden />{badge}
        </span>
      )}
    </div>
  );
}

function ImageArt({ url }: { url: string }) {
  return (
    <div className="relative h-full w-full overflow-hidden rounded-[inherit]">
      <img src={url} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-xl" draggable={false} />
      <motion.img
        src={url}
        alt=""
        draggable={false}
        className="relative h-full w-full object-contain p-2"
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.35 }}
      />
    </div>
  );
}

/* ── The gestures step: the booth's real gesture button and its card ── */

/** The side rail's gesture button, drawn large: glass hand, sparkle in the event's colour. */
function GestureButtonArt({ size = 64 }: { size?: number }) {
  return (
    <span
      className="relative flex items-center justify-center rounded-full backdrop-blur-md"
      style={{
        width: size,
        height: size,
        background: 'linear-gradient(160deg, rgba(255,255,255,0.34), rgba(255,255,255,0.10))',
        boxShadow: '0 0 0 1.5px color-mix(in srgb, var(--sc-accent) 60%, transparent), 0 0 26px -4px var(--sc-accent), inset 0 1px 0 rgba(255,255,255,0.6), 0 14px 26px -12px rgba(0,0,0,0.7)',
      }}
    >
      <Hand className="text-white" style={{ width: size * 0.43, height: size * 0.43 }} strokeWidth={1.9} aria-hidden />
      <Sparkles
        className="absolute"
        style={{ color: 'var(--sc-accent)', width: size * 0.25, height: size * 0.25, right: size * 0.15, top: size * 0.13, filter: 'drop-shadow(0 0 4px var(--sc-accent))' }}
        strokeWidth={2.4}
        aria-hidden
      />
    </span>
  );
}

/** Generic moves for a booth whose Looks react but that has no event power-ups. */
const LOOK_MOVES = [{ gesture: 'Smile', effect: '' }, { gesture: 'Open your mouth', effect: '' }];

function GesturesArt({ moves }: { moves: { gesture: string; effect: string }[] }) {
  const rows = moves.length > 0 ? moves.slice(0, 3) : LOOK_MOVES;
  const [tap, setTap] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTap((n) => n + 1), 2600);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="relative h-full w-full overflow-hidden rounded-[inherit]">
      <img src={beamyBlast} alt="" aria-hidden draggable={false} className="absolute inset-0 h-full w-full object-cover opacity-55" style={{ objectPosition: '50% 58%' }} />
      <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(8,6,28,0.88) 0%, rgba(8,6,28,0.55) 55%, color-mix(in srgb, var(--sc-accent) 22%, transparent) 100%)' }} />
      <div className="relative flex h-full w-full items-center justify-center gap-6 px-4" role="img" aria-label="The hand button on the side of the booth shows the moves and turns them on or off">
        {/* The "Try this" card the button opens. */}
        <motion.div
          className="w-[184px] shrink-0 rounded-[18px] px-3 pb-2.5 pt-2 text-left"
          style={{ background: 'rgba(255,255,255,0.13)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.35), inset 0 0 0 1px rgba(255,255,255,0.16), 0 18px 30px -16px rgba(0,0,0,0.8)', backdropFilter: 'blur(14px)' }}
          initial={{ x: 30, opacity: 0, scale: 0.94 }}
          animate={{ x: 0, opacity: 1, scale: 1 }}
          transition={{ type: 'spring', stiffness: 200, damping: 20, delay: 0.25 }}
        >
          <p className="flex items-center gap-1 font-sans text-[11px] font-bold uppercase tracking-wider text-white/80">
            <Sparkles className="h-3 w-3" style={{ color: 'var(--sc-accent)' }} aria-hidden /> Try this
          </p>
          <ul className="mt-1.5 space-y-1">
            {rows.map((m, i) => (
              <motion.li
                key={m.gesture}
                className="truncate font-sans text-[12px] leading-tight text-white"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.45 + i * 0.12 }}
              >
                <span className="font-semibold">{m.gesture}</span>
                {m.effect && <span className="text-white/70"> · {m.effect}</span>}
              </motion.li>
            ))}
          </ul>
          <div className="mt-2 flex items-center justify-between border-t border-white/15 pt-1.5">
            <span className="font-sans text-[11px] font-medium text-white/80">Gesture effects</span>
            <span className="relative h-[16px] w-[28px] rounded-full" style={{ background: 'var(--sc-accent)' }}>
              <motion.span
                className="absolute top-[2px] h-[12px] w-[12px] rounded-full bg-white shadow"
                initial={{ left: 2 }}
                animate={{ left: 14 }}
                transition={{ delay: 0.9, type: 'spring', stiffness: 300, damping: 22 }}
              />
            </span>
          </div>
        </motion.div>

        {/* The button, tapped on a loop, with sparkles lifting off it. */}
        <div className="relative shrink-0">
          <motion.div
            aria-hidden
            className="absolute -inset-5 rounded-full"
            style={{ background: 'radial-gradient(closest-side, color-mix(in srgb, var(--sc-accent) 55%, transparent), transparent)' }}
            animate={{ scale: [0.85, 1.15, 0.85], opacity: [0.6, 1, 0.6] }}
            transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
          />
          <motion.div key={`press-${tap}`} animate={{ scale: [1, 0.88, 1.06, 1] }} transition={{ duration: 0.55, delay: 0.2 }}>
            <GestureButtonArt />
          </motion.div>
          <motion.span
            key={`ripple-${tap}`}
            aria-hidden
            className="absolute left-1/2 top-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
            style={{ borderColor: 'var(--sc-accent)' }}
            initial={{ scale: 0.9, opacity: 0.9 }}
            animate={{ scale: 1.9, opacity: 0 }}
            transition={{ duration: 0.9, delay: 0.3, ease: 'easeOut' }}
          />
          {[0, 1, 2].map((i) => (
            <motion.span
              key={`spark-${tap}-${i}`}
              aria-hidden
              className="absolute left-1/2 top-1/2"
              initial={{ x: -6, y: -6, opacity: 0, scale: 0.4 }}
              animate={{ x: [-6, (i - 1) * 26 - 6], y: [-6, -52 - i * 8], opacity: [0, 1, 0], scale: [0.4, 1, 0.6], rotate: [0, 90] }}
              transition={{ duration: 1.3, delay: 0.35 + i * 0.12, ease: 'easeOut' }}
            >
              <Sparkles className="h-3 w-3" style={{ color: i === 1 ? 'white' : 'var(--sc-accent)' }} />
            </motion.span>
          ))}
          <p className="absolute -bottom-7 left-1/2 w-max -translate-x-1/2 font-sans text-[11px] font-semibold text-white/85">Tap me</p>
        </div>
      </div>
    </div>
  );
}

/* ── The Touch up step: one photo, the three looks in turn, before | after ── */

/** A CSS stand-in for each look (the real grade is lib/retouch's photo maths). */
const LOOK_FILTER: Record<RetouchLookId, string> = {
  natural: 'brightness(1.05) saturate(1.1) contrast(1.05)',
  glow: 'brightness(1.12) saturate(1.12) contrast(0.97) sepia(0.12)',
  pop: 'brightness(1.05) saturate(1.32) contrast(1.16)',
};
/** How an untouched party photo reads: a little dim, flat and cool. */
const BEFORE_FILTER = 'brightness(0.72) saturate(0.68) contrast(0.88) hue-rotate(-8deg)';

function TouchUpArt() {
  const [pick, setPick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPick((i) => (i + 1) % RETOUCH_LOOKS.length), 2400);
    return () => clearInterval(t);
  }, []);
  const look = RETOUCH_LOOKS[pick];
  const photo = { x: 22, y: 10, w: 108, h: 188 };
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <Glow className="inset-6" />
      <div className="relative h-[208px] w-[320px] shrink-0" role="img" aria-label={`Touch up: ${RETOUCH_LOOKS.map((l) => l.label).join(', ')}, with a before and after`}>
        {/* The photo: before underneath, the chosen look wiped over it. */}
        <div
          className="absolute overflow-hidden rounded-[14px] bg-black"
          style={{ left: photo.x, top: photo.y, width: photo.w, height: photo.h, boxShadow: '0 0 0 1px rgba(255,255,255,0.3), 0 18px 30px -14px rgba(0,0,0,0.85)' }}
        >
          <img src={touchupPhoto} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" style={{ filter: BEFORE_FILTER }} />
          <motion.div
            className="absolute inset-0"
            animate={{ clipPath: ['inset(0 0 0 88%)', 'inset(0 0 0 12%)', 'inset(0 0 0 12%)', 'inset(0 0 0 88%)'] }}
            transition={{ duration: 4.8, times: [0, 0.4, 0.75, 1], repeat: Infinity, ease: 'easeInOut' }}
          >
            <img src={touchupPhoto} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover transition-[filter] duration-500" style={{ filter: LOOK_FILTER[look.id] }} />
            {look.id === 'glow' && <div className="absolute inset-0 mix-blend-screen" style={{ background: 'radial-gradient(70% 45% at 50% 35%, rgba(255,214,160,0.35), transparent)' }} />}
          </motion.div>
          {/* The wipe's handle */}
          <motion.div
            aria-hidden
            className="absolute inset-y-0 w-[2px] bg-white"
            style={{ boxShadow: '0 0 8px var(--sc-accent)' }}
            animate={{ left: ['88%', '12%', '12%', '88%'] }}
            transition={{ duration: 4.8, times: [0, 0.4, 0.75, 1], repeat: Infinity, ease: 'easeInOut' }}
          >
            <span className="absolute left-1/2 top-1/2 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white font-sans text-[9px] font-bold text-[#1a1740] shadow">‹›</span>
          </motion.div>
          <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/55 px-1.5 py-[2px] font-sans text-[8px] font-semibold text-white/85">Before</span>
          <AnimatePresence mode="wait">
            <motion.span
              key={look.id}
              className="absolute bottom-1.5 right-1.5 rounded-full px-1.5 py-[2px] font-sans text-[8px] font-bold text-white"
              style={{ background: 'color-mix(in srgb, var(--sc-accent) 80%, #1a1740)' }}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
            >
              {look.label}
            </motion.span>
          </AnimatePresence>
          {/* A twinkle each time a look goes on */}
          <motion.span
            key={`tw-${pick}`}
            aria-hidden
            className="absolute left-[60%] top-[22%]"
            initial={{ opacity: 0, scale: 0.3, rotate: 0 }}
            animate={{ opacity: [0, 1, 0], scale: [0.3, 1.1, 0.6], rotate: 90 }}
            transition={{ duration: 0.9 }}
          >
            <Sparkles className="h-4 w-4 text-white" style={{ filter: 'drop-shadow(0 0 4px var(--sc-accent))' }} />
          </motion.span>
        </div>
        {/* The booth's Touch up pill, sitting on the photo's corner like it does in review. */}
        <span
          className="absolute flex h-[24px] items-center gap-1 rounded-full px-2.5 font-sans text-[10px] font-bold uppercase tracking-wide text-white"
          style={{ left: photo.x + photo.w / 2, top: photo.y + 8, transform: 'translateX(-50%)', background: 'linear-gradient(120deg, var(--sc-accent), color-mix(in srgb, var(--sc-accent) 60%, white))', boxShadow: '0 0 14px -2px var(--sc-accent), inset 0 1px 0 rgba(255,255,255,0.5)' }}
        >
          <Aperture className="h-3 w-3" aria-hidden /> Touch up
        </span>

        {/* The three looks, as the review screen shows them: this photo, graded. */}
        <p className="absolute left-[146px] top-[30px] font-sans text-[11px] font-bold uppercase tracking-wider sc-faint">Pick a look</p>
        <div className="absolute left-[146px] top-[50px] flex gap-[10px]">
          {RETOUCH_LOOKS.map((l, i) => {
            const on = i === pick;
            return (
              <div key={l.id} className="flex w-[50px] flex-col items-center gap-1.5">
                <motion.span
                  className="relative block h-[86px] w-[48px] overflow-hidden rounded-[10px]"
                  animate={{ scale: on ? 1.06 : 1, opacity: on ? 1 : 0.7 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 20 }}
                  style={{ boxShadow: on ? '0 0 0 2px var(--sc-accent), 0 0 12px -2px var(--sc-accent)' : '0 0 0 1px rgba(255,255,255,0.2)' }}
                >
                  <img src={touchupPhoto} alt="" draggable={false} className="h-full w-full object-cover" style={{ filter: LOOK_FILTER[l.id] }} />
                </motion.span>
                <span className={`w-full text-center font-sans text-[10px] leading-tight ${on ? 'font-semibold sc-ink' : 'sc-faint'}`}>{l.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ── The wall step: a shot beams from a phone onto the event's live wall ── */

const WALL_PHOTOS = [wallGala, wallBirthday, wallWedding, wallConference, wallStandin, wallTradeshow];
/** The 320×208 drawing: the screen, its tile grid, the phone and Beamy. */
const SCREEN = { x: 62, y: 10, w: 196, h: 114 };
const TILE = { w: 26, h: 46, gap: 4, top: 20 };
const COLS = 6;
const SLOTS = 12;
const tileLeft = (k: number) => (SCREEN.w - (COLS * TILE.w + (COLS - 1) * TILE.gap)) / 2 + (k % COLS) * (TILE.w + TILE.gap);
const tileTop = (k: number) => TILE.top + Math.floor(k / COLS) * (TILE.h + TILE.gap + 4);
/** Phone screen centre in the drawing, where a shot leaves from. */
const PHONE = { x: 18, y: 120, w: 46, h: 88 };
const CYCLE_MS = 3400;
const FLIGHT_MS = 1050;

interface WallShot { key: number; photo: string; frame: string | null }

/** Shot n: photos in turn, the event's Frames on most of them (a bare one now and then). */
function shotAt(n: number, frames: readonly IntroLook[]): WallShot {
  const photo = WALL_PHOTOS[n % WALL_PHOTOS.length];
  const withFrame = frames.length > 0 && n % 3 === 0;
  return { key: n, photo, frame: withFrame ? frames[n % frames.length].thumb : null };
}

function ShotPicture({ shot, rounded = 3 }: { shot: WallShot; rounded?: number }) {
  return (
    <span className="absolute inset-0 overflow-hidden bg-black" style={{ borderRadius: rounded }}>
      <img src={shot.photo} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
      {shot.frame && <img src={shot.frame} alt="" draggable={false} className="absolute inset-0 h-full w-full object-fill" />}
    </span>
  );
}

function WallArt({ eventName, frames }: { eventName: string; frames: IntroLook[] }) {
  // Shots 0..SLOTS-1 start on the wall, newest first; the next one waits on the phone.
  const [wall, setWall] = useState<WallShot[]>(() => Array.from({ length: SLOTS }, (_, i) => shotAt(SLOTS - 1 - i, frames)));
  const [next, setNext] = useState(SLOTS);
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    setLanded(false);
    const land = window.setTimeout(() => {
      setWall((w) => [shotAt(next, frames), ...w].slice(0, SLOTS));
      setLanded(true);
    }, FLIGHT_MS + 450);
    const again = window.setTimeout(() => setNext((n) => n + 1), CYCLE_MS);
    return () => { window.clearTimeout(land); window.clearTimeout(again); };
  }, [next, frames]);
  const flying = shotAt(next, frames);
  const slot0 = { x: SCREEN.x + tileLeft(0), y: SCREEN.y + tileTop(0) };
  const from = { x: PHONE.x + PHONE.w / 2 - TILE.w / 2, y: PHONE.y + 14 };
  const arcTop = { x: (from.x + slot0.x) / 2 - 18, y: slot0.y - 26 };
  const beamPath = `M ${from.x + TILE.w / 2} ${from.y + 10} Q ${arcTop.x + TILE.w / 2} ${arcTop.y - 10}, ${slot0.x + TILE.w / 2} ${slot0.y + TILE.h / 2}`;

  return (
    <div className="relative h-full w-full overflow-hidden rounded-[inherit]">
      {/* The venue: dark room, the screen's glow on the haze, bokeh lights. */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: 'radial-gradient(70% 70% at 50% 34%, color-mix(in srgb, var(--sc-accent) 34%, transparent), transparent 72%), linear-gradient(180deg, #0f0c2a 0%, #0a0820 62%, #05040f 100%)' }}
      />
      {[[6, 18, 10], [14, 58, 6], [90, 22, 9], [84, 64, 7], [48, 92, 12], [24, 88, 8], [72, 90, 10], [96, 46, 6]].map(([x, y, s], i) => (
        <motion.span
          key={i}
          aria-hidden
          className="absolute rounded-full blur-[2px]"
          style={{ left: `${x}%`, top: `${y}%`, width: s, height: s, background: i % 2 ? 'var(--sc-accent)' : 'rgba(255,255,255,0.8)' }}
          animate={{ opacity: [0.15, 0.7, 0.15] }}
          transition={{ duration: 2.8 + (i % 3) * 0.7, repeat: Infinity, ease: 'easeInOut', delay: i * 0.35 }}
        />
      ))}

      <div className="absolute left-1/2 top-1/2 h-[208px] w-[320px] -translate-x-1/2 -translate-y-1/2" role="img" aria-label={`A photo beams from a phone onto the ${eventName} live wall`}>
        {/* The screen */}
        <div
          className="absolute overflow-hidden rounded-[9px]"
          style={{
            left: SCREEN.x, top: SCREEN.y, width: SCREEN.w, height: SCREEN.h,
            background: 'linear-gradient(180deg, #120f2e, #07061a)',
            boxShadow: '0 0 0 2.5px #04030c, 0 0 0 3.5px rgba(255,255,255,0.16), 0 0 44px -6px color-mix(in srgb, var(--sc-accent) 70%, transparent), 0 26px 40px -22px rgba(0,0,0,0.9)',
          }}
        >
          <div className="absolute inset-x-[8px] top-[5px] flex h-[11px] items-center justify-between">
            <span className="flex min-w-0 items-center gap-[4px]">
              <span className="h-[6px] w-[6px] shrink-0 rounded-full" style={{ background: 'var(--sc-accent)', boxShadow: '0 0 6px var(--sc-accent)' }} />
              <span className="truncate font-sans text-[8px] font-bold leading-none text-white" style={{ maxWidth: 128 }}>{eventName}</span>
            </span>
            <span className="flex shrink-0 items-center gap-[3px] rounded-full bg-white/12 px-[5px] py-[2px] font-sans text-[6.5px] font-bold leading-none tracking-wider text-white">
              <motion.span className="h-[4px] w-[4px] rounded-full bg-[#ff4d5e]" animate={{ opacity: [1, 0.25, 1] }} transition={{ duration: 1.2, repeat: Infinity }} />
              LIVE
            </span>
          </div>
          {wall.map((shot, k) => (
            <motion.div
              key={shot.key}
              className="absolute"
              style={{ width: TILE.w, height: TILE.h, boxShadow: '0 0 0 1px rgba(255,255,255,0.35), 0 6px 10px -6px rgba(0,0,0,0.9)', borderRadius: 3 }}
              initial={k === 0 ? { left: tileLeft(0), top: tileTop(0), opacity: 1 } : false}
              animate={{ left: tileLeft(k), top: tileTop(k), opacity: 1 }}
              transition={{ type: 'spring', stiffness: 170, damping: 22 }}
            >
              <ShotPicture shot={shot} />
            </motion.div>
          ))}
          {/* The new arrival's halo */}
          {landed && (
            <motion.span
              key={`halo-${next}`}
              aria-hidden
              className="absolute rounded-[4px]"
              style={{ left: tileLeft(0) - 2, top: tileTop(0) - 2, width: TILE.w + 4, height: TILE.h + 4, boxShadow: '0 0 0 1.5px var(--sc-accent), 0 0 14px 2px var(--sc-accent)' }}
              initial={{ opacity: 1 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 1.6, delay: 0.4 }}
            />
          )}
          {/* Sheen across the glass */}
          <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(115deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0) 38%)' }} />
        </div>
        {/* Its glow on the floor */}
        <div aria-hidden className="absolute rounded-[50%] blur-md" style={{ left: SCREEN.x + 20, top: SCREEN.y + SCREEN.h + 12, width: SCREEN.w - 40, height: 14, background: 'color-mix(in srgb, var(--sc-accent) 45%, transparent)' }} />

        {/* The beam: drawn from the phone to the wall while the shot is in the air. */}
        <svg viewBox="0 0 320 208" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          <motion.path
            key={`beam-${next}`}
            d={beamPath}
            fill="none"
            stroke="var(--sc-accent)"
            strokeWidth={3}
            strokeLinecap="round"
            style={{ filter: 'drop-shadow(0 0 5px var(--sc-accent))' }}
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: [0, 1, 1], opacity: [0, 0.95, 0] }}
            transition={{ duration: FLIGHT_MS / 1000 + 0.7, delay: 0.45, times: [0, 0.6, 1], ease: 'easeOut' }}
          />
        </svg>

        {/* The guest's phone, with the shot about to go */}
        <motion.div
          className="absolute overflow-hidden rounded-[10px] bg-black"
          style={{ left: PHONE.x, top: PHONE.y, width: PHONE.w, height: PHONE.h, rotate: -8, boxShadow: '0 0 0 2.5px #1b1838, 0 0 0 3.2px rgba(255,255,255,0.22), 0 16px 24px -10px rgba(0,0,0,0.9)' }}
          animate={{ y: [0, -3, 0] }}
          transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
        >
          <motion.div key={`phone-${next}`} className="absolute inset-[3px] bottom-[16px]" initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0.55] }} transition={{ duration: CYCLE_MS / 1000, times: [0, 0.06, 0.16, 0.3] }}>
            <ShotPicture shot={flying} rounded={7} />
          </motion.div>
          <motion.span
            key={`send-${next}`}
            className="absolute bottom-[4px] left-1/2 flex h-[10px] -translate-x-1/2 items-center gap-[2px] rounded-full px-[5px] font-sans text-[6px] font-bold leading-none"
            style={{ background: 'var(--sc-accent)', color: 'white' }}
            animate={{ scale: [1, 1, 0.82, 1.08, 1] }}
            transition={{ duration: 0.8, times: [0, 0.4, 0.55, 0.75, 1] }}
          >
            <Send className="h-[6px] w-[6px]" /> Send
          </motion.span>
        </motion.div>

        {/* The shot in flight */}
        <motion.div
          key={`fly-${next}`}
          className="absolute"
          style={{ left: 0, top: 0, width: TILE.w, height: TILE.h, boxShadow: '0 0 0 1.5px white, 0 0 18px var(--sc-accent)', borderRadius: 3 }}
          initial={{ x: from.x, y: from.y, scale: 1.25, rotate: -8, opacity: 0 }}
          animate={{ x: [from.x, arcTop.x, slot0.x], y: [from.y, arcTop.y, slot0.y], scale: [1.25, 1.35, 1], rotate: [-8, 6, 0], opacity: [0, 1, 1, 0] }}
          transition={{ duration: FLIGHT_MS / 1000, delay: 0.45, ease: 'easeInOut', opacity: { duration: FLIGHT_MS / 1000 + 0.05, delay: 0.45, times: [0, 0.1, 0.94, 1] } }}
        >
          <ShotPicture shot={flying} />
        </motion.div>

        {/* Sparkles and hearts where it lands */}
        {landed && [0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2;
          const Icon = i % 3 === 0 ? Heart : Sparkles;
          return (
            <motion.span
              key={`pop-${next}-${i}`}
              aria-hidden
              className="absolute"
              style={{ left: slot0.x + TILE.w / 2 - 5, top: slot0.y + TILE.h / 2 - 5 }}
              initial={{ x: 0, y: 0, opacity: 1, scale: 0.4 }}
              animate={{ x: Math.cos(a) * 26, y: Math.sin(a) * 26 - 8, opacity: 0, scale: 1 }}
              transition={{ duration: 0.9, ease: 'easeOut' }}
            >
              <Icon className="h-[10px] w-[10px]" style={{ color: i % 2 ? 'white' : 'var(--sc-accent)' }} fill={Icon === Heart ? 'currentColor' : 'none'} />
            </motion.span>
          );
        })}

        {/* Beamy cheering beside the screen */}
        <Floating className="absolute h-[96px]" style={{ left: 244, top: 108 }} amp={4} delay={0.3}>
          <motion.img
            src={beamyHello}
            alt=""
            draggable={false}
            className="h-full w-auto object-contain drop-shadow-[0_12px_18px_rgba(0,0,0,0.55)]"
            key={`cheer-${landed ? next : 'wait'}`}
            animate={landed ? { rotate: [0, -8, 6, 0], scale: [1, 1.08, 1] } : undefined}
            transition={{ duration: 0.7 }}
          />
        </Floating>
      </div>
    </div>
  );
}

/* ── The controls step: the booth's real buttons, pointed at in turn ── */

type ControlId = 'flip' | 'gestures' | 'looks' | 'modes' | 'snap';

/** Hit boxes in the 320×200 drawing (the mini phone sits at x 14, y 6, 100×188). */
const TARGET: Record<ControlId, { x: number; y: number; w: number; h: number }> = {
  flip: { x: 90, y: 9, w: 22, h: 22 },
  gestures: { x: 89, y: 74, w: 24, h: 24 },
  looks: { x: 17, y: 115, w: 94, h: 36 },
  modes: { x: 17, y: 160, w: 36, h: 22 },
  snap: { x: 52, y: 157, w: 26, h: 28 },
};

export function ControlsArt({ flip, video, strip, gestures, tabs, looks }: Extract<Art, { kind: 'controls' }>) {
  const boothStandin = useStandin();
  const items: { id: ControlId; label: string; Icon: typeof Camera }[] = [
    ...(flip ? [{ id: 'flip' as const, label: 'Flip camera', Icon: SwitchCamera }] : []),
    ...(gestures ? [{ id: 'gestures' as const, label: 'Gesture moves', Icon: Hand }] : []),
    { id: 'looks', label: 'Switch looks', Icon: LayoutGrid },
    { id: 'modes', label: strip ? 'Strip · hide buttons' : 'Hide buttons', Icon: strip ? Film : EyeOff },
    { id: 'snap', label: video ? 'Tap: photo · hold: video' : 'Snap!', Icon: video ? Video : Camera },
  ];
  const [active, setActive] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setActive((a) => (a + 1) % items.length), 1900);
    return () => clearInterval(t);
  }, [items.length]);
  const cur = items[Math.min(active, items.length - 1)];
  const box = TARGET[cur.id];
  const rowGap = 200 / items.length;
  const rowY = (i: number) => rowGap * i + rowGap / 2;
  const frame = looks.find((l) => l.tab === 'frames' && l.thumb);
  const orbs = looks.slice(0, 4);
  // Connector: from the ring's right edge to the active label's left edge.
  const x1 = box.x + box.w + 2;
  const y1 = box.y + box.h / 2;
  const x2 = 140;
  const y2 = rowY(active);

  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <div className="relative h-[200px] w-[320px] shrink-0" role="img" aria-label={`The booth’s buttons: ${items.map((i) => i.label).join(', ')}`}>
        {/* The mini booth */}
        <div className="absolute left-[14px] top-[6px] h-[188px] w-[100px] overflow-hidden rounded-[18px] bg-black" style={{ boxShadow: '0 0 0 3px rgba(10,8,40,0.85), 0 0 0 4px rgba(255,255,255,0.25), 0 18px 30px -14px rgba(0,0,0,0.8)' }}>
          <img src={boothStandin} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
          {frame?.thumb && <img src={frame.thumb} alt="" className="absolute inset-0 h-full w-full object-fill" draggable={false} />}
          <div className="absolute inset-x-0 bottom-0 h-[44%] bg-gradient-to-t from-black/85 via-black/55 to-transparent" />
          <span className="absolute left-[6px] top-[6px] flex h-[14px] w-[14px] items-center justify-center rounded-full bg-white/25 backdrop-blur"><ChevronLeft className="h-2 w-2 text-white" /></span>
          {flip && <span className="absolute right-[6px] top-[6px] flex h-[16px] w-[16px] items-center justify-center rounded-full bg-white/30 backdrop-blur"><SwitchCamera className="h-[9px] w-[9px] text-white" /></span>}
          {/* The side rail's gesture button: a glass hand with a sparkle in the event's colour. */}
          {gestures && (
            <span className="absolute right-[5px] top-[72px] flex h-[18px] w-[18px] items-center justify-center rounded-full bg-white/25 backdrop-blur" style={{ boxShadow: '0 0 0 1px color-mix(in srgb, var(--sc-accent) 60%, transparent), 0 0 8px -2px var(--sc-accent)' }}>
              <Hand className="h-[10px] w-[10px] text-white" strokeWidth={2} />
              <Sparkles className="absolute right-[2px] top-[1.5px] h-[5px] w-[5px]" style={{ color: 'var(--sc-accent)' }} strokeWidth={3} />
            </span>
          )}
          {/* Tabs + orbs */}
          <div className="absolute inset-x-0 top-[112px] flex justify-center gap-[3px]">
            {(tabs.length ? tabs : (['effects'] as LookTab[])).map((t, i) => (
              <span key={t} className={`rounded-full px-[4px] py-[1px] font-sans text-[5.5px] font-semibold ${i === 0 ? 'bg-white/25 text-white' : 'text-white/70'}`}>{TAB_NOUN[t]}s</span>
            ))}
          </div>
          <div className="absolute inset-x-0 top-[124px] flex justify-center gap-[4px]">
            {Array.from({ length: 4 }, (_, i) => {
              const l = orbs[i];
              return (
                <span key={i} className={`relative h-[18px] w-[18px] overflow-hidden rounded-full ${i === 1 ? 'ring-[1.5px] ring-white' : 'ring-1 ring-white/30'} bg-white/15`}>
                  {l?.thumb && <img src={l.thumb} alt="" className="h-full w-full object-cover" draggable={false} />}
                </span>
              );
            })}
          </div>
          {/* Strip + hide controls · shutter (tap / hold) · more */}
          <div className="absolute left-[6px] top-[165px] flex h-[12px] items-center gap-[3px] rounded-full bg-white/20 px-[3px]">
            {strip && <Film className="h-[6px] w-[6px] text-white/85" />}
            <EyeOff className="h-[6px] w-[6px] text-white/85" />
          </div>
          <span className="absolute left-1/2 top-[160px] h-[22px] w-[22px] -translate-x-1/2 rounded-full border-2 border-white/90" style={{ background: 'radial-gradient(circle, color-mix(in srgb, var(--sc-accent) 85%, white) 0 55%, transparent 58%)' }} />
          <span className="absolute right-[6px] top-[165px] flex h-[12px] w-[20px] items-center justify-center rounded-full bg-white/20"><LayoutGrid className="h-[6px] w-[6px] text-white" /></span>
        </div>

        {/* The pointer: a ring that glides to each button, with a tap ripple. */}
        <svg viewBox="0 0 320 200" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          <motion.rect
            rx={11}
            fill="none"
            stroke="var(--sc-accent)"
            strokeWidth={2.2}
            initial={false}
            animate={{ x: box.x, y: box.y, width: box.w, height: box.h }}
            transition={{ type: 'spring', stiffness: 210, damping: 22 }}
            style={{ filter: 'drop-shadow(0 0 6px var(--sc-accent))' }}
          />
          <motion.circle
            key={`ripple-${active}`}
            cx={box.x + box.w / 2}
            cy={box.y + box.h / 2}
            fill="white"
            initial={{ r: 2, opacity: 0.9 }}
            animate={{ r: 14, opacity: 0 }}
            transition={{ duration: 0.9, delay: 0.35, ease: 'easeOut' }}
          />
          <motion.path
            key={`line-${active}`}
            d={`M ${x1} ${y1} C ${x1 + 22} ${y1}, ${x2 - 22} ${y2}, ${x2} ${y2}`}
            fill="none"
            stroke="var(--sc-accent)"
            strokeWidth={1.6}
            strokeDasharray="3 3"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 0.9 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
          />
        </svg>

        {/* The labels */}
        {items.map((it, i) => {
          const on = i === active;
          return (
            <motion.div
              key={it.id}
              className="absolute left-[146px] flex h-[34px] -translate-y-1/2 items-center gap-2 rounded-full pl-1.5 pr-3"
              style={{ top: rowY(i) }}
              animate={{
                x: on ? 4 : 0,
                backgroundColor: on ? 'color-mix(in srgb, var(--sc-accent) 30%, transparent)' : 'rgba(255,255,255,0)',
              }}
              transition={{ duration: 0.25 }}
            >
              <span className={`flex h-[26px] w-[26px] items-center justify-center rounded-full ${on ? 'sc-cta' : 'sc-chip'}`}>
                <it.Icon className="h-3.5 w-3.5" aria-hidden />
              </span>
              <span className={`whitespace-nowrap font-sans text-[13px] font-semibold ${on ? 'sc-ink' : 'sc-faint'}`}>{it.label}</span>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

export default function IntroArt({ art }: { art: Art }) {
  switch (art.kind) {
    case 'beamy': return <BeamyArt pose={art.pose} />;
    case 'controls': return <ControlsArt {...art} />;
    case 'looks': return <LooksArt looks={art.looks} />;
    case 'world': return <WorldArt frame={art.frame} />;
    case 'challenges': return <CutoutArt src={trophy} badge={String(art.count)} />;
    case 'gestures': return <GesturesArt moves={art.moves} />;
    case 'touchup': return <TouchUpArt />;
    case 'wall': return <WallArt eventName={art.eventName} frames={art.frames} />;
    case 'image': return <ImageArt url={art.url} />;
  }
}
