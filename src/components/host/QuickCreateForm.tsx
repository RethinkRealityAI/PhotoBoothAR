/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The quick-create field: an event name and one button. Used by /host/new
 * (QuickCreate) and the first-run card on /host. Kept apart from the page so
 * the dashboard does not load the page's setup code.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, Sparkles } from 'lucide-react';

export const QUICK_NAME_MAX = 80;

/** The one field. `onSubmit` gets the trimmed name. */
export default function QuickCreateForm({ onSubmit, busy = false, autoFocus = true, error }: {
  onSubmit: (name: string) => void;
  busy?: boolean;
  autoFocus?: boolean;
  error?: string | null;
}) {
  const [name, setName] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  const empty = name.trim() === '';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!empty && !busy) onSubmit(name.trim());
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 text-left">
      <label htmlFor="qc-name" className="text-[14px] font-medium text-brand-fg">What’s your event called?</label>
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          id="qc-name"
          ref={ref}
          value={name}
          maxLength={QUICK_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ada’s 30th"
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
