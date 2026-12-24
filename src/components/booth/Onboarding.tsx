/**
 * First-launch onboarding. Platform events: Beamy's booth intro (the
 * responsive drawer, event-branded, only the steps the event's features
 * need — lib/boothIntro + intro/BoothIntroPanel). Legacy coded events: the
 * original five-step gala sheet with its gold line art, exactly as shipped.
 */
import { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, ChevronRight } from 'lucide-react';
import { Art } from './OnboardingArt';
import BoothIntroPanel from './intro/BoothIntroPanel';
import { buildIntroSteps, type BoothIntroConfig, type IntroContext } from '../../lib/boothIntro';
import { useEvent } from '../../events/EventContext';
import { Emblem } from '../ui/EventLogo';
import ResponsiveSheet from '../ui/ResponsiveSheet';
import { useStore } from '../../store';
import { resolveScene } from '../../lib/sceneThemes';

export function useOnboarding(): { showOnboarding: boolean; dismiss: () => void } {
  const { eventId } = useEvent();
  const onboardedKey = `${eventId}.onboarded`;
  const [showOnboarding] = useState(() => {
    try { return !localStorage.getItem(onboardedKey); } catch { return false; }
  });

  function dismiss() {
    try { localStorage.setItem(onboardedKey, '1'); } catch { /* non-fatal */ }
  }

  return { showOnboarding, dismiss };
}

interface Props {
  /** `sawGestures`: the guest got as far as Beamy's gesture step (platform intro). */
  onDismiss: (sawGestures?: boolean) => void;
  /** True when this event has active challenges (Booth checks at mount) —
   *  appends one teaching step. Default false = today's steps, unchanged. */
  withChallengesStep?: boolean;
  /** Platform booths: what the booth has, and the host's intro settings
   *  (lib/boothIntro). Legacy coded events never pass it. */
  intro?: { ctx: IntroContext; cfg: BoothIntroConfig };
}

/** Appended only when the event actually has active challenges — a generic
 *  "challenges!" step at an event with none would teach a button that isn't
 *  there. Defined once, appended after the event's own steps so a host's
 *  config.copy override keeps its numbering. */
const CHALLENGES_STEP = {
  eyebrow: 'One More',
  title: 'Photo Challenges',
  body: 'This event has photo missions — open Challenges at the top of the booth, complete them all, and race for the leaderboard.',
};

/** Platform events get the responsive sheet/modal intro; coded legacy events
 *  keep the original gala sheet below exactly as it shipped. Same props and
 *  the same completion semantics either way: Skip, close, Escape, the scrim
 *  and the last step's button all call `onDismiss` once. */
export default function Onboarding(props: Props) {
  const { source } = useEvent();
  return source === 'db' ? <SceneOnboarding {...props} /> : <LegacyOnboarding {...props} />;
}

function SceneOnboarding({ onDismiss, intro }: Props) {
  const copy = useStore((s) => s.copy);
  const { config } = useEvent();
  const scene = config.scene ? resolveScene(config.scene) : null;
  const tone = scene?.tone ?? 'dark';
  const accent = scene?.accent ?? 'var(--color-accent)';
  const steps = useMemo(
    () => (intro ? buildIntroSteps(intro.ctx, intro.cfg) : []),
    [intro],
  );
  const [index, setIndex] = useState(0);
  const furthest = useRef(0);
  furthest.current = Math.max(furthest.current, index);
  const done = () => onDismiss(steps.slice(0, furthest.current + 1).some((s) => s.id === 'gestures'));
  return (
    <ResponsiveSheet onClose={done} label={`How the ${copy.eventName} booth works`} tone={tone}>
      <BoothIntroPanel
        steps={steps}
        eventName={copy.eventName}
        emblem={<Emblem size={30} />}
        accent={accent}
        index={index}
        onIndex={setIndex}
        onDone={done}
      />
    </ResponsiveSheet>
  );
}

