/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /host/events/:id/* — the event studio: the nine admin screens (plus Manager
 * access) re-homed under the host platform, wrapped in an EventProvider so the
 * screens' useEvent()/useStore tenancy works unchanged.
 *
 * Gated explicitly below via `canEnterStudio` — `events_public_read` RLS
 * deliberately lets anyone read any non-draft event's row (guest pages need
 * that), so the row resolving is NOT proof of membership; that call is the
 * actual gate. Known accepted quirks: archived events render EventProvider's
 * "This event has ended" screen instead of the studio, and the event theme
 * (data-event attr, document title) lingers when navigating back to /host —
 * same as leaving /e/:slug today.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Check, Coins, Copy, FolderOpen, Gift, Image as ImageIcon, KeyRound,
  LayoutGrid, Palette, QrCode, Settings, ShieldCheck, Sparkles, Trophy, Wand2, X,
} from 'lucide-react';
import { useCopilotStore } from '../../lib/copilotStore';
import { useAiAccess } from '../../lib/aiAccess';
import { supabase } from '../../lib/supabase';
import { canEnterStudio, fetchCreditBalance, invalidateProSubscriptionCache, EVENT_RENAMED } from '../../lib/host';
import { ToastProvider } from '../../components/ui/Toast';
import { readCheckoutReturn, type CheckoutOutcome } from '../../lib/checkoutReturn';
import { track } from '../../lib/telemetry';
import { checkoutReturned } from '../../lib/funnelEvents';
import { themeMagic } from '../../components/magic/Magic';
import { HostLoader, PaymentCelebration } from '../../components/magic/moments/hostHome';
import { useAiJobSweep } from '../../lib/useAiJobSweep';
import { subscribeToPosts } from '../../lib/db';
import type { Post } from '../../types';
import EventProvider, { useEvent } from '../../events/EventContext';
import { StudioBaseContext } from '../../components/admin/studioBase';
import { StudioAccessContext, fetchStudioAccess } from '../../components/admin/studioAccess';
import StudioLocked from '../../components/admin/StudioLocked';
import { ENTITLEMENTS } from '../../lib/plans';
import { studioHomeTab, visibleStudioTabs, type FeatureSet, type StudioTabKey } from '../../lib/features';
import Dashboard from '../../components/admin/Dashboard';
import Library from '../../components/admin/Library';
import Assets from '../../components/admin/Assets';
import StudioShell, { StudioRedirect } from '../../components/studio/StudioShell';
import StudioOnboarding, { useStudioOnboarding } from '../../components/studio/StudioOnboarding';
import { AnimatePresence } from 'motion/react';
import Moderation from '../../components/admin/Moderation';
import Challenges from '../../components/admin/Challenges';
import Branding from '../../components/admin/Branding';
import SettingsScreen from '../../components/admin/Settings';
import WallDesign from '../../components/admin/WallDesign';
import ManagerAccess from './ManagerAccess';
import CardsTab from './CardsTab';
import ShareKit from './ShareKit';
import UpgradeCard from './UpgradeCard';
import StatusPill from '../../components/ui/StatusPill';
import ReportIssueButton from '../../components/support/ReportIssueButton';
import { copyText } from '../../lib/clipboard';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface StudioEvent {
  id: string;
  slug: string;
  name: string;
  status: string;
  plan_tier: string;
  event_type: string;
  /** The org that AI generation actually charges — drives the credit pill and
   *  the abandoned-job sweep, both of which the platform rail used to carry and
   *  this screen does not have. */
  org_id: string;
}

type LoadState =
  | { phase: 'loading' }
  | { phase: 'missing' }
  | {
      phase: 'ready';
      event: StudioEvent;
      /** The DB resolver's answer for this event, or null when it could not be
       *  read — in which case the tab row stays exactly as it always was. */
      features: FeatureSet | null;
      /** The Studio (studioAllowed: platform admins and legacy slugs only). */
      studio: boolean;
    };

