/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Beamwall AR Studio — the event dashboard: go-live checklist, live stats,
 * studio tools, and QR codes for the booth + wall.
 */
import { useEffect, useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  LayoutGrid, Wand2, Boxes, ShieldCheck, Image as ImageIcon,
  ExternalLink, Copy, Check, Printer, RefreshCw,
  Sparkles, Globe, Trophy, Settings, Video, Palette,
  Rocket, Circle, ArrowRight, Loader2, PartyPopper
} from 'lucide-react';
import EventBackground from '../ui/EventBackground';
import { Wordmark } from '../ui/EventLogo';
import { fetchExperiences, fetchPosts } from '../../lib/db';
import { goLive as hostGoLive } from '../../lib/host';
import { computeChecklist, checklistFromStudio, type ChecklistId } from '../../lib/eventChecklist';
import { useStore } from '../../store';
import { useEvent } from '../../events/EventContext';
import { useStudioBase } from './studioBase';
import { useStudioAccess } from './studioAccess';
import { copyText } from '../../lib/clipboard';
import { useEntitlements } from '../../lib/entitlements';
import MediaKeepPanel from './MediaKeepPanel';
import PhotoAiDashboardCard from '../photoAi/DashboardCard';
import { themeMagic } from '../magic/Magic';
import { GuestPreviewPanel, WentLiveCelebration } from '../magic/moments/hostEvent';

interface Stats {
  published: number;
  total: number;
  posts: number;
  images: number;
  videos: number;
}

function useStats() {
  const { eventId } = useEvent();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [exps, posts] = await Promise.all([
      fetchExperiences(eventId),
      fetchPosts(eventId, { includeHidden: true }),
    ]);
    setStats({
      published: exps.filter((e) => e.is_published).length,
      total: exps.length,
      posts: posts.length,
      images: posts.filter((p) => p.media_type !== 'video').length,
      videos: posts.filter((p) => p.media_type === 'video').length,
    });
    setLoading(false);
  }, [eventId]);

  useEffect(() => { load(); }, [load]);
  return { stats, loading, reload: load };
}

/** Platform mounts get ≥44px targets and an 11px type floor; the frozen
 *  legacy admin keeps its original classes byte for byte. */
const ICON_BTN_PLATFORM = 'min-w-11 min-h-11 flex items-center justify-center rounded-lg glass hover:bg-gold-400/15 text-champagne/60 hover:text-gold-300 transition-colors';

