/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * WallSaveSheet — "Save photos" on the live wall (platform walls only), and
 * SaveSheet, the same sheet for a page without an event around it (the
 * Wanderwall map): the caller says what to call things.
 *
 * Pick many photos and clips off the wall, or all of them, and keep them in
 * one go: Save to Photos through the share sheet on a phone (small picks), or
 * one zip. Every rule is lib/wallSave (tested); the bytes go through
 * lib/bulkSave, the same engine as "Save all" on My Photos.
 *
 * Flow: select → collecting (real progress, cancellable) → ready (a FRESH tap
 * hands the files over, because share() needs the tap's activation and a
 * venue-wifi fetch outlives it) → the next part collects by itself → done.
 * A big pick is split into parts so a phone never holds a whole wedding in
 * memory; each part is its own zip and its own tap.
 *
 * A dialog (useDialog → aria-modal): the wall's keyboard paging stands down
 * while it is open, and Escape closes it.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, CheckCheck, Download, Play, Share2, X } from 'lucide-react';
import type { Post } from '../../types';
import { useDialog } from '../../lib/useDialog';
import { haptic } from '../../lib/haptics';
import {
  archiveOf, canShareFiles, collectFiles, downloadBlob, shareFiles,
  type CollectedFile, type CollectFailure,
} from '../../lib/bulkSave';
import { formatBytes } from '../../lib/keepsake';
import { shareableVideo } from '../../lib/mp4Export';
import { isIos } from '../../lib/pwa/install';
import {
  allShownSelected, filterCounts, filterPosts, partArchiveName, partBudget, pickedPosts,
  pickSummary, saveButtonLabel, shareFits, splitIntoParts, toggleAllShown, toggleId, visibleFilters,
  type WallSaveFilter,
} from '../../lib/wallSave';
import { BeamyLoader, BeamyNote, MagicCelebration, MagicScope, themeMagic, type KitMagic } from '../magic/Magic';
import { useEvent } from '../../events/EventContext';
import { useStore } from '../../store';

const px = (n: number) => ({ fontSize: `calc(${n}px * var(--wall-scale, 1))` });

/** Tiles drawn at first; "Show more" adds this many again. Keeps a 500-photo
 *  wall from mounting 500 media elements on a phone. */
const PAGE = 120;

const FILTER_LABEL: Record<WallSaveFilter, string> = {
  all: 'All', mine: 'Mine', photos: 'Photos', videos: 'Videos',
};

type Phase = 'select' | 'collecting' | 'ready' | 'done';

/** What the sheet needs to know about a photo or clip. */
export type SaveablePhoto = Pick<Post, 'id' | 'image_url' | 'media_type' | 'guest_name' | 'created_at'>;

interface Props {
  posts: readonly SaveablePhoto[];
  /** This device's own post ids (the Mine chip). */
  mineIds: ReadonlySet<string>;
  /** Ids to open with already picked (search results, or Mine). */
  preselect?: readonly string[];
  initialFilter?: WallSaveFilter;
  viewportWidth: number;
  onClose: () => void;
}

export default function WallSaveSheet(props: Props) {
  const { config } = useEvent();
  const copy = useStore((s) => s.copy);
  const magic = useMemo(() => themeMagic(config.theme, config.accentHexes), [config.theme, config.accentHexes]);
  return <SaveSheet {...props} magic={magic} filePrefix={config.copy.filePrefix} shareTitle={copy.momentTitle} from="wall" archive="wall" />;
}

