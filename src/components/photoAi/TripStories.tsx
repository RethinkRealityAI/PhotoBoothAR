/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The trip stories already written: read them on the map, hide one, change
 * its words. One map for its host (behind the Trip story switch), every map
 * for platform admins.
 */
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Eye, EyeOff, Loader2, Pencil } from 'lucide-react';
import Modal from '../ui/Modal';
import { BeamyNote } from '../magic/Magic';
import { editTripStory, fetchTripStories, type AdminTripStory } from '../../lib/photoAi/client';
import { finishStory, sameStory, STORY_LIMITS, storyHref, storyPages, type StoryDraft } from '../../lib/photoAi/adminEdit';
import { dayLabel } from '../../lib/photoAi/tripDays';
import { tabIndexForKey } from '../../lib/wizard/tabKeys';

const ACTION = 'pressable inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-4 font-sans text-[13px] font-medium text-brand-fg transition-colors hover:bg-white/[0.13] disabled:opacity-50';
const FIELD = 'mt-1.5 block w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2.5 font-sans text-[15px] leading-relaxed text-brand-fg outline-none transition-colors focus:border-[color:var(--color-accent)]/60';

function Words({ label, value, max, rows, onChange }: { label: string; value: string; max: number; rows?: number; onChange: (v: string) => void }) {
  return (
    <label className="block font-sans text-[13px] text-brand-muted">
      <span className="flex items-baseline justify-between gap-3">
        <span>{label}</span>
        <span className="text-xs tabular-nums opacity-70">{value.length} of {max}</span>
      </span>
      {rows
        ? <textarea rows={rows} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} className={`${FIELD} resize-none`} />
        : <input type="text" maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} className={`${FIELD} min-h-11`} />}
    </label>
  );
}

