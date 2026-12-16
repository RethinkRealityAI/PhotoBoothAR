/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Cards tab of the event studio (/host/events/:id/cards) — greeting cards /
 * video guestbook manager. DB events only (renders a notice for the coded
 * legacy events).
 *
 * Per card: copy contribute link (the token is long-lived by design — no
 * one-time reveal needed), open the public viewer, publish / unpublish + send
 * email (entitlement-aware: cardsStandard needs premium/deluxe or Pro — the
 * UpgradeModal opens on upgrade_required), a contributions manager
 * (thumbnails, hide/show, up/down reordering persisted to sort_order), and a
 * "Make event landing" toggle that pins the published card as the /e/:slug
 * guest landing via events.config.primary_card (see EventIndexRedirect in
 * App.tsx).
 *
 * The KEEPSAKE STYLE is host-only — guests contributing to a card never choose
 * one, so a keepsake reads as a single designed object. The event carries a
 * default (events.config.default_card_template) that new cards start from, and
 * any card's style can be changed afterwards, including once published.
 *
 * Each card also stores a SNAPSHOT of the event's look (lib/cardTheme.ts): the
 * public viewer renders outside EventProvider, so without it a guest arriving
 * from the keepsake email would land on neutral platform styling instead of
 * their event's colours.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowDown, ArrowUp, CalendarClock, Check, Copy, Download, Eye, EyeOff, ExternalLink, Film, Gift,
  Home, Loader2, Mail, Plus, Trash2, X,
} from 'lucide-react';
import { useEvent } from '../../events/EventContext';
import { useEntitlements } from '../../lib/entitlements';
import { updateEventConfig } from '../../lib/host';
import {
  contributeUrl, createCard, deleteCard, deleteContribution, deliveryPatch, fetchRenderStatus, latestRender,
  listCardsResult, listContributionsResult, publishCard, renderCard, renderDownloadUrl, scheduleCardDelivery,
  sendCardEmail, signContributionUrls, unpublishCard, unscheduleCardDelivery, updateCard, updateContribution,
  viewerPath,
  fetchShowpieceUnlocked,
  unlockShowpiece,
  type CardRenderRow, type CardRow, type CardsError, type ContributionRow,
} from '../../lib/cards';
import {
  DEFAULT_SEND_TIME, describeDelivery, formatDelivery, inputValuesFor, relativeWhen, scheduleInstant,
  scheduleProblem, scheduleProblemCopy, timeZoneChoices, type DeliveryFields,
} from '../../lib/cardDelivery';
import { buildCardTheme, normalizeCardTheme } from '../../lib/cardTheme';
import { DEFAULT_CARD_PRESENTATION, normalizeCardPresentation, type CardPresentation } from '../../lib/cardPresentation';
import { normalizeCardDesign } from '../../lib/cardDesigns';
import { DEFAULT_POPUP_DESIGN, SHOWPIECE_UNLOCK_CREDITS } from '../../lib/popupCard';
import { mergePresentation, type PreviewPicks } from '../../lib/cardPreview';
import CardPresentationSection from '../../components/cards/CardPresentationPicker';
import CardPreviewModal from '../../components/cards/CardPreviewModal';
import { useToast } from '../../components/ui/Toast';
import { curationSummary, filterContributions, shouldOfferFilter } from '../../lib/cardCuration';
import { DEFAULT_CARD_TEMPLATE, resolveCardTemplate } from '../../components/cards/templates/registry';
import TemplatePicker from '../../components/cards/TemplatePicker';
import { useStore } from '../../store';
import { UpgradeModal } from './UpgradeCard';
import StatusPill from '../../components/ui/StatusPill';
import { copyText } from '../../lib/clipboard';
import { themeMagic, type KitMagic } from '../../components/magic/Magic';
import { CardsEmptyNote, ContributionsEmptyNote } from '../../components/magic/moments/hostEvent';

const inputClass =
  'w-full rounded-xl bg-white/[0.04] border border-white/10 px-4 py-2.5 text-sm text-brand-fg ' +
  'placeholder:text-brand-muted/40 outline-none transition focus:border-[color:var(--color-accent)]/60 ' +
  'focus:bg-white/[0.06]';

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() =>
        copyText(text).then((ok) => { if (!ok) return;
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        })
      }
      className="flex items-center gap-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] px-3.5 py-1.5 font-label uppercase tracking-luxe text-[9px] text-brand-fg transition"
    >
      {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />} {label}
    </button>
  );
}

/* ── Contributions manager ─────────────────────────────────────────── */

/**
 * Curates what actually ends up in the keepsake.
 *
 * "Hidden" is the include/exclude switch guests' contributions pass through —
 * it used to be a bare eye icon whose meaning was ambiguous (does the open eye
 * mean it IS shown, or that clicking will show it?) with no way to see how many
 * would appear. It now reads as inclusion: a running count of what guests will
 * see, an explicit Included/Hidden pill per item, and a filter for cards with
 * enough contributions that scrolling to find the hidden ones is a chore.
 */