function CopyButton({ text, platform = false }: { text: string; platform?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    copyText(text).then((ok) => { if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };
  return (
    <button
      onClick={copy}
      title="Copy link"
      {...(platform ? { 'aria-label': 'Copy link' } : {})}
      className={platform ? ICON_BTN_PLATFORM : 'p-1.5 rounded-lg glass hover:bg-gold-400/15 text-champagne/60 hover:text-gold-300 transition-colors'}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

interface QRCardProps {
  label: string;
  hint: string;
  url: string;
  icon: React.ReactNode;
  /** Platform studio: ≥44px targets + 11px type floor (legacy unchanged). */
  platform?: boolean;
}

function QRCard({ label, hint, url, icon, platform = false }: QRCardProps) {
  return (
    <div className="glass-strong rounded-2xl border border-gold-400/20 p-6 flex flex-col items-center gap-4 animate-rise-in">
      <div className="flex items-center gap-2 text-gold-300">
        {icon}
        <span className={`font-label uppercase tracking-luxe ${platform ? 'text-[11px]' : 'text-[10px]'}`}>{label}</span>
      </div>
      <div className="rounded-xl p-3 bg-ivory/95 shadow-lg shadow-black/30">
        <QRCodeSVG
          value={url}
          size={160}
          bgColor="#faf6ef"
          fgColor="#1a1108"
          level="M"
          includeMargin={false}
        />
      </div>
      <div className="flex items-center gap-1 w-full">
        <p className={`flex-1 font-mono ${platform ? 'text-[11px]' : 'text-[9px]'} text-champagne/50 truncate`}>{url}</p>
        <CopyButton text={url} platform={platform} />
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          {...(platform ? { 'aria-label': `Open ${label}` } : {})}
          className={platform ? ICON_BTN_PLATFORM : 'p-1.5 rounded-lg glass hover:bg-gold-400/15 text-champagne/60 hover:text-gold-300 transition-colors'}
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
      <p className={`font-sans ${platform ? 'text-[11px]' : 'text-[10px]'} text-champagne/40 text-center`}>{hint}</p>
      <button
        onClick={() => window.print()}
        className={platform
          ? 'flex items-center gap-1.5 px-4 min-h-11 glass rounded-lg text-[11px] font-label uppercase tracking-luxe text-champagne/60 hover:text-gold-300 transition-colors'
          : 'flex items-center gap-1.5 px-3 py-1.5 glass rounded-lg text-[10px] font-label uppercase tracking-luxe text-champagne/60 hover:text-gold-300 transition-colors'}
      >
        <Printer className="w-3 h-3" /> Print QR
      </button>
    </div>
  );
}

interface ActionCardProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  onClick: () => void;
  accent?: boolean;
  external?: boolean;
}

function ActionCard({ icon, title, description, onClick, accent, external }: ActionCardProps) {
  return (
    <button
      onClick={onClick}
      className={`group w-full text-left rounded-2xl border p-5 transition-all duration-200 hover:scale-[1.02] ${
        accent
          ? 'is-selected bg-foil border-gold-400/40 glow-accent text-noir-900'
          : 'glass border-gold-400/15 hover:border-gold-400/35 hover:bg-gold-400/8'
      }`}
    >
      <div className="flex items-start justify-between mb-3">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${accent ? 'bg-noir-900/20' : 'bg-gold-400/15'}`}>
          {icon}
        </div>
        {external && (
          <ExternalLink className={`w-3.5 h-3.5 opacity-40 group-hover:opacity-80 transition-opacity ${accent ? 'text-noir-900' : 'text-gold-300'}`} />
        )}
      </div>
      <p className={`font-serif italic text-lg leading-tight mb-1 ${accent ? 'text-noir-900' : 'text-ivory'}`}>{title}</p>
      <p className={`font-sans text-xs leading-relaxed ${accent ? 'text-noir-800/70' : 'text-champagne/55'}`}>{description}</p>
    </button>
  );
}

interface ChecklistStep {
  label: string;
  hint: string;
  done: boolean;
  /** In-studio route to fix/see this step. */
  to?: string;
  /** External/guest URL (opens a new tab) — e.g. the booth for a test photo. */
  href?: string;
}

/**
 * Go-live checklist — the first thing a host sees. A template-created event
 * arrives with its look and frames already done, so the checklist reads as
 * "you're ready" and the one remaining action is the Go-live button.
 */
function GoLiveChecklist({
  steps, live, canGoLive, going, error, shareTo, onGoLive, onPreview, platform = false,
}: {
  /** Platform studio: 11px type floor on the two buttons (legacy unchanged). */
  platform?: boolean;
  steps: ChecklistStep[];
  live: boolean;
  canGoLive: boolean;
  going: boolean;
  /** Go-live failure, reported inline instead of a silent button reset. */
  error?: string | null;
  /** Route to the Share tab — platform studio only (legacy has no share tab). */
  shareTo?: string;
  onGoLive: () => void;
  onPreview: () => void;
}) {
  const navigate = useNavigate();
  const doneCount = steps.filter((s) => s.done).length;
  const pct = Math.round((doneCount / Math.max(steps.length, 1)) * 100);

  return (
    <section className="glass-strong rounded-3xl border border-gold-400/20 p-6 animate-rise-in">
      <div className="flex items-center justify-between gap-4 mb-4">
        <div>
          <h2 className="font-serif text-xl text-foil-static leading-tight">
            {live ? 'Your event is live' : 'Get your event live'}
          </h2>
          <p className="font-sans text-xs text-champagne/55 mt-0.5">
            {live ? (
              shareTo ? (
                <>
                  Guests can scan and join right now —{' '}
                  <button
                    onClick={() => navigate(shareTo)}
                    className="underline underline-offset-2 text-gold-300 hover:text-gold-200 transition-colors"
                  >
                    print signage
                  </button>{' '}
                  from the Share tab.
                </>
              ) : (
                'Guests can scan and join right now — print signage from the Share tab.'
              )
            ) : pct === 100 ? (
              'Everything checks out — go live whenever you’re ready.'
            ) : (
              `You're ${pct}% ready — finish up, then go live in one tap.`
            )}
          </p>
        </div>
        <div
          className="shrink-0 flex items-center justify-center rounded-full"
          style={{
            width: 52, height: 52,
            background: `conic-gradient(var(--color-accent) ${pct * 3.6}deg, rgba(var(--accent-rgb),0.12) 0deg)`,
          }}
          aria-hidden
        >
          <div className="rounded-full bg-noir-900 flex items-center justify-center" style={{ width: 42, height: 42 }}>
            {live ? <Check className="w-5 h-5 text-gold-300" /> : <span className="font-serif text-sm text-foil-static">{pct}%</span>}
          </div>
        </div>
      </div>

      <ul className="space-y-1.5 mb-5">
        {steps.map((s) => (
          <li key={s.label}>
            <button
              onClick={() => {
                if (s.to) navigate(s.to);
                else if (s.href) window.open(s.href, '_blank');
              }}
              disabled={!s.to && !s.href}
              className={`group w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${s.to || s.href ? 'hover:bg-gold-400/[0.06]' : ''}`}
            >
              {s.done ? (
                <span className="shrink-0 w-5 h-5 rounded-full bg-gold-400/20 flex items-center justify-center">
                  <Check className="w-3 h-3 text-gold-300" />
                </span>
              ) : (
                <Circle className="shrink-0 w-5 h-5 text-champagne/25" />
              )}
              <span className="flex-1 min-w-0">
                <span className={`block font-sans text-sm leading-tight ${s.done ? 'text-champagne/60' : 'text-ivory'}`}>{s.label}</span>
                <span className="block font-sans text-[11px] text-champagne/40 leading-tight truncate">{s.hint}</span>
              </span>
              {(s.to || s.href) && <ArrowRight className="shrink-0 w-3.5 h-3.5 text-champagne/30 group-hover:text-gold-300 transition-colors" />}
            </button>
          </li>
        ))}
      </ul>

      {error && (
        <p role="alert" className="mb-3 font-sans text-xs text-red-400">{error}</p>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <button
          onClick={onPreview}
          className={`flex-1 flex items-center justify-center gap-2 rounded-full glass border border-gold-400/20 px-6 py-3 font-label uppercase tracking-luxe ${platform ? 'text-[11px]' : 'text-[10px]'} text-champagne/75 hover:text-gold-300 transition-colors`}
        >
          <Sparkles className="w-4 h-4" /> Preview booth
        </button>
        {live ? (
          // animate-rise-in gives the moment of ceremony when the flip happens
          // in place (no more full page reload); its reduced-motion variant is
          // a short fade, so the celebration respects that preference too.
          <div className={`flex-1 flex items-center justify-center gap-2 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-6 py-3 font-label uppercase tracking-luxe ${platform ? 'text-[11px]' : 'text-[10px]'} text-emerald-300 animate-rise-in`}>
            <PartyPopper className="w-4 h-4" /> Live now
          </div>
        ) : (
          <button
            onClick={onGoLive}
            disabled={!canGoLive || going}
            title={canGoLive ? 'Publish this event for guests' : 'Available once your event is set up'}
            className={`flex-1 flex items-center justify-center gap-2 rounded-full bg-foil text-noir-900 px-6 py-3 font-label uppercase tracking-luxe ${platform ? 'text-[11px]' : 'text-[10px]'} font-bold glow-accent transition active:scale-[0.98] disabled:opacity-50`}
          >
            {going ? <><Loader2 className="w-4 h-4 animate-spin" /> Going live…</> : <><Rocket className="w-4 h-4" /> Go live</>}
          </button>
        )}
      </div>
    </section>
  );
}

export default function Dashboard({
  onStatusChange,
}: {
  /** Platform studio wiring: lets EventStudio keep its own status pill in
   *  lockstep when Go live succeeds without a page reload. Legacy mounts
   *  (adminRoutes in App.tsx) pass nothing and behave as before. */
  onStatusChange?: (status: string) => void;
}) {
  const navigate = useNavigate();
  const base = useStudioBase();
  // Platform studio vs legacy passcode-gated admin: only the platform mounts
  // this under /host/events/<id> (useStudioBase defaults to '/admin' in the
  // legacy builds), and only the platform has a Share tab or steers signage
  // at /welcome — legacy behavior must stay byte-identical.
  const platformStudio = base.startsWith('/host/');
  // The Studio add-on (studioAccess) — defaults to true, so legacy mounts and
  // any host who has it see the creator cards exactly as before.
  const { studio } = useStudioAccess();
  const { basePath, eventUuid, status, config, eventId } = useEvent();
  const { videoEnabled } = useEntitlements();
  const { stats, loading, reload } = useStats();
  const [going, setGoing] = useState(false);
  const [justLive, setJustLive] = useState(false);
  const [goError, setGoError] = useState<string | null>(null);
  /** Bumped only on a CONFIRMED go-live (platform): plays the celebration once. */
  const [celebrate, setCelebrate] = useState(0);
  // `status` is the freshly-loaded DB status (runtime.ts) — the source of
  // truth on load; `justLive` carries a confirmed in-session go-live so the
  // flip is instant instead of a full window.location.reload().
  const live = status === 'live' || justLive;

  // Every step is VERIFIED against real state — a checklist that shows a
  // check the host didn't earn erodes trust in the whole panel. The facts and
  // the labels/hints live in eventChecklist (shared with the copilot); only
  // WHERE each step is fixed is this screen's knowledge.
  const items = computeChecklist(checklistFromStudio(config, stats, status), 'dashboard');
  const stepLink: Partial<Record<ChecklistId, Pick<ChecklistStep, 'to' | 'href'>>> = {
    name: { to: `${base}/branding` },
    look: { to: `${base}/branding` },
    // Platform: frames are picked (or AI-made) in the Frames & filters tab;
    // the legacy admin keeps its creator route.
    frames: { to: platformStudio ? `${base}/library` : `${base}/creator` },
    test_shot: { href: `${basePath}/booth` },
  };
  const checklist: ChecklistStep[] = items.map((it) => ({
    label: it.label, hint: it.hint ?? '', done: it.done, ...(stepLink[it.id] ?? {}),
  }));
  const doneIds = new Set(items.filter((it) => it.done).map((it) => it.id));
  const canGoLive = Boolean(eventUuid) && doneIds.has('name') && doneIds.has('look') && doneIds.has('frames');

  const goLive = useCallback(async () => {
    if (!eventUuid || going) return;
    setGoing(true);
    setGoError(null);
    // The ONE go-live path (host.goLive): the status flip, then the guest copy
    // generated once, fire-and-forget — a slow AI call cannot hold this button.
    const ok = await hostGoLive(eventUuid);
    setGoing(false);
    if (ok) {
      // Confirmed by the DB write — flip in place (no reload), tell the host
      // shell so its status pill follows, and re-pull the stats.
      setJustLive(true);
      if (platformStudio) setCelebrate((n) => n + 1);
      onStatusChange?.('live');
      reload();
    } else {
      // A silent button reset read as "nothing happened" — say why.
      setGoError('Couldn’t go live — check your connection and try again.');
    }
  }, [eventUuid, going, onStatusChange, reload, platformStudio]);
  /** The event's own particles and colours for the platform's magic moments. */
  const magic = useMemo(() => themeMagic(config.theme, config.accentHexes), [config.theme, config.accentHexes]);
  const copy = useStore((s) => s.copy);
  const logoUrl = useStore((s) => s.logoUrl);
  // Platform: the generic wordmark already IS the event name, so repeating it
  // as a subtitle read as a stutter — but on a phone the wordmark truncates a
  // long name, so the subtitle stays there. Kept everywhere under a logo.
  const nameRepeats = platformStudio && !logoUrl && copy.fullName === copy.eventName;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  /** The 10px labels: 11px floor on the platform, unchanged on legacy. */
  const small10 = platformStudio ? 'text-[11px]' : 'text-[10px]';

  const statItems = [
    { label: 'Published', value: stats?.published ?? '—', sub: platformStudio ? 'looks on for guests' : 'experiences live' },
    { label: 'Wall Posts', value: stats?.posts ?? '—', sub: 'on the wall' },
    { label: 'Photos', value: stats?.images ?? '—', sub: 'images captured' },
    // Same video capability the guest welcome sentence reads: a photos-only
    // plan shows no Videos tile (legacy resolves video on → unchanged).
    ...(videoEnabled || !platformStudio ? [{ label: 'Videos', value: stats?.videos ?? '—', sub: 'video clips' }] : []),
    { label: platformStudio ? 'Your looks' : 'Total Exps', value: stats?.total ?? '—', sub: platformStudio ? 'made or added' : 'in studio' },
  ];
  const statGrid = statItems.length === 4 ? 'grid grid-cols-2 sm:grid-cols-4 gap-3' : 'grid grid-cols-3 sm:grid-cols-5 gap-3';

  // The checklist, stats and media panel. Legacy renders them straight into
  // the column as before; the platform puts them beside "what guests see" on
  // a desktop (same order, same logic).
  const checklistEl = eventUuid && (
    <GoLiveChecklist
      steps={checklist}
      live={live}
      canGoLive={canGoLive}
      going={going}
      error={goError}
      shareTo={platformStudio ? `${base}/share` : undefined}
      onGoLive={goLive}
      onPreview={() => window.open(`${basePath}/`, '_blank')}
      platform={platformStudio}
    />
  );
  const statsEl = (
    <section>
      <div className="flex items-center justify-between mb-4">
        <h2 className={`font-label uppercase tracking-luxe ${small10} text-champagne/50`}>Live Stats</h2>
        <button
          onClick={reload}
          disabled={loading}
          {...(platformStudio ? { 'aria-label': 'Refresh stats' } : {})}
          className={platformStudio
            ? 'min-w-11 min-h-11 flex items-center justify-center rounded-lg glass text-champagne/40 hover:text-gold-300 transition-colors disabled:opacity-30'
            : 'p-1.5 rounded-lg glass text-champagne/40 hover:text-gold-300 transition-colors disabled:opacity-30'}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      <div className={statGrid}>
        {statItems.map((s) => (
          <div key={s.label} className="glass-strong rounded-2xl border border-gold-400/15 p-4 text-center">
            <p className="font-serif text-3xl font-semibold text-foil-static leading-none mb-1">
              {loading ? <span className="animate-pulse">·</span> : s.value}
            </p>
            <p className={`font-label uppercase tracking-luxe ${platformStudio ? 'text-[11px]' : 'text-[9px]'} text-gold-400/70 mb-0.5`}>{s.label}</p>
            <p className={`font-sans ${small10} text-champagne/35`}>{s.sub}</p>
          </div>
        ))}
      </div>
    </section>
  );
  // How long the plan keeps the captures + Download everything (the
  // retention reminder email links here). Platform only: the frozen legacy
  // admin stays byte-identical.
  const keepEl = platformStudio && eventUuid && (
    <MediaKeepPanel eventId={eventId} eventUuid={eventUuid} eventName={copy.fullName} />
  );

  return (
    <div className="absolute inset-0 overflow-y-auto hide-scrollbar">
      <EventBackground density={36} />
      {platformStudio && <WentLiveCelebration fire={celebrate} magic={magic} />}
      <div className={`relative z-10 min-h-full p-6 md:p-10 flex flex-col gap-8${platformStudio ? ' w-full max-w-6xl mx-auto' : ''}`}>

        {/* Event header */}
        <header className="flex flex-col items-center text-center gap-4 pt-4 animate-rise-in">
          <Wordmark size="lg" />
          <div className="flex flex-col items-center gap-1.5">
            <p className="font-label uppercase tracking-luxe text-[11px] text-gold-300">
              {platformStudio ? 'Your event' : 'AR Photo Booth Studio'}
            </p>
            <p className={`font-sans text-sm text-champagne/55${nameRepeats ? ' sm:hidden' : ''}`}>
              {copy.fullName}
            </p>
          </div>
        </header>

        {/* Go-live checklist (host DB events only: legacy code events have no
            status row), live stats, media panel. On the platform, at 1024px
            and up, they sit beside what guests see. */}
        {platformStudio ? (
          <div className="flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-8">
              {eventUuid && <PhotoAiDashboardCard slug={eventId} base={base} magic={magic} />}
              {checklistEl}
              {statsEl}
              {keepEl}
            </div>
            <aside aria-label="What guests see" className="hidden lg:block lg:sticky lg:top-6">
              <GuestPreviewPanel
                pack={config.theme?.pack ?? null}
                name={copy.fullName}
                tagline={copy.tagline}
                live={live}
                href={`${basePath}/welcome`}
                magic={magic}
              />
            </aside>
          </div>
        ) : (
          <>
            {checklistEl}
            {statsEl}
            {keepEl}
          </>
        )}

        {/* Action cards */}
        <section>
          <h2 className={`font-label uppercase tracking-luxe ${small10} text-champagne/50 mb-4`}>
            {platformStudio && !studio ? 'Everything for your event' : 'Studio Tools'}
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {/* The creators ARE the Studio — hidden without the add-on. */}
            {studio && (
            <ActionCard
              icon={<Wand2 className="w-5 h-5 text-noir-900" />}
              title="2D / Shader Creator"
              description="Author overlays, borders and shader looks with live camera preview."
              onClick={() => navigate(`${base}/creator`)}
              accent
            />
            )}
            {studio && (
            <ActionCard
              icon={<Boxes className="w-5 h-5 text-gold-300" />}
              title="3D Creator"
              description="Place and configure GLB attachments anchored to face landmarks."
              onClick={() => navigate(`${base}/creator3d`)}
            />
            )}
            <ActionCard
              icon={<ImageIcon className={`w-5 h-5 ${studio ? 'text-gold-300' : 'text-noir-900'}`} />}
              title={platformStudio ? 'Looks' : 'Experiences Library'}
              description={platformStudio
                ? 'Pick ready-made frames, props, face paint and effects for your booth, or make a frame with AI.'
                : 'Browse, publish, duplicate, and manage all AR experiences.'}
              onClick={() => navigate(`${base}/library`)}
              accent={!studio}
            />
            <ActionCard
              icon={<ShieldCheck className="w-5 h-5 text-gold-300" />}
              title="Moderate Wall"
              description="Show or hide guest photos on the projected live wall."
              onClick={() => navigate(`${base}/moderation`)}
            />
            <ActionCard
              icon={<Globe className="w-5 h-5 text-gold-300" />}
              title="Open Live Wall"
              description={platformStudio
                ? 'Project the live photo wall and its leaderboard on the main screen.'
                : 'Project the live photo wall on the main screen.'}
              onClick={() => window.open(`${basePath}/wall`, '_blank')}
              external
            />
            <ActionCard
              icon={<LayoutGrid className="w-5 h-5 text-gold-300" />}
              title="Open Booth"
              description="Preview the guest-facing photo booth experience."
              onClick={() => window.open(`${basePath}/`, '_blank')}
              external
            />
            <ActionCard
              icon={<Trophy className="w-5 h-5 text-gold-300" />}
              title="Challenges"
              description="Manage engagement challenges guests complete at the booth."
              onClick={() => navigate(`${base}/challenges`)}
            />
            <ActionCard
              icon={<Palette className="w-5 h-5 text-gold-300" />}
              title="Branding & Identity"
              description="Edit names, onboarding, theme colours and the logo — no redeploy."
              onClick={() => navigate(`${base}/branding`)}
            />
            <ActionCard
              icon={<Settings className="w-5 h-5 text-gold-300" />}
              title="Event Settings"
              description="Toggle live wall features: QR code, leaderboard, challenges ticker."
              onClick={() => navigate(`${base}/settings`)}
            />
            {/* Same URL as Open Live Wall — one card on the platform. */}
            {!platformStudio && (
            <ActionCard
              icon={<Video className="w-5 h-5 text-gold-300" />}
              title="View Leaderboard"
              description="Open the projected wall leaderboard view in a new tab."
              onClick={() => window.open(`${basePath}/wall`, '_blank')}
              external
            />
            )}
          </div>
        </section>

        {/* QR Codes */}
        <section>
          <h2 className={`font-label uppercase tracking-luxe ${small10} text-champagne/50 mb-4`}>Event QR Codes</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 max-w-2xl mx-auto">
            {/* Platform events steer printed signage at /welcome — the same
                target ShareKit, EventsList and the platform guide hand out, so
                a host never prints two different "guest links" for one event.
                Legacy builds keep their original booth-root QR unchanged. */}
            <QRCard
              label="Photo Booth"
              hint="Print for guest tables — scan to launch the AR booth on any phone."
              url={platformStudio ? `${origin}${basePath}/welcome` : `${origin}${basePath}/`}
              icon={<Sparkles className="w-4 h-4" />}
              platform={platformStudio}
            />
            <QRCard
              label="Live Wall"
              hint="Scan to view the real-time photo wall or share the link for display."
              url={`${origin}${basePath}/wall`}
              icon={<Globe className="w-4 h-4" />}
              platform={platformStudio}
            />
          </div>
          <p className={`text-center font-sans ${small10} text-champagne/30 mt-3`}>
            Print these for table cards or project the wall on a second screen via HDMI.
          </p>
        </section>

        <div className="h-6" />
      </div>
    </div>
  );
}
