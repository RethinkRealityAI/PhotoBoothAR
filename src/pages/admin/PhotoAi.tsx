/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /admin/photo-ai: who has Photo AI (platform_settings.photo_ai), the photos
 * it is holding at every event, and every trip story. Three tabs, so each
 * fits one screen. Every change saves by itself on a fresh read of the
 * setting, and goes back when the database says no.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, CalendarCheck, ChartNoAxesColumn, Check, Globe2, Loader2, Plus, PowerOff, X, type LucideIcon } from 'lucide-react';
import { AdminHeader, AdminNotice, AdminPage, AdminSearch, RefreshButton } from './AdminChrome';
import Modal from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { BeamyNote, MagicScope } from '../../components/magic/Magic';
import Switch from '../../components/photoAi/Switch';
import TripStories from '../../components/photoAi/TripStories';
import WaitingCard, { WAITING_GRID } from '../../components/photoAi/WaitingCard';
import { FEATURE_ICON } from '../../components/photoAi/featureIcons';
import { useHeldPhotos, type HeldPhotos } from '../../components/photoAi/useHeldPhotos';
import { fetchEvents, type AdminEventRow } from '../../lib/admin';
import { supabase } from '../../lib/supabase';
import { fetchPlatform, fetchSummary, savePlatform } from '../../lib/photoAi/client';
import { readDailyMax, withEvent } from '../../lib/photoAi/adminEdit';
import { heldReason, PHOTO_AI_FEATURES, type PhotoAiMode, type PhotoAiPlatform, type PhotoAiSummary } from '../../lib/photoAi/spec';
import { tabIndexForKey } from '../../lib/wizard/tabKeys';
import type { ListQuery } from '../../lib/serverList';
import { useServerList } from '../../lib/useServerList';

type Tab = 'controls' | 'held' | 'stories';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'controls', label: 'Controls' },
  { id: 'held', label: 'Held photos' },
  { id: 'stories', label: 'Trip stories' },
];

const MODES: readonly { id: PhotoAiMode; label: string; helper: string; Icon: LucideIcon }[] = [
  { id: 'off', label: 'Off', helper: 'No event has it. Photos go up as before.', Icon: PowerOff },
  { id: 'selected', label: 'Chosen events', helper: 'Only the events you pick here.', Icon: CalendarCheck },
  { id: 'all', label: 'Every event', helper: 'On for all hosts, who can switch parts off.', Icon: Globe2 },
];

const CARD = 'glass-strong rounded-2xl p-4 sm:p-5 min-w-0';
const TITLE = 'font-sans text-[15px] font-semibold text-brand-fg';
const PILL = 'pressable inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-4 font-sans text-[13px] font-medium text-brand-fg transition-colors hover:bg-white/[0.13] disabled:opacity-50';
const MAIN = 'pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-foil px-6 font-sans text-sm font-semibold text-[color:var(--on-accent)] glow-accent disabled:opacity-50';

/** Event names by slug, as far as this account may read them (drafts of others stay a slug). */
function useEventNames(slugs: readonly string[]): (slug: string) => string {
  const [names, setNames] = useState<Record<string, string>>({});
  const key = [...slugs].sort().join(',');
  useEffect(() => {
    if (key === '') return;
    let live = true;
    void supabase.from('events').select('slug, name').in('slug', key.split(',')).then(({ data }) => {
      if (live && data) setNames((n) => ({ ...n, ...Object.fromEntries(data.map((e) => [e.slug as string, e.name as string])) }));
    });
    return () => { live = false; };
  }, [key]);
  return (slug) => names[slug] ?? slug;
}

