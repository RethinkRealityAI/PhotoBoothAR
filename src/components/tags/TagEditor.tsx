/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * TagEditor — "who's in it?" and hashtags for a photo, Instagram-style.
 * Used by the booth's review panel and the upload page (platform events only).
 *
 *  - People: type a name, Enter or comma adds it as a chip. Suggestions under
 *    the box are the guest themself, names they tagged before and names already
 *    on the wall, filtered as they type.
 *  - Hashtags: the host's own (#ForeverWeDO) as one-tap chips, popular ones from
 *    the wall, and a box for their own (a space or comma ends a hashtag, like
 *    every social app).
 *
 * Every rule (cleaning, caps, de-duplication) is lib/postTags; this is only UI.
 */
import { useId, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Hash, Sparkles, UserRound, X, Plus } from 'lucide-react';
import {
  MAX_POST_PEOPLE, MAX_POST_TAGS, normalizePeople, normalizePersonName, normalizeTags,
  parseHashtagInput, tagKey, type PostTagging,
} from '../../lib/postTags';
import { haptic } from '../../lib/haptics';

interface Props {
  value: PostTagging;
  onChange: (v: PostTagging) => void;
  /** The host's hashtags, shown first as one-tap chips. */
  presets?: readonly string[];
  /** Popular hashtags already on the wall. */
  popularTags?: readonly string[];
  /** Names to offer: the guest first, then recent and popular ones. */
  nameSuggestions?: readonly string[];
  /** The guest's own name, labelled "Me" in the suggestions. */
  selfName?: string;
  /** Short helper under the heading. */
  hint?: string;
  /** People only (per-photo rows on the upload page keep hashtags batch-wide). */
  peopleOnly?: boolean;
}

const CHIP = 'pressable inline-flex items-center gap-1.5 rounded-full px-3 min-h-11 font-sans text-[13px] transition-colors';
const INPUT = 'w-full bg-noir-800/60 border border-gold-400/20 rounded-xl px-4 py-3 font-sans text-[16px] sm:text-sm text-ivory placeholder-champagne/40 outline-none focus:border-gold-400/50 transition-colors';

