/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The landing page's plan cards (owner, 2026-12-01: "make the holiday pricing
 * more festive and noticeable that it's discounted… very bland atm").
 *
 * Data is plans.ts planCards(): this file is presentation only. The card that
 * carries a `deal` (the Event Pass during the holiday sale) gets the festive
 * treatment — gold ribbon, struck-through list price, "save 34%", a live
 * countdown to the end of the sale and a few drifting gold glints (snowflakes until
 * the New Year refresh, 2027-01-02). When the sale
 * ends planCards() stops sending `deal` and the card falls back to the plain
 * recommended style on its own: nothing here has a date in it.
 *
 * The glints and the shimmer are decorative: both stop under prefers-reduced-motion
 * (index.css), and the glints are aria-hidden.
 */
import { Link } from 'react-router-dom';
import { Check, Gift, Infinity as InfinityIcon, PartyPopper, Sparkle, Ticket, Timer } from 'lucide-react';
import type { PlanCard } from '../../lib/plans';
import { useSaleCountdown } from './useSaleCountdown';

export const PLAN_ICONS: Record<string, typeof Gift> = {
  Free: PartyPopper,
  'Event Pass': Ticket,
  'Beamwall Plus': InfinityIcon,
};

/** Positions for the drifting glints on the deal card (left %, delay s, size px, duration s). */
const FLAKES: [number, number, number, number][] = [
  [8, 0, 12, 9], [22, 3.2, 9, 11], [41, 1.4, 11, 10], [58, 5.1, 8, 12], [73, 2.2, 13, 9.5], [88, 4.4, 10, 10.5],
];

export function DealCountdown({ endsAt }: { endsAt: string }) {
  const left = useSaleCountdown(endsAt);
  if (left === null) return null;
  return (
    <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[rgba(255,200,87,0.14)] px-3 py-1.5 text-[12px] font-semibold text-[#FFD98A]">
      <Timer className="h-3.5 w-3.5" aria-hidden />
      <span>New Year price ends in <span className="tabular-nums">{left}</span></span>
    </p>
  );
}

/** Drifting gold glints and rose/gold glows behind the deal card's content. */
export function FestiveDecor() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {FLAKES.map(([left, delay, size, dur], k) => (
        <Sparkle
          key={k}
          className="pricing-snow absolute -top-4 fill-current text-[#FFD98A]/70"
          style={{ left: `${left}%`, width: size, height: size, animationDelay: `${delay}s`, animationDuration: `${dur}s` }}
        />
      ))}
      <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-[#FF4D6D]/25 blur-3xl" />
      <div className="absolute -bottom-20 -left-10 h-44 w-44 rounded-full bg-[#FFC857]/15 blur-3xl" />
    </div>
  );
}

