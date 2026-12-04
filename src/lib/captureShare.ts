/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Keeping the shot a guest just took — the pure half.
 *
 * The UI built on this (components/booth/KeepShotActions.tsx) is two
 * buttons, Download and Share, because one "Save or share" button that
 * always opened the share sheet left guests no plain way to just keep the
 * file. Two facts shape them:
 *
 *   • On iPhone, `<a download>` puts a photo in the Files app, not Photos
 *     (see downloadPlan below for how Download handles that).
 *   • `navigator.share()` needs a recent tap. Building the File only after
 *     the tap (an awaited fetch, even of a local blob URL) can outlast that on
 *     a slow phone, so the File is prepared as soon as the screen appears and
 *     the tap shares it with nothing awaited first.
 *
 * Browser APIs stay in the component; everything here is plain data so the
 * node-env suite can pin it.
 */

export type CaptureMedia = 'image' | 'video';

/** The extension that matches the bytes. Recordings are MP4 in most browsers
 *  now (lib/mp4Export.ts) but can still be WebM, and a wrong extension makes
 *  players treat the file as corrupt. */
export function captureExtension(mediaType: CaptureMedia, mime: string | null | undefined): string {
  const type = (mime ?? '').toLowerCase();
  if (mediaType === 'video') {
    if (type.includes('mp4') || type.includes('quicktime')) return 'mp4';
    if (type.includes('webm')) return 'webm';
    return 'mp4';
  }
  if (type.includes('png')) return 'png';
  if (type.includes('webp')) return 'webp';
  return 'jpg';
}

/** `<Prefix>-<timestamp>.<ext>`; a blank prefix falls back to "Beamwall". */
export function captureFileName(
  prefix: string | null | undefined,
  mediaType: CaptureMedia,
  mime: string | null | undefined,
  now: number,
): string {
  const safe = (prefix ?? '').replace(/[^a-zA-Z0-9_-]+/g, '') || 'Beamwall';
  return `${safe}-${Math.max(0, Math.floor(now))}.${captureExtension(mediaType, mime)}`;
}

/**
 * What the Download button does on this phone.
 *
 *   • `file`  — a plain `<a download>`. Android and desktop put it in
 *     Downloads; iPhone asks "Download?" and puts it in Files › Downloads.
 *   • `hold`  — iPhone photos only. A downloaded photo lands in Files, not
 *     Photos, which is not what a guest means by "download". iOS Safari DOES
 *     offer "Save to Photos" on a press-and-hold of an image, so Download
 *     opens the photo full size with that one instruction (and a "Save to
 *     Files instead" link). A video has no such press-and-hold save, so it
 *     goes to Files and the note says how to reach Photos.
 *
 * Share is never forced on a guest who tapped Download.
 */
export type DownloadPlan = 'file' | 'hold';

export function downloadPlan(mediaType: CaptureMedia, ios: boolean): DownloadPlan {
  return ios && mediaType === 'image' ? 'hold' : 'file';
}

/** The line shown after a Download tap (null = nothing to add). */
export function downloadNote(mediaType: CaptureMedia, ios: boolean): string | null {
  if (mediaType === 'video' && ios) {
    return 'Tap Download in the prompt. It goes to Files › Downloads. For Photos, use Share › Save Video.';
  }
  return mediaType === 'video' ? 'Your video is downloading.' : 'Your photo is downloading.';
}

/**
 * The text that rides along with a share. Some targets (Messages, WhatsApp)
 * show it beside the photo; Instagram ignores it. Empty pieces are dropped,
 * and the event name is not repeated when the share text already carries it.
 */
export function shareMessage(shareText: string | null | undefined, eventName: string | null | undefined): string {
  const text = (shareText ?? '').trim();
  const name = (eventName ?? '').trim();
  if (text) return text;
  return name ? `My moment from ${name}.` : '';
}

/** How a finished Share attempt is reported (null = say nothing: a closed
 *  share sheet is the guest's choice, not an error). A failed share never
 *  turns into a download behind the guest's back; it points at the button. */
export function shareOutcomeNote(outcome: 'shared' | 'cancelled' | 'failed'): string | null {
  return outcome === 'failed' ? 'Couldn’t open sharing here. Use Download instead.' : null;
}