/** Tab shaping when the resolver could not be read: every tab, remote events
 *  home on Cards — i.e. the row as it was before tabs were flag-driven. Only
 *  `studio` and `cardsStandard` are read by the selectors. */
const FAIL_OPEN_TABS: FeatureSet = { ...ENTITLEMENTS.free, studio: true, cardsStandard: true };

/**
 * Phones fit about four tabs: opening Share or Settings left the strip at its
 * start, so nothing on screen said where the host was. Centres the current one.
 */
function TabStrip({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const stripRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = stripRef.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-current="page"], [data-group-active="true"]');
    if (!strip || !tab) return;
    const t = tab.getBoundingClientRect();
    const s = strip.getBoundingClientRect();
    strip.scrollLeft += t.left + t.width / 2 - (s.left + s.width / 2);
  }, [pathname]);
  return (
    <div
      ref={stripRef}
      className="order-last basis-full lg:order-none lg:basis-auto lg:flex-1 min-w-0 overflow-x-auto hide-scrollbar"
      style={{
        maskImage: 'linear-gradient(to right, transparent, black 14px, black calc(100% - 14px), transparent)',
        WebkitMaskImage: 'linear-gradient(to right, transparent, black 14px, black calc(100% - 14px), transparent)',
      }}
    >
      <div className="flex items-center gap-1 min-w-max px-1">{children}</div>
    </div>
  );
}

