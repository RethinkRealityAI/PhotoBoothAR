/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /host/concierge — the Event Concierge workspace. Left: every event as a
 * selectable card (inline rename, go-live/end, guest link, open studio).
 * Right: the copilot chat INLINE (not the popup), scoped to whichever event
 * is selected — ask anything, add challenges/packs, make cards, get stats.
 * Creating a brand-new event stays at /host/new (the create concierge).
 *
 * Reuses CopilotChat wholesale: transcripts persist per event, tool proposals
 * render as confirm cards, and onMutated reloads the snapshot so the AI keeps
 * seeing fresh event data.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, Copy, ExternalLink, Loader2, PartyPopper, Pencil, Settings2, Sparkles, X } from 'lucide-react';
import { fetchMyEvents, goLiveResult, updateEventName, updateEventStatus, type HostEventRow } from '../../lib/host';
import { FREE_EVENT_USED_MESSAGE } from '../../lib/plans';
import { loadEventSnapshot, snapshotMetaFromRow, type EventSnapshot } from '../../lib/eventSnapshot';
import { EventTierPill, UpgradeModal } from './UpgradeCard';
import StatusPill from '../../components/ui/StatusPill';
import CopilotChat from '../../components/copilot/CopilotChat';
import { useToast } from '../../components/ui/Toast';
import { copyText } from '../../lib/clipboard';
import { NoEventsNote } from '../../components/magic/moments/hostHome';

