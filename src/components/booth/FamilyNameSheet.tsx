/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "What's your family name?": the sheet behind a Frame that signs the photo
 * with the guest's family (lib/familyLettering). It shows the finished line as
 * they type, and one switch says "from the Filgianos" or "from Ada & Sam".
 */
import { useState } from 'react';
import { cleanFamilyName, familyLine, familyWords, guessThe, FAMILY_NAME_MAX } from '../../lib/familyLettering';

interface Props {
  /** What is stored now: "the Filgianos", or '' the first time. */
  initial: string;
  onSave: (line: string) => void;
  onSkip: () => void;
}

export default function FamilyNameSheet({ initial, onSave, onSkip }: Props) {
  const [name, setName] = useState(() => cleanFamilyName(initial));
  // null = follow the guess until the guest picks one themselves.
  const [the, setThe] = useState<boolean | null>(() => (initial ? /^the\s/i.test(initial) : null));
  const clean = cleanFamilyName(name);
  const withThe = the ?? guessThe(name);
  const words = familyWords(clean ? familyLine(clean, withThe) : '');
  const ok = clean.length > 0;
  const save = () => { if (ok) onSave(familyLine(clean, withThe)); };

  return (
    <div className="absolute inset-0 z-50 flex items-end sm:items-center justify-center bg-noir-900/70 backdrop-blur-sm px-4 pb-safe-bottom [--safe-bottom:1.5rem]">
      <div role="dialog" aria-modal="true" aria-labelledby="family-name-title" className="w-full max-w-sm liquid-glass rounded-3xl px-6 py-6 text-center">
        <h3 id="family-name-title" className="font-serif text-2xl text-ivory mb-1">What’s your family name?</h3>
        <p className="font-sans text-[13px] text-champagne/70 leading-relaxed mb-4">
          Your Frame wishes everyone a Happy New Year from all of you.
        </p>
        <div aria-live="polite" className="mb-4 rounded-2xl border border-gold-400/25 bg-noir-900/60 px-4 py-3">
          <p className="font-label uppercase tracking-luxe text-[10px] text-champagne/70">Happy New Year {words.lead}</p>
          <p className="mt-1 font-serif text-2xl leading-tight text-foil-static break-words">{words.name}</p>
        </div>
        <input
          type="text"
          autoFocus
          value={name}
          maxLength={FAMILY_NAME_MAX + 4}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
          placeholder="e.g. Filgianos, or Ada & Sam"
          autoCapitalize="words"
          autoComplete="family-name"
          enterKeyHint="done"
          aria-label="Your family name"
          className="w-full text-center bg-noir-800/70 border border-gold-400/25 rounded-xl px-4 py-3 font-sans text-base text-ivory placeholder-champagne/40 outline-none focus:border-gold-400/60 transition-colors mb-3"
        />
        <div role="group" aria-label="How it reads" className="grid grid-cols-2 gap-2 mb-5">
          {[true, false].map((t) => (
            <button
              key={String(t)}
              type="button"
              aria-pressed={withThe === t}
              onClick={() => setThe(t)}
              className={`pressable min-h-11 min-w-0 truncate rounded-xl px-3 font-sans text-[13px] border transition-colors ${
                withThe === t ? 'border-gold-400/70 bg-gold-400/15 text-ivory' : 'border-white/10 text-champagne/70'
              }`}
            >
              {t ? 'from the …' : 'from …'}
            </button>
          ))}
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onSkip}
            className="flex-1 min-h-12 glass rounded-xl px-4 py-3 font-label uppercase tracking-luxe text-[11px] text-champagne/70 hover:text-ivory transition-colors"
          >
            Not now
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!ok}
            className="flex-1 min-h-12 bg-foil glow-accent text-[color:var(--on-accent)] font-label uppercase tracking-luxe text-[11px] rounded-xl px-4 py-3 hover:brightness-110 transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none"
          >
            Put it on
          </button>
        </div>
      </div>
    </div>
  );
}