export function SaveSheet({ posts, mineIds, preselect, initialFilter = 'all', viewportWidth, onClose, magic, filePrefix, shareTitle, from, archive, picture, onSaved }: Props & {
  magic: KitMagic;
  /** What saved files are called. */
  filePrefix: string;
  /** Title for the share sheet. */
  shareTitle: string;
  /** Where the photos come from: "Back to the {from}". */
  from: string;
  /** Last word of the .zip's name. */
  archive: string;
  /** Draws a photo's tile; the photo itself when left out. */
  picture?: (p: SaveablePhoto) => ReactNode;
  /** Told how many were saved, once the last part is handed over. */
  onSaved?: (count: number) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const { panelRef, dialogProps } = useDialog<HTMLDivElement>(onClose, `Save photos from the ${from}`);

  const [filter, setFilter] = useState<WallSaveFilter>(initialFilter);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(preselect ?? []));
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => { setLimit(PAGE); }, [filter]);

  const counts = useMemo(() => filterCounts(posts, mineIds), [posts, mineIds]);
  const shown = useMemo(() => filterPosts(posts, filter, mineIds), [posts, filter, mineIds]);
  const picked = useMemo(() => pickedPosts(posts, selected), [posts, selected]);
  const allOn = allShownSelected(shown, selected);
  const chips = visibleFilters(counts);

  // ── Saving ──
  const [phase, setPhase] = useState<Phase>('select');
  const [parts, setParts] = useState<SaveablePhoto[][]>([]);
  const [partIndex, setPartIndex] = useState(0);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [files, setFiles] = useState<CollectedFile[]>([]);
  const [failures, setFailures] = useState<CollectFailure[]>([]);
  const [bytes, setBytes] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const [celebrate, setCelebrate] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const shareable = useMemo(() => canShareFiles(), []);
  const ios = useMemo(
    () => typeof navigator !== 'undefined' && isIos(navigator.userAgent, navigator.maxTouchPoints ?? 0),
    [],
  );

  const collectPart = useCallback(async (all: SaveablePhoto[][], index: number) => {
    const part = all[index];
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setPartIndex(index);
    setFiles([]);
    setFailures([]);
    setBytes(0);
    setNote(null);
    setProgress({ done: 0, total: part.length });
    setPhase('collecting');
    try {
      const res = await collectFiles(
        part.map((p) => ({
          id: p.id,
          url: p.image_url,
          kind: p.media_type === 'video' ? 'video' as const : 'image' as const,
          createdAt: Date.parse(p.created_at),
        })),
        {
          filePrefix,
          prepareVideo: shareableVideo,
          signal: ctrl.signal,
          onProgress: (done, total) => setProgress({ done, total }),
        },
      );
      if (ctrl.signal.aborted) return;
      if (res.files.length === 0) {
        setPhase('select');
        setNote('We couldn’t download any of those. This is usually the venue’s wifi, so try again in a moment.');
        return;
      }
      setFiles(res.files);
      setFailures(res.failures);
      setBytes(res.totalBytes);
      setPhase('ready');
      haptic('success');
    } catch (err) {
      // ArchiveTooBigError (or anything unexpected): nothing was saved.
      console.error('[WallSaveSheet] collect failed', err);
      if (ctrl.signal.aborted) return;
      setPhase('select');
      setNote('That’s more than this browser can hold at once. Pick fewer and save them in a few goes.');
    }
  }, [filePrefix]);

  const start = useCallback(() => {
    if (picked.length === 0) return;
    haptic('tap');
    const all = splitIntoParts(picked, partBudget(viewportWidth));
    setParts(all);
    setSavedCount(0);
    void collectPart(all, 0);
  }, [picked, viewportWidth, collectPart]);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setFiles([]);
    setPhase('select');
  }, []);

  /** A part was handed over: on to the next part, or done. */
  const partSaved = useCallback(() => {
    const total = savedCount + files.length;
    setSavedCount(total);
    setFiles([]); // let the bytes go before the next part fills memory
    if (partIndex + 1 < parts.length) {
      void collectPart(parts, partIndex + 1);
      return;
    }
    onSaved?.(total);
    setPhase('done');
    setCelebrate((n) => n + 1);
    haptic('success');
  }, [savedCount, files.length, partIndex, parts, collectPart, onSaved]);

  const doShare = useCallback(async () => {
    haptic('tap');
    const out = await shareFiles(files, { title: shareTitle });
    if (out === 'shared') { partSaved(); return; }
    if (out === 'cancelled') return;
    setNote('Your phone wouldn’t take them that way. The download below still works.');
  }, [files, shareTitle, partSaved]);

  const doDownload = useCallback(() => {
    haptic('tap');
    try {
      if (files.length === 1) {
        const f = files[0];
        downloadBlob(new Blob([f.bytes.slice()], { type: f.type }), f.name);
      } else {
        downloadBlob(archiveOf(files), partArchiveName(filePrefix, partIndex, parts.length, archive));
      }
      partSaved();
    } catch (err) {
      console.error('[WallSaveSheet] archive failed', err);
      setNote('That was too big to build here. Pick fewer and save them in a few goes.');
    }
  }, [files, filePrefix, partIndex, parts.length, archive, partSaved]);

  const offerShare = shareFits(shareable, files.length);
  const multiPart = parts.length > 1;

  const tile = (p: SaveablePhoto, i: number) => {
    const on = selected.has(p.id);
    const isVideo = p.media_type === 'video';
    return (
      <motion.li
        key={p.id}
        {...(reduced ? {} : { initial: { opacity: 0, scale: 0.92 }, animate: { opacity: 1, scale: 1 }, transition: { delay: Math.min(i, 18) * 0.02, duration: 0.22 } })}
      >
        <button
          type="button"
          role="checkbox"
          aria-checked={on}
          aria-label={`${on ? 'Selected' : 'Select'} ${isVideo ? 'video' : 'photo'}${p.guest_name ? ` by ${p.guest_name}` : ''}`}
          onClick={() => { haptic('select'); setSelected((s) => toggleId(s, p.id)); }}
          className="pressable relative block aspect-[3/4] w-full overflow-hidden rounded-2xl border border-white/10 bg-white/5 transition-transform"
          style={on ? { boxShadow: '0 0 0 3px var(--color-accent)', transform: 'scale(0.96)' } : undefined}
        >
          {isVideo ? (
            <>
              <video src={`${p.image_url}#t=0.1`} muted playsInline preload="metadata" className="pointer-events-none h-full w-full object-cover" />
              <span className="absolute bottom-1.5 left-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/50">
                <Play className="h-3.5 w-3.5 fill-white text-white" aria-hidden />
              </span>
            </>
          ) : picture ? picture(p) : (
            <img src={p.image_url} alt="" loading="lazy" decoding="async" className="pointer-events-none h-full w-full object-cover" />
          )}
          {on && <span className="absolute inset-0 bg-[color:var(--color-accent)]/15" aria-hidden />}
          <span
            className={`absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full border-2 transition-colors ${on ? 'border-transparent bg-foil text-[color:var(--on-accent)]' : 'border-white/80 bg-black/30 text-transparent'}`}
            aria-hidden
          >
            <Check className="h-4 w-4" strokeWidth={3} />
          </span>
        </button>
      </motion.li>
    );
  };

  return (
    <motion.div
      className="fixed inset-0 z-[55] flex flex-col bg-noir-900/85 backdrop-blur-md"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={phase === 'select' ? onClose : undefined}
    >
      <MagicScope magic={magic} field glimmers count={12} className="flex-1 min-h-0 flex flex-col">
        <div
          ref={panelRef}
          {...dialogProps}
          onClick={(e) => e.stopPropagation()}
          className="relative mx-auto flex w-full max-w-5xl flex-1 min-h-0 flex-col px-4 pt-safe-top [--safe-top:1rem] pb-safe-bottom [--safe-bottom:1rem] outline-none"
        >
          {/* Title bar */}
          <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <h2 className="font-serif italic leading-tight text-ivory" style={px(24)}>Save photos</h2>
              <p className="font-sans text-champagne/75" style={px(13)}>
                {phase === 'select'
                  ? (picked.length > 0 ? `${pickSummary(picked)} picked` : 'Tap the ones you want to keep')
                  : pickSummary(picked)}
              </p>
            </div>
            <button
              type="button"
              onClick={phase === 'collecting' ? cancel : onClose}
              aria-label={phase === 'collecting' ? 'Stop saving' : 'Close'}
              className="wall-glass pressable grid h-12 w-12 place-items-center rounded-full text-champagne hover:text-ivory"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>

          {phase === 'select' && (
            <>
              {/* Filters + Select all */}
              <div className="mt-3 flex flex-wrap items-center gap-2 pb-1">
                {chips.map((f) => {
                  const on = f === filter;
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => { haptic('select'); setFilter(f); }}
                      aria-pressed={on}
                      className={`wall-tab wall-glass pressable inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 min-h-11 font-sans font-medium transition-colors ${on ? 'is-selected text-ivory' : 'text-champagne hover:text-ivory'}`}
                      style={px(13)}
                    >
                      {FILTER_LABEL[f]}
                      <span className="rounded-full bg-white/10 px-1.5 tabular-nums text-champagne/80" style={px(11)}>{counts[f]}</span>
                    </button>
                  );
                })}
                <span className="flex-1" />
                {shown.length > 0 && (
                  <button
                    type="button"
                    onClick={() => { haptic('select'); setSelected((s) => toggleAllShown(shown, s)); }}
                    className="wall-glass pressable inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 min-h-11 font-sans font-medium text-champagne hover:text-ivory"
                    style={px(13)}
                  >
                    <CheckCheck className="h-4 w-4" aria-hidden />
                    {allOn ? 'Clear' : `Select all ${shown.length}`}
                  </button>
                )}
              </div>

              {note !== null && (
                <p role="alert" className="mt-2 rounded-2xl bg-white/10 px-3 py-2 font-sans text-champagne" style={px(13)}>{note}</p>
              )}

              <div className="mt-3 flex-1 min-h-0 overflow-y-auto overscroll-contain hide-scrollbar pb-28">
                {shown.length === 0 ? (
                  <div className="mt-10">
                    <BeamyNote
                      line="Nothing here yet!"
                      title={<span className="font-serif italic text-2xl text-ivory">No photos to save</span>}
                      body={<span className="text-champagne/75">Once photos land on the {from} you can save as many as you like from here.</span>}
                    />
                  </div>
                ) : (
                  <>
                    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                      {shown.slice(0, limit).map(tile)}
                    </ul>
                    {shown.length > limit && (
                      <div className="mt-4 flex justify-center">
                        <button
                          type="button"
                          onClick={() => setLimit((n) => n + PAGE)}
                          className="wall-glass pressable rounded-full px-5 min-h-11 font-sans font-medium text-champagne hover:text-ivory"
                          style={px(13)}
                        >
                          Show more ({shown.length - limit})
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Save bar */}
              <div className="pointer-events-none absolute inset-x-4 bottom-0 flex justify-center pb-safe-bottom [--safe-bottom:1rem]">
                <motion.button
                  type="button"
                  onClick={start}
                  disabled={picked.length === 0}
                  animate={reduced ? undefined : { scale: picked.length > 0 ? 1 : 0.97 }}
                  className="pointer-events-auto pressable inline-flex w-full max-w-sm items-center justify-center gap-2 rounded-2xl bg-foil px-6 min-h-14 font-sans font-semibold text-[color:var(--on-accent)] glow-accent disabled:opacity-50 disabled:shadow-none"
                  style={px(16)}
                >
                  <Download className="h-5 w-5" aria-hidden />
                  {saveButtonLabel(picked)}
                </motion.button>
              </div>
            </>
          )}

          {phase !== 'select' && (
            <div className="flex flex-1 min-h-0 flex-col items-center justify-center gap-5 pb-10 text-center">
              {phase === 'collecting' && (
                <>
                  <BeamyLoader
                    size="md"
                    label={`Gathering ${Math.min(progress.done, progress.total)} of ${progress.total}${multiPart ? ` · part ${partIndex + 1} of ${parts.length}` : ''}`}
                  />
                  <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-foil transition-[width] duration-300"
                      style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={cancel}
                    className="pressable rounded-full px-5 min-h-11 font-sans text-champagne/80 hover:text-ivory"
                    style={px(13)}
                  >
                    Stop
                  </button>
                </>
              )}

              {phase === 'ready' && (
                <div className="wall-glass flex w-full max-w-sm flex-col gap-3 rounded-3xl p-5">
                  <p className="font-serif italic text-ivory" style={px(22)}>
                    {multiPart ? `Part ${partIndex + 1} of ${parts.length} is ready` : `${files.length} ready to save`}
                  </p>
                  <p className="font-sans text-champagne/75" style={px(13)}>
                    {files.length} {files.length === 1 ? 'file' : 'files'}{bytes > 0 ? ` · ${formatBytes(bytes)}` : ''}
                    {failures.length > 0 ? ` · ${failures.length} couldn’t be reached` : ''}
                  </p>
                  {offerShare && (
                    <button
                      type="button"
                      onClick={() => { void doShare(); }}
                      className="pressable inline-flex items-center justify-center gap-2 rounded-2xl bg-foil min-h-14 font-sans font-semibold text-[color:var(--on-accent)] glow-accent"
                      style={px(16)}
                    >
                      <Share2 className="h-5 w-5" aria-hidden />
                      {ios ? 'Save to Photos' : 'Share'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={doDownload}
                    className={offerShare
                      ? 'wall-glass pressable inline-flex items-center justify-center gap-2 rounded-2xl min-h-12 font-sans font-medium text-ivory'
                      : 'pressable inline-flex items-center justify-center gap-2 rounded-2xl bg-foil min-h-14 font-sans font-semibold text-[color:var(--on-accent)] glow-accent'}
                    style={px(offerShare ? 14 : 16)}
                  >
                    <Download className="h-5 w-5" aria-hidden />
                    {files.length === 1 ? 'Download' : 'Download as .zip'}
                  </button>
                  {offerShare && ios && (
                    <p className="font-sans text-champagne/60" style={px(12)}>
                      Save to Photos puts them straight in your camera roll. The .zip goes to Files.
                    </p>
                  )}
                  {multiPart && (
                    <p className="font-sans text-champagne/60" style={px(12)}>
                      Big picks come in parts so your phone keeps up. The next part gets ready on its own.
                    </p>
                  )}
                  {note !== null && <p role="alert" className="font-sans text-champagne" style={px(13)}>{note}</p>}
                </div>
              )}

              {phase === 'done' && (
                <div className="flex flex-col items-center gap-4">
                  <BeamyNote
                    line="Got them all!"
                    title={<span className="font-serif italic text-2xl text-ivory">{savedCount} saved</span>}
                    body={<span className="text-champagne/75">{ios ? 'Check Photos (or Files for a .zip).' : 'Check your downloads.'}</span>}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => { setSelected(new Set()); setPhase('select'); }}
                      className="wall-glass pressable rounded-full px-5 min-h-12 font-sans font-medium text-champagne hover:text-ivory"
                      style={px(14)}
                    >
                      Save more
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="pressable rounded-full bg-foil px-6 min-h-12 font-sans font-semibold text-[color:var(--on-accent)] glow-accent"
                      style={px(14)}
                    >
                      Back to the {from}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </MagicScope>
      <MagicCelebration fire={celebrate} magic={magic} line="Saved! ✨" beamy={false} />
    </motion.div>
  );
}