/** One selectable event card: inline rename, status toggle, link chips. */
function EventCard({
  ev,
  selected,
  busy,
  onSelect,
  onRename,
  onStatus,
}: {
  ev: HostEventRow;
  selected: boolean;
  busy: boolean;
  onSelect: () => void;
  onRename: (name: string) => void;
  onStatus: (status: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(ev.name);
  const [copied, setCopied] = useState(false);
  const { push } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const guestUrl = `${origin}/e/${ev.slug}`;
  // Copy-link hands out the welcome page — the product's own recommended
  // guest entry (matches EventsList + the ShareKit guidance).
  const welcomeUrl = `${origin}/e/${ev.slug}/welcome`;

  useEffect(() => { if (editing) inputRef.current?.select(); }, [editing]);

  const commit = () => {
    setEditing(false);
    const next = draft.trim();
    if (next && next !== ev.name) onRename(next);
    else setDraft(ev.name);
  };

  return (
    <div
      onClick={onSelect}
      className={`liquid-glass rounded-2xl p-4 flex flex-col gap-2.5 cursor-pointer transition-all ${
        selected
          ? 'ring-1 ring-[color:var(--color-accent)]/60 border-[color:var(--color-accent)]/40 shadow-[0_10px_40px_-12px_rgba(var(--accent-rgb),0.35)]'
          : 'hover:bg-white/[0.03]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
              <input
                ref={inputRef}
                value={draft}
                maxLength={80}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commit();
                  if (e.key === 'Escape') { setDraft(ev.name); setEditing(false); }
                }}
                onBlur={commit}
                className="min-w-0 flex-1 rounded-lg bg-white/[0.06] border border-[color:var(--color-accent)]/40 px-2 py-1 font-serif text-base text-brand-fg outline-none"
              />
              <button onMouseDown={(e) => { e.preventDefault(); setDraft(ev.name); setEditing(false); }} aria-label="Cancel rename" className="shrink-0 min-h-11 min-w-11 -my-2 inline-flex items-center justify-center rounded-xl text-brand-muted/50 hover:text-brand-fg">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <p className="group/name flex items-center gap-1.5 font-serif text-base text-brand-fg leading-tight truncate">
              <span className="truncate">{ev.name}</span>
              <button
                onClick={(e) => { e.stopPropagation(); setDraft(ev.name); setEditing(true); }}
                aria-label={`Rename ${ev.name}`}
                className="shrink-0 min-h-11 min-w-11 -my-3 -ml-2 inline-flex items-center justify-center rounded-xl text-brand-muted/50 hover:text-[color:var(--color-accent)] transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </p>
          )}
          <p className="font-sans text-[11px] capitalize text-brand-muted/60 mt-0.5">{ev.event_type}</p>
        </div>
        <div className="shrink-0 flex items-center gap-1">
          <EventTierPill eventUuid={ev.id} tier={ev.plan_tier} />
          <StatusPill status={ev.status} />
        </div>
      </div>

      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
        <p className="flex-1 min-w-0 font-mono text-[11px] text-brand-muted/60 truncate">/e/{ev.slug}</p>
        <button
          onClick={() => copyText(welcomeUrl).then((ok) => { if (!ok) return; setCopied(true); push('Link copied', 'success'); setTimeout(() => setCopied(false), 1500); })}
          title="Copy guest link"
          aria-label="Copy guest link"
          className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-brand-muted/70 hover:text-brand-fg transition-colors"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
        </button>
        <a
          href={guestUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Open guest view"
          aria-label="Open guest view"
          className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-brand-muted/70 hover:text-brand-fg transition-colors"
        >
          <ExternalLink className="w-4 h-4" />
        </a>
        <Link
          to={`/host/events/${ev.id}`}
          title="Open studio"
          aria-label="Open studio"
          className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-brand-muted/70 hover:text-brand-fg transition-colors"
        >
          <Settings2 className="w-4 h-4" />
        </Link>
        {(ev.status === 'draft' || ev.status === 'ended') && (
          <button
            onClick={() => onStatus('live')}
            disabled={busy}
            className="shrink-0 min-h-11 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 px-4 font-label uppercase tracking-luxe text-[11px] text-emerald-300 transition-colors disabled:opacity-40"
          >
            Go live
          </button>
        )}
        {ev.status === 'live' && (
          <button
            onClick={() => onStatus('ended')}
            disabled={busy}
            className="shrink-0 min-h-11 rounded-full bg-amber-500/15 hover:bg-amber-500/25 px-4 font-label uppercase tracking-luxe text-[11px] text-amber-300 transition-colors disabled:opacity-40"
          >
            End
          </button>
        )}
      </div>
    </div>
  );
}

export default function Concierge() {
  const [params, setParams] = useSearchParams();
  const [events, setEvents] = useState<HostEventRow[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(params.get('event'));
  const [snapshot, setSnapshot] = useState<EventSnapshot | null>(null);
  const [snapLoading, setSnapLoading] = useState(false);
  /** The snapshot load failed — the copilot is unscoped even though an event is picked. */
  const [snapFailed, setSnapFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** The free event is used up: going live needs a plan, so the plans open. */
  const [upgradeTarget, setUpgradeTarget] = useState<HostEventRow | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const { push } = useToast();

  const load = useCallback(async () => {
    const rows = await fetchMyEvents();
    if (rows === null) { setLoadFailed(true); return; } // query failure — retry state below
    setLoadFailed(false);
    setEvents(rows);
    setSelectedId((cur) => cur && rows.some((r) => r.id === cur) ? cur : (rows[0]?.id ?? null));
  }, []);
  useEffect(() => { load(); }, [load]);

  // Keep ?event= shareable/bookmarkable.
  useEffect(() => {
    if (selectedId && params.get('event') !== selectedId) {
      setParams({ event: selectedId }, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const selected = events?.find((e) => e.id === selectedId) ?? null;

  const refreshSnapshot = useCallback(() => {
    if (!selected) { setSnapshot(null); return; }
    setSnapLoading(true);
    // ONE meta builder for every screen (date, brief, copy stamp ride along).
    loadEventSnapshot(snapshotMetaFromRow(selected))
      .then((snap) => { setSnapshot(snap); setSnapFailed(false); })
      // (snap.failed — a snapshot that LOADED but whose contents could not be
      //  read — is surfaced separately below; it still scopes the tools.)
      // Nulling the snapshot on failure left the header still naming the event
      // while every tool proposal answered "pick which event this is for first".
      .catch(() => { setSnapshot(null); setSnapFailed(true); })
      .finally(() => setSnapLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, selected?.name, selected?.status]);
  useEffect(() => { refreshSnapshot(); }, [refreshSnapshot]);

  const rename = async (ev: HostEventRow, name: string) => {
    setBusyId(ev.id);
    const prev = ev.name;
    setEvents((list) => (list ?? []).map((e) => (e.id === ev.id ? { ...e, name } : e))); // optimistic
    const ok = await updateEventName(ev.id, name);
    if (ok) {
      push('Renamed', 'success');
    } else {
      setEvents((list) => (list ?? []).map((e) => (e.id === ev.id ? { ...e, name: prev } : e)));
      push(`Couldn’t update “${prev}” — check your connection and try again.`, 'error');
    }
    setBusyId(null);
  };

  const setStatus = async (ev: HostEventRow, status: string) => {
    setBusyId(ev.id);
    const prev = ev.status;
    setEvents((list) => (list ?? []).map((e) => (e.id === ev.id ? { ...e, status } : e))); // optimistic
    // Going live is the ONE path every button shares (host.goLive — it also
    // generates the guest copy once); other statuses stay a plain flip.
    const result = status === 'live'
      ? await goLiveResult(ev.id)
      : ((await updateEventStatus(ev.id, status)) ? 'ok' : 'failed');
    if (result === 'ok') {
      push(status === 'live' ? 'You’re live — guests can scan now' : 'Event ended', 'success');
    } else {
      setEvents((list) => (list ?? []).map((e) => (e.id === ev.id ? { ...e, status: prev } : e)));
      push(result === 'free_event_used'
        ? FREE_EVENT_USED_MESSAGE
        : `Couldn’t update “${ev.name}” — check your connection and try again.`, 'error');
      if (result === 'free_event_used') setUpgradeTarget(ev);
    }
    setBusyId(null);
  };

  return (
    <div className="h-full flex flex-col p-4 md:p-6 max-w-7xl mx-auto w-full min-h-0">
      {upgradeTarget && (
        <UpgradeModal
          eventUuid={upgradeTarget.id}
          currentTier={upgradeTarget.plan_tier}
          onClose={() => setUpgradeTarget(null)}
        />
      )}
      <header className="shrink-0 flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h1 className="font-serif text-2xl md:text-3xl text-foil-static flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-[color:var(--color-accent)]" /> Event Concierge
          </h1>
          <p className="mt-1 font-sans text-xs text-brand-muted/60">
            Pick an event and run it in plain words — challenges, cards, stats, share links.
          </p>
        </div>
        <Link
          to="/host/new/assistant"
          className="flex min-h-11 items-center gap-2 rounded-full bg-foil px-5 py-2.5 font-label uppercase tracking-luxe text-[11px] font-bold text-[color:var(--on-accent)] glow-accent transition active:scale-[0.98]"
        >
          <PartyPopper className="w-4 h-4" /> New event with the Concierge
        </Link>
      </header>

      {loadFailed ? (
        <div className="liquid-glass rounded-3xl p-12 text-center max-w-lg mx-auto my-auto">
          <p className="font-sans text-sm text-brand-muted/70 leading-relaxed mb-6">
            Couldn’t load your events — check your connection and try again.
          </p>
          <button
            onClick={load}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white/[0.06] hover:bg-white/[0.1] px-6 py-2.5 font-label uppercase tracking-luxe text-[11px] text-brand-fg/90 transition-colors"
          >
            Retry
          </button>
        </div>
      ) : events !== null && events.length === 0 ? (
        <div className="liquid-glass rounded-3xl px-6 py-10 sm:p-12 max-w-lg mx-auto my-auto text-brand-fg">
          <NoEventsNote
            line="Let’s dream up your first one!"
            body="Describe your celebration to the Concierge and it designs the whole event — the look, the name, the guest link."
            action={
              <Link
                to="/host/new/assistant"
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-foil px-8 py-3.5 font-label uppercase tracking-luxe text-[11px] font-bold text-[color:var(--on-accent)] glow-accent transition active:scale-[0.98]"
              >
                <PartyPopper className="w-4 h-4" /> Start with the Concierge
              </Link>
            }
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[360px_minmax(0,1fr)] gap-4">
          {/* Event cards — the only scroll region on the left */}
          <div className="shrink-0 lg:shrink max-h-56 lg:max-h-none lg:h-full overflow-y-auto hide-scrollbar flex flex-col gap-3 pr-0.5">
            {events === null
              ? Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="h-28 liquid-glass rounded-2xl animate-pulse shrink-0" />
                ))
              : events.map((ev) => (
                  <EventCard
                    key={ev.id}
                    ev={ev}
                    selected={ev.id === selectedId}
                    busy={busyId === ev.id}
                    onSelect={() => setSelectedId(ev.id)}
                    onRename={(name) => rename(ev, name)}
                    onStatus={(status) => setStatus(ev, status)}
                  />
                ))}
          </div>

          {/* Inline copilot chat, scoped to the selected event */}
          <div
            className="flex-1 min-h-0 liquid-glass rounded-3xl border border-white/10 flex flex-col overflow-hidden"
            style={{ backgroundColor: 'color-mix(in srgb, var(--color-brand-bg) 72%, transparent)' }}
          >
            <div className="shrink-0 flex items-center gap-2.5 px-4 py-3 border-b border-white/10">
              <div className="w-8 h-8 rounded-full bg-foil glow-accent flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-serif text-sm text-foil-static leading-tight truncate">
                  {selected ? selected.name : 'Pick an event'}
                </p>
                <p className={`font-sans text-[11px] truncate ${snapFailed || snapshot?.failed ? 'text-amber-300/90' : 'text-brand-muted/60'}`}>
                  {/* When the snapshot fails the header used to keep naming the
                      event while every tool answered "pick an event first".
                      `snapshot.failed` is the softer case: the event IS scoped,
                      but its contents could not be read, so the assistant must
                      not describe them (and won't — formatSnapshot says so). */}
                  {snapFailed
                    ? 'Couldn’t load this event — the assistant can’t act on it yet'
                    : snapshot?.failed
                    ? 'Couldn’t read what’s in this event — the assistant won’t guess'
                    : selected
                    ? `/e/${selected.slug} · ${selected.status}`
                    : 'Select a card on the left to begin'}
                </p>
              </div>
              {snapLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-muted/50 shrink-0" />}
              {selected && (
                <Link
                  to={`/host/events/${selected.id}`}
                  className="shrink-0 min-h-11 flex items-center gap-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.1] px-4 py-1.5 font-label uppercase tracking-luxe text-[11px] text-brand-fg/90 transition-colors"
                >
                  <Settings2 className="w-3 h-3" /> Studio
                </Link>
              )}
            </div>
            <CopilotChat
              key={selectedId ?? 'none'}
              snapshot={snapshot}
              onMutated={refreshSnapshot}
            />
          </div>
        </div>
      )}
    </div>
  );
}