function ContributionsManager({ cardId, magic }: { cardId: string; magic?: KitMagic }) {
  const [rows, setRows] = useState<ContributionRow[] | null>(null);
  const [thumbs, setThumbs] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  /** The contributions read failed — not the same as nobody having contributed. */
  const [loadFailed, setLoadFailed] = useState(false);
  const [filter, setFilter] = useState<'all' | 'included' | 'hidden'>('all');

  const load = useCallback(async () => {
    const { rows: list, failed } = await listContributionsResult(cardId);
    setLoadFailed(failed);
    setRows(list);
    const paths = list.map((r) => r.media_path).filter((p): p is string => Boolean(p));
    setThumbs(await signContributionUrls(paths));
  }, [cardId]);

  useEffect(() => { load(); }, [load]);

  const toggleHidden = async (row: ContributionRow) => {
    if (await updateContribution(row.id, { hidden: !row.hidden })) {
      setRows((prev) => prev?.map((r) => (r.id === row.id ? { ...r, hidden: !row.hidden } : r)) ?? null);
    }
  };

  const remove = async (row: ContributionRow) => {
    if (!confirm('Remove this contribution? This cannot be undone.')) return;
    if (await deleteContribution(row.id)) {
      setRows((prev) => prev?.filter((r) => r.id !== row.id) ?? null);
    }
  };

  /** Un-hide everything — the way back from over-zealous curating. */
  const includeAll = async () => {
    if (!rows || busy) return;
    const hiddenRows = rows.filter((r) => r.hidden);
    if (hiddenRows.length === 0) return;
    setBusy(true);
    setRows(rows.map((r) => ({ ...r, hidden: false })));
    const results = await Promise.all(
      hiddenRows.map((r) => updateContribution(r.id, { hidden: false })),
    );
    setBusy(false);
    // Any write that failed would leave the optimistic state lying; re-read.
    if (results.some((ok) => !ok)) load();
  };

  /** Move a contribution up/down and persist sequential sort_order. */
  const move = async (from: number, dir: -1 | 1) => {
    if (!rows || busy) return;
    const to = from + dir;
    if (to < 0 || to >= rows.length) return;
    setBusy(true);
    const next = [...rows];
    [next[from], next[to]] = [next[to], next[from]];
    const reindexed = next.map((r, i) => ({ ...r, sort_order: i }));
    setRows(reindexed);
    await Promise.all(
      reindexed
        .filter((r, i) => rows[i]?.id !== r.id || rows[i]?.sort_order !== r.sort_order)
        .map((r) => updateContribution(r.id, { sort_order: r.sort_order })),
    );
    setBusy(false);
  };

  if (rows === null) {
    return (
      <div className="flex items-center gap-2 py-6 justify-center text-brand-muted/50">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span className="font-sans text-xs">Loading contributions…</span>
      </div>
    );
  }
  if (rows.length === 0 && loadFailed) {
    return (
      <div className="py-5 text-center">
        <p className="font-sans text-xs text-brand-muted/80">
          We couldn’t load the contributions — guests may well have sent some.
        </p>
        <button
          onClick={load}
          className="mt-3 min-h-11 rounded-lg px-4 bg-white/[0.06] font-label uppercase tracking-luxe text-[10px] text-brand-fg"
        >
          Try again
        </button>
      </div>
    );
  }
  if (rows.length === 0) {
    return <ContributionsEmptyNote magic={magic} />;
  }

  const { included: includedCount, hidden: hiddenCount, canIncludeAll } = curationSummary(rows);
  const shown = filterContributions(rows, filter);

  return (
    <div className="flex flex-col gap-3">
      {/* What guests will actually see */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-sans text-[11px] text-brand-muted/70">
          <span className="text-brand-fg">{includedCount}</span> of {rows.length}{' '}
          {rows.length === 1 ? 'contribution' : 'contributions'} will appear in the keepsake
        </p>
        <div className="flex items-center gap-1.5">
          {canIncludeAll && (
            <button
              onClick={includeAll}
              disabled={busy}
              className="min-h-9 rounded-full bg-white/[0.06] px-3.5 font-label uppercase tracking-luxe text-[9px] text-brand-fg transition hover:bg-white/[0.1] disabled:opacity-40"
            >
              Include all
            </button>
          )}
          {shouldOfferFilter(rows) && (
            <div className="flex rounded-full bg-white/[0.04] p-0.5">
              {(['all', 'included', 'hidden'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  aria-pressed={filter === f}
                  className={`min-h-8 rounded-full px-3 font-label uppercase tracking-luxe text-[9px] transition ${
                    filter === f ? 'bg-white/[0.1] text-brand-fg' : 'text-brand-muted/55 hover:text-brand-fg'
                  }`}
                >
                  {f === 'all' ? 'All' : f === 'included' ? `In (${includedCount})` : `Hidden (${hiddenCount})`}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {shown.length === 0 && (
        <p className="py-3 text-center font-sans text-[11px] text-brand-muted/50">
          Nothing {filter === 'hidden' ? 'hidden' : 'included'} right now.
        </p>
      )}

      <div className="grid gap-2.5 sm:grid-cols-2">
      {shown.map((row) => {
        const i = rows.indexOf(row);
        const url = row.media_path ? thumbs.get(row.media_path) : undefined;
        return (
          <div
            key={row.id}
            className={`flex gap-3 rounded-xl border p-2.5 transition ${
              row.hidden ? 'border-white/5 bg-white/[0.01] opacity-50' : 'border-white/10 bg-white/[0.03]'
            }`}
          >
            <div className="w-16 h-16 shrink-0 overflow-hidden rounded-lg bg-black/40 flex items-center justify-center">
              {row.media_type === 'photo' && url ? (
                <img src={url} alt="" className="w-full h-full object-cover" />
              ) : row.media_type === 'video' && url ? (
                <video src={url} muted playsInline preload="metadata" className="w-full h-full object-cover" />
              ) : (
                <span className="font-serif italic text-lg text-accent-2/70">
                  {row.media_type === 'text' ? '“ ”' : '…'}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-sans text-xs text-brand-fg truncate">{row.contributor_name || 'Anonymous'}</p>
              <p className="font-sans text-[10px] text-brand-muted/50 truncate">
                {row.media_type}{row.duration_seconds ? ` · ${Math.round(row.duration_seconds)}s` : ''}
              </p>
              {row.message && (
                <p className="mt-0.5 font-sans text-[10px] text-brand-muted/70 line-clamp-2">{row.message}</p>
              )}
            </div>
            <div className="flex flex-col items-center gap-1 shrink-0">
              {/* Reordering is offered only on the unfiltered list: sort_order is
                  global, so a swap under a filter can trade places with a row
                  the host cannot see and read as a dead button. */}
              {filter === 'all' && (
                <div className="flex gap-1">
                  <button
                    onClick={() => move(i, -1)}
                    disabled={i === 0 || busy}
                    title="Move up"
                    className="p-1 rounded-md bg-white/[0.05] text-brand-muted/60 hover:text-brand-fg disabled:opacity-30 transition"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => move(i, 1)}
                    disabled={i === rows.length - 1 || busy}
                    title="Move down"
                    className="p-1 rounded-md bg-white/[0.05] text-brand-muted/60 hover:text-brand-fg disabled:opacity-30 transition"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              )}
              <div className="flex gap-1">
                {/* Labelled, not a bare eye: the pill states the CURRENT state
                    and the title says what clicking does. */}
                <button
                  onClick={() => toggleHidden(row)}
                  aria-pressed={!row.hidden}
                  title={row.hidden ? 'Include in the keepsake' : 'Hide from the keepsake'}
                  className={`flex items-center gap-1 rounded-md px-1.5 py-1 font-label uppercase tracking-luxe text-[8px] transition ${
                    row.hidden
                      ? 'bg-white/[0.05] text-brand-muted/60 hover:text-brand-fg'
                      : 'bg-[color:var(--color-accent)]/15 text-[color:var(--color-accent)]'
                  }`}
                >
                  {row.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  {row.hidden ? 'Hidden' : 'In'}
                </button>
                <button
                  onClick={() => remove(row)}
                  title="Delete contribution"
                  className="p-1 rounded-md bg-white/[0.05] text-brand-muted/60 hover:text-red-400 transition"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
}

/* ── Keepsake film (deluxe MP4 render) ─────────────────────────────── */

const POLL_MS = 5000;

/**
 * Premium keepsake-film render for a published card (deluxe / cardsPremiumRender).
 * "Render film" spends 30 credits via card-render, then polls card-render-status
 * until the MP4 is ready and offers a signed download link. Rendered inside the
 * expanded card only when entitlements.cardsPremiumRender is true.
 */
function KeepsakeFilmSection({ card, onUpgrade }: { card: CardRow; onUpgrade: () => void }) {
  const [render, setRender] = useState<CardRenderRow | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const poll = useCallback(async (renderId: string) => {
    const { data } = await fetchRenderStatus(renderId);
    if (!data) return;
    setRender(data.render);
    setDownloadUrl(data.downloadUrl);
    if (data.render.status === 'done' || data.render.status === 'failed') stopPolling();
  }, [stopPolling]);

  const startPolling = useCallback((renderId: string) => {
    stopPolling();
    poll(renderId);
    pollRef.current = window.setInterval(() => poll(renderId), POLL_MS);
  }, [poll, stopPolling]);

  // Load the latest existing render for this card, resume polling / download.
  useEffect(() => {
    let alive = true;
    latestRender(card.id).then((r) => {
      if (!alive) return;
      setRender(r);
      if (r && (r.status === 'queued' || r.status === 'rendering')) startPolling(r.id);
      else if (r && r.status === 'done') renderDownloadUrl(r.id).then((u) => { if (alive) setDownloadUrl(u); });
    });
    return () => { alive = false; stopPolling(); };
  }, [card.id, startPolling, stopPolling]);

  const start = async () => {
    setBusy(true);
    setNotice(null);
    const { data, error } = await renderCard(card.id);
    setBusy(false);
    if (error === 'upgrade_required') { onUpgrade(); return; }
    if (error === 'render_not_configured') {
      setNotice('Film rendering is not switched on for this platform yet — check back soon.');
      return;
    }
    if (error === 'insufficient_credits') {
      setNotice('Not enough credits to render the film (30 credits needed).');
      return;
    }
    if (error === 'card_not_published') {
      setNotice('Publish the card before rendering its film.');
      return;
    }
    if (error || !data) {
      setNotice('Could not start the render — please try again.');
      return;
    }
    setRender(data);
    setDownloadUrl(null);
    startPolling(data.id);
  };

  const status = render?.status;
  const inFlight = status === 'queued' || status === 'rendering';
  const done = status === 'done';

  return (
    <div className="rounded-xl border border-accent/20 bg-gradient-to-b from-accent/[0.06] to-transparent p-4">
      <div className="flex items-center gap-2">
        <Film className="w-4 h-4 text-accent-2" />
        <h4 className="font-serif text-sm text-foil-static">Keepsake film</h4>
        <span className="ml-auto font-label uppercase tracking-luxe text-[9px] text-accent-2/70">Deluxe · 30 credits</span>
      </div>
      <p className="mt-1.5 font-sans text-[11px] text-brand-muted/60 leading-relaxed">
        Render every message, photo and video into one cinematic MP4 film — a title card, a scene for
        each contribution, and a closing card, in your event's colours.
      </p>

      {notice && (
        <p className="mt-3 font-sans text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
          {notice}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {inFlight ? (
          <span className="flex items-center gap-2 rounded-full bg-white/[0.06] px-4 py-2 font-label uppercase tracking-luxe text-[9px] text-accent-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            {status === 'queued' ? 'Queued…' : 'Rendering your film…'}
          </span>
        ) : done && downloadUrl ? (
          <a
            href={downloadUrl}
            target="_blank"
            rel="noreferrer"
            download={`keepsake-${card.public_id}.mp4`}
            className="flex items-center gap-2 rounded-full bg-foil px-5 py-2 font-label uppercase tracking-luxe text-[9px] font-bold text-white glow-accent transition active:scale-[0.98]"
          >
            <Download className="w-3.5 h-3.5" /> Download film
          </a>
        ) : done ? (
          <span className="flex items-center gap-2 rounded-full bg-white/[0.06] px-4 py-2 font-label uppercase tracking-luxe text-[9px] text-brand-muted/60">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Preparing link…
          </span>
        ) : (
          <button
            onClick={start}
            disabled={busy}
            className="flex items-center gap-2 rounded-full bg-foil px-5 py-2 font-label uppercase tracking-luxe text-[9px] font-bold text-white glow-accent transition active:scale-[0.98] disabled:opacity-40"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Film className="w-3.5 h-3.5" />}
            {status === 'failed' ? 'Retry render' : 'Render film'}
          </button>
        )}

        {done && downloadUrl && (
          <button
            onClick={start}
            disabled={busy}
            className="rounded-full bg-white/[0.06] hover:bg-white/[0.12] px-4 py-2 font-label uppercase tracking-luxe text-[9px] text-brand-fg transition disabled:opacity-40"
          >
            Re-render
          </button>
        )}
      </div>

      {status === 'failed' && !notice && (
        <p className="mt-2.5 font-sans text-[11px] text-red-300/80">
          The last render didn't finish{render?.error ? ` (${render.error})` : ''} — your credits were refunded. You can try again.
        </p>
      )}
    </div>
  );
}

/* ── Scheduled delivery ────────────────────────────────────────────── */

const VIEWER_TZ = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
})();

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function deliveryActionError(err: CardsError): string {
  switch (err) {
    case 'invalid_send_at':
      return 'Pick a time at least a few minutes from now and within a year.';
    case 'invalid_recipient':
      return 'Add a valid recipient email first.';
    case 'delivery_in_progress':
      return 'This card is being sent right now, so the schedule can’t be changed.';
    case 'features_unavailable':
      return 'We couldn’t check your plan just now. Please try again in a moment.';
    case 'network':
      return 'Connection hiccup. Check your network and try again.';
    default:
      return 'That didn’t save. Please try again.';
  }
}

/**
 * "Deliver automatically" — pick the day (and the hour, in the zone you mean
 * it in) and the card closes, publishes itself and lands in the recipient's
 * inbox then. Lives inside each card's panel, above the contributions, because
 * it is the step a birthday organiser cares about most.
 */
function DeliverySection({ card, canPublish, onPatch, onUpgrade }: {
  card: CardRow;
  canPublish: boolean;
  onPatch: (patch: Partial<CardRow>) => void;
  onUpgrade: () => void;
}) {
  const fields: DeliveryFields = {
    deliver_at: card.deliver_at ?? null,
    deliver_time_zone: card.deliver_time_zone ?? null,
    delivery_state: card.delivery_state ?? null,
    delivery_error: card.delivery_error ?? null,
    delivered_at: card.delivered_at ?? null,
  };
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const desc = describeDelivery(fields, now);
  const pending = desc.kind === 'scheduled' || desc.kind === 'waiting' || desc.kind === 'retrying';

  const [editing, setEditing] = useState(false);
  const initial = (() => {
    const tz = fields.deliver_time_zone ?? VIEWER_TZ;
    const at = fields.deliver_at !== null ? Date.parse(fields.deliver_at) : NaN;
    return Number.isFinite(at) && pending
      ? { ...inputValuesFor(at, tz), tz }
      : { date: '', time: DEFAULT_SEND_TIME, tz: VIEWER_TZ };
  })();
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [tz, setTz] = useState(initial.tz);
  const [email, setEmail] = useState(card.recipient_email ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const hasEmail = EMAIL_SHAPE.test((card.recipient_email ?? '').trim());
  const instant = scheduleInstant(date, time, tz);
  const problem = date === '' ? null : scheduleProblem(instant, now);
  const zones = useMemo(() => timeZoneChoices(VIEWER_TZ), []);
  const showForm = editing;
  const todayIso = inputValuesFor(now, tz).date;

  const saveEmail = async () => {
    const v = email.trim();
    if (!EMAIL_SHAPE.test(v)) {
      setErr('That email doesn’t look right.');
      return;
    }
    setBusy(true);
    setErr(null);
    const updated = await updateCard(card.id, { recipientEmail: v });
    setBusy(false);
    if (!updated) {
      setErr('Couldn’t save the email. Please try again.');
      return;
    }
    onPatch({ recipient_email: updated.recipient_email });
  };

  const schedule = async () => {
    if (!canPublish) {
      onUpgrade();
      return;
    }
    if (instant === null || problem !== null) return;
    setBusy(true);
    setErr(null);
    const { data, error } = await scheduleCardDelivery(card.id, new Date(instant).toISOString(), tz);
    setBusy(false);
    if (error === 'upgrade_required') {
      onUpgrade();
      return;
    }
    if (error || !data) {
      setErr(deliveryActionError(error ?? 'internal'));
      return;
    }
    onPatch(deliveryPatch(data.delivery));
    setEditing(false);
  };

  const cancel = async () => {
    setBusy(true);
    setErr(null);
    const { data, error } = await unscheduleCardDelivery(card.id);
    setBusy(false);
    if (error || !data) {
      setErr(deliveryActionError(error ?? 'internal'));
      return;
    }
    onPatch(deliveryPatch(data.delivery));
    setEditing(false);
  };

  const tone =
    desc.kind === 'sent'
      ? 'border-emerald-400/25 bg-emerald-400/[0.06]'
      : desc.kind === 'failed'
        ? 'border-red-400/25 bg-red-400/[0.06]'
        : desc.kind === 'waiting' || desc.kind === 'retrying'
          ? 'border-amber-400/25 bg-amber-400/[0.06]'
          : pending || desc.kind === 'sending'
            ? 'border-accent/30 bg-accent/[0.06]'
            : 'border-white/8 bg-white/[0.02]';

  return (
    <section className={`rounded-2xl border p-4 ${tone}`} aria-labelledby={`deliver-${card.id}`}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06]">
          {desc.kind === 'sent' ? (
            <Check className="h-4 w-4 text-emerald-400" />
          ) : desc.kind === 'failed' || desc.kind === 'waiting' || desc.kind === 'retrying' ? (
            <AlertTriangle className="h-4 w-4 text-amber-300" />
          ) : (
            <CalendarClock className="h-4 w-4 text-accent" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h4 id={`deliver-${card.id}`} className="font-serif text-base text-brand-fg">
            {desc.kind === 'none' ? 'Deliver it on the day' : desc.kind === 'sent' ? 'Delivered' : desc.kind === 'failed' ? 'Not delivered' : 'Scheduled delivery'}
          </h4>
          <p className="mt-0.5 font-sans text-xs leading-relaxed text-brand-muted/70">
            {desc.kind === 'none'
              ? `Pick a date and we’ll close the card, publish it and email it to ${card.recipient_name || 'the recipient'} right on time. No need to remember.`
              : desc.detail}
          </p>
          {pending && fields.deliver_at !== null && desc.kind !== 'scheduled' && (
            <p className="mt-1 font-sans text-[11px] text-brand-muted/55">
              Planned for {formatDelivery(Date.parse(fields.deliver_at), fields.deliver_time_zone)}
            </p>
          )}
          {pending && hasEmail && (
            <p className="mt-1 font-sans text-[11px] text-brand-muted/55">
              To {card.recipient_email}. Friends can keep adding messages until then.
            </p>
          )}
        </div>
      </div>

      {!hasEmail && desc.kind !== 'sent' && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Recipient email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={`${card.recipient_name ? `${card.recipient_name}’s` : 'Recipient'} email`}
              className={inputClass}
              autoComplete="off"
            />
          </label>
          <button
            onClick={saveEmail}
            disabled={busy || !email.trim()}
            className="min-h-11 rounded-full bg-white/[0.08] px-5 font-label uppercase tracking-luxe text-[10px] text-brand-fg transition hover:bg-white/[0.14] disabled:opacity-40"
          >
            Save email
          </button>
        </div>
      )}

      {hasEmail && showForm && (
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_1fr]">
          <label className="flex flex-col gap-1">
            <span className="font-label uppercase tracking-luxe text-[10px] text-brand-muted/70">Date</span>
            <input type="date" value={date} min={todayIso} onChange={(e) => setDate(e.target.value)} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label uppercase tracking-luxe text-[10px] text-brand-muted/70">Time</span>
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label uppercase tracking-luxe text-[10px] text-brand-muted/70">Time zone</span>
            <select value={tz} onChange={(e) => setTz(e.target.value)} className={inputClass}>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>{z.label}</option>
              ))}
            </select>
          </label>
          <p className="sm:col-span-3 font-sans text-[11px] leading-relaxed text-brand-muted/60" aria-live="polite">
            {date === ''
              ? 'Choose the day it should arrive.'
              : problem !== null
                ? scheduleProblemCopy(problem)
                : `Arrives ${formatDelivery(instant!, tz)}, ${relativeWhen(instant!, now)}.`}
          </p>
        </div>
      )}

      {err && <p role="alert" className="mt-3 font-sans text-xs text-red-400">{err}</p>}

      {hasEmail && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {showForm ? (
            <>
              <button
                onClick={schedule}
                disabled={busy || date === '' || problem !== null}
                className="flex min-h-11 items-center gap-2 rounded-full bg-foil px-5 font-label uppercase tracking-luxe text-[10px] font-bold text-white glow-accent transition active:scale-[0.98] disabled:opacity-40"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarClock className="h-3.5 w-3.5" />}
                {pending ? 'Save new time' : 'Schedule delivery'}
              </button>
              <button
                onClick={() => { setEditing(false); setErr(null); }}
                className="min-h-11 rounded-full px-4 font-label uppercase tracking-luxe text-[10px] text-brand-muted/70 hover:text-brand-fg"
              >
                Not now
              </button>
            </>
          ) : desc.kind === 'sending' ? null : pending ? (
            <>
              <button
                onClick={() => setEditing(true)}
                className="min-h-11 rounded-full bg-white/[0.08] px-5 font-label uppercase tracking-luxe text-[10px] text-brand-fg transition hover:bg-white/[0.14]"
              >
                Change time
              </button>
              <button
                onClick={cancel}
                disabled={busy}
                className="min-h-11 rounded-full px-4 font-label uppercase tracking-luxe text-[10px] text-brand-muted/70 hover:text-red-300 disabled:opacity-40"
              >
                {busy ? 'Cancelling…' : 'Cancel delivery'}
              </button>
            </>
          ) : (
            <button
              onClick={() => setEditing(true)}
              className="flex min-h-11 items-center gap-2 rounded-full bg-white/[0.08] px-5 font-label uppercase tracking-luxe text-[10px] text-brand-fg transition hover:bg-white/[0.14]"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              {desc.kind === 'none' ? 'Pick a date' : desc.kind === 'failed' ? 'Schedule again' : 'Schedule another send'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/* ── Create form ───────────────────────────────────────────────────── */

function CreateCardForm({ eventSlug, defaultTemplate, defaultDesign, themeSnapshot, onCreated, onClose }: {
  eventSlug: string;
  defaultTemplate: string;
  /** The event template's illustrated design (config.default_card_design). */
  defaultDesign?: string;
  themeSnapshot: Record<string, unknown>;
  onCreated: (card: CardRow) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [template, setTemplate] = useState(defaultTemplate);
  const [deadline, setDeadline] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);

  const submit = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    setErr(false);
    const card = await createCard(eventSlug, {
      title,
      recipientName,
      recipientEmail,
      template,
      // The card carries the event's look so the public viewer — which renders
      // outside EventProvider — can wear it (see lib/cardTheme.ts).
      theme: themeSnapshot,
      // An event template's design (e.g. Christmas Eve) starts every new card;
      // the host can change it per card like any other presentation choice.
      presentation: normalizeCardDesign(defaultDesign) !== 'none'
        ? { ...DEFAULT_CARD_PRESENTATION, design: normalizeCardDesign(defaultDesign) }
        : undefined,
      deadline: deadline ? new Date(`${deadline}T23:59:59`).toISOString() : undefined,
    });
    setBusy(false);
    if (!card) {
      setErr(true);
      return;
    }
    onCreated(card);
  };

  return (
    <div className="rounded-2xl border border-accent/25 bg-white/[0.03] p-5 animate-rise-in">
      <div className="flex items-start justify-between gap-3 mb-4">
        <h3 className="font-serif text-lg text-foil-static">New greeting card</h3>
        <button onClick={onClose} className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-brand-muted/60 transition" aria-label="Close">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="font-label uppercase tracking-luxe text-[9px] text-brand-muted/70">Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Happy 60th, Mum!" className={inputClass} autoFocus />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-label uppercase tracking-luxe text-[9px] text-brand-muted/70">Recipient name</span>
          <input value={recipientName} onChange={(e) => setRecipientName(e.target.value)} maxLength={80} placeholder="Mum" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-label uppercase tracking-luxe text-[9px] text-brand-muted/70">Recipient email (optional)</span>
          <input value={recipientEmail} onChange={(e) => setRecipientEmail(e.target.value)} type="email" placeholder="mum@example.com" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-label uppercase tracking-luxe text-[9px] text-brand-muted/70">Collection deadline (optional)</span>
          <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputClass} />
        </label>
        <div className="flex flex-col gap-2 sm:col-span-2">
          <span className="font-label uppercase tracking-luxe text-[9px] text-brand-muted/70">
            Keepsake style · what guests will see
          </span>
          <TemplatePicker
            value={template}
            onChange={setTemplate}
            defaultId={defaultTemplate}
            idPrefix="new-card-tpl"
          />
        </div>
      </div>
      {err && <p className="mt-3 font-sans text-xs text-red-400">Couldn't create the card — please try again.</p>}
      <button
        onClick={submit}
        disabled={!title.trim() || busy}
        className="mt-4 rounded-full bg-foil px-6 py-2.5 font-label uppercase tracking-luxe text-[10px] font-bold text-white glow-accent transition active:scale-[0.98] disabled:opacity-40 flex items-center gap-2"
      >
        {busy ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Creating…</> : 'Create card'}
      </button>
    </div>
  );
}

/* ── Tab root ──────────────────────────────────────────────────────── */

export default function CardsTab() {
  const { eventId, eventUuid, planTier, source, config, refreshConfig } = useEvent();
  const entitlements = useEntitlements();
  const branding = useStore((s) => s.branding);
  const defaultTemplate = config.defaultCardTemplate ?? DEFAULT_CARD_TEMPLATE;
  const [savingDefault, setSavingDefault] = useState(false);

  /** The event's resolved look, snapshotted onto every card this tab writes. */
  const themeSnapshot = useMemo(
    () =>
      buildCardTheme({
        themeVars: config.themeVars,
        branding,
        fontHref: config.fontHref,
        eventName: config.copy.fullName,
      }) as unknown as Record<string, unknown>,
    [config.themeVars, config.fontHref, config.copy.fullName, branding],
  );
  /** The event's particles and colours for Beamy's empty states. */
  const magic = useMemo(() => themeMagic(config.theme, config.accentHexes), [config.theme, config.accentHexes]);
  const [cards, setCards] = useState<CardRow[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busyCard, setBusyCard] = useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [emailSentFor, setEmailSentFor] = useState<string | null>(null);
  const toast = useToast();
  /** The card whose full-screen preview is open. */
  const [previewCardId, setPreviewCardId] = useState<string | null>(null);
  // Stable: useDialog re-runs (refocusing) whenever its onClose changes.
  const closePreview = useCallback(() => setPreviewCardId(null), []);
  /** Cards with a presentation write in flight. */
  const [savingPresentation, setSavingPresentation] = useState<ReadonlySet<string>>(new Set());
  /** Per card: the last presentation the DB confirmed, and the newest write's
   *  sequence number — so a stale failure never rolls back a newer pick. */
  const confirmedPresentation = useRef(new Map<string, Record<string, unknown>>());
  const presentationSeq = useRef(new Map<string, number>());
  /** Pop-up cards: showpiece unlocked, per card (absent = not read yet). */
  const [showpieces, setShowpieces] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [unlockingCard, setUnlockingCard] = useState<string | null>(null);

  const isDb = source === 'db';
  /** The card list read failed — distinct from an event with no cards. */
  const [cardsFailed, setCardsFailed] = useState(false);

  const reloadCards = useCallback(() => {
    listCardsResult(eventId).then(({ rows, failed }) => {
      setCardsFailed(failed);
      setCards(rows);
    });
  }, [eventId]);

  useEffect(() => {
    if (!isDb) return;
    let alive = true;
    listCardsResult(eventId).then(({ rows, failed }) => {
      if (!alive) return;
      // A failed read used to land here as [], so the host was told "No cards
      // yet — create one" while their cards existed and were live.
      setCardsFailed(failed);
      setCards(rows);
    });
    return () => { alive = false; };
  }, [eventId, isDb]);

  const patchCard = (id: string, patch: Partial<CardRow>) => {
    setCards((prev) => prev?.map((c) => (c.id === id ? { ...c, ...patch } : c)) ?? null);
  };

  const doPublish = async (card: CardRow) => {
    // Client-side gate first (mirrors the server check) so free-tier hosts get
    // the upsell instantly; the edge fn re-checks and 403s regardless.
    if (!entitlements.cardsStandard) {
      setUpgradeOpen(true);
      return;
    }
    setBusyCard(card.id);
    setNotice(null);
    const { data, error } = await publishCard(card.id);
    setBusyCard(null);
    if (error === 'upgrade_required') {
      setUpgradeOpen(true);
      return;
    }
    if (error || !data) {
      setNotice('Publishing failed — please try again.');
      return;
    }
    patchCard(card.id, { status: data.card.status, published_at: data.card.publishedAt });
  };

  const doUnpublish = async (card: CardRow) => {
    setBusyCard(card.id);
    setNotice(null);
    const { data, error } = await unpublishCard(card.id);
    if (error || !data) {
      setBusyCard(null);
      setNotice('Unpublishing failed — please try again.');
      return;
    }
    patchCard(card.id, { status: data.card.status, published_at: data.card.publishedAt });
    // If this card was pinned as the event landing, clear the pin too — otherwise
    // /e/:slug guests would be redirected to a now-unpublished card (which 404s).
    // Mirrors setLanding's events.config.primary_card mechanism.
    if (eventUuid && config.primaryCardPublicId === card.public_id) {
      if (await updateEventConfig(eventUuid, { primary_card: null })) await refreshConfig();
    }
    setBusyCard(null);
  };

  const doSendEmail = async (card: CardRow, replacesSchedule = false) => {
    if (
      replacesSchedule &&
      !confirm(`Send “${card.title}” now? This replaces the scheduled delivery, so it won’t be sent again later.`)
    ) {
      return;
    }
    setBusyCard(card.id);
    setNotice(null);
    const { error } = await sendCardEmail(card.id);
    setBusyCard(null);
    if (error === 'email_not_configured') {
      setNotice('Email delivery is not switched on for this platform yet — copy the view link instead.');
      return;
    }
    if (error === 'invalid_recipient') {
      setNotice('Add a valid recipient email to this card first.');
      return;
    }
    if (error === 'upgrade_required') {
      setUpgradeOpen(true);
      return;
    }
    if (error === 'send_cap_reached') {
      setNotice('This card has been emailed as many times as we allow in a day. Nothing was sent — try again tomorrow.');
      return;
    }
    if (error) {
      setNotice("The email couldn't be sent — please try again.");
      return;
    }
    setEmailSentFor(card.id);
    setTimeout(() => setEmailSentFor(null), 3500);
    // card-publish marks a pending/failed schedule as sent on a manual send.
    if (card.delivery_state === 'scheduled' || card.delivery_state === 'failed') {
      patchCard(card.id, {
        delivery_state: 'sent',
        delivered_at: new Date().toISOString(),
        delivery_error: null,
      });
    }
  };

  const doDelete = async (card: CardRow) => {
    if (!confirm(`Delete “${card.title}” and all its contributions?`)) return;
    if (await deleteCard(card.id)) {
      // If this card was pinned as the event landing, clear the pin too —
      // `primary_card` is a JSON blob (not an FK), so deleting the card row
      // would otherwise leave /e/:slug guests redirected to a now-deleted card
      // (404 dead-end). Mirrors doUnpublish + setLanding.
      if (eventUuid && config.primaryCardPublicId === card.public_id) {
        if (await updateEventConfig(eventUuid, { primary_card: null })) await refreshConfig();
      }
      setCards((prev) => prev?.filter((c) => c.id !== card.id) ?? null);
    }
  };

  /**
   * Restyle one card. Also refreshes its theme snapshot: a host adjusting the
   * look is the moment to re-capture the event's current colours, so a card
   * made before a rebrand stops looking stale.
   */
  const setCardTemplate = async (card: CardRow, template: string) => {
    if (card.template === template) return;
    setBusyCard(card.id);
    // A pop-up card always wears a design; give one that had none the
    // birthday marquee so the colours and email match what guests see.
    const presentation =
      template === 'popup' && normalizeCardPresentation(card.presentation).design === 'none'
        ? { presentation: { ...mergePresentation(card.presentation, { design: DEFAULT_POPUP_DESIGN }) } }
        : {};
    const updated = await updateCard(card.id, { template, theme: themeSnapshot, ...presentation });
    setBusyCard(null);
    if (!updated) {
      setNotice("Couldn't change the keepsake style — please try again.");
      return;
    }
    setCards((prev) =>
      prev?.map((c) =>
        c.id === card.id
          ? {
              ...c,
              template: updated.template,
              theme: updated.theme,
              presentation: updated.presentation ?? c.presentation,
              contribution_count: c.contribution_count,
            }
          : c,
      ) ?? null,
    );
  };

  /** Pop-up cards: read whether showpieces are unlocked, once per card. */
  const popupIds = (cards ?? []).filter((c) => c.template === 'popup').map((c) => c.id).join(',');
  useEffect(() => {
    if (!popupIds) return;
    let alive = true;
    for (const id of popupIds.split(',')) {
      if (showpieces.has(id)) continue;
      void fetchShowpieceUnlocked(id).then((on) => {
        if (alive) setShowpieces((prev) => new Map(prev).set(id, on));
      });
    }
    return () => {
      alive = false;
    };
    // showpieces is read, not followed: each id is fetched once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popupIds]);

  /** Spend credits to unlock showpiece designs + foil inks on one card. */
  const unlockCardShowpiece = async (card: CardRow) => {
    setUnlockingCard(card.id);
    const { data, error } = await unlockShowpiece(card.id);
    setUnlockingCard(null);
    if (error || !data) {
      toast.push(
        error === 'insufficient_credits'
          ? `Unlocking needs ${SHOWPIECE_UNLOCK_CREDITS} credits. Top up in Billing, then try again.`
          : error === 'upgrade_required'
            ? 'Keepsake cards need a paid plan for this event.'
            : "Couldn't unlock the showpieces. Nothing was charged. Please try again.",
        'error',
      );
      if (error === 'upgrade_required') setUpgradeOpen(true);
      return;
    }
    setShowpieces((prev) => new Map(prev).set(card.id, true));
    toast.push(
      data.credits > 0 ? `Showpieces unlocked (${data.credits} credits).` : 'Showpieces are unlocked on this card.',
      'success',
    );
  };

  /**
   * How a card arrives (opening / email style / colours). OPTIMISTIC: the pick
   * shows at once and saves behind it; a failed save rolls back to what the
   * database last confirmed and says so — never a silent success.
   */
  const setCardPresentation = async (
    card: CardRow,
    patch: Partial<Pick<CardPresentation, 'reveal' | 'email' | 'look' | 'design' | 'unlock'>>,
  ) => {
    const next: Record<string, unknown> = { ...mergePresentation(card.presentation, patch) };
    if (!confirmedPresentation.current.has(card.id)) {
      confirmedPresentation.current.set(card.id, card.presentation ?? {});
    }
    const seq = (presentationSeq.current.get(card.id) ?? 0) + 1;
    presentationSeq.current.set(card.id, seq);
    patchCard(card.id, { presentation: next });
    setSavingPresentation((prev) => new Set(prev).add(card.id));

    const updated = await updateCard(card.id, { presentation: next });
    if (presentationSeq.current.get(card.id) !== seq) return; // a newer pick owns the outcome
    setSavingPresentation((prev) => {
      const out = new Set(prev);
      out.delete(card.id);
      return out;
    });
    if (!updated) {
      patchCard(card.id, { presentation: confirmedPresentation.current.get(card.id) ?? {} });
      toast.push("Couldn't save how this card arrives. Try again.", 'error');
      return;
    }
    const saved = updated.presentation ?? next;
    confirmedPresentation.current.set(card.id, saved);
    patchCard(card.id, { presentation: saved });
  };

  /** The preview's "Use these": opening + colours (+ card style) in ONE write. */
  const applyPreviewPicks = async (card: CardRow, picks: PreviewPicks): Promise<boolean> => {
    const presentation: Record<string, unknown> = {
      ...mergePresentation(card.presentation, { reveal: picks.reveal, look: picks.look, design: picks.design }),
    };
    const templateChanged = picks.template !== card.template;
    const updated = await updateCard(card.id, {
      presentation,
      ...(templateChanged ? { template: picks.template, theme: themeSnapshot } : {}),
    });
    if (!updated) {
      toast.push("Couldn't save these choices. Try again.", 'error');
      return false;
    }
    const saved = updated.presentation ?? presentation;
    confirmedPresentation.current.set(card.id, saved);
    // Supersede any single-pick write still in flight: this one is newer.
    presentationSeq.current.set(card.id, (presentationSeq.current.get(card.id) ?? 0) + 1);
    setSavingPresentation((prev) => {
      const out = new Set(prev);
      out.delete(card.id);
      return out;
    });
    patchCard(card.id, { presentation: saved, template: updated.template, theme: updated.theme });
    toast.push('Saved. This is how it arrives now.', 'success');
    return true;
  };

  /** Event-wide default new cards start from (host-only; guests never pick). */
  const saveDefaultTemplate = async (template: string) => {
    if (!eventUuid || template === defaultTemplate) return;
    setSavingDefault(true);
    const ok = await updateEventConfig(eventUuid, { default_card_template: template });
    if (ok) await refreshConfig();
    else setNotice("Couldn't save the default style — please try again.");
    setSavingDefault(false);
  };

  const primaryCardId = config.primaryCardPublicId ?? null;
  const setLanding = async (card: CardRow, on: boolean) => {
    if (!eventUuid) return;
    setBusyCard(card.id);
    // Mechanism: events.config.primary_card = { publicId } → surfaced as
    // config.primaryCardPublicId by buildRuntimeConfig → EventIndexRedirect
    // (App.tsx) sends /e/:slug guests straight to /c/:publicId.
    const ok = await updateEventConfig(eventUuid, { primary_card: on ? { publicId: card.public_id } : null });
    if (ok) await refreshConfig();
    setBusyCard(null);
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  if (!isDb) {
    return (
      <div className="absolute inset-0 overflow-y-auto app-bg">
        <div className="max-w-lg mx-auto p-10 text-center">
          <Gift className="w-8 h-8 mx-auto text-accent/70" />
          <h2 className="mt-4 font-serif text-2xl text-foil-static">Greeting cards</h2>
          <p className="mt-2 font-sans text-sm text-brand-muted/60 leading-relaxed">
            Cards are available for platform events. This coded legacy event manages its content from
            its pinned build.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 overflow-y-auto app-bg">
      <div className="max-w-3xl mx-auto p-5 md:p-8 flex flex-col gap-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-2xl text-foil-static">Greeting cards</h2>
            <p className="mt-1 font-sans text-xs text-brand-muted/60">
              Collect messages, photos and videos from everyone — then publish one beautiful card.
            </p>
          </div>
          {!creating && (
            <button
              onClick={() => setCreating(true)}
              className="flex items-center gap-2 rounded-full bg-foil px-5 py-2.5 font-label uppercase tracking-luxe text-[10px] font-bold text-white glow-accent transition active:scale-[0.98]"
            >
              <Plus className="w-3.5 h-3.5" /> New card
            </button>
          )}
        </div>

        {notice && (
          <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-3">
            <p className="flex-1 font-sans text-xs text-amber-200/90 leading-relaxed">{notice}</p>
            <button onClick={() => setNotice(null)} className="text-amber-200/60 hover:text-amber-200 transition" aria-label="Dismiss">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Event-wide default. Set the look once here and every new keepsake
            starts from it; any single card can still be restyled. */}
        {!creating && cards !== null && (
          <details className="group rounded-2xl border border-white/8 bg-white/[0.02]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
              <span className="flex flex-col">
                <span className="font-label uppercase tracking-luxe text-[9px] text-brand-muted/70">
                  Default keepsake style
                </span>
                <span className="mt-0.5 font-sans text-[11px] text-brand-muted/50">
                  New cards start as {resolveCardTemplate(defaultTemplate).name}
                </span>
              </span>
              <span className="font-label uppercase tracking-luxe text-[9px] text-[color:var(--color-accent)]">
                {savingDefault ? 'Saving…' : 'Change'}
              </span>
            </summary>
            <div className="px-4 pb-4">
              <TemplatePicker
                value={defaultTemplate}
                onChange={saveDefaultTemplate}
                busy={savingDefault}
                idPrefix="default-tpl"
              />
              <p className="mt-2.5 font-sans text-[11px] leading-relaxed text-brand-muted/50">
                Guests never choose a style — you set the look for the whole event. Changing this
                affects new cards; restyle an existing card from its own panel.
              </p>
            </div>
          </details>
        )}

        {creating && (
          <CreateCardForm
            eventSlug={eventId}
            defaultTemplate={defaultTemplate}
            defaultDesign={config.defaultCardDesign}
            themeSnapshot={themeSnapshot}
            onClose={() => setCreating(false)}
            onCreated={(card) => {
              setCards((prev) => [{ ...card, contribution_count: 0 }, ...(prev ?? [])]);
              setCreating(false);
              setExpanded(card.id);
            }}
          />
        )}

        {/* Card list */}
        {cards === null ? (
          <div className="flex items-center justify-center py-16 text-brand-muted/50">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : cards.length === 0 && cardsFailed ? (
          <div className="rounded-2xl border border-dashed border-amber-300/30 py-14 text-center">
            <Gift className="w-7 h-7 mx-auto text-amber-300/70" />
            <p className="mt-3 font-sans text-sm text-brand-muted/80">
              We couldn’t load your cards — this doesn’t mean you have none.
            </p>
            <button
              onClick={reloadCards}
              className="mt-4 min-h-11 rounded-xl px-5 bg-white/[0.06] font-label uppercase tracking-luxe text-[10px] text-brand-fg"
            >
              Try again
            </button>
          </div>
        ) : cards.length === 0 && !creating ? (
          <CardsEmptyNote magic={magic} onCreate={() => setCreating(true)} />
        ) : (
          cards.map((card) => {
            const open = expanded === card.id;
            const published = card.status === 'published' || card.status === 'rendered';
            const isLanding = primaryCardId === card.public_id;
            const busy = busyCard === card.id;
            const delivery = describeDelivery({
              deliver_at: card.deliver_at ?? null,
              deliver_time_zone: card.deliver_time_zone ?? null,
              delivery_state: card.delivery_state ?? null,
              delivery_error: card.delivery_error ?? null,
              delivered_at: card.delivered_at ?? null,
            }, Date.now());
            const deliveryPending =
              delivery.kind === 'scheduled' || delivery.kind === 'waiting' || delivery.kind === 'retrying';
            return (
              <div key={card.id} className="rounded-2xl border border-white/10 bg-white/[0.02]">
                {/* Row header */}
                <button
                  onClick={() => setExpanded(open ? null : card.id)}
                  className="w-full flex flex-wrap items-center gap-3 px-5 py-4 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-serif text-base text-brand-fg truncate">{card.title}</p>
                    <p className="font-sans text-[10px] text-brand-muted/50">
                      {card.recipient_name ? `for ${card.recipient_name} · ` : ''}
                      {resolveCardTemplate(card.template).name} · {card.contribution_count ?? 0}{' '}
                      {(card.contribution_count ?? 0) === 1 ? 'contribution' : 'contributions'}
                      {isLanding ? ' · event landing' : ''}
                      {delivery.short ? ` · ${delivery.short}` : ''}
                    </p>
                  </div>
                  <StatusPill status={card.status} className="shrink-0" />
                </button>

                {open && (
                  <div className="border-t border-white/10 px-5 py-4 flex flex-col gap-4">
                    {/* Actions */}
                    <div className="flex flex-wrap items-center gap-2">
                      <CopyButton text={contributeUrl(card, origin)} label="Contribute link" />
                      <a
                        href={viewerPath(card.public_id)}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] px-3.5 py-1.5 font-label uppercase tracking-luxe text-[9px] text-brand-fg transition"
                      >
                        <ExternalLink className="w-3 h-3" /> View card
                      </a>
                      {published ? (
                        <button
                          onClick={() => doUnpublish(card)}
                          disabled={busy}
                          className="flex items-center gap-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] px-3.5 py-1.5 font-label uppercase tracking-luxe text-[9px] text-brand-fg transition disabled:opacity-40"
                        >
                          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <EyeOff className="w-3 h-3" />} Unpublish
                        </button>
                      ) : (
                        <button
                          onClick={() => doPublish(card)}
                          disabled={busy}
                          className="flex items-center gap-1.5 rounded-full bg-foil px-4 py-1.5 font-label uppercase tracking-luxe text-[9px] font-bold text-white glow-accent transition active:scale-[0.98] disabled:opacity-40"
                        >
                          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />} Publish
                        </button>
                      )}
                      {published && card.recipient_email && (
                        <button
                          onClick={() => doSendEmail(card, deliveryPending)}
                          disabled={busy}
                          className="flex items-center gap-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] px-3.5 py-1.5 font-label uppercase tracking-luxe text-[9px] text-brand-fg transition disabled:opacity-40"
                        >
                          {emailSentFor === card.id ? (
                            <><Check className="w-3 h-3 text-emerald-400" /> Sent</>
                          ) : (
                            <><Mail className="w-3 h-3" /> {deliveryPending ? 'Email now instead' : `Email ${card.recipient_name || 'recipient'}`}</>
                          )}
                        </button>
                      )}
                      {published && (
                        <button
                          onClick={() => setLanding(card, !isLanding)}
                          disabled={busy}
                          title="Send /e/ guests straight to this card"
                          className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-label uppercase tracking-luxe text-[9px] transition disabled:opacity-40 ${
                            isLanding
                              ? 'bg-accent/15 text-accent-2 ring-1 ring-accent/30'
                              : 'bg-white/[0.06] hover:bg-white/[0.12] text-brand-fg'
                          }`}
                        >
                          <Home className="w-3 h-3" /> {isLanding ? 'Event landing ✓' : 'Make event landing'}
                        </button>
                      )}
                      <button
                        onClick={() => doDelete(card)}
                        className="ml-auto flex items-center gap-1.5 rounded-full bg-white/[0.04] hover:bg-red-500/15 px-3 py-1.5 font-label uppercase tracking-luxe text-[9px] text-brand-muted/50 hover:text-red-400 transition"
                      >
                        <Trash2 className="w-3 h-3" /> Delete
                      </button>
                    </div>

                    {card.contribution_deadline && (
                      <p className="font-sans text-[10px] text-brand-muted/50">
                        Collecting until {new Date(card.contribution_deadline).toLocaleDateString()}
                      </p>
                    )}

                    {/* Scheduled delivery — the birthday-organiser step. */}
                    <DeliverySection
                      card={card}
                      canPublish={entitlements.cardsStandard}
                      onPatch={(patch) => patchCard(card.id, patch)}
                      onUpgrade={() => setUpgradeOpen(true)}
                    />

                    {/* How it arrives — opening, card style, email, colours.
                        Host-only; all changeable after publishing so a host
                        can fix the look without re-collecting. */}
                    <CardPresentationSection
                      presentation={normalizeCardPresentation(card.presentation)}
                      template={card.template}
                      defaultTemplate={defaultTemplate}
                      onChange={(patch) => setCardPresentation(card, patch)}
                      onTemplateChange={(id) => setCardTemplate(card, id)}
                      onPreview={() => setPreviewCardId(card.id)}
                      saving={savingPresentation.has(card.id)}
                      templateBusy={busyCard === card.id}
                      published={published}
                      eventAccent={normalizeCardTheme(card.theme)?.vars['--color-accent'] ?? null}
                      eventBg={normalizeCardTheme(card.theme)?.vars['--color-brand-bg'] ?? null}
                      idPrefix={`card-arrive-${card.id}`}
                      showpiece={
                        card.template === 'popup'
                          ? {
                              unlocked: showpieces.get(card.id) ?? null,
                              busy: unlockingCard === card.id,
                              onUnlock: () => void unlockCardShowpiece(card),
                            }
                          : undefined
                      }
                    />

                    {/* Keepsake film (deluxe MP4 render) — published cards only */}
                    {entitlements.cardsPremiumRender && published && (
                      <KeepsakeFilmSection card={card} onUpgrade={() => setUpgradeOpen(true)} />
                    )}

                    {/* Contributions */}
                    <ContributionsManager cardId={card.id} magic={magic} />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {(() => {
        const previewCard = previewCardId ? cards?.find((c) => c.id === previewCardId) : undefined;
        return previewCard ? (
          <CardPreviewModal
            card={previewCard}
            eventName={config.copy.fullName ?? null}
            popupKit={config.popupKit}
            onClose={closePreview}
            onUse={(picks) => applyPreviewPicks(previewCard, picks)}
          />
        ) : null;
      })()}

      {upgradeOpen && eventUuid && (
        <UpgradeModal eventUuid={eventUuid} currentTier={planTier} onClose={() => setUpgradeOpen(false)} />
      )}
    </div>
  );
}
