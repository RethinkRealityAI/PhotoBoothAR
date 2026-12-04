/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The quick-create field: an event name and one button. Used by /host/new
 * (QuickCreate) and the first-run card on /host. Kept apart from the page so
 * the dashboard does not load the page's setup code.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Loader2, Sparkles } from 'lucide-react';
import { DEFAULT_KIT_ID, EVENT_KITS, eventKitById, type EventKitId } from '../../lib/wizard/eventKits';
import beamyCutout from '../../assets/sales/beamy.webp';

export const QUICK_NAME_MAX = 80;

/**
 * The template row: Any event (the default booth) or a celebration that
 * dresses the whole event in one pick (lib/wizard/eventKits). A radio group,
 * so arrow keys move through it like any other choice.
 */
function KitPicker({ value, onChange, disabled }: { value: EventKitId; onChange: (id: EventKitId) => void; disabled?: boolean }) {
  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className="text-[14px] font-medium text-brand-fg mb-2">What are you celebrating?</legend>
      <div
        role="radiogroup"
        aria-label="Event template"
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
          if (step === 0) return;
          e.preventDefault();
          const i = EVENT_KITS.findIndex((k) => k.id === value);
          const next = EVENT_KITS[(i + step + EVENT_KITS.length) % EVENT_KITS.length];
          onChange(next.id);
          (e.currentTarget.querySelector(`[data-kit="${next.id}"]`) as HTMLButtonElement | null)?.focus();
        }}
        className="-mx-1 px-1 pb-1 flex gap-2.5 overflow-x-auto snap-x sm:grid sm:grid-cols-5 sm:overflow-visible [scrollbar-width:none]">
        {EVENT_KITS.map((k) => {
          const on = k.id === value;
          return (
            <button
              key={k.id}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              data-kit={k.id}
              title={k.blurb}
              onClick={() => onChange(k.id)}
              className={`group relative shrink-0 snap-start w-[96px] sm:w-auto text-left rounded-2xl p-1 transition pressable ${on ? 'bg-white/[0.14] ring-2 ring-[color:var(--color-accent)]' : 'bg-white/[0.05] ring-1 ring-white/10 hover:bg-white/[0.09]'}`}
            >
              <span className="relative block aspect-[3/4] overflow-hidden rounded-xl">
                {k.thumb ? (
                  <img src={k.thumb} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
                ) : (
                  <span className="absolute inset-0 app-bg flex items-end justify-center">
                    <img src={beamyCutout} alt="" className="h-[78%] w-auto translate-y-[6%] drop-shadow-[0_8px_14px_rgba(10,8,40,0.45)]" />
                  </span>
                )}
                {on && (
                  <span className="absolute top-1.5 right-1.5 grid h-6 w-6 place-items-center rounded-full bg-[color:var(--color-accent)] text-[color:var(--on-accent,#1A1740)]">
                    <Check className="h-3.5 w-3.5" aria-hidden />
                  </span>
                )}
              </span>
              <span className="block px-1 pt-1.5 pb-0.5 text-[13px] font-semibold leading-tight whitespace-nowrap">{k.label}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-[13px] text-brand-muted" aria-live="polite">{eventKitById(value).blurb}</p>
    </fieldset>
  );
}

/** The one field (and the template row). `onSubmit` gets the trimmed name and the template. */
export default function QuickCreateForm({ onSubmit, busy = false, autoFocus = true, error }: {
  onSubmit: (name: string, kit: EventKitId) => void;
  busy?: boolean;
  autoFocus?: boolean;
  error?: string | null;
}) {
  const [name, setName] = useState('');
  const [kit, setKit] = useState<EventKitId>(DEFAULT_KIT_ID);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  const empty = name.trim() === '';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!empty && !busy) onSubmit(name.trim(), kit);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 text-left">
      <KitPicker value={kit} onChange={setKit} disabled={busy} />
      <label htmlFor="qc-name" className="text-[14px] font-medium text-brand-fg">What’s your event called?</label>
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          id="qc-name"
          ref={ref}
          value={name}
          maxLength={QUICK_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
          placeholder={eventKitById(kit).placeholder}
          autoComplete="off"
          enterKeyHint="go"
          disabled={busy}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'qc-error' : undefined}
          className="flex-1 min-w-0 min-h-12 rounded-2xl bg-white/[0.08] border border-white/15 px-4 text-[17px] text-brand-fg placeholder:text-white/40 focus:outline-none focus:border-white/40"
        />
        <button
          type="submit"
          disabled={empty || busy}
          className="bg-foil pressable inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-7 min-h-12 text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-40"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}
          Create my event
        </button>
      </div>
      {error && <p id="qc-error" role="alert" className="text-[14px] text-[#FFD2DA]">{error}</p>}
    </form>
  );
}
