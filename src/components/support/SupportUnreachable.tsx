/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What "report a problem" opens when the report form itself could not be
 * downloaded (offline, or a page left open across an update). The form loads on
 * the first tap (App.tsx SupportDialogHost), so that tap must never do nothing:
 * this keeps the email way out, which needs no download at all.
 */
import { Mail, RotateCcw } from 'lucide-react';
import { SUPPORT_EMAIL } from '../../lib/errorReport';
import { useSupportStore } from '../../lib/supportStore';

export default function SupportUnreachable() {
  const { isOpen, close } = useSupportStore();
  if (!isOpen) return null;
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="support-unreachable" className="fixed inset-0 z-[120] flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={close}>
      <div className="liquid-glass w-full max-w-sm rounded-3xl bg-brand-bg/85 p-6 text-center" onClick={(e) => e.stopPropagation()}>
        <p id="support-unreachable" className="font-serif text-xl text-brand-fg">We couldn’t load the report form</p>
        <p className="mt-2 text-sm leading-relaxed text-brand-muted">It is usually the connection. Reload to try again, or email us and we’ll pick it up from there.</p>
        <div className="mt-5 flex flex-col gap-2">
          <a href={`mailto:${SUPPORT_EMAIL}`} className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-foil px-5 text-sm font-semibold text-[color:var(--on-accent)]">
            <Mail className="h-4 w-4" aria-hidden /> Email us
          </a>
          <button type="button" onClick={() => window.location.reload()} className="flex min-h-11 items-center justify-center gap-2 rounded-full liquid-glass-raised px-5 text-sm text-brand-fg">
            <RotateCcw className="h-4 w-4" aria-hidden /> Reload
          </button>
          <button type="button" autoFocus onClick={close} className="min-h-11 text-sm text-brand-muted">Close</button>
        </div>
      </div>
    </div>
  );
}
