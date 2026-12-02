/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Challenges admin — full CRUD for gala engagement challenges.
 * Uses db.fetchChallenges / createChallenge / updateChallenge / deleteChallenge.
 */
import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import {
  Plus, Pencil, Trash2, Check, X, RefreshCw,
  ChevronUp, ChevronDown, ToggleLeft, ToggleRight,
  Sparkles, ImagePlus, Loader2, ScanEye,
} from 'lucide-react';
import EventBackground from '../ui/EventBackground';
import {
  fetchChallenges,
  fetchChallengeCheckStats,
  createChallenge,
  updateChallenge,
  deleteChallenge,
  uploadAsset,
} from '../../lib/db';
import { normalizeValidation } from '../../lib/challengeValidation';
import { formatCheckStats, summarizeChallengeChecks, type ChallengeCheckStats } from '../../lib/challengeChecks';
import { useEvent } from '../../events/EventContext';
import { useStudioBase } from './studioBase';
import { themeMagic } from '../magic/Magic';
import { ChallengesEmptyNote } from '../magic/moments/hostEvent';
import type { Challenge } from '../../types';

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

/** Same idiom as Moderation.tsx — ms since the stamp, divided into seconds. */
function timeAgo(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return `${Math.round(diff)}s ago`;
  if (diff < 3600) return `${Math.round(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

/** AI photo-check verdicts for the event, per challenge id. `failed` = the
 *  read itself failed — rendered as "unavailable", never as zero checks. */
interface CheckSummary {
  stats: Record<string, ChallengeCheckStats>;
  failed: boolean;
}

/* ------------------------------------------------------------------ */
/* Inline edit form                                                      */
/* ------------------------------------------------------------------ */

interface EditFormProps {
  /** Event slug — the reference image uploads into THIS event's folder. */
  eventId: string;
  initial: Partial<Challenge>;
  onSave: (patch: Partial<Challenge>) => Promise<void>;
  onCancel: () => void;
  saving: boolean;
}

function EditForm({ eventId, initial, onSave, onCancel, saving }: EditFormProps) {
  const [emoji, setEmoji] = useState(initial.emoji ?? '✨');
  const [title, setTitle] = useState(initial.title ?? '');
  const [description, setDescription] = useState(initial.description ?? '');
  const [points, setPoints] = useState(String(initial.points ?? 10));
  const [active, setActive] = useState(initial.active ?? true);
  // AI photo check (challenges.validation jsonb).
  const [checkOn, setCheckOn] = useState(initial.validation?.enabled ?? false);
  const [checkPrompt, setCheckPrompt] = useState(initial.validation?.prompt ?? '');
  const [refUrl, setRefUrl] = useState(initial.validation?.referenceImageUrl ?? '');
  const [refUploading, setRefUploading] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { titleRef.current?.focus(); }, []);

  const onPickRef = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-picking the same file
    if (!file) return;
    setRefUploading(true);
    const url = await uploadAsset(eventId, file, `challenge-ref-${Date.now()}`);
    if (url) setRefUrl(url);
    setRefUploading(false);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pts = parseInt(points, 10);
    await onSave({
      emoji: emoji.trim() || '✨',
      title: title.trim(),
      description: description.trim() || null,
      points: isNaN(pts) ? 10 : pts,
      active,
      // null when off / no prompt — the executor and edge fn read null as "no check".
      validation: normalizeValidation({ enabled: checkOn, prompt: checkPrompt, referenceImageUrl: refUrl }),
    } as Partial<Challenge>);
  };

  const inputCls = 'w-full bg-white/5 border border-gold-400/20 focus:border-gold-400/60 rounded-xl px-3 py-2 text-sm text-ivory placeholder-white/20 outline-none transition-colors';

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 p-4 glass rounded-2xl border border-gold-400/25 animate-rise-in">
      <div className="flex gap-2">
        <input
          value={emoji}
          onChange={(e) => setEmoji(e.target.value)}
          maxLength={4}
          placeholder="✨"
          className="w-16 text-center text-xl bg-white/5 border border-gold-400/20 focus:border-gold-400/60 rounded-xl py-2 outline-none transition-colors"
        />
        <input
          ref={titleRef}
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Challenge title"
          className={`flex-1 ${inputCls}`}
        />
      </div>
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Description (optional)"
        rows={2}
        className={`${inputCls} resize-none`}
      />

      {/* AI photo check — validates each guest's photo against a requirement. */}
      <div className="rounded-xl border border-gold-400/15 bg-white/[0.02] flex flex-col">
        <button
          type="button"
          onClick={() => setCheckOn((v) => !v)}
          className="flex items-center justify-between gap-2 px-3 py-2.5 text-left"
        >
          <span className="flex items-center gap-2 min-w-0">
            <ScanEye className={`w-4 h-4 shrink-0 ${checkOn ? 'text-gold-300' : 'text-champagne/40'}`} />
            <span className="flex flex-col">
              <span className="font-label uppercase tracking-widest text-[9px] text-champagne/60">AI photo check</span>
              <span className="text-[10px] text-champagne/40 leading-tight">Verify each guest photo matches</span>
            </span>
          </span>
          <span
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-label uppercase tracking-widest transition-colors shrink-0 ${
              checkOn ? 'bg-emerald-500/20 text-emerald-400' : 'glass text-champagne/40'
            }`}
          >
            {checkOn ? <ToggleRight className="w-3.5 h-3.5" /> : <ToggleLeft className="w-3.5 h-3.5" />}
            {checkOn ? 'On' : 'Off'}
          </span>
        </button>

        {checkOn && (
          <div className="flex flex-col gap-2.5 px-3 pb-3 animate-rise-in">
            <div className="flex flex-col gap-1">
              <label className="font-label uppercase tracking-widest text-[9px] text-champagne/50">
                What must the photo contain?
              </label>
              <textarea
                value={checkPrompt}
                onChange={(e) => setCheckPrompt(e.target.value)}
                placeholder="e.g. At least one person clearly wearing something red"
                rows={2}
                className={`${inputCls} resize-none`}
              />
              <p className="text-[10px] text-champagne/40 leading-relaxed">
                The AI checks each guest photo against this before it counts. Guests who don't match can retake or post without the challenge.
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="font-label uppercase tracking-widest text-[9px] text-champagne/50">
                Reference image (optional)
              </label>
              <input ref={refInputRef} type="file" accept="image/*" onChange={onPickRef} className="hidden" />
              {refUrl ? (
                <div className="flex items-center gap-3">
                  <img src={refUrl} alt="Reference" className="w-14 h-14 rounded-lg object-cover border border-gold-400/25" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] text-champagne/50 leading-tight">The AI compares each photo to this image.</p>
                    <button
                      type="button"
                      onClick={() => setRefUrl('')}
                      className="mt-1 flex items-center gap-1 text-[10px] text-red-400/80 hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" /> Remove
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => refInputRef.current?.click()}
                  disabled={refUploading}
                  className="flex items-center gap-2 self-start px-3 py-2 glass rounded-xl text-[11px] text-champagne/60 hover:text-gold-300 border border-gold-400/15 transition-colors disabled:opacity-40"
                >
                  {refUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                  {refUploading ? 'Uploading…' : 'Upload a reference'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="flex gap-3 items-center">
        <div className="flex-1 flex items-center gap-2">
          <label className="font-label uppercase tracking-widest text-[9px] text-champagne/50 shrink-0">Points</label>
          <input
            type="number"
            min={1}
            max={9999}
            value={points}
            onChange={(e) => setPoints(e.target.value)}
            className="w-20 bg-white/5 border border-gold-400/20 focus:border-gold-400/60 rounded-xl px-3 py-1.5 text-sm text-ivory outline-none transition-colors text-center"
          />
        </div>
        <button
          type="button"
          onClick={() => setActive((v) => !v)}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-label uppercase tracking-widest transition-colors ${
            active ? 'bg-emerald-500/20 text-emerald-400' : 'glass text-champagne/40'
          }`}
        >
          {active ? <ToggleRight className="w-3.5 h-3.5" /> : <ToggleLeft className="w-3.5 h-3.5" />}
          {active ? 'Active' : 'Inactive'}
        </button>
      </div>
      <div className="flex gap-2 pt-1">
        <button
          type="submit"
          disabled={saving || !title.trim()}
          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-foil text-noir-900 font-bold text-[11px] font-label uppercase tracking-widest rounded-xl glow-accent hover:scale-[1.02] transition-transform disabled:opacity-40"
        >
          <Check className="w-3.5 h-3.5" />
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2.5 glass rounded-xl text-champagne/50 hover:text-ivory text-[11px] font-label uppercase tracking-widest transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Challenge row                                                         */
/* ------------------------------------------------------------------ */

interface RowProps {
  challenge: Challenge;
  index: number;
  total: number;
  onEdit: () => void;
  onDelete: () => void;
  onMove: (dir: -1 | 1) => void;
  onToggleActive: () => void;
  busy: boolean;
  confirmDelete: boolean;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
  /** null = no verdict rows for this challenge (or stats not loaded yet). */
  checkStats: ChallengeCheckStats | null;
  /** The stats read failed — say so instead of showing nothing. */
  checksFailed: boolean;
  /** Host platform (/host/…): 44px controls that wrap under the text on a
   *  phone. Legacy /admin keeps its compact row byte-for-byte. */
  platform: boolean;
}

function ChallengeRow({
  challenge, index, total, onEdit, onDelete, onMove,
  onToggleActive, busy, confirmDelete, onConfirmDelete, onCancelDelete,
  checkStats, checksFailed, platform,
}: RowProps) {
  // Platform rows: every control is a 44px target (they measured 22-28px).
  const hit = platform ? ' min-h-11 min-w-11 inline-flex items-center justify-center' : '';
  const [showFails, setShowFails] = useState(false);
  const hasCheck = challenge.validation?.enabled === true;
  const recentFails = checkStats?.recentFails ?? [];
  return (
    <div
      className={`flex items-start gap-3 p-4 rounded-2xl border transition-all duration-200${platform ? ' flex-wrap sm:flex-nowrap' : ''} ${
        challenge.active
          ? 'glass border-gold-400/20'
          : 'border-white/6 bg-noir-800/25 opacity-60'
      }`}
    >
      {/* Emoji */}
      <span className="text-2xl shrink-0 mt-0.5">{challenge.emoji}</span>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-sans text-sm text-ivory font-medium leading-tight">{challenge.title}</p>
          <span className="font-label uppercase tracking-widest text-[11px] px-2 py-0.5 rounded-full bg-gold-400/15 text-gold-300">
            {challenge.points} pts
          </span>
          {!challenge.active && (
            <span className="font-label uppercase tracking-widest text-[11px] px-2 py-0.5 rounded-full bg-noir-700 text-champagne/30">
              Inactive
            </span>
          )}
          {hasCheck && (
            <span
              title={challenge.validation?.prompt}
              className="inline-flex items-center gap-1 font-label uppercase tracking-widest text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300"
            >
              <ScanEye className="w-2.5 h-2.5" /> AI check
            </span>
          )}
          {/* Verdict counts (challenge_checks): a failed read says so; a
              validating challenge with no rows yet is "No checks yet", never
              "0 checked". */}
          {hasCheck && checksFailed && (
            <span className="font-sans text-[11px] text-amber-300/80">Check stats unavailable</span>
          )}
          {hasCheck && !checksFailed && (
            <span className="font-sans text-[11px] text-champagne/50">
              {checkStats ? formatCheckStats(checkStats) : 'No checks yet'}
            </span>
          )}
        </div>
        {challenge.description && (
          <p className="font-sans text-[11px] text-champagne/50 mt-0.5 leading-relaxed line-clamp-2">
            {challenge.description}
          </p>
        )}
        {recentFails.length > 0 && (
          <div className="mt-1">
            <button
              type="button"
              onClick={() => setShowFails((v) => !v)}
              aria-expanded={showFails}
              className="min-h-11 -ml-1 px-1 inline-flex items-center gap-1 font-label uppercase tracking-widest text-[11px] text-champagne/50 hover:text-gold-300 transition-colors"
            >
              {showFails ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              Recent fail reasons ({recentFails.length})
            </button>
            {showFails && (
              <ul className="flex flex-col gap-1 pb-1 animate-rise-in">
                {recentFails.map((f, i) => (
                  <li key={`${f.at}-${i}`} className="font-sans text-[11px] text-champagne/60 leading-snug">
                    {f.reason} <span className="text-champagne/35">· {timeAgo(f.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Controls */}
      <div className={`flex items-center gap-1 shrink-0${platform ? ' w-full sm:w-auto justify-end' : ''}`}>
        {/* Reorder */}
        <div className={platform ? 'flex' : 'flex flex-col'}>
          <button
            onClick={() => onMove(-1)}
            disabled={busy || index === 0}
            className={`p-1 text-champagne/30 hover:text-gold-300 disabled:opacity-20 transition-colors${hit}`}
            title="Move up"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onMove(1)}
            disabled={busy || index === total - 1}
            className={`p-1 text-champagne/30 hover:text-gold-300 disabled:opacity-20 transition-colors${hit}`}
            title="Move down"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Active toggle */}
        <button
          onClick={onToggleActive}
          disabled={busy}
          title={challenge.active ? 'Deactivate' : 'Activate'}
          className={`p-1.5 rounded-lg transition-colors${hit} ${challenge.active ? 'text-emerald-400 bg-emerald-500/15 hover:bg-emerald-500/25' : 'text-champagne/30 glass hover:text-emerald-400'}`}
        >
          {challenge.active ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
        </button>

        {/* Edit */}
        <button
          onClick={onEdit}
          disabled={busy}
          title="Edit"
          className={`p-1.5 glass rounded-lg text-champagne/40 hover:text-gold-300 transition-colors${hit}`}
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>

        {/* Delete */}
        {confirmDelete ? (
          <div className="flex gap-0.5">
            <button
              onClick={onDelete}
              disabled={busy}
              className={`p-1.5 rounded-lg bg-red-500/25 text-red-400 hover:bg-red-500/40 transition-colors${hit}`}
              title="Confirm delete"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onCancelDelete}
              title="Keep it"
              className={`p-1.5 glass rounded-lg text-champagne/40 hover:text-ivory transition-colors${hit}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            onClick={onConfirmDelete}
            disabled={busy}
            title="Delete"
            className={`p-1.5 glass rounded-lg text-champagne/30 hover:text-red-400 transition-colors disabled:opacity-30${hit}`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main Challenges                                                       */
/* ------------------------------------------------------------------ */

export default function Challenges() {
  const { eventId, config } = useEvent();
  const platform = useStudioBase().startsWith('/host/');
  const magic = useMemo(() => themeMagic(config.theme, config.accentHexes), [config.theme, config.accentHexes]);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);   // null = none, 'new' = add form
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // AI photo-check verdicts (read-only; null until the first load resolves).
  const [checks, setChecks] = useState<CheckSummary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    // fetchChallengeCheckStats never throws — a failed read comes back as
    // { rows: [], failed: true } and is rendered as "unavailable" per row.
    const [data, checkRes] = await Promise.all([fetchChallenges(eventId), fetchChallengeCheckStats(eventId)]);
    setChallenges(data);
    setChecks({ stats: summarizeChallengeChecks(checkRes.rows), failed: checkRes.failed });
    setLoading(false);
  }, [eventId]);

  useEffect(() => { load(); }, [load]);

  /* Save new */
  const handleCreate = async (patch: Partial<Challenge>) => {
    setSavingId('new');
    const next = challenges.length > 0
      ? Math.max(...challenges.map((c) => c.sort_order)) + 1
      : 0;
    const created = await createChallenge(eventId, { ...patch, sort_order: next });
    if (created) {
      setChallenges((prev) => [...prev, created]);
      setEditingId(null);
    }
    setSavingId(null);
  };

  /* Save edit */
  const handleUpdate = async (id: string, patch: Partial<Challenge>) => {
    setSavingId(id);
    const ok = await updateChallenge(eventId, id, patch);
    if (ok) {
      setChallenges((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
      setEditingId(null);
    }
    setSavingId(null);
  };

  /* Delete */
  const handleDelete = async (id: string) => {
    setSavingId(id);
    const ok = await deleteChallenge(eventId, id);
    if (ok) {
      setChallenges((prev) => prev.filter((c) => c.id !== id));
      setConfirmDeleteId(null);
    }
    setSavingId(null);
  };

  /* Toggle active */
  const handleToggleActive = async (c: Challenge) => {
    setSavingId(c.id);
    const ok = await updateChallenge(eventId, c.id, { active: !c.active });
    if (ok) setChallenges((prev) => prev.map((x) => (x.id === c.id ? { ...x, active: !x.active } : x)));
    setSavingId(null);
  };

  /* Reorder via sort_order */
  const handleMove = async (index: number, dir: -1 | 1) => {
    const next = [...challenges];
    const swapIndex = index + dir;
    if (swapIndex < 0 || swapIndex >= next.length) return;
    // Swap sort_order values
    const aOrder = next[index].sort_order;
    const bOrder = next[swapIndex].sort_order;
    const a = { ...next[index], sort_order: bOrder };
    const b = { ...next[swapIndex], sort_order: aOrder };
    next[index] = a;
    next[swapIndex] = b;
    // Sort by sort_order so display matches
    next.sort((x, y) => x.sort_order - y.sort_order || x.created_at.localeCompare(y.created_at));
    setChallenges(next);
    // Persist both
    await Promise.all([
      updateChallenge(eventId, a.id, { sort_order: a.sort_order }),
      updateChallenge(eventId, b.id, { sort_order: b.sort_order }),
    ]);
  };

  const active = challenges.filter((c) => c.active).length;

  return (
    <div className="absolute inset-0 overflow-y-auto hide-scrollbar">
      <EventBackground density={24} />
      <div className="relative z-10 p-6 md:p-8 flex flex-col gap-6 max-w-2xl mx-auto">

        {/* Header */}
        <header className="flex items-center justify-between animate-rise-in">
          <div>
            {/* Platform: "AR Studio" named a paid add-on (same swap as Settings). */}
            {platform ? (
              <p className="font-label uppercase tracking-luxe text-[11px] text-champagne/50 mb-1">Your event</p>
            ) : (
              <p className="font-label uppercase tracking-luxe text-[9px] text-champagne/40 mb-1">AR Studio</p>
            )}
            <h1 className="font-serif italic text-3xl text-foil-static">Challenges</h1>
            <p className="font-sans text-xs text-champagne/45 mt-1">
              {loading
                ? 'Loading…'
                : platform
                  ? `${challenges.length} challenge${challenges.length === 1 ? '' : 's'} · ${active} active`
                  : `${challenges.length} challenges · ${active} active`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={load}
              disabled={loading}
              aria-label="Refresh challenges"
              className={`p-2 glass rounded-xl text-champagne/40 hover:text-gold-300 transition-colors disabled:opacity-30${platform ? ' min-h-11 min-w-11 flex items-center justify-center' : ''}`}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => setEditingId((v) => (v === 'new' ? null : 'new'))}
              disabled={editingId === 'new'}
              className={`flex items-center gap-2 px-4 py-2 bg-foil text-noir-900 font-bold text-xs font-label uppercase tracking-widest rounded-xl glow-accent hover:scale-[1.02] transition-transform disabled:opacity-50${platform ? ' min-h-11' : ''}`}
            >
              <Plus className="w-4 h-4" /> Add
            </button>
          </div>
        </header>

        {/* Add form */}
        {editingId === 'new' && (
          <EditForm
            eventId={eventId}
            initial={{ emoji: '✨', title: '', points: 10, active: true }}
            onSave={handleCreate}
            onCancel={() => setEditingId(null)}
            saving={savingId === 'new'}
          />
        )}

        {/* List */}
        {loading ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-20 glass rounded-2xl border border-gold-400/10 animate-pulse" />
            ))}
          </div>
        ) : challenges.length === 0 && platform ? (
          // While the add form is open Beamy steps aside (the form is the next step).
          editingId === 'new' ? null : <ChallengesEmptyNote magic={magic} onAdd={() => setEditingId('new')} />
        ) : challenges.length === 0 ? (
          <div className="glass rounded-2xl border border-gold-400/10 p-16 text-center">
            <p className="font-serif italic text-2xl text-foil-static mb-2">No challenges yet</p>
            <p className="font-sans text-sm text-champagne/40 mb-6">
              Add engagement challenges guests can complete at the booth.
            </p>
            <button
              onClick={() => setEditingId('new')}
              className="px-6 py-3 bg-foil text-noir-900 font-bold text-xs font-label uppercase tracking-widest rounded-xl glow-accent"
            >
              Add First Challenge
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {challenges.map((c, i) =>
              editingId === c.id ? (
                <EditForm
                  eventId={eventId}
                  key={c.id}
                  initial={c}
                  onSave={(patch) => handleUpdate(c.id, patch)}
                  onCancel={() => setEditingId(null)}
                  saving={savingId === c.id}
                />
              ) : (
                <ChallengeRow
                  key={c.id}
                  challenge={c}
                  index={i}
                  total={challenges.length}
                  onEdit={() => setEditingId(c.id)}
                  onDelete={() => handleDelete(c.id)}
                  onMove={(dir) => handleMove(i, dir)}
                  onToggleActive={() => handleToggleActive(c)}
                  busy={savingId === c.id}
                  confirmDelete={confirmDeleteId === c.id}
                  onConfirmDelete={() => setConfirmDeleteId(c.id)}
                  onCancelDelete={() => setConfirmDeleteId(null)}
                  checkStats={checks?.stats[c.id] ?? null}
                  checksFailed={checks?.failed === true}
                  platform={platform}
                />
              )
            )}
          </div>
        )}

        <div className="h-6" />
      </div>
    </div>
  );
}
