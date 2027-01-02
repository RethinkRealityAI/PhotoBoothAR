/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * UpgradeCard — per-event package upsell. Exports:
 *   • TierPill        — small plan-tier badge (EventsList cards, studio bar)
 *   • UpgradeModal    — Event Pass (this event) + Beamwall Plus (every event) → Stripe
 *   • UpgradeCard     — compact studio banner (tier pill + Upgrade button)
 *
 * Checkout redirects to Stripe and returns to the current page
 * (?checkout=success|cancelled). While Stripe keys are pending the edge
 * function answers 503 billing_not_configured → a "Upgrades open very soon"
 * notice is shown instead.
 */
import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, Sparkles, Timer, X } from 'lucide-react';
import { useSaleCountdown } from '../../components/pricing/useSaleCountdown';
import {
  AI_IN_PLANS, ENTITLEMENTS, EVENT_PASS, PLUS, PLAN_LABEL, eventPassPrice, formatPostCap, formatRetention, formatUsd,
  formatVideoLength, normalizeTier, type PlanTier,
} from '../../lib/plans';
import { eventOrgHasActivePro, startCheckout } from '../../lib/host';
import Modal from '../../components/ui/Modal';
import { useOptionalEvent } from '../../events/EventContext';
import { themeMagic } from '../../components/magic/Magic';
import { UpgradeInviteBar } from '../../components/magic/moments/hostHome';

/* Shared with the landing pricing table (src/lib/entitlements.ts) so the two
   descriptions of the same plan cannot drift apart again. */
const fmtPosts = formatPostCap;
const fmtRetention = formatRetention;

/**
 * What the upgrade modal sells (holiday 2026 plans, migration 058): the
 * one-time Event Pass for THIS event. Plus (unlimited events) sits beside it
 * as a subscription. Essentials and Deluxe are retired from sale; events
 * already on them keep what they bought.
 */
export const EVENT_PASS_BULLETS: string[] = [
  fmtPosts(ENTITLEMENTS.premium.maxPosts, ENTITLEMENTS.premium.videoEnabled),
  'No Beamwall badge',
  formatVideoLength(ENTITLEMENTS.premium.videoMaxSec),
  'Keepsake photo cards',
  fmtRetention(ENTITLEMENTS.premium.retentionDays),
  ...(AI_IN_PLANS ? [`${EVENT_PASS.credits} AI credits included`] : []),
];

export const PLUS_BULLETS: string[] = [
  'Unlimited events, every one at Event Pass level',
  `${PLUS.storageGb} GB of photos & videos (about 6,000)`,
  ...(AI_IN_PLANS ? [`${PLUS.monthlyCredits} AI credits every month`] : []),
  'For your own parties (businesses: see our planner plans)',
];

/**
 * Does this event's org have a live Beamwall Plus subscription? null while
 * unknown. Plus lifts every event to Event Pass level (the resolver's Pro
 * floor), so the upsell must not tell a subscriber their event is on Free.
 */
export function usePlusActive(eventUuid: string | null | undefined): boolean | null {
  const [plus, setPlus] = useState<boolean | null>(null);
  useEffect(() => {
    if (!eventUuid) return;
    let alive = true;
    void eventOrgHasActivePro(eventUuid).then((v) => { if (alive) setPlus(v); });
    return () => { alive = false; };
  }, [eventUuid]);
  return eventUuid ? plus : null;
}

/** What a checkout refusal means, in the host's words. */
function checkoutErrorLine(code: string): string {
  if (code === 'already_upgraded') return 'This event already has its Event Pass, so there is nothing more to buy for it.';
  if (code === 'already_subscribed') return 'You already have Beamwall Plus. Manage it from Billing.';
  return `Couldn't start checkout (${code}). Please try again.`;
}

const TIER_ORDER: PlanTier[] = ['free', 'essentials', 'premium', 'deluxe'];

function tierPillClass(tier: PlanTier): string {
  switch (tier) {
    case 'deluxe': return 'bg-purple-500/15 text-purple-300';
    case 'premium': return 'bg-accent/15 text-accent-2';
    case 'essentials': return 'bg-sky-500/15 text-sky-300';
    default: return 'bg-white/[0.08] text-brand-muted/70';
  }
}