/** Pick from the real events: type a name, tap to add. */
function EventPicker({ chosen, busy, onAdd, onClose }: { chosen: readonly string[]; busy: boolean; onAdd: (e: AdminEventRow) => void; onClose: () => void }) {
  const page = useCallback(async (q: ListQuery) => {
    const { data, error } = await fetchEvents(q);
    return { rows: data?.events ?? [], hasMore: data?.hasMore ?? false, error };
  }, []);
  const list = useServerList<AdminEventRow>(page, 20);
  return (
    <Modal title="Add an event" onClose={onClose}>
      <AdminSearch value={list.query} onChange={list.setQuery} placeholder="Event name or link" label="Search events" className="mb-3" />
      <ul className="grid max-h-[46vh] min-h-[180px] content-start gap-1.5 overflow-y-auto" aria-busy={list.loading}>
        {list.loading && list.rows.length === 0 && [1, 2, 3].map((i) => <li key={i} className="h-14 animate-pulse rounded-xl bg-white/[0.06]" />)}
        {list.error && <li role="alert" className="font-sans text-[13px] text-amber-300">The events did not load. <button type="button" onClick={list.reload} className={PILL}>Try again</button></li>}
        {!list.loading && !list.error && list.rows.length === 0 && <li className="font-sans text-[13px] text-brand-muted">No event has that name.</li>}
        {list.rows.map((e) => {
          const on = chosen.includes(e.slug);
          return (
            <li key={e.id}>
              <button type="button" disabled={on || busy} onClick={() => onAdd(e)} className="pressable flex min-h-14 w-full items-center gap-3 rounded-xl bg-white/[0.05] px-3 text-left transition-colors hover:bg-white/[0.11] disabled:hover:bg-white/[0.05]">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-sans text-sm font-medium text-brand-fg">{e.name}</span>
                  <span className="block truncate font-sans text-xs text-brand-muted/80">{e.slug}, {e.status}</span>
                </span>
                {on ? <Check className="h-5 w-5 shrink-0 text-[#5FD9A8]" aria-label="Already chosen" /> : <Plus className="h-5 w-5 shrink-0 text-brand-fg" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
      {list.hasMore && <button type="button" disabled={list.loadingMore} onClick={list.loadMore} className={`${PILL} mt-3`}>Show more</button>}
    </Modal>
  );
}

function Controls({ platform, busy, change }: {
  platform: PhotoAiPlatform;
  busy: boolean;
  /** Applies an edit to the freshest saved setting. True once it is saved. */
  change: (edit: (p: PhotoAiPlatform) => PhotoAiPlatform, done: string) => Promise<boolean>;
}) {
  const [picking, setPicking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [limit, setLimit] = useState(String(platform.dailyMax));
  useEffect(() => { setLimit(String(platform.dailyMax)); }, [platform.dailyMax]);
  const parsed = readDailyMax(limit);
  const nameOf = useEventNames(platform.events);

  const setMode = (mode: PhotoAiMode) => {
    if (mode === 'all') { setConfirming(true); return; }
    void change((p) => ({ ...p, mode }), mode === 'off' ? 'Photo AI is off.' : 'Photo AI runs on the chosen events.');
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section className={CARD} aria-labelledby="pai-who">
        <h2 id="pai-who" className={TITLE}>Who has it</h2>
        <div role="radiogroup" aria-labelledby="pai-who" className="mt-3 grid gap-2">
          {MODES.map(({ id, label, helper, Icon }) => {
            const on = platform.mode === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={busy || on}
                onClick={() => setMode(id)}
                className={`pressable flex min-h-14 items-center gap-3 rounded-2xl border px-3 py-2 text-left transition-colors ${on ? 'border-[color:var(--color-accent)]/60 bg-white/[0.13]' : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.09]'}`}
              >
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${on ? 'bg-white text-[#1C1A4C]' : 'bg-white/[0.08] text-brand-muted'}`}><Icon className="h-5 w-5" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-sans text-sm font-semibold text-brand-fg">{label}</span>
                  <span className="block font-sans text-[13px] leading-snug text-brand-muted">{helper}</span>
                </span>
                {on && <Check className="h-5 w-5 shrink-0 text-[#5FD9A8]" aria-hidden />}
              </button>
            );
          })}
        </div>

        {platform.mode !== 'all' && (
          <div className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-sans text-[13px] font-medium text-brand-muted">
                {platform.mode === 'off' ? 'Ready for when you switch it on' : platform.events.length === 0 ? 'No event chosen yet' : `${platform.events.length} chosen`}
              </h3>
              <button type="button" className={PILL} disabled={busy} onClick={() => setPicking(true)}><Plus className="h-4 w-4" aria-hidden />Add an event</button>
            </div>
            {platform.events.length > 0 && (
              <ul className="mt-2 flex max-h-[38vh] flex-wrap gap-2 overflow-y-auto">
                {platform.events.map((slug) => (
                  <li key={slug} className="inline-flex max-w-full items-center rounded-full border border-white/15 bg-white/[0.07] pl-4">
                    <span className="truncate font-sans text-[13px] text-brand-fg" title={slug}>{nameOf(slug)}</span>
                    <button type="button" aria-label={`Take ${nameOf(slug)} out`} disabled={busy} onClick={() => void change((p) => withEvent(p, slug, false), `${nameOf(slug)} no longer has Photo AI.`)}
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-brand-muted hover:text-brand-fg disabled:opacity-50">
                      <X className="h-4 w-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className={CARD} aria-labelledby="pai-parts">
        <h2 id="pai-parts" className={TITLE}>What it does, everywhere</h2>
        <p className="mt-0.5 font-sans text-[13px] leading-snug text-brand-muted">Switching a part off here pauses it for every event. Hosts keep their own switches.</p>
        <ul className="mt-2">
          {PHOTO_AI_FEATURES.map((f) => {
            const Icon = FEATURE_ICON[f.id];
            return (
              <li key={f.id} className="flex items-center gap-3 border-t border-white/10 py-2 first:border-t-0">
                <Icon className={`h-5 w-5 shrink-0 ${platform[f.id] ? 'text-brand-fg' : 'text-brand-muted/50'}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-sans text-sm font-medium text-brand-fg">{f.label}</span>
                  <span className="block font-sans text-xs leading-snug text-brand-muted">{f.what}</span>
                </span>
                <Switch on={platform[f.id]} label={`${f.label}, every event`} disabled={busy}
                  onChange={(on) => void change((p) => ({ ...p, [f.id]: on }), `${f.label} is ${on ? 'on' : 'paused everywhere'}.`)} />
              </li>
            );
          })}
        </ul>
        <form
          className="mt-1 flex flex-wrap items-end gap-x-3 gap-y-2 border-t border-white/10 pt-3"
          onSubmit={(e) => { e.preventDefault(); if (parsed !== null) void change((p) => ({ ...p, dailyMax: parsed }), `The daily limit is ${parsed.toLocaleString('en')}.`); }}
        >
          <label className="min-w-0 flex-1 basis-52 font-sans text-sm font-medium text-brand-fg">
            Daily limit
            <span className="block font-sans text-xs font-normal leading-snug text-brand-muted">AI looks in a day, all events together. Past it, photos go up unchecked.</span>
            <input inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} aria-invalid={parsed === null}
              className="mt-2 block min-h-11 w-full max-w-[180px] rounded-xl border border-white/15 bg-white/[0.06] px-3 text-[15px] tabular-nums text-brand-fg outline-none focus:border-[color:var(--color-accent)]/60" />
          </label>
          <button type="submit" className={PILL} disabled={busy || parsed === null || parsed === platform.dailyMax}>Save limit</button>
          {parsed === null && <p role="alert" className="basis-full font-sans text-[13px] text-amber-300">Use a whole number, up to one million.</p>}
        </form>
      </section>

      {picking && (
        <EventPicker chosen={platform.events} busy={busy} onClose={() => setPicking(false)}
          onAdd={(e) => void change((p) => withEvent(p, e.slug, true), platform.mode === 'selected' ? `${e.name} has Photo AI now.` : `${e.name} is on the list.`)} />
      )}
      {confirming && (
        <Modal title="Turn it on for every event?" onClose={() => setConfirming(false)}>
          <ul className="grid list-disc gap-2 pl-5 font-sans text-sm leading-relaxed text-brand-muted">
            <li>Google’s Gemini looks at each new photo and clip at every event, from now on. Older photos are left alone.</li>
            <li>With the safety check on, a new photo shows a few seconds later than today, and unfit ones wait for the host.</li>
            <li>Every host sees a Photo AI tab in Settings and can switch each part off.</li>
            <li>Each look costs a little. The daily limit is {platform.dailyMax.toLocaleString('en')}.</li>
          </ul>
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button type="button" className={PILL} onClick={() => setConfirming(false)}>Not now</button>
            <button type="button" className={MAIN} disabled={busy}
              onClick={() => void change((p) => ({ ...p, mode: 'all' }), 'Photo AI is on for every event.').then((ok) => { if (ok) setConfirming(false); })}>
              {busy && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />}Turn it on
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Held({ photos, onDecided }: { photos: HeldPhotos; onDecided: () => void }) {
  if (photos.held === null) {
    return photos.failed
      ? <AdminNotice title="The held photos did not load" action={{ label: 'Try again', onClick: () => void photos.refresh() }}>There may be photos waiting.</AdminNotice>
      : <div className="h-60 animate-pulse rounded-2xl bg-white/[0.06]" role="status" aria-label="Loading held photos" />;
  }
  if (photos.held.length === 0) {
    return (
      <MagicScope className="mx-auto max-w-xl py-8 text-brand-fg">
        <BeamyNote layout="row" line="All clear." title="Nothing is being held" body="Photos the safety check holds back at any event wait here and in the host’s Moderation." />
      </MagicScope>
    );
  }
  return (
    <>
      {photos.failed && <p role="alert" className="mb-3 font-sans text-[13px] text-amber-300">The last check for new ones failed, so this list may be a little old.</p>}
      <ul className={WAITING_GRID}>
        {photos.held.map((h) => (
          <WaitingCard
            key={h.post_id}
            photo={{
              id: h.post_id, url: h.image_url, video: h.media_type === 'video', guest: h.guest_name, message: h.message,
              createdAt: h.created_at, reason: heldReason(h.reason), veiled: true,
            }}
            onDecide={async (id, show) => { const ok = await photos.decide(id, show); if (ok) onDecided(); return ok; }}
            event={(
              <a href={`/e/${encodeURIComponent(h.event_id)}/wall`} target="_blank" rel="noopener noreferrer" className="-my-1.5 inline-flex min-h-11 max-w-full items-center gap-1 self-start font-sans text-[13px] font-medium text-brand-fg underline decoration-white/30 underline-offset-2">
                <span className="truncate">{h.event_name ?? h.event_id}</span><ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
              </a>
            )}
          />
        ))}
      </ul>
    </>
  );
}

function Stories() {
  const [maps, setMaps] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void supabase.from('trip_stories').select('map_id').limit(200).then(({ data }) => {
      if (live && data) setMaps([...new Set(data.map((r) => r.map_id as string))]);
    });
    return () => { live = false; };
  }, []);
  return <TripStories mapSlug={null} mapName={useEventNames(maps)} />;
}

function Numbers({ s, loading }: { s: PhotoAiSummary | null; loading: boolean }) {
  const none = loading ? '…' : 'unknown';
  const items = [
    { label: 'Checked in 7 days', value: s ? s.checked.toLocaleString('en') : none },
    { label: 'Waiting now', value: s ? String(s.waiting) : none },
    { label: 'False alarms', value: s ? (s.decided > 0 ? `${s.falseAlarms} of ${s.decided} decided` : 'none decided yet') : none },
  ];
  return (
    <span className="flex flex-wrap gap-x-6 gap-y-1">
      {items.map((i) => (
        <span key={i.label} className="text-[13px]">
          {i.label} <strong className="ml-0.5 font-semibold tabular-nums text-brand-fg">{i.value}</strong>
        </span>
      ))}
    </span>
  );
}

export default function PhotoAi() {
  const { push } = useToast();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.id === params.get('tab'))?.id ?? 'controls';
  const setTab = (id: Tab) => setParams(id === 'controls' ? {} : { tab: id }, { replace: true });
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const held = useHeldPhotos(null);
  const [platform, setPlatform] = useState<PhotoAiPlatform | null>(null);
  const [failed, setFailed] = useState(false);
  const [summary, setSummary] = useState<PhotoAiSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadSummary = useCallback(async () => { const s = await fetchSummary(7); if (s) setSummary(s); }, []);
  const load = useCallback(async () => {
    setLoading(true);
    const [p] = await Promise.all([fetchPlatform(), loadSummary()]);
    setFailed(p === null);
    if (p) setPlatform(p);
    setLoading(false);
  }, [loadSummary]);
  useEffect(() => { void load(); }, [load]);

  const change = async (edit: (p: PhotoAiPlatform) => PhotoAiPlatform, done: string): Promise<boolean> => {
    setBusy(true);
    // Read, edit, write: another admin's change made meanwhile is kept.
    const now = await fetchPlatform();
    const next = now ? edit(now) : null;
    const ok = next !== null && await savePlatform(next);
    setBusy(false);
    if (ok) { setPlatform(next); push(done, 'success'); }
    else push('That did not save. Nothing changed.', 'error');
    return ok;
  };

  // The live list is the truth for "waiting now": it follows every decision.
  const numbers = summary && held.held !== null && held.held.length < 100 ? { ...summary, waiting: held.held.length } : summary;
  const at = TABS.findIndex((t) => t.id === tab);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = tabIndexForKey(e.key, at, TABS.length);
    if (next === null) return;
    e.preventDefault();
    setTab(TABS[next].id);
    refs.current[next]?.focus();
  };

  return (
    <AdminPage wide>
      <AdminHeader
        title="Photo AI"
        subtitle={<Numbers s={numbers} loading={loading} />}
        actions={<RefreshButton onClick={() => { void load(); void held.refresh(); }} busy={loading} />}
      />
      <div className="-mt-2 mb-4 flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Photo AI" onKeyDown={onKey} className="flex flex-wrap gap-1.5">
          {TABS.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => { refs.current[i] = el; }}
              type="button"
              role="tab"
              id={`pai-tab-${t.id}`}
              aria-controls="pai-panel"
              aria-selected={t.id === tab}
              tabIndex={t.id === tab ? 0 : -1}
              onClick={() => setTab(t.id)}
              className={`pressable inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-sans text-[13px] font-semibold transition-colors ${t.id === tab ? 'bg-white text-[#1C1A4C]' : 'bg-white/[0.07] text-brand-fg hover:bg-white/[0.13]'}`}
            >
              {t.label}
              {t.id === 'held' && (held.held?.length ?? 0) > 0 && (
                <span className="grid h-6 min-w-6 place-items-center rounded-full bg-amber-300 px-1.5 text-xs font-bold tabular-nums text-[#3A2500]">{held.held?.length}</span>
              )}
            </button>
          ))}
        </div>
        <Link to="/admin/analytics/ai" className="inline-flex min-h-11 items-center gap-1.5 font-sans text-[13px] font-medium text-brand-fg underline decoration-white/30 underline-offset-2">
          <ChartNoAxesColumn className="h-4 w-4" aria-hidden />AI costs and usage
        </Link>
      </div>
      <div role="tabpanel" id="pai-panel" aria-labelledby={`pai-tab-${tab}`}>
        {tab === 'controls' && (platform
          ? <Controls platform={platform} busy={busy} change={change} />
          : failed
            ? <AdminNotice title="The switch did not load" action={{ label: 'Try again', onClick: () => void load() }}>Nothing is shown until we can read it, so nothing can be overwritten.</AdminNotice>
            : <div className="h-80 animate-pulse rounded-2xl bg-white/[0.06]" role="status" aria-label="Loading" />)}
        {tab === 'held' && <Held photos={held} onDecided={() => void loadSummary()} />}
        {tab === 'stories' && <Stories />}
      </div>
    </AdminPage>
  );
}
