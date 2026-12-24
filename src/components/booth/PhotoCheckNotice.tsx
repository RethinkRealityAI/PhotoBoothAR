/**
 * The honest line where a guest sends: what happens on the tap, and that an AI
 * has a look first. Tapping it opens three short points and the way to the
 * privacy page. It never stands between the guest and Send.
 */
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { Info } from 'lucide-react';
import ResponsiveSheet from '../ui/ResponsiveSheet';
import type { KitMagic } from '../magic/Magic';
import { CheckNoticeBody } from '../magic/moments/guestPhotoAi';
import type { CheckNotice } from '../../lib/photoAi/checkNotice';
import { haptic } from '../../lib/haptics';

export default function PhotoCheckNotice({ notice, magic, children }: {
  notice: CheckNotice;
  magic: KitMagic;
  /** What the screen says anyway, in front of the notice. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => { haptic('tap'); setOpen(true); }}
        aria-haspopup="dialog"
        className="flex min-h-11 w-full items-center justify-center rounded-xl px-1 text-center font-sans text-[12px] leading-snug text-champagne/75"
      >
        <span className="text-pretty">
          {children}{children ? ' ' : ''}
          <span className="text-ivory/90 underline decoration-ivory/35 underline-offset-[3px]">{notice.line}</span>
          <Info className="ml-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />
        </span>
      </button>
      {createPortal(
        <AnimatePresence>
          {open && (
            <div className="fixed inset-0 z-[120]">
              <ResponsiveSheet onClose={() => setOpen(false)} label="What the AI check does" tone="dark">
                <CheckNoticeBody
                  notice={notice}
                  magic={magic}
                  onClose={() => setOpen(false)}
                  // A new tab: the photo on this screen has not been sent yet.
                  link={(
                    <a
                      href="/privacy"
                      target="_blank"
                      rel="noopener"
                      className="inline-flex min-h-12 items-center px-4 font-sans text-[14px] font-semibold underline underline-offset-4 sc-ink"
                    >
                      How we look after photos
                    </a>
                  )}
                />
              </ResponsiveSheet>
            </div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
