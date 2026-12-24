/**
 * The guest rewrites the caption on their own photo, in My photos: the shot
 * beside the field, the ideas Photo AI already had for it one tap away, and
 * plain words for every "no" the server can give (lib/photoAi/captionIdeas).
 * Only for a photo this device can prove is its own (its delete token).
 */
import { useEffect, useRef, useState } from 'react';
import { editCaption, fetchPhotoIdeas } from '../../lib/photoAi/client';
import { captionErrorLine, MESSAGE_MAX, type IdeasState } from '../../lib/photoAi/captionIdeas';
import { haptic } from '../../lib/haptics';
import { CaptionIdeas } from '../magic/moments/guestPhotoAi';
import type { KitMagic } from '../magic/Magic';

interface Props {
  postId: string;
  deleteToken: string;
  imageUrl: string;
  isVideo: boolean;
  message: string;
  magic: KitMagic;
  onSaved: (message: string) => void;
  onCancel: () => void;
}

export default function CaptionEditor({ postId, deleteToken, imageUrl, isVideo, message, magic, onSaved, onCancel }: Props) {
  const [draft, setDraft] = useState(message);
  const [stored, setStored] = useState(message);
  const [ideas, setIdeas] = useState<IdeasState>({ phase: 'thinking', ideas: [], note: '', ask: 1 });
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    cardRef.current?.focus();
    void fetchPhotoIdeas(postId, deleteToken).then((res) => {
      if (!live) return;
      const captions = res.ok === true ? res.value.captions : [];
      setIdeas({ phase: captions.length > 0 ? 'shown' : 'idle', ideas: captions, note: '', ask: 1 });
      if (res.ok === false) return;
      if (res.value.status === 'flagged' && !res.value.approved) setNote(captionErrorLine('held', false));
      // The server's caption is the real one, unless the guest is typing already.
      setStored(res.value.message);
      setDraft((cur) => (cur === message ? res.value.message : cur));
    });
    return () => { live = false; };
  }, [postId, deleteToken, message]);

  const text = draft.trim();
  const save = async () => {
    if (saving) return;
    haptic('tap');
    setSaving(true);
    setNote('');
    const res = await editCaption(postId, deleteToken, text);
    setSaving(false);
    if (res.ok === true) { haptic('success'); onSaved(res.value); return; }
    haptic('error');
    setNote(captionErrorLine(res.error, ideas.ideas.length > 0));
  };

  return (
    <div ref={cardRef} tabIndex={-1} className="glass-strong w-full rounded-3xl p-4 text-left outline-none sm:p-5">
      <div className="flex gap-3">
        <span className="relative block aspect-[9/16] w-[72px] shrink-0 self-start overflow-hidden rounded-xl" style={{ boxShadow: '0 0 0 1px rgba(var(--accent-rgb),0.45)' }} data-ph-block>
          {isVideo
            ? <video src={`${imageUrl}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
            : <img src={imageUrl} alt="" className="h-full w-full object-cover" />}
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <label htmlFor="caption-edit" className="font-serif text-[19px] leading-tight text-brand-fg">Your caption</label>
          <textarea
            id="caption-edit"
            value={draft}
            onChange={(e) => { setDraft(e.target.value.slice(0, MESSAGE_MAX)); setNote(''); }}
            maxLength={MESSAGE_MAX}
            rows={3}
            placeholder="Say something about it…"
            aria-describedby={note !== '' ? 'caption-note' : undefined}
            className="mt-2 w-full flex-1 resize-none rounded-xl border border-white/20 bg-black/30 px-3 py-2.5 font-sans text-[16px] leading-snug text-brand-fg outline-none placeholder:text-brand-muted/60 focus:border-[color:var(--color-accent)]"
          />
          <span className="mt-1 self-end font-sans text-[12px] tabular-nums text-brand-muted/80">{draft.length}/{MESSAGE_MAX}</span>
        </div>
      </div>
      <CaptionIdeas className="mt-3" state={ideas} message={draft} magic={magic} disabled={saving} onPick={(c) => { haptic('select'); setDraft(c); setNote(''); }} />
      {note !== '' && (
        <p id="caption-note" role="status" className="mt-3 font-sans text-[14px] leading-snug text-brand-fg">{note}</p>
      )}
      <div className="mt-4 flex gap-2.5">
        <button type="button" onClick={onCancel} className="pressable min-h-12 flex-1 rounded-xl border border-white/15 bg-white/[0.08] font-sans text-[14px] font-semibold text-brand-fg">
          Cancel
        </button>
        <button
          type="button"
          onClick={() => { void save(); }}
          disabled={saving || text === stored.trim()}
          className="pressable min-h-12 flex-1 rounded-xl bg-foil font-sans text-[14px] font-semibold text-[color:var(--on-accent)] glow-accent disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}
