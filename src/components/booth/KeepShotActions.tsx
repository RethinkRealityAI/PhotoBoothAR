/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * KeepShotActions — Download and Share, as two separate buttons, for the shot
 * the guest just took.
 *
 *   • Download saves the file and never opens the share sheet. On iPhone a
 *     downloaded PHOTO would land in Files, not Photos, so Download opens the
 *     photo full size with "press and hold, then Save to Photos" (and a "Save
 *     to Files instead" link). An iPhone video goes to Files with a note on
 *     how to reach Photos. The rules live in lib/captureShare.ts.
 *   • Share opens the native share sheet with the real file (Instagram,
 *     WhatsApp, AirDrop, Save Image). It only appears where the browser can
 *     share this file; elsewhere Download takes the whole row.
 *
 * The File is built the moment the buttons mount, so the Share tap calls
 * `navigator.share()` with nothing awaited first (it needs a recent tap).
 *
 * Platform screens only — the legacy review keeps its two icon buttons.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share } from 'lucide-react';
import { canShareFiles, downloadBlob } from '../../lib/bulkSave';
import {
  captureFileName,
  downloadNote,
  downloadPlan,
  shareMessage,
  shareOutcomeNote,
  type CaptureMedia,
} from '../../lib/captureShare';
import { isIos } from '../../lib/pwa/install';
import { haptic } from '../../lib/haptics';
import { useEvent } from '../../events/EventContext';
import { track } from '../../lib/telemetry';
import { captureDownloaded, captureShared } from '../../lib/funnelEvents';

interface Props {
  /** Data URL (photo) or object URL (video) of the capture. */
  dataUrl: string;
  /** The in-memory bytes when the booth still holds them (videos). Saves a
   *  re-read of the object URL. */
  blob?: Blob | null;
  mediaType: CaptureMedia;
  /** `primary` = the foil call to action; `glass` = a quieter secondary. */
  tone?: 'primary' | 'glass';
  className?: string;
}

function canShareThis(file: File | null): boolean {
  if (!file || !canShareFiles()) return false;
  try {
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    return nav.canShare ? nav.canShare({ files: [file] }) : false;
  } catch {
    return false;
  }
}

function onIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return isIos(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

export default function KeepShotActions({ dataUrl, blob, mediaType, tone = 'primary', className = '' }: Props) {
  const { config } = useEvent();
  const [file, setFile] = useState<File | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /** Object URL of the photo shown in the iPhone press-and-hold view. */
  const [holdUrl, setHoldUrl] = useState<string | null>(null);
  const busyRef = useRef(false);
  const ios = onIos();
  // Before the File exists, guess from the probe so Share doesn't pop in.
  const [shareable, setShareable] = useState(() => canShareFiles());
  const noun = mediaType === 'video' ? 'video' : 'photo';
  /** Photo or video, for the funnel events (lib/funnelEvents). */
  const funnelMedia = mediaType === 'video' ? 'video' : 'photo';

  useEffect(() => {
    let alive = true;
    setFile(null);
    setFailed(false);
    (async () => {
      try {
        const bytes = blob ?? (await (await fetch(dataUrl)).blob());
        const type = bytes.type || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg');
        const name = captureFileName(config.copy.filePrefix, mediaType, type, Date.now());
        const f = new File([bytes], name, { type });
        if (!alive) return;
        setFile(f);
        // The real file decides: some browsers share photos but refuse WebM.
        setShareable(canShareThis(f));
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => { alive = false; };
  }, [dataUrl, blob, mediaType, config.copy.filePrefix]);

  // Release the press-and-hold photo when the view closes or we unmount.
  useEffect(() => {
    if (!holdUrl) return;
    return () => URL.revokeObjectURL(holdUrl);
  }, [holdUrl]);

  /** Null when the file is ready; otherwise says why and returns. */
  function notReady(): boolean {
    if (file) return false;
    // Still preparing (rare: a few ms) or the local read failed.
    setNote(failed ? `Couldn’t read the ${noun} on this phone.` : 'One moment…');
    return true;
  }

  function saveFile(f: File) {
    downloadBlob(f, f.name);
    setNote(downloadNote(mediaType, ios));
  }

  function handleDownload() {
    haptic('tap');
    setNote(null);
    if (notReady() || !file) return;
    if (downloadPlan(mediaType, ios) === 'hold') {
      track(...captureDownloaded(funnelMedia, 'hold'));
      setHoldUrl(URL.createObjectURL(file));
      return;
    }
    track(...captureDownloaded(funnelMedia, 'file'));
    saveFile(file);
  }

  async function handleShare() {
    if (busyRef.current) return;
    haptic('tap');
    setNote(null);
    if (notReady() || !file) return;
    busyRef.current = true;
    try {
      const text = shareMessage(config.copy.shareText, config.copy.eventName);
      const payload: ShareData = { files: [file] };
      if (config.copy.shareTitle) payload.title = config.copy.shareTitle;
      if (text) payload.text = text;
      await navigator.share(payload);
      track(...captureShared(funnelMedia, 'share_sheet'));
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      // Closing the sheet is a choice, not an error.
      setNote(shareOutcomeNote(name === 'AbortError' ? 'cancelled' : 'failed'));
    } finally {
      busyRef.current = false;
    }
  }

  const toneClass = tone === 'primary'
    ? 'bg-foil text-[color:var(--on-accent)] glow-accent font-label uppercase tracking-luxe hover:brightness-110'
    : 'glass text-champagne/80 font-label uppercase tracking-wide hover:text-ivory';
  const button = `pressable flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs transition-all active:scale-95 ${toneClass}`;

  return (
    <div className={`flex flex-col items-stretch gap-1.5 ${className}`}>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleDownload}
          aria-label={`Download your ${noun}`}
          aria-describedby={note ? 'keep-shot-note' : undefined}
          className={button}
        >
          <Download className="h-4 w-4" aria-hidden />
          Download
        </button>
        {shareable && (
          <button
            type="button"
            onClick={handleShare}
            aria-label={`Share your ${noun}`}
            aria-describedby={note ? 'keep-shot-note' : undefined}
            className={button}
          >
            <Share className="h-4 w-4" aria-hidden />
            Share
          </button>
        )}
      </div>
      {note && (
        <p id="keep-shot-note" role="status" className="text-center font-sans text-[11px] leading-snug text-champagne/60">
          {note}
        </p>
      )}
      {holdUrl && file && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Save your photo"
          className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-4 bg-black/90 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] text-white"
        >
          <p className="max-w-xs text-center font-sans text-sm leading-snug text-white/90">
            Press and hold the photo, then tap <strong className="font-semibold text-white">Save to Photos</strong>.
          </p>
          <img
            src={holdUrl}
            alt="Your photo"
            className="max-h-[68vh] max-w-full rounded-xl object-contain shadow-2xl [-webkit-touch-callout:default] select-auto"
          />
          <div className="flex w-full max-w-xs flex-col gap-2">
            <button
              type="button"
              onClick={() => { haptic('tap'); setHoldUrl(null); }}
              className="min-h-12 rounded-xl bg-white font-sans text-sm font-semibold text-black active:scale-95"
            >
              Done
            </button>
            <button
              type="button"
              onClick={() => { downloadBlob(file, file.name); setHoldUrl(null); setNote('Saved to Files › Downloads.'); }}
              className="min-h-11 rounded-xl font-sans text-xs text-white/70 underline underline-offset-4 hover:text-white"
            >
              Save to Files instead
            </button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