/** The strip above the cards: the deal in one line, so nobody scrolls past it. */
export function HolidayDealBanner({ cards, align = 'center' }: { cards: PlanCard[]; align?: 'center' | 'start' }) {
  const card = cards.find((c) => c.deal !== undefined);
  const left = useSaleCountdown(card?.deal?.endsAt);
  if (card === undefined || card.deal === undefined || left === null) return null;
  return (
    <div className={`holiday-border mt-8 w-fit max-w-full rounded-full p-[1.5px] ${align === 'center' ? 'mx-auto' : ''}`}>
      <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-full bg-[#0d0b14]/90 px-5 py-2.5 text-[13px] text-brand-fg backdrop-blur-xl">
        <Gift className="h-4 w-4 text-[#FF6B81]" aria-hidden />
        <span className="font-semibold">{card.deal.label}:</span>
        <span>
          {card.name} <span className="text-brand-muted line-through decoration-[#FF6B81]/80">{card.deal.wasPrice}</span>{' '}
          <span className="font-semibold text-[#FFD98A]">{card.price}</span>, save {card.deal.savePct}%
        </span>
        <span className="text-brand-muted">· ends in <span className="tabular-nums">{left}</span></span>
      </p>
    </div>
  );
}

export default function PricingCards({ cards, ctaFor }: { cards: PlanCard[]; ctaFor: (name: string) => string }) {
  return (
    <div className="mt-10 grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
      {cards.map((t) => {
        const Icon = PLAN_ICONS[t.name] ?? Gift;
        const deal = t.deal;
        const featured = deal !== undefined || t.popular === true;
        const card = (
          <div
            className={`relative flex h-full flex-col overflow-hidden rounded-[26px] p-7 text-left ${
              deal !== undefined
                ? 'bg-[linear-gradient(165deg,rgba(62,40,104,0.94),rgba(26,18,58,0.95)_55%,rgba(16,13,40,0.95))]'
                : 'liquid-glass'
            }`}
          >
            {/* top sheen */}
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-white/[0.07] to-transparent" />
            {deal !== undefined && <FestiveDecor />}

            <div className="relative flex items-center justify-between gap-3">
              <span
                className={`inline-flex h-11 w-11 items-center justify-center rounded-2xl ${
                  deal !== undefined ? 'bg-[linear-gradient(135deg,#FF4D6D,#FFC857)] text-[#1a0b10]' : 'bg-white/[0.08] text-accent-2'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              {deal !== undefined ? (
                <span className="holiday-shimmer rounded-full px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-luxe text-[#1a0b10]">
                  {deal.label} · Save {deal.savePct}%
                </span>
              ) : t.popular === true ? (
                <span className="rounded-full bg-foil px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-luxe text-[color:var(--on-accent)]">
                  Recommended
                </span>
              ) : null}
            </div>

            <h3 className="relative mt-5 font-serif text-[22px] leading-tight text-brand-fg">{t.name}</h3>
            <p className="relative mt-1.5 text-[13.5px] leading-relaxed text-brand-muted">{t.blurb}</p>

            <div className="relative mt-5">
              {deal !== undefined && (
                <p className="text-[15px] text-brand-muted">
                  <span className="sr-only">Was </span>
                  <span className="line-through decoration-[#FF6B81] decoration-2">{deal.wasPrice}</span>
                  <span className="sr-only">, now</span>
                </p>
              )}
              <p className="flex items-baseline gap-2">
                <span
                  className={`font-serif leading-none ${
                    deal !== undefined
                      ? 'bg-[linear-gradient(120deg,#FFE3A3,#FFC857_40%,#FF8FA3)] bg-clip-text text-[56px] text-transparent'
                      : 'text-foil-static text-[46px]'
                  }`}
                >
                  {t.price}
                </span>
                <span className="text-[13px] text-brand-muted">{t.unit}</span>
              </p>
              {deal !== undefined && <DealCountdown endsAt={deal.endsAt} />}
            </div>

            <div className="relative my-6 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />

            <ul className="relative flex flex-1 flex-col gap-3">
              {t.features.map((f) => (
                <li key={f} className="flex items-start gap-2.5 text-[14px] leading-snug text-brand-fg/90">
                  <span
                    className={`mt-px inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                      deal !== undefined ? 'bg-[#FFC857]/20 text-[#FFD98A]' : 'bg-[color:var(--color-accent)]/15 text-accent-2'
                    }`}
                  >
                    <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
                  </span>
                  <span>{f}</span>
                </li>
              ))}
            </ul>

            <Link
              to="/signup"
              className={`relative mt-7 inline-flex min-h-12 items-center justify-center rounded-full px-5 text-center font-label text-[11px] font-bold uppercase tracking-luxe transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-accent)] ${
                deal !== undefined
                  ? 'bg-[linear-gradient(120deg,#FF4D6D,#FF8F6B_45%,#FFC857)] text-[#1a0b10] shadow-[0_12px_40px_-10px_rgba(255,77,109,0.7)] hover:brightness-110'
                  : featured
                    ? 'bg-foil text-white glow-accent'
                    : 'border border-white/15 bg-white/[0.05] text-brand-fg hover:bg-white/[0.1]'
              }`}
            >
              {deal !== undefined ? `Get it for ${t.price}` : ctaFor(t.name)}
            </Link>
          </div>
        );
        return deal !== undefined ? (
          <div key={t.name} className="holiday-border relative rounded-[28px] p-[2px] shadow-[0_30px_90px_-25px_rgba(255,77,109,0.55)] lg:-my-3">
            {card}
          </div>
        ) : (
          <div key={t.name} className="relative">{card}</div>
        );
      })}
    </div>
  );
}
