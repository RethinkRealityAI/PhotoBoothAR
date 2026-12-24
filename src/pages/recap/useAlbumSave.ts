/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Saving many of the album's photos in one go: "Every photo" (RecapTakeHome)
 * and "Save highlights" (RecapHighlights) both run on this. The work is
 * lib/bulkSave, the engine behind the wall's Save photos and My Photos: mobile
 * browsers accept ONE file handover per tap, so the bytes are collected first
 * (with honest progress) and a fresh tap hands them to the share sheet or saves
 * a single .zip.
 */
import { useMemo, useRef, useState } from 'react';
import type { Post } from '../../types';
import {
  ArchiveTooBigError, ZipLimitError, archiveOf, canShareFiles, collectFiles, downloadBlob, shareFiles, type CollectedFile,
} from '../../lib/bulkSave';
import { shareableVideo } from '../../lib/mp4Export';

export type PhotoSave =
  | { phase: 'idle' }
  | { phase: 'collecting'; done: number; total: number }
  | { phase: 'ready'; files: CollectedFile[]; failed: number }
  | { phase: 'error'; message: string };

/** What came of a handover: saved, the guest changed their mind, or a line saying why not. */
export type HandOff = { saved: boolean; error: string | null };

export function useAlbumSave(photos: readonly Post[], opts: { filePrefix: string; title: string; zipName: string }) {
  const { filePrefix, title, zipName } = opts;
  const [save, setSave] = useState<PhotoSave>({ phase: 'idle' });
  const shareable = useMemo(() => canShareFiles(), []);
  const files = useRef<CollectedFile[]>([]);

  /** Fetch every file. True when there is something to hand over. */
  async function collect(): Promise<boolean> {
    const items = photos.map((p) => ({
      id: p.id,
      url: p.image_url,
      kind: p.media_type === 'video' ? ('video' as const) : ('image' as const),
      createdAt: Date.parse(p.created_at) || 0,
    }));
    setSave({ phase: 'collecting', done: 0, total: items.length });
    try {
      const res = await collectFiles(items, {
        filePrefix,
        prepareVideo: shareableVideo,
        onProgress: (done, total) => setSave({ phase: 'collecting', done, total }),
      });
      if (res.files.length === 0) {
        setSave({ phase: 'error', message: 'We couldn’t download any photos just now. Check your connection and try again.' });
        return false;
      }
      files.current = res.files;
      setSave({ phase: 'ready', files: res.files, failed: res.failures.length });
      return true;
    } catch (e) {
      setSave({
        phase: 'error',
        message: e instanceof ArchiveTooBigError
          ? 'That’s more than this device can hold at once. Save your favourites one by one below.'
          : 'Something went wrong collecting the photos. Try again in a moment.',
      });
      return false;
    }
  }

  async function handOff(mode: 'share' | 'zip'): Promise<HandOff> {
    if (files.current.length === 0) return { saved: false, error: null };
    if (mode === 'share') {
      const out = await shareFiles(files.current, { title });
      if (out === 'shared' || out === 'cancelled') return { saved: out === 'shared', error: null };
    }
    try {
      downloadBlob(archiveOf(files.current), `${(filePrefix || 'event').replace(/[^A-Za-z0-9]+/g, '-')}-${zipName}.zip`);
      return { saved: true, error: null };
    } catch (e) {
      return {
        saved: false,
        error: e instanceof ZipLimitError
          ? 'That’s too many photos for one file on this device. Save your favourites one by one below.'
          : 'We couldn’t make the file on this device. Try another browser.',
      };
    }
  }

  return { save, shareable, collect, handOff };
}
