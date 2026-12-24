/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * DetailsAndPost — final section: the uploader's name (one per batch), an
 * optional per-photo message (with "use for all"), and the Post action with a
 * confirm dialog + live progress. Styling mirrors the booth ReviewPanel.
 */
import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Send, Film, Tag, ChevronDown, UserRound } from 'lucide-react';
import { Experience } from '../../types';
import { UploadItem } from './types';
import FramedThumb from './FramedThumb';
import { useDialog } from '../../lib/useDialog';
import TagEditor from '../tags/TagEditor';
import type { TagSuggestions } from '../tags/useTagSuggestions';
import type { PostTagging } from '../../lib/postTags';
import { useCaptionIdeas } from '../booth/useCaptionIdeas';
import PhotoCheckNotice from '../booth/PhotoCheckNotice';
import { CaptionIdeas, IdeasButton } from '../magic/moments/guestPhotoAi';
import type { KitMagic } from '../magic/Magic';
import { checkNotice } from '../../lib/photoAi/checkNotice';
import type { PhotoAiFeatures } from '../../lib/photoAi/spec';
import { haptic } from '../../lib/haptics';

export interface PostProgress {
  done: number;
  total: number;
  failed: number;
}

interface Props {
  items: UploadItem[];
  frames: Experience[];
  guestName: string;
  onGuestName: (v: string) => void;
  onUpdate: (id: string, patch: Partial<UploadItem>) => void;
  onPost: () => void;
  posting: boolean;
  progress: PostProgress | null;
  /** Platform events: people + hashtags for the whole batch, and per-photo
   *  names. Absent (legacy builds) = no tagging UI at all. */
  tagging?: {
    value: PostTagging;
    onChange: (v: PostTagging) => void;
    suggestions: TagSuggestions;
  };
  /** What Photo AI does at this event. Absent = nothing about it is shown. */
  photoAi?: { eventId: string; features: PhotoAiFeatures; magic: KitMagic };
}

/** "Suggest a caption" for one photo of the batch. */
function ItemCaption({ item, eventId, magic, onPick, disabled }: {
  item: UploadItem;
  eventId: string;
  magic: KitMagic;
  onPick: (caption: string) => void;
  disabled: boolean;
}) {
  const { state, ask } = useCaptionIdeas(eventId, async () => item.file);
  return (
    <div className="mt-2 flex flex-col gap-2">
      <CaptionIdeas state={state} message={item.message} onPick={(c) => { haptic('select'); onPick(c); }} magic={magic} disabled={disabled} />
      <IdeasButton state={state} onAsk={() => { haptic('tap'); ask(); }} disabled={disabled} className="self-start px-3" />
    </div>
  );
}