function LegacyOnboarding({ onDismiss, withChallengesStep = false }: Props) {
  const copy = useStore((s) => s.copy);
  const STEPS = withChallengesStep
    ? [...copy.onboardingSteps, CHALLENGES_STEP]
    : copy.onboardingSteps;
  const [step, setStep] = useState(0);
  const isLast = step === STEPS.length - 1;
  const current = STEPS[Math.min(step, STEPS.length - 1)];
  const StepArt = Art[Math.min(step, Art.length - 1)];

  function advance() {
    if (isLast) { onDismiss(); return; }
    setStep((s) => s + 1);
  }

  function back() {
    setStep((s) => Math.max(0, s - 1));
  }

  return (
    <motion.div
      className="absolute inset-0 z-[70] flex items-end justify-center bg-noir-900/80 backdrop-blur-sm"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <motion.div
        className="w-full max-w-md glass-strong rounded-t-3xl px-7 pt-7 pb-safe-bottom [--safe-bottom:2.5rem] relative overflow-hidden"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.18}
        onDragEnd={(_, info) => {
          if (info.offset.x < -70) advance();
          else if (info.offset.x > 70) back();
        }}
      >
        {/* hairline foil accent along the top edge */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-foil opacity-60" />

        {/* Brand header: event emblem + event name */}
        <div className="flex items-center gap-2.5 mb-5 pr-10">
          <Emblem size={34} className="shrink-0" />
          <span className="font-serif italic text-lg text-ivory leading-none">
            {copy.eventName}
          </span>
        </div>

        {/* Skip */}
        <button
          onClick={() => onDismiss()}
          className="absolute top-5 right-5 w-8 h-8 rounded-full glass flex items-center justify-center text-champagne/40 hover:text-ivory transition-colors"
          aria-label="Skip onboarding"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Progress dots (5) */}
        <div className="flex justify-center gap-1.5 mb-5">
          {STEPS.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setStep(i)}
              aria-label={`Go to step ${i + 1}`}
              className={`h-1 rounded-full transition-all duration-300 ${i === step ? 'w-6 bg-gold-400' : 'w-1.5 bg-champagne/20 hover:bg-champagne/40'}`}
            />
          ))}
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            initial={{ x: 30, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -30, opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="flex flex-col items-center text-center gap-4"
          >
            {/* Bespoke gold line-art illustration */}
            <div className="relative flex items-center justify-center w-40 h-40">
              <div className="absolute inset-6 rounded-full bg-foil opacity-[0.07] blur-2xl" />
              <StepArt size={148} className="relative" />
            </div>

            <div className="space-y-2">
              <span className="font-label uppercase tracking-luxe text-[9px] text-gold-400/80">
                {current.eyebrow}
              </span>
              <h3 className="font-serif text-2xl text-ivory leading-tight">{current.title}</h3>
              <p className="font-sans text-sm text-champagne/70 leading-relaxed max-w-xs">
                {current.body}
              </p>
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Advance / Begin */}
        <div className="mt-7 flex flex-col gap-3">
          <button
            onClick={advance}
            className="w-full bg-foil glow-accent text-[color:var(--on-accent)] font-label uppercase tracking-luxe text-xs rounded-xl px-6 py-4 flex items-center justify-center gap-2.5 hover:brightness-110 transition-all active:scale-95"
          >
            {isLast ? (
              <>
                <Emblem size={20} className="shrink-0" />
                <span>Begin the Experience</span>
              </>
            ) : (
              <>
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </>
            )}
          </button>

          {!isLast && (
            <button
              onClick={() => onDismiss()}
              className="font-label text-[9px] uppercase tracking-luxe text-champagne/30 hover:text-champagne/60 transition-colors"
            >
              Skip intro
            </button>
          )}
        </div>

        {/* Footer: event emblem + full name */}
        <div className="mt-5 flex items-center justify-center gap-2 opacity-40">
          <Emblem size={14} className="shrink-0" />
          <p className="text-center font-label text-[8px] uppercase tracking-luxe text-champagne/60 leading-tight">
            {copy.fullName}
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
}