/** One page of the diary at a time, so the editor never becomes a scroll. */
function StoryEditor({ story, onClose, onSaved }: { story: AdminTripStory; onClose: () => void; onSaved: (d: StoryDraft) => void }) {
  const before: StoryDraft = { title: story.title, body: story.body };
  const [draft, setDraft] = useState<StoryDraft>(before);
  const [page, setPage] = useState('opening');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pages = storyPages(draft.body);
  const at = Math.max(0, pages.findIndex((p) => p.id === page));
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const uid = useId();

  const body = (patch: Partial<StoryDraft['body']>) => { setProblem(null); setDraft((d) => ({ ...d, body: { ...d.body, ...patch } })); };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = tabIndexForKey(e.key, at, pages.length);
    if (next === null) return;
    e.preventDefault();
    setPage(pages[next].id);
    tabs.current[next]?.focus();
  };
  const save = async () => {
    const done = finishStory(draft);
    if (done.ok === false) { setPage(done.page); setProblem(done.problem); return; }
    setSaving(true);
    setProblem(null);
    const ok = await editTripStory(story.mapId, story.day, done.value);
    setSaving(false);
    if (ok) onSaved(done.value);
    else setProblem('That did not save. Your words are still here, try again.');
  };
  const stop = pages[at].stop;

  return createPortal(
    <div data-platform data-surface="night">
      <Modal title={dayLabel(story.day)} onClose={onClose} dismissOnScrim={false} maxWidthClass="max-w-xl" zClass="z-[80]">
        <div role="tablist" aria-label="Parts of the story" onKeyDown={onKey} className="mb-4 flex flex-wrap gap-1.5">
          {pages.map((p, i) => (
            <button
              key={p.id}
              ref={(el) => { tabs.current[i] = el; }}
              type="button"
              role="tab"
              id={`${uid}-${p.id}`}
              aria-controls={`${uid}-panel`}
              aria-selected={i === at}
              tabIndex={i === at ? 0 : -1}
              onClick={() => setPage(p.id)}
              className={`min-h-11 max-w-full truncate rounded-full px-3.5 font-sans text-[13px] font-medium transition-colors ${i === at ? 'bg-white text-[#1C1A4C]' : 'bg-white/[0.08] text-brand-fg hover:bg-white/[0.14]'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-${pages[at].id}`} className="flex min-h-[210px] flex-col gap-4">
          {pages[at].id === 'opening' && (
            <>
              <Words label="Title" value={draft.title} max={STORY_LIMITS.title} onChange={(v) => { setProblem(null); setDraft((d) => ({ ...d, title: v })); }} />
              <Words label="How the day begins" value={draft.body.intro} max={STORY_LIMITS.intro} rows={4} onChange={(v) => body({ intro: v })} />
            </>
          )}
          {stop !== null && (
            <Words
              label={`At ${pages[at].label}, ${draft.body.stops[stop].postIds.length} photo${draft.body.stops[stop].postIds.length === 1 ? '' : 's'}`}
              value={draft.body.stops[stop].text}
              max={STORY_LIMITS.stop}
              rows={6}
              onChange={(v) => body({ stops: draft.body.stops.map((s, i) => (i === stop ? { ...s, text: v } : s)) })}
            />
          )}
          {pages[at].id === 'closing' && (
            <Words label="How the day ends" value={draft.body.closing} max={STORY_LIMITS.closing} rows={4} onChange={(v) => body({ closing: v })} />
          )}
        </div>
        {problem && <p role="alert" className="mt-3 font-sans text-[13px] text-amber-300">{problem}</p>}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-48 font-sans text-xs text-brand-muted/80">Once you change a story, Beamwall leaves it as you wrote it.</p>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || sameStory(before, draft)}
            className="pressable inline-flex min-h-11 items-center gap-2 rounded-full bg-foil px-6 font-sans text-sm font-semibold text-[color:var(--on-accent)] glow-accent disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />}{saving ? 'Saving' : 'Save story'}
          </button>
        </div>
      </Modal>
    </div>,
    document.body,
  );
}

function StoryRow({ story, map, onChange, onEdit }: { story: AdminTripStory; map?: string; onChange: (patch: Partial<AdminTripStory>) => void; onEdit: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const flip = async () => {
    setBusy(true);
    setFailed(false);
    const ok = await editTripStory(story.mapId, story.day, { hidden: !story.hidden });
    setBusy(false);
    if (ok) onChange({ hidden: !story.hidden });
    else setFailed(true);
  };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-2xl border border-white/10 bg-white/[0.05] p-3 pl-4">
      <div className={`min-w-0 flex-1 basis-56 ${story.hidden ? 'opacity-60' : ''}`}>
        <p className="font-sans text-xs text-brand-muted/90">
          {map && <span className="font-medium text-brand-fg">{map}, </span>}
          {dayLabel(story.day)}, {story.photoCount} photos{story.edited ? ', edited' : ''}{story.hidden ? ', hidden' : ''}
        </p>
        <p className="mt-0.5 break-words font-sans text-[15px] font-semibold leading-snug text-brand-fg">{story.title}</p>
        {failed && <p role="alert" className="mt-1 font-sans text-[13px] text-amber-300">That did not save. Nothing changed.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={ACTION} disabled={busy} onClick={() => void flip()}>
          {story.hidden ? <Eye className="h-4 w-4" aria-hidden /> : <EyeOff className="h-4 w-4" aria-hidden />}{story.hidden ? 'Show' : 'Hide'}
        </button>
        <button type="button" className={ACTION} onClick={onEdit}><Pencil className="h-4 w-4" aria-hidden />Edit</button>
        <a href={storyHref(story.mapId, story.day)} target="_blank" rel="noopener noreferrer" className={ACTION}>Open<ArrowUpRight className="h-4 w-4" aria-hidden /></a>
      </div>
    </li>
  );
}

export default function TripStories({ mapSlug, mapName }: {
  /** One map, or null for every map (platform admins). */
  mapSlug: string | null;
  /** Names a map in the platform's list. */
  mapName?: (slug: string) => string;
}) {
  const [stories, setStories] = useState<AdminTripStory[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<AdminTripStory | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const rows = await fetchTripStories(mapSlug);
    if (rows === null) setFailed(true);
    else setStories(rows);
  }, [mapSlug]);
  useEffect(() => { void load(); }, [load]);

  const patch = (s: AdminTripStory, p: Partial<AdminTripStory>) =>
    setStories((all) => all?.map((x) => (x.mapId === s.mapId && x.day === s.day ? { ...x, ...p } : x)) ?? null);

  if (stories === null) {
    return failed ? (
      <p role="alert" className="flex flex-wrap items-center gap-3 font-sans text-[13px] text-amber-300">
        The stories did not load. <button type="button" className={ACTION} onClick={() => void load()}>Try again</button>
      </p>
    ) : <div className="h-16 animate-pulse rounded-2xl bg-white/[0.06]" role="status" aria-label="Loading the stories" />;
  }
  if (stories.length === 0) {
    return (
      <BeamyNote
        size="sm"
        layout="row"
        className="py-2 text-brand-fg"
        title="No stories yet"
        body="The first one is written when someone opens the map and taps Trip story on a day with three photos or more."
      />
    );
  }
  return (
    <>
      <ul className={`grid gap-2 ${mapSlug === null ? 'xl:grid-cols-2' : ''}`}>
        {stories.map((s) => (
          <StoryRow key={`${s.mapId}:${s.day}`} story={s} map={mapName?.(s.mapId)} onChange={(p) => patch(s, p)} onEdit={() => setEditing(s)} />
        ))}
      </ul>
      {editing && (
        <StoryEditor
          key={`${editing.mapId}:${editing.day}`}
          story={editing}
          onClose={() => setEditing(null)}
          onSaved={(d) => { patch(editing, { ...d, edited: true }); setEditing(null); }}
        />
      )}
    </>
  );
}
