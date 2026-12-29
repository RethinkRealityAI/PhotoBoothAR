/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The owner's "Gestures in the booth" switch (migration 072). It is the
 * `gestures` flag's kill switch with its own card, so turning gestures on or
 * off for every event is one tap, not a hunt through the registry.
 */
import { useState } from 'react';
import { Hand } from 'lucide-react';
import { setFlagKill, type FeatureFlagRow } from '../../lib/admin';
import { useToast } from '../ui/Toast';

export default function GesturesSwitch({ flag, onChanged }: { flag: FeatureFlagRow; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const on = !flag.killed;

  const flip = async (next: boolean) => {
    setSaving(true);
    const { error } = await setFlagKill(flag.key, !next, false, 'Gestures switch on /admin/features');
    if (error !== null) {
      setSaving(false);
      toast.push(`Couldn’t change the gestures switch: ${error}. Nothing was changed.`, 'error');
      return;
    }
    toast.push(next ? 'Gestures are now on for every event.' : 'Gestures are now off for every event.', 'success');
    await onChanged();
    setSaving(false);
  };

  return (
    <section className="liquid-glass rounded-2xl p-4 mb-4 flex flex-wrap items-center gap-4" aria-labelledby="gestures-switch-title">
      <Hand className="w-5 h-5 shrink-0 text-[color:var(--color-accent)]" aria-hidden />
      <div className="flex-1 min-w-[14rem]">
        <h2 id="gestures-switch-title" className="font-sans text-sm font-semibold text-brand-fg">Gestures in the booth</h2>
        <p className="font-sans text-xs text-brand-muted/70 mt-0.5 leading-relaxed">
          Looks that react to a smile, a wink or a kiss, with their hints and the hand button.
          Off hides all of it on every event. Events keep their choices. Open booths change on their next load.
        </p>
      </div>
      <div role="radiogroup" aria-label="Gestures in the booth" className="flex gap-1.5 rounded-full bg-white/[0.04] p-1">
        {([false, true] as const).map((v) => (
          <button
            key={String(v)}
            role="radio"
            aria-checked={on === v}
            disabled={saving || on === v}
            onClick={() => void flip(v)}
            className={`pressable rounded-full px-4 min-h-11 font-label uppercase tracking-luxe text-[11px] transition-colors ${
              on === v ? 'bg-[color:var(--color-accent)]/20 text-brand-fg' : 'text-brand-muted/70 hover:text-brand-fg'
            }`}
          >
            {v ? 'On' : 'Off'}
          </button>
        ))}
      </div>
    </section>
  );
}