export default function DetailsAndPost({
  items, frames, guestName, onGuestName, onUpdate, onPost, posting, progress, tagging, photoAi,
}: Props) {
  const [tagsOpen, setTagsOpen] = useState(true);
  /** The photo whose own names are being edited (one at a time). */
  const [taggingItem, setTaggingItem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Dialog behaviour for the confirm sheet, enabled only while it is shown.
  // Closing is blocked while posting — Escape must not abandon an upload that
  // is already in flight, exactly as the scrim click already refused to.
  const { panelRef, dialogProps } = useDialog<HTMLDivElement>(
    () => { if (!posting) setConfirming(false); },
    'Post to the wall',
    confirming,
  );
  const [sharedMsg, setSharedMsg] = useState('');

  const notice = photoAi
    ? checkNotice(photoAi.features, items.length > 1 ? 'photos' : items[0]?.kind === 'video' ? 'video' : 'photo')
    : null;

  const applyMsgToAll = () => {
    const v = sharedMsg.slice(0, 100);
    items.forEach((i) => onUpdate(i.id, { message: v }));
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-4">
      {/* Batch fields */}
      <div className="shrink-0 space-y-3">
        <input
          type="text"
          placeholder="Your name (optional)"
          value={guestName}
          onChange={(e) => onGuestName(e.target.value.slice(0, 60))}
          maxLength={60}
          className="w-full bg-noir-800/60 border border-gold-400/20 rounded-xl px-4 py-3 font-sans text-sm text-ivory placeholder-champagne/30 outline-none focus:border-gold-400/50 transition-colors"
        />
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="A message to use on all photos… (optional)"
            value={sharedMsg}
            onChange={(e) => setSharedMsg(e.target.value.slice(0, 100))}
            maxLength={100}
            className="flex-1 bg-noir-800/60 border border-gold-400/20 rounded-xl px-4 py-3 font-sans text-sm text-ivory placeholder-champagne/30 outline-none focus:border-gold-400/50 transition-colors"
          />
          <button
            onClick={applyMsgToAll}
            className="px-4 py-2 glass rounded-xl text-[9px] font-label uppercase tracking-luxe text-champagne/70 hover:text-gold-300 border border-gold-400/15 hover:border-gold-400/35 transition-colors whitespace-nowrap"
          >
            Use for all
          </button>
        </div>
      </div>

      {/* Per-item review list */}
      <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar space-y-2.5 pr-1">
        {/* Tags for the whole batch: people + hashtags, Instagram-style. */}
        {tagging && (
          <div className="glass rounded-2xl border border-gold-400/20 p-3.5">
            <button
              type="button"
              onClick={() => setTagsOpen((o) => !o)}
              aria-expanded={tagsOpen}
              className="pressable flex w-full items-center gap-2 min-h-11 text-left"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-foil text-[color:var(--on-accent)] glow-accent">
                <Tag className="h-4 w-4" aria-hidden />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block font-serif italic text-lg text-ivory leading-tight">Tag people &amp; hashtags</span>
                <span className="block font-sans text-[12px] text-champagne/60 truncate">
                  {tagging.value.people.length + tagging.value.tags.length > 0
                    ? [...tagging.value.people, ...tagging.value.tags.map((t) => `#${t}`)].join(' · ')
                    : `So friends can find ${items.length === 1 ? 'it' : 'them'} on the wall`}
                </span>
              </span>
              <ChevronDown className={`h-4 w-4 text-champagne/60 transition-transform ${tagsOpen ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {tagsOpen && (
              <div className="pt-3">
                <TagEditor
                  value={tagging.value}
                  onChange={tagging.onChange}
                  presets={tagging.suggestions.presets}
                  popularTags={tagging.suggestions.popularTags}
                  nameSuggestions={tagging.suggestions.nameSuggestions}
                  selfName={tagging.suggestions.selfName || guestName}
                  hint={items.length > 1 ? 'These go on every photo. Tag someone on one photo with its Tag button below.' : undefined}
                />
              </div>
            )}
          </div>
        )}
        {items.map((item) => {
          const own = item.people ?? [];
          return (
            <div key={item.id} className="glass rounded-2xl border border-gold-400/12 p-2.5">
            <div className="flex gap-3 items-center">
              <div className="relative w-12 aspect-[9/16] shrink-0">
                <FramedThumb item={item} frames={frames} className="w-full h-full" rounded="rounded-lg" />
                {item.kind === 'video' && (
                  <div className="absolute top-1 left-1 bg-noir-900/70 rounded px-1 py-0.5"><Film className="w-2.5 h-2.5 text-champagne/80" /></div>
                )}
              </div>
              <input
                type="text"
                placeholder="Message for this photo… (optional)"
                value={item.message}
                onChange={(e) => onUpdate(item.id, { message: e.target.value.slice(0, 100) })}
                maxLength={100}
                className="flex-1 min-w-0 bg-noir-800/50 border border-gold-400/15 rounded-lg px-3 py-2.5 font-sans text-[13px] text-ivory placeholder-champagne/30 outline-none focus:border-gold-400/45 transition-colors"
              />
              {tagging && items.length > 1 && (
                <button
                  type="button"
                  onClick={() => setTaggingItem((cur) => (cur === item.id ? null : item.id))}
                  aria-expanded={taggingItem === item.id}
                  aria-label={own.length > 0 ? `Tagged on this photo: ${own.join(', ')}` : 'Tag people on this photo'}
                  className={`pressable shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 min-h-11 font-label uppercase tracking-wide text-[10px] transition-colors ${
                    own.length > 0 ? 'bg-foil text-[color:var(--on-accent)]' : 'glass text-champagne/75 hover:text-ivory border border-gold-400/15'
                  }`}
                >
                  <UserRound className="h-3.5 w-3.5" aria-hidden />
                  {own.length > 0 ? own.length : 'Tag'}
                </button>
              )}
            </div>
            {photoAi?.features.captions && item.kind === 'image' && (
              <ItemCaption
                item={item}
                eventId={photoAi.eventId}
                magic={photoAi.magic}
                disabled={posting}
                onPick={(message) => onUpdate(item.id, { message })}
              />
            )}
            {tagging && taggingItem === item.id && (
              <div className="pt-3 px-1">
                <TagEditor
                  peopleOnly
                  value={{ people: own, tags: [] }}
                  onChange={(v) => onUpdate(item.id, { people: v.people })}
                  nameSuggestions={tagging.suggestions.nameSuggestions}
                  selfName={tagging.suggestions.selfName || guestName}
                  hint="Just this photo."
                />
              </div>
            )}
            </div>
          );
        })}
      </div>

      {/* Post button */}
      <div className="shrink-0">
        {notice && photoAi && <PhotoCheckNotice notice={notice} magic={photoAi.magic} />}
        <button
          onClick={() => setConfirming(true)}
          disabled={posting || items.length === 0}
          className="w-full bg-foil glow-accent text-noir-900 font-label uppercase tracking-luxe text-xs rounded-xl px-5 py-4 flex items-center justify-center gap-2.5 hover:brightness-110 transition-all active:scale-95 disabled:opacity-50 disabled:pointer-events-none"
        >
          <Send className="w-4 h-4" />
          Post {items.length} to the Wall
        </button>
      </div>

      {/* Confirm + progress dialog */}
      <AnimatePresence>
        {confirming && (
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-noir-900/80 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !posting && setConfirming(false)}
          >
            {/* The post-to-wall confirmation: irreversible for a guest, and it
                had no Escape and no focus trap. */}
            <motion.div
              ref={panelRef}
              {...dialogProps}
              className="glass-strong rounded-3xl border border-gold-400/20 p-7 w-full max-w-xs text-center outline-none"
              initial={{ scale: 0.9, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 16 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-foil glow-accent flex items-center justify-center">
                <Send className="w-6 h-6 text-noir-900" />
              </div>
              <h3 className="font-serif text-2xl text-ivory mb-1.5">Post to the wall?</h3>
              <p className="font-sans text-[13px] text-champagne/65 leading-relaxed mb-6">
                {items.length} {items.length === 1 ? 'item' : 'items'} will appear on the live photo wall for everyone to see.
              </p>

              {posting && progress ? (
                <div className="mb-2">
                  <div className="h-2 w-full rounded-full bg-noir-800 overflow-hidden">
                    <div
                      className="h-full bg-foil transition-all"
                      style={{ width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` }}
                    />
                  </div>
                  <p className="mt-2 font-label uppercase tracking-luxe text-[10px] text-champagne/60">
                    Posting {progress.done} / {progress.total}
                    {progress.failed > 0 && ` · ${progress.failed} failed`}
                  </p>
                </div>
              ) : (
                <div className="flex gap-3">
                  <button
                    onClick={() => setConfirming(false)}
                    className="flex-1 glass rounded-xl px-4 py-3 font-label uppercase tracking-luxe text-[11px] text-champagne/70 hover:text-ivory transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={onPost}
                    className="flex-1 bg-foil glow-accent text-noir-900 font-label uppercase tracking-luxe text-[11px] rounded-xl px-4 py-3 flex items-center justify-center gap-2 hover:brightness-110 transition-all active:scale-95"
                  >
                    Yes, post
                  </button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