function GuestLinkCopy({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => copyText(url).then((ok) => { if (!ok) return; setCopied(true); setTimeout(() => setCopied(false), 2000); })}
      title="Copy guest link"
      aria-label="Copy guest link"
      className="shrink-0 flex items-center justify-center gap-1.5 px-2.5 min-h-11 min-w-11 rounded-lg liquid-glass text-[11px] font-mono text-brand-muted/60 hover:text-accent-2 transition-colors max-w-[14rem]"
    >
      {copied ? <Check className="w-3 h-3 text-emerald-400 shrink-0" /> : <Copy className="w-3 h-3 shrink-0" />}
      <span className="truncate hidden sm:inline">{url.replace(/^https?:\/\//, '')}</span>
    </button>
  );
}

/**
 * Checkout round-trip feedback: UpgradeModal's returnUrl is the page the host
 * was on, so Stripe can land back here with ?checkout=success|cancelled.
 * Celebrate it once in the event's own theme (it reads the theme from the
 * EventProvider above it, hence a child component; PaymentCelebration also
 * announces the old toast text), refresh the event row so the new plan tier
 * shows, and strip the param so a refresh doesn't repeat it.
 */
function CheckoutReturn({ onRefresh }: { onRefresh: () => void }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { config } = useEvent();
  const [paid, setPaid] = useState<{ outcome: CheckoutOutcome; n: number } | null>(null);
  const checkoutReturn = searchParams.get('checkout');
  useEffect(() => {
    const ret = readCheckoutReturn(searchParams);
    if (ret === null) return;
    track(...checkoutReturned(ret.outcome, 'event'));
    if (ret.outcome === 'success') {
      invalidateProSubscriptionCache();
      onRefresh();
    }
    setPaid((p) => ({ outcome: ret.outcome, n: (p?.n ?? 0) + 1 }));
    setSearchParams(ret.rest, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutReturn]);
  return (
    <PaymentCelebration
      outcome={paid?.outcome ?? null}
      fire={paid?.n}
      scope="event"
      theme={config.theme}
      magic={themeMagic(config.theme, [config.themeVars?.['--color-accent'], config.themeVars?.['--color-accent-2']])}
      onDismiss={() => setPaid(null)}
    />
  );
}

type ModerationMode = 'post' | 'pre';

/**
 * Wall tab wrapper: the per-event moderation-mode toggle (events.config
 * .moderation, migration 014) plus a live pending-approval queue for 'pre'
 * events, stacked above the existing Moderation screen. Rendered inside
 * EventProvider, so useEvent()/event theming work as in the admin screens.
 */
function ModerationTab({ eventUuid }: { eventUuid: string }) {
  const { eventId } = useEvent(); // slug — posts.event_id = events.slug
  const [mode, setModeState] = useState<ModerationMode | null>(null); // null = loading
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<Post[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** The pending read failed — distinct from an empty approval queue. */
  const [pendingFailed, setPendingFailed] = useState(false);

  const loadPending = useCallback(async () => {
    const { data, error } = await supabase
      .from('posts')
      .select('*')
      .eq('event_id', eventId)
      .eq('approved', false)
      .eq('hidden', false)
      .order('created_at', { ascending: false });
    if (error) {
      // This used to `return` with `pending` left at [], and the queue below
      // only renders when pending.length > 0 — so a failed read showed the host
      // NOTHING, and guest photos waiting on approval never went live.
      console.error('[ModerationTab] pending fetch', error);
      setPendingFailed(true);
      return;
    }
    setPendingFailed(false);
    setPending((data as Post[]) ?? []);
  }, [eventId]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error } = await supabase.from('events').select('config').eq('id', eventUuid).maybeSingle();
      if (!alive) return;
      if (error) console.error('[ModerationTab] config fetch', error);
      const m = ((data?.config ?? {}) as Record<string, unknown>).moderation;
      setModeState(m === 'pre' ? 'pre' : 'post');
    })();
    loadPending();
    // Raw subscription (no visibleOnly): this queue exists precisely to see
    // unapproved posts arrive live.
    const unsub = subscribeToPosts(eventId, {
      onInsert: (p) => {
        if (p.approved || p.hidden) return;
        setPending((prev) => (prev.some((x) => x.id === p.id) ? prev : [p, ...prev]));
      },
      onUpdate: (p) => {
        setPending((prev) => {
          if (p.approved || p.hidden) return prev.filter((x) => x.id !== p.id);
          return prev.some((x) => x.id === p.id) ? prev.map((x) => (x.id === p.id ? p : x)) : [p, ...prev];
        });
      },
      onDelete: (id) => setPending((prev) => prev.filter((x) => x.id !== id)),
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [eventUuid, eventId, loadPending]);

  const setMode = async (next: ModerationMode) => {
    if (saving || mode === null || mode === next) return;
    const prev = mode;
    setSaving(true);
    setModeState(next); // optimistic
    // Read-merge-write on events.config — same idiom as primary_card (CardsTab).
    const { data, error: readErr } = await supabase.from('events').select('config').eq('id', eventUuid).maybeSingle();
    const cfg = { ...((data?.config ?? {}) as Record<string, unknown>), moderation: next };
    const { error } = readErr ? { error: readErr } : await supabase.from('events').update({ config: cfg }).eq('id', eventUuid);
    if (error) {
      console.error('[ModerationTab] moderation mode save', error);
      setModeState(prev);
    }
    setSaving(false);
  };

  /** Approve (approved=true → beams onto the wall) or reject (hidden=true). */
  const decide = async (id: string, approve: boolean) => {
    setBusyId(id);
    const patch = approve ? { approved: true } : { hidden: true };
    const { error } = await supabase.from('posts').update(patch).eq('id', id).eq('event_id', eventId);
    if (error) console.error('[ModerationTab] decide', error);
    else setPending((prev) => prev.filter((x) => x.id !== id));
    setBusyId(null);
  };

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="shrink-0 z-20 px-6 md:px-8 pt-4 flex flex-col gap-3">
        {/* Mode toggle */}
        <div className="glass rounded-2xl border border-gold-400/10 px-4 py-3 flex flex-wrap items-center gap-3">
          <div className="min-w-0">
            <p className="font-label uppercase tracking-luxe text-[11px] text-champagne/70">Moderation mode</p>
            <p className="font-sans text-[11px] text-champagne/40">
              {mode === 'pre'
                ? 'New posts wait below for your approval before they hit the wall.'
                : 'New posts hit the wall instantly; hide anything after the fact.'}
            </p>
          </div>
          <div className="glass flex rounded-full p-0.5 ml-auto" style={{ border: '1px solid rgba(var(--accent-rgb),0.2)' }}>
            {(['post', 'pre'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                disabled={mode === null || saving}
                className={`min-h-11 px-4 py-1.5 rounded-full font-label uppercase tracking-luxe text-[11px] transition-all duration-200 ${
                  mode === m ? 'is-selected bg-foil text-noir-900 glow-accent' : 'text-champagne/60 hover:text-champagne'
                } disabled:opacity-50`}
              >
                {m === 'post' ? 'Instant' : 'Approve first'}
              </button>
            ))}
          </div>
        </div>

        <WallDesign />

        {/* A failed read is reported, never left silent: an invisible queue and
            an empty queue look identical to a host, and the difference is
            whether guests' photos are stuck. */}
        {pendingFailed && pending.length === 0 && (
          <div role="alert" className="glass rounded-2xl border border-amber-400/30 px-4 py-3">
            <p className="font-sans text-xs text-amber-200/90 leading-relaxed">
              We couldn’t load the approval queue — if guests have posted, their photos may
              be waiting. This is not confirmation that the queue is empty.
            </p>
            <button
              onClick={loadPending}
              className="mt-2 min-h-11 rounded-lg px-4 bg-white/[0.06] font-label uppercase tracking-luxe text-[11px] text-brand-fg"
            >
              Try again
            </button>
          </div>
        )}

        {/* Pending queue — shown whenever unapproved posts exist (they can
            linger after switching back to instant mode). */}
        {pending.length > 0 && (
          <div className="glass rounded-2xl border border-amber-400/20 px-4 py-3">
            <p className="font-label uppercase tracking-luxe text-[11px] text-amber-300 mb-2">
              Awaiting approval · {pending.length}
            </p>
            <div className="flex gap-3 overflow-x-auto hide-scrollbar pb-1">
              {pending.map((p) => (
                <div key={p.id} className="shrink-0 w-24 flex flex-col gap-1.5">
                  {p.media_type === 'video' ? (
                    <video src={p.image_url} muted playsInline preload="metadata" className="w-24 h-32 object-cover rounded-xl" />
                  ) : (
                    <img src={p.image_url} alt={p.guest_name ?? 'Pending post'} className="w-24 h-32 object-cover rounded-xl" loading="lazy" />
                  )}
                  <p className="font-sans text-[11px] text-champagne/50 truncate">{p.guest_name ?? 'Anonymous'}</p>
                  <div className="flex gap-1">
                    <button
                      onClick={() => decide(p.id, true)}
                      disabled={busyId === p.id}
                      title="Approve — beams onto the wall"
                      aria-label="Approve"
                      className="flex-1 min-h-11 flex items-center justify-center py-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 transition-colors disabled:opacity-40"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => decide(p.id, false)}
                      disabled={busyId === p.id}
                      title="Reject (hide)"
                      aria-label="Hide"
                      className="flex-1 min-h-11 flex items-center justify-center py-1.5 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25 transition-colors disabled:opacity-40"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* The existing show/hide/delete moderation grid, unchanged. */}
      <div className="flex-1 relative overflow-hidden">
        <Moderation />
      </div>
    </div>
  );
}

export default function EventStudio() {
  const { id = '' } = useParams<{ id: string }>();
  // The Copilot opener is an AI surface (owner's switch, migration 054).
  const ai = useAiAccess();
  const location = useLocation();
  const validId = UUID_RE.test(id);
  const [state, setState] = useState<LoadState>({ phase: 'loading' });
  // In Studio, the editor is full-bleed: StudioShell renders its OWN top bar
  // (with a back arrow that exits to the Experiences/Library surface), so the
  // event-level tab chrome + upgrade banner are hidden to avoid a double header.
  // A host without the Studio add-on sees StudioLocked on that route instead,
  // and needs the tab chrome to know where they are — so only full-bleed when
  // the studio is actually available.
  const studioOpen = state.phase === 'ready' && state.studio;
  const isStudio = studioOpen && location.pathname.startsWith(`/host/events/${id}/studio`);
  // First-run studio tour — shown once per browser, and only when the host is
  // actually IN the Studio editor (not Dashboard/other tabs) on a non-remote
  // event; introSeenRef stops a same-mount re-open after dismiss.
  const { show: introAvailable, dismiss: dismissIntro } = useStudioOnboarding();
  const [introOpen, setIntroOpen] = useState(false);
  const introSeenRef = useRef(false);

  useEffect(() => {
    if (!introAvailable || introSeenRef.current || !isStudio) return;
    if (state.phase !== 'ready' || state.event.event_type === 'remote') return;
    introSeenRef.current = true;
    setIntroOpen(true);
  }, [introAvailable, isStudio, state]);

  // Bumped by CheckoutReturn so a plan upgrade re-reads the event row
  // (plan_tier drives the upgrade banner and tab gating).
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!validId) return;
    let alive = true;
    // A reloadKey bump is a background refresh (checkout return): keep the
    // studio on screen — flipping to the spinner would unmount ToastProvider
    // and eat the very toast the refresh accompanies. A different :id is a
    // real navigation and still gets the spinner.
    setState((prev) => (prev.phase === 'ready' && prev.event.id === id ? prev : { phase: 'loading' }));
    (async () => {
      const { data, error } = await supabase
        .from('events')
        .select('id, slug, name, status, plan_tier, event_type, org_id')
        .eq('id', id)
        .maybeSingle();
      if (!alive) return;
      if (error || !data) {
        setState({ phase: 'missing' });
        return;
      }

      // Membership and the feature resolve run together, inside this effect,
      // so the tab row is right on first paint (no Studio tab flashing in and
      // out). fetchStudioAccess fails OPEN — see studioAccess.ts.
      const [allowed, access] = await Promise.all([
        canEnterStudio(data.slug),
        fetchStudioAccess(data.slug),
      ]);
      if (!alive) return;
      if (!allowed) {
        setState({ phase: 'missing' });
        return;
      }
      setState({ phase: 'ready', event: data as StudioEvent, features: access.features, studio: access.studio });
    })();
    return () => { alive = false; };
  }, [id, validId, reloadKey]);

  // A rename (Settings → Event details, or the copilot) updates the header
  // straight away instead of after the next navigation.
  useEffect(() => {
    const onRenamed = (e: Event) => {
      const d = (e as CustomEvent<{ id?: unknown; name?: unknown }>).detail;
      if (!d || typeof d.name !== 'string' || d.id !== id) return;
      const name = d.name;
      setState((prev) => (prev.phase === 'ready' ? { ...prev, event: { ...prev.event, name } } : prev));
    };
    window.addEventListener(EVENT_RENAMED, onRenamed);
    return () => window.removeEventListener(EVENT_RENAMED, onRenamed);
  }, [id]);

  // The platform rail is deliberately absent here — the owner asked for studio
  // mode to be "less encumbered" — but two things it carried are not chrome,
  // they are information a host needs precisely while they are spending: the
  // credit balance, and a way to top up. Without them, running out mid-session
  // meant an unexplained failure and no route to Billing.
  const orgId = state.phase === 'ready' ? state.event.org_id : null;
  const [credits, setCredits] = useState<number | null>(null);
  const loadCredits = useCallback(() => {
    if (!orgId) return;
    void fetchCreditBalance(orgId).then(setCredits);
  }, [orgId]);
  useEffect(() => { loadCredits(); }, [loadCredits]);

  // Recover AI jobs whose watcher is gone. This screen is where 3D generation
  // happens AND it sits outside HostLayout, so without a sweep here a host who
  // starts a model and closes the tab loses it (nothing else polls ai_jobs).
  useAiJobSweep(orgId, loadCredits);

  if (!validId || state.phase === 'missing') {
    // EventsList reads this flag and shows a "couldn't open that studio" notice.
    return <Navigate to="/host" replace state={{ studioError: true }} />;
  }
  if (state.phase === 'loading') {
    return <HostLoader label="Opening your event…" />;
  }

  const { event } = state;
  const studioOn = state.studio;
  const remote = event.event_type === 'remote';
  // One source for the tab row: the same selector the admin preview renders,
  // so /admin/features cannot show a tab row the host does not get.
  const tabFeatures: FeatureSet = { ...(state.features ?? FAIL_OPEN_TABS), studio: studioOn };
  const visibleTabs = new Set<StudioTabKey>(visibleStudioTabs(tabFeatures, { remote }));
  const home = studioHomeTab(tabFeatures, { remote });
  const base = `/host/events/${id}`;
  const basePath = `/e/${event.slug}`;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const allTabs: { key: StudioTabKey; to: string; label: string; icon: typeof LayoutGrid; end: boolean }[] = [
    { key: 'dashboard', to: base, label: 'Dashboard', icon: LayoutGrid, end: true },
    { key: 'studio', to: `${base}/studio`, label: 'Studio', icon: Wand2, end: false },
    { key: 'experiences', to: `${base}/library`, label: 'Looks', icon: ImageIcon, end: false },
    { key: 'assets', to: `${base}/assets`, label: 'Assets', icon: FolderOpen, end: false },
    { key: 'wall', to: `${base}/moderation`, label: 'Wall', icon: ShieldCheck, end: false },
    { key: 'challenges', to: `${base}/challenges`, label: 'Challenges', icon: Trophy, end: false },
    { key: 'cards', to: `${base}/cards`, label: 'Cards', icon: Gift, end: false },
    { key: 'share', to: `${base}/share`, label: 'Share', icon: QrCode, end: false },
  ];
  const tabs = allTabs.filter((t) => visibleTabs.has(t.key));
  const locked = <StudioLocked eventSlug={event.slug} />;
  // Settings / Branding / Manager access consolidate into ONE "Settings" tab
  // (routes stay flat — the group entry lands on /settings and a sub-row keeps
  // the two siblings one tap away while inside the group).
  const settingsTabs = [
    { to: `${base}/settings`, label: 'General', icon: Settings },
    { to: `${base}/branding`, label: 'Branding', icon: Palette },
    { to: `${base}/access`, label: 'Manager access', icon: KeyRound },
  ];
  const inSettingsGroup = settingsTabs.some((t) => location.pathname.startsWith(t.to));

  return (
    <StudioBaseContext.Provider value={base}>
      <StudioAccessContext.Provider value={{ studio: studioOn }}>
      <EventProvider slug={event.slug} basePath={basePath} previewBanner={false}>
        {/* data-platform: this chrome (and its dialogs) wears the platform look
            even though it sits inside the event's EventProvider
            (src/styles/platform.css); guest-facing previews opt back out
            with `.event-theme`. display:contents keeps the layout as it was. */}
        <div data-platform className="contents">
        <ToastProvider>
        <CheckoutReturn onRefresh={() => setReloadKey((k) => k + 1)} />
        <AnimatePresence>
          {introOpen && (
            <StudioOnboarding
              key="studio-intro"
              onDismiss={() => {
                dismissIntro();
                setIntroOpen(false);
              }}
            />
          )}
        </AnimatePresence>
        <div className="absolute inset-0 flex flex-col app-bg">
          {/* Event tab chrome — hidden inside Studio so its editor is full-bleed
              and StudioShell's own header is the only top bar. */}
          {/* Below lg the bar wraps: back · event name · actions on top, the
              tab strip full-width underneath — so a phone shows tab LABELS
              (scrollable) and always says which event you are in. */}
          {!isStudio && (
          <nav
            aria-label="Event sections"
            className="min-h-16 shrink-0 flex flex-wrap lg:flex-nowrap items-center gap-x-3 gap-y-1.5 px-4 pb-2 lg:pb-0 pt-[max(env(safe-area-inset-top),0.5rem)] lg:pt-[env(safe-area-inset-top)] liquid-glass border-b border-accent/15 z-50"
          >
            <Link
              to="/host"
              title="Back to events"
              className="p-2.5 liquid-glass rounded-lg text-brand-muted/50 hover:text-brand-fg transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="lg:hidden min-w-0 flex-1 flex items-center gap-1.5">
              {/* Two lines before it clips: a one-line pill cut "Beta E2E Garden
                  Party" to "Beta E2E Garde…" on a 390px phone. */}
              <p
                className="inline-block min-w-0 max-w-full line-clamp-2 break-words align-middle rounded-2xl bg-white/[0.06] border border-white/10 px-3 py-1 font-serif italic text-sm leading-snug text-brand-fg"
                title={event.name}
              >
                {event.name}
              </p>
              {/* The status lives here on phones (EventProvider's floating
                  preview pill is off on this screen — it covered this bar). */}
              <StatusPill status={event.status} />
            </div>
            <div className="shrink-0 hidden lg:block">
              <p className="font-serif italic text-sm text-brand-fg leading-tight truncate max-w-[12rem]">{event.name}</p>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[11px] text-brand-muted/40">/e/{event.slug}</span>
                <StatusPill status={event.status} />
              </div>
            </div>
            {/* Tab scroller — horizontal scroll with soft edge fades on overflow. */}
            <TabStrip>
                {tabs.map((t) => (
                  <NavLink
                    key={t.to}
                    to={t.to}
                    end={t.end}
                    className={({ isActive }) =>
                      `flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-full text-[11px] font-label uppercase tracking-widest lg:tracking-wider transition-colors whitespace-nowrap ${
                        isActive ? 'bg-accent/15 text-accent-2 ring-1 ring-accent/30' : 'text-brand-muted/60 hover:text-brand-fg'
                      }`
                    }
                  >
                    <t.icon className="w-3.5 h-3.5 shrink-0" aria-hidden />
                    <span>{t.label}</span>
                  </NavLink>
                ))}
                {/* Consolidated Settings group — active for /settings, /branding
                    and /access; the sub-row below exposes the siblings. */}
                <NavLink
                  to={`${base}/settings`}
                  data-group-active={inSettingsGroup}
                  className={() =>
                    `flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-full text-[11px] font-label uppercase tracking-widest lg:tracking-wider transition-colors whitespace-nowrap ${
                      inSettingsGroup ? 'bg-accent/15 text-accent-2 ring-1 ring-accent/30' : 'text-brand-muted/60 hover:text-brand-fg'
                    }`
                  }
                >
                  <Settings className="w-3.5 h-3.5 shrink-0" aria-hidden />
                  <span>Settings</span>
                </NavLink>
            </TabStrip>
            {/* Credit balance — a link, not a badge, because the only useful
                thing to do with a low balance is top it up. A real 0 must show
                (it is the number that explains a failed generation), so this
                checks for null rather than falsiness. */}
            {credits !== null && (
              <Link
                to="/host/billing"
                title="Credit balance — top up in Billing"
                className={`pressable shrink-0 hidden sm:flex items-center gap-1.5 rounded-full px-2.5 min-h-9 font-label uppercase tracking-luxe text-[11px] liquid-glass ${
                  credits <= 0 ? 'text-red-300' : 'text-brand-muted/70 hover:text-brand-fg'
                }`}
              >
                <Coins className="w-3.5 h-3.5 shrink-0" />
                {credits} cr
              </Link>
            )}
            {ai === true && (
            <button
              onClick={() => useCopilotStore.getState().open()}
              title="Beamwall Copilot"
              aria-label="Open the Beamwall Copilot"
              className="shrink-0 w-11 h-11 rounded-full bg-foil glow-accent flex items-center justify-center text-noir-900 active:scale-95 transition-transform"
            >
              <Sparkles className="w-4 h-4" />
            </button>
            )}
            {/* The studio has no rail, so the rail's Support entry cannot reach
                here — and this is the surface a host is on when an event is
                actually going wrong. */}
            <ReportIssueButton
              label="Report a problem"
              showIcon
              iconSize={16}
              prefill={{ source: 'event_studio', eventSlug: event.slug }}
              className="shrink-0 w-11 h-11 rounded-full liquid-glass-inset flex items-center justify-center text-brand-muted/70 hover:text-brand-fg active:scale-95 transition [&>span]:sr-only"
            />
            <GuestLinkCopy url={`${origin}${basePath}/welcome`} />
          </nav>
          )}

          {/* Settings group sub-nav — the consolidated tab's three flat routes,
              one tap apart. Labels always visible (only three entries). */}
          {!isStudio && inSettingsGroup && (
          <div className="shrink-0 flex items-center gap-1.5 px-4 py-1.5 border-b border-white/10 bg-white/[0.02] overflow-x-auto hide-scrollbar z-40">
            {settingsTabs.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 px-3 py-2 min-h-10 rounded-full text-[11px] font-label uppercase tracking-widest transition-colors whitespace-nowrap ${
                    isActive ? 'bg-white/[0.07] text-brand-fg ring-1 ring-white/15' : 'text-brand-muted/50 hover:text-brand-fg'
                  }`
                }
              >
                <t.icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </NavLink>
            ))}
          </div>
          )}

          {/* Plan tier banner — compact upsell for non-deluxe events (hidden in Studio) */}
          {!isStudio && <UpgradeCard eventUuid={event.id} planTier={event.plan_tier} />}

          <main className="flex-1 relative overflow-hidden">
            <Routes>
              {/* Remote celebrations live in the Cards tab — make it home, but
                  only when the plan can publish a card (studioHomeTab). */}
              <Route
                index
                element={
                  home === 'cards' ? (
                    <Navigate to={`${base}/cards`} replace />
                  ) : (
                    // onStatusChange keeps this screen's StatusPill + status in
                    // lockstep when the Dashboard goes live without a reload.
                    <Dashboard
                      onStatusChange={(status) =>
                        setState((prev) =>
                          prev.phase === 'ready' ? { ...prev, event: { ...prev.event, status } } : prev,
                        )
                      }
                    />
                  )
                }
              />
              <Route path="library" element={<Library eventType={event.event_type} eventName={event.name} />} />
              {/* Without the Studio add-on, every studio route — including old
                  ?id= deep links — lands on the same locked panel. */}
              <Route path="assets" element={studioOn ? <Assets /> : locked} />
              <Route path="studio" element={studioOn ? <StudioShell eventStatus={event.status} /> : locked} />
              {/* Retired creator tabs → unified studio (keep ?id= deep links). */}
              <Route path="creator" element={studioOn ? <StudioRedirect to={`${base}/studio`} /> : locked} />
              <Route path="creator3d" element={studioOn ? <StudioRedirect to={`${base}/studio`} /> : locked} />
              <Route path="moderation" element={<ModerationTab eventUuid={event.id} />} />
              <Route path="challenges" element={<Challenges />} />
              <Route path="cards" element={<CardsTab />} />
              <Route path="share" element={<ShareKit />} />
              <Route path="branding" element={<Branding />} />
              <Route path="settings" element={<SettingsScreen />} />
              <Route path="access" element={<ManagerAccess eventUuid={event.id} />} />
              {/* The tab labels as addresses: people type or remember those. */}
              <Route path="looks" element={<Navigate to={`${base}/library`} replace />} />
              <Route path="wall" element={<Navigate to={`${base}/moderation`} replace />} />
              {/* Absolute: "." in a splat route is the address we are already on,
                  which left this screen empty. */}
              <Route path="*" element={<Navigate to={base} replace />} />
            </Routes>
          </main>
        </div>
        </ToastProvider>
        </div>
      </EventProvider>
      </StudioAccessContext.Provider>
    </StudioBaseContext.Provider>
  );
}