export default function TagEditor({
  value, onChange, presets = [], popularTags = [], nameSuggestions = [], selfName, hint, peopleOnly = false,
}: Props) {
  const reduced = useReducedMotion() ?? false;
  const peopleId = useId();
  const tagsId = useId();
  const [nameDraft, setNameDraft] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  const pop = reduced
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : { initial: { opacity: 0, scale: 0.7 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.7 } };
  const spring = reduced ? { duration: 0 } : { type: 'spring' as const, stiffness: 520, damping: 28 };

  const taggedKeys = useMemo(() => new Set(value.people.map(tagKey)), [value.people]);
  const tagKeys = useMemo(() => new Set(value.tags.map(tagKey)), [value.tags]);
  const peopleFull = value.people.length >= MAX_POST_PEOPLE;
  const tagsFull = value.tags.length >= MAX_POST_TAGS;

  const addPeople = (names: string[]) => {
    const next = normalizePeople([...value.people, ...names]);
    if (next.length !== value.people.length) haptic('tap');
    onChange({ ...value, people: next });
  };
  const removePerson = (name: string) => {
    haptic('toggle');
    onChange({ ...value, people: value.people.filter((p) => tagKey(p) !== tagKey(name)) });
  };
  const addTags = (tags: string[]) => {
    const next = normalizeTags([...value.tags, ...tags]);
    if (next.length !== value.tags.length) haptic('tap');
    onChange({ ...value, tags: next });
  };
  const toggleTag = (tag: string) => {
    if (tagKeys.has(tagKey(tag))) {
      haptic('toggle');
      onChange({ ...value, tags: value.tags.filter((t) => tagKey(t) !== tagKey(tag)) });
    } else {
      addTags([tag]);
    }
  };

  const commitName = () => {
    const parts = nameDraft.split(',').map(normalizePersonName).filter(Boolean);
    if (parts.length > 0) addPeople(parts);
    setNameDraft('');
  };
  const commitTags = () => {
    const parsed = parseHashtagInput(tagDraft);
    if (parsed.length > 0) addTags(parsed);
    setTagDraft('');
  };

  // Name suggestions: not already tagged, matching what is being typed.
  const draftKey = tagKey(normalizePersonName(nameDraft));
  const self = selfName ? normalizePersonName(selfName) : '';
  const nameChips = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const n of [self, ...nameSuggestions]) {
      const clean = normalizePersonName(n);
      const k = tagKey(clean);
      if (clean === '' || seen.has(k) || taggedKeys.has(k)) continue;
      if (draftKey !== '' && !k.split(' ').some((w) => w.startsWith(draftKey)) && !k.startsWith(draftKey)) continue;
      seen.add(k);
      out.push(clean);
      if (out.length >= 6) break;
    }
    return out;
  }, [self, nameSuggestions, taggedKeys, draftKey]);

  // Hashtag chips: the host's first, then popular ones, then the guest's own.
  const tagChips = useMemo(() => {
    const seen = new Set<string>();
    const out: { tag: string; preset: boolean }[] = [];
    const push = (t: string, preset: boolean) => {
      const k = tagKey(t);
      if (t === '' || seen.has(k)) return;
      seen.add(k);
      out.push({ tag: t, preset });
    };
    normalizeTags(presets).forEach((t) => push(t, true));
    normalizeTags(popularTags).slice(0, 5).forEach((t) => push(t, false));
    value.tags.forEach((t) => push(t, false));
    return out;
  }, [presets, popularTags, value.tags]);

  return (
    <div className="space-y-4">
      {/* ── People ── */}
      <div>
        <label htmlFor={peopleId} className="flex items-center gap-2 font-label text-[11px] uppercase tracking-wide text-champagne/75">
          <UserRound className="h-3.5 w-3.5 text-[color:var(--color-accent)]" aria-hidden />
          Who’s in it?
        </label>
        {hint && <p className="mt-1 font-sans text-[12px] leading-snug text-champagne/55">{hint}</p>}

        {value.people.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2" aria-label="Tagged people">
            <AnimatePresence initial={false}>
              {value.people.map((p) => (
                <motion.li key={tagKey(p)} layout={!reduced} {...pop} transition={spring}>
                  <button
                    type="button"
                    onClick={() => removePerson(p)}
                    aria-label={`Remove ${p}`}
                    className={`${CHIP} bg-foil text-[color:var(--on-accent)] font-medium`}
                  >
                    <UserRound className="h-3.5 w-3.5" aria-hidden />
                    {p}
                    <X className="h-3.5 w-3.5 opacity-80" aria-hidden />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}

        <input
          ref={nameRef}
          id={peopleId}
          type="text"
          enterKeyHint="done"
          autoComplete="off"
          disabled={peopleFull}
          placeholder={peopleFull ? `That’s ${MAX_POST_PEOPLE}, the most for one photo` : 'Add a name, then press Enter'}
          value={nameDraft}
          maxLength={120}
          onChange={(e) => {
            const v = e.target.value;
            if (v.includes(',')) {
              const parts = v.split(',');
              const tail = parts.pop() ?? '';
              addPeople(parts.map(normalizePersonName).filter(Boolean));
              setNameDraft(tail);
            } else setNameDraft(v);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); commitName(); }
            else if (e.key === 'Backspace' && nameDraft === '' && value.people.length > 0) {
              removePerson(value.people[value.people.length - 1]);
            }
          }}
          onBlur={commitName}
          className={`${INPUT} mt-2 disabled:opacity-50`}
        />

        {nameChips.length > 0 && !peopleFull && (
          <div className="mt-2 flex flex-wrap gap-2" aria-label="Suggested names">
            {nameChips.map((n) => {
              const isSelf = self !== '' && tagKey(n) === tagKey(self);
              return (
                <button
                  key={tagKey(n)}
                  type="button"
                  // mousedown would blur the box first and commit a half-typed name.
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => { addPeople([n]); setNameDraft(''); nameRef.current?.focus(); }}
                  className={`${CHIP} glass text-champagne/85 hover:text-ivory border border-gold-400/15`}
                >
                  <Plus className="h-3.5 w-3.5 text-[color:var(--color-accent)]" aria-hidden />
                  {isSelf ? <>Me <span className="text-champagne/55">({n})</span></> : n}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Hashtags ── */}
      {!peopleOnly && (
        <div>
          <label htmlFor={tagsId} className="flex items-center gap-2 font-label text-[11px] uppercase tracking-wide text-champagne/75">
            <Hash className="h-3.5 w-3.5 text-[color:var(--color-accent)]" aria-hidden />
            Hashtags
          </label>
          {tagChips.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Hashtags for this photo">
              {tagChips.map(({ tag, preset }) => {
                const on = tagKeys.has(tagKey(tag));
                return (
                  <motion.button
                    key={tagKey(tag)}
                    type="button"
                    layout={!reduced}
                    onClick={() => toggleTag(tag)}
                    aria-pressed={on}
                    disabled={!on && tagsFull}
                    whileTap={reduced ? undefined : { scale: 0.92 }}
                    className={`${CHIP} ${on
                      ? 'bg-foil text-[color:var(--on-accent)] font-medium glow-accent'
                      : 'glass text-champagne/85 hover:text-ivory border border-gold-400/15'} disabled:opacity-40`}
                  >
                    {preset && <Sparkles className="h-3.5 w-3.5" aria-hidden />}
                    #{tag}
                  </motion.button>
                );
              })}
            </div>
          )}
          <input
            id={tagsId}
            type="text"
            enterKeyHint="done"
            autoComplete="off"
            autoCapitalize="off"
            disabled={tagsFull}
            placeholder={tagsFull ? `That’s ${MAX_POST_TAGS} hashtags, the most for one photo` : '#addyourown'}
            value={tagDraft}
            maxLength={120}
            onChange={(e) => {
              const v = e.target.value;
              // A space or comma ends a hashtag, as on every social app.
              if (/[\s,]$/.test(v) && v.trim() !== '') {
                const parsed = parseHashtagInput(v);
                if (parsed.length > 0) addTags(parsed);
                setTagDraft('');
              } else setTagDraft(v);
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitTags(); } }}
            onBlur={commitTags}
            className={`${INPUT} mt-2 disabled:opacity-50`}
          />
        </div>
      )}
    </div>
  );
}
