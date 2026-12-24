/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The true proportions of photos and clips, read from the files themselves
 * (posts store no size). The picture is asked for at `displayWidth` through the
 * same address PostImage `whole` uses, so the browser fetches it once and the
 * tile paints from memory.
 */
import { useEffect, useState } from 'react';
import type { Post } from '../../types';
import { pixelWidth, transformedUrl } from '../mediaUrl';

/** Known sizes for this visit: width / height by photo address. */
const known = new Map<string, number>();
/** On bad wifi the page stops waiting and uses the booth's 9:16 for the rest. */
const GIVE_UP_MS = 4000;

function measure(post: Post, displayWidth: number): Promise<void> {
  const url = post.image_url;
  return new Promise((resolve) => {
    const keep = (w: number, h: number) => {
      if (w > 0 && h > 0) known.set(url, w / h);
      resolve();
    };
    if (post.media_type === 'video') {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      v.onloadedmetadata = () => keep(v.videoWidth, v.videoHeight);
      v.onerror = () => resolve();
      v.src = `${url}#t=0.1`;
      return;
    }
    const small = transformedUrl(url, { width: pixelWidth(displayWidth, window.devicePixelRatio || 1), resize: 'contain' });
    const img = new Image();
    img.onload = () => keep(img.naturalWidth, img.naturalHeight);
    // The resizer said no: PostImage falls back to the original, and so does this.
    img.onerror = () => {
      img.onerror = () => resolve();
      img.src = url;
    };
    if (small === null) img.onerror = () => resolve();
    img.src = small ?? url;
  });
}

/** width / height per post (NaN until known). `ready` = every one is measured, or time is up. */
export function useShapes(posts: readonly Post[], displayWidth: number): { shapes: number[]; ready: boolean } {
  const key = posts.map((p) => p.image_url).join(' ');
  const [settled, setSettled] = useState('');
  useEffect(() => {
    let live = true;
    const settle = () => { if (live) setSettled(key); };
    const late = window.setTimeout(settle, GIVE_UP_MS);
    void Promise.all(posts.filter((p) => !known.has(p.image_url)).map((p) => measure(p, displayWidth))).then(settle);
    return () => { live = false; window.clearTimeout(late); };
    // `key` is the posts, by value: a new array of the same photos must not start over.
  }, [key, displayWidth]);
  return { shapes: posts.map((p) => known.get(p.image_url) ?? NaN), ready: settled === key || posts.every((p) => known.has(p.image_url)) };
}