export function TierPill({ tier, plus = false }: { tier: string; plus?: boolean }) {
  const t = normalizeTier(tier);
  // A free event of a Plus subscriber runs at Event Pass level: say Plus.
  const label = plus && t === 'free' ? 'Plus' : PLAN_LABEL[t];
  return (
    <span className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-label uppercase tracking-widest ${plus && t === 'free' ? tierPillClass('premium') : tierPillClass(t)}`}>
      {label}
    </span>
  );
}

/** TierPill for one event, reading whether its org has Plus. */
export function EventTierPill({ eventUuid, tier }: { eventUuid: string; tier: string }) {
  return <TierPill tier={tier} plus={usePlusActive(eventUuid) === true} />;
}

export function BillingPendingNotice({ onDismiss }: { onDismiss?: () => void }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 text-left">
      <p className="flex-1 font-sans text-xs text-amber-200/90 leading-relaxed">
        <span className="font-semibold">Upgrades open very soon.</span> You have not been charged, and
        your event keeps working on its current plan.
      </p>
      {onDismiss && (
        <button onClick={onDismiss} className="text-amber-200/60 hover:text-amber-200 transition-colors" aria-label="Dismiss">
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function UpgradeModal({
  eventUuid,
  currentTier,
  onClose,
  returnPath,
}: {
  eventUuid: string;
  currentTier: string;
  onClose: () => void;
  /** Where Stripe sends the host back (same origin). Default: this page —
   *  pass one when this page cannot be rebuilt from its URL. */
  returnPath?: string;
}) {
  const [busy, setBusy] = useState<'pass' | 'month' | 'year' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = normalizeTier(currentTier);
  const passOwned = TIER_ORDER.indexOf(current) >= TIER_ORDER.indexOf('premium');
  const plusActive = usePlusActive(eventUuid) === true;
  const pass = eventPassPrice();
  const saleLeft = useSaleCountdown(pass.saleEnds?.toISOString());

  const go = async (which: 'pass' | 'month' | 'year') => {
    if (busy) return;
    setError(null);
    setBusy(which);
    const returnUrl = returnPath ? `${window.location.origin}${returnPath}` : window.location.href;
    const { url, error: err } = which === 'pass'
      ? await startCheckout({ kind: 'event_package', tier: EVENT_PASS.tier, eventUuid, returnUrl })
      : await startCheckout({ kind: 'pro_subscription', interval: which, returnUrl });
    if (url) {
      window.location.assign(url);
      return; // keep the busy state while the browser navigates away
    }
    setBusy(null);
    setError(err ?? 'internal');
  };

  return (
    // A dialog that takes MONEY had no Escape, no focus trap and no focus
    // restore. dismissOnScrim stays on (nothing is typed here, so a stray click
    // costs nothing) but the keyboard now works.
    <Modal title="Upgrade this event" onClose={onClose} maxWidthClass="max-w-3xl">
      <div>
        <p className="font-sans text-xs text-brand-muted/60 mb-5">
          Every plan has every Look and the live wall{AI_IN_PLANS ? ' and AI frames' : ''}. Current plan: <TierPill tier={current} plus={plusActive} />
        </p>

        {(error === 'billing_not_configured' || error === 'billing_test_mode') && (
          <div className="mb-4"><BillingPendingNotice onDismiss={() => setError(null)} /></div>
        )}
        {error && error !== 'billing_not_configured' && error !== 'billing_test_mode' && (
          <p role="alert" className="mb-4 font-sans text-xs text-red-400">{checkoutErrorLine(error)}</p>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <div className={`rounded-2xl p-5 flex flex-col gap-3 border ${pass.wasCents !== null ? 'border-[#FF6B81]/50 bg-[linear-gradient(165deg,rgba(255,77,109,0.10),rgba(255,200,87,0.05))]' : 'border-accent/40 bg-accent/[0.06]'}`}>
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="font-label uppercase tracking-luxe text-[11px] text-brand-muted/70">{PLAN_LABEL.premium}</p>
                {pass.wasCents !== null ? (
                  <span className="holiday-shimmer rounded-full px-2.5 py-1 font-label uppercase tracking-luxe text-[10px] font-bold text-[#1a0b10]">
                    New Year deal · Save {Math.round((1 - pass.cents / pass.wasCents) * 100)}%
                  </span>
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-accent-2" aria-hidden />
                )}
              </div>
              <p className="font-serif text-3xl text-brand-fg mt-1">
                {formatUsd(pass.cents)}
                {pass.wasCents !== null && (
                  <span className="ml-2 font-sans text-sm text-brand-muted/60 line-through">
                    <span className="sr-only">was </span>{formatUsd(pass.wasCents)}
                  </span>
                )}
              </p>
              <p className="font-sans text-[11px] text-brand-muted/70">
                One payment, this event only
                {/* The sale ends at midnight Eastern, so its LAST day is the day before
                    (Jan 6, as every other surface says), not the instant's date. */}
                {pass.saleEnds !== null && ` · New Year price until ${new Date(pass.saleEnds.getTime() - 1).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'America/New_York' })}`}
              </p>
              {saleLeft !== null && (
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[rgba(255,200,87,0.14)] px-2.5 py-1 font-sans text-[11px] font-semibold text-[#FFD98A]">
                  <Timer className="w-3 h-3" aria-hidden /> Ends in <span className="tabular-nums">{saleLeft}</span>
                </p>
              )}
            </div>
            <ul className="flex-1 space-y-1.5">
              {EVENT_PASS_BULLETS.map((b) => (
                <li key={b} className="flex items-start gap-1.5 font-sans text-[11px] text-brand-muted/80 leading-snug">
                  <Check className="w-3 h-3 mt-0.5 shrink-0 text-emerald-400/80" aria-hidden /> {b}
                </li>
              ))}
            </ul>
            <button
              onClick={() => void go('pass')}
              disabled={passOwned || plusActive || busy !== null}
              className="w-full rounded-full min-h-11 py-2.5 font-label uppercase tracking-luxe text-[11px] font-bold transition active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100 bg-foil text-white glow-accent"
            >
              {passOwned ? 'Current plan' : plusActive ? 'Included with Plus' : busy === 'pass' ? 'Redirecting…' : `Get the Event Pass · ${formatUsd(pass.cents)}`}
            </button>
          </div>

          <div className="rounded-2xl p-5 flex flex-col gap-3 border border-white/10 bg-white/[0.03]">
            <div>
              <p className="font-label uppercase tracking-luxe text-[11px] text-brand-muted/70">Beamwall Plus</p>
              <p className="font-serif text-3xl text-brand-fg mt-1">
                {formatUsd(PLUS.monthlyCents)}<span className="ml-1 font-sans text-xs text-brand-muted/60">/ month</span>
              </p>
              <p className="font-sans text-[11px] text-brand-muted/70">or {formatUsd(PLUS.yearlyCents)} a year · cancel anytime</p>
            </div>
            <ul className="flex-1 space-y-1.5">
              {PLUS_BULLETS.map((b) => (
                <li key={b} className="flex items-start gap-1.5 font-sans text-[11px] text-brand-muted/80 leading-snug">
                  <Check className="w-3 h-3 mt-0.5 shrink-0 text-emerald-400/80" aria-hidden /> {b}
                </li>
              ))}
            </ul>
            {plusActive ? (
              <p className="rounded-full min-h-11 py-2.5 flex items-center justify-center gap-1.5 bg-emerald-500/10 font-label uppercase tracking-luxe text-[11px] font-bold text-emerald-300">
                <Check className="w-3.5 h-3.5" aria-hidden /> You have Plus
              </p>
            ) : (
            <div className="flex gap-2">
              <button
                onClick={() => void go('month')}
                disabled={busy !== null}
                className="flex-1 rounded-full min-h-11 py-2.5 font-label uppercase tracking-luxe text-[11px] font-bold transition active:scale-[0.98] disabled:opacity-40 bg-white/[0.08] hover:bg-white/[0.14] text-brand-fg"
              >
                {busy === 'month' ? 'Redirecting…' : 'Monthly'}
              </button>
              <button
                onClick={() => void go('year')}
                disabled={busy !== null}
                className="flex-1 rounded-full min-h-11 py-2.5 font-label uppercase tracking-luxe text-[11px] font-bold transition active:scale-[0.98] disabled:opacity-40 bg-white/[0.08] hover:bg-white/[0.14] text-brand-fg"
              >
                {busy === 'year' ? 'Redirecting…' : 'Yearly'}
              </button>
            </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Compact banner for the event studio: tier pill + one-line pitch + Upgrade.
 * Hidden once the event is on deluxe (nothing left to sell).
 */
export default function UpgradeCard({ eventUuid, planTier }: { eventUuid: string; planTier: string }) {
  const [open, setOpen] = useState(false);
  // The studio renders this inside the event's EventProvider: its glow wears
  // the event's colours. Anywhere else it falls back to the brand's.
  const config = useOptionalEvent()?.config;
  const tier = normalizeTier(planTier);
  const plusActive = usePlusActive(eventUuid);
  if (tier === 'deluxe') return null;
  // Plus already lifts this event to Event Pass level; while unknown, wait
  // rather than flash a "Free" upsell at a subscriber.
  if (plusActive !== false) return null;

  // Event Pass and above have nothing left to sell on this event.
  if (tier === 'premium') return null;
  const pitch =
    tier === 'free'
      ? `Free: ${ENTITLEMENTS.free.maxPosts} photos & videos with the Beamwall badge. Event Pass: unlimited, no badge, kept a year.`
      : 'Get unlimited photos & videos and keepsake cards with the Event Pass.';

  return (
    <>
      <UpgradeInviteBar
        magic={themeMagic(config?.theme, [config?.themeVars?.['--color-accent'], config?.themeVars?.['--color-accent-2']])}
        pill={<TierPill tier={tier} />}
        pitch={pitch}
        onUpgrade={() => setOpen(true)}
      />
      {open && <UpgradeModal eventUuid={eventUuid} currentTier={tier} onClose={() => setOpen(false)} />}
    </>
  );
}
