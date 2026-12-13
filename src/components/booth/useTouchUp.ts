/**
 * Touch up state for one capture in review (platform photos only).
 *
 * The chosen look REPLACES the booth's capturedDataUrl, so Download, Share,
 * Send, the send-off and a retry all use the touched-up photo; the original
 * is kept here so "Original" (and hold-to-compare) can bring it back. Every
 * look is graded at most once per capture and cached. A generation counter
 * drops a slow result that lands after a retake, and only the LATEST pick is
 * ever applied, so quick taps across the looks never end on a stale one.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_RETOUCH_ID, RETOUCH_LOOKS, preferredLook, setPreferredLook, type RetouchLookId } from '../../lib/retouch';
import { track } from '../../lib/telemetry';
import { haptic } from '../../lib/haptics';
import type { CaptureLayers } from './StageCanvas';
import { encodeRgba, gradeSource, loadTouchUpSource, shrinkSource, type TouchUpSource } from './touchUp';

export type TouchUpChoice = RetouchLookId | 'original';

export interface TouchUpUi {
  /** The look on the photo now (null = original). */
  look: RetouchLookId | null;
  /** The look being graded, if any. */
  busy: RetouchLookId | null;
  /** The look strip is showing. */
  open: boolean;
  /** Small previews of each choice, as they become ready. */
  thumbs: Partial<Record<TouchUpChoice, string>>;
  originalUrl: string | null;
  onToggleOpen: () => void;
  onPick: (choice: TouchUpChoice) => void;
}

const THUMB_DIVISOR = 8; // 1080x1920 → 135x240

export function useTouchUp(opts: {
  /** Platform booth, photo, in review. */
  active: boolean;
  capturedDataUrl: string | null;
  setCapturedDataUrl: (url: string) => void;
}): { ui: TouchUpUi | null; reset: () => void; setLayers: (l: CaptureLayers | null) => void } {
  const { active, capturedDataUrl, setCapturedDataUrl } = opts;
  const genRef = useRef(0);
  const rawRef = useRef<string | null>(null);
  const layersRef = useRef<CaptureLayers | null>(null);
  const sourceRef = useRef<Promise<TouchUpSource> | null>(null);
  const cacheRef = useRef(new Map<RetouchLookId, string>());
  const wantedRef = useRef<TouchUpChoice | null>(null);
  const thumbsStartedRef = useRef(false);
  const [look, setLook] = useState<RetouchLookId | null>(null);
  const [busy, setBusy] = useState<RetouchLookId | null>(null);
  const [open, setOpen] = useState(false);
  const [thumbs, setThumbs] = useState<Partial<Record<TouchUpChoice, string>>>({});

  const reset = useCallback(() => {
    genRef.current += 1;
    rawRef.current = null;
    layersRef.current = null;
    sourceRef.current = null;
    cacheRef.current = new Map();
    wantedRef.current = null;
    thumbsStartedRef.current = false;
    setLook(null);
    setBusy(null);
    setOpen(false);
    setThumbs({});
  }, []);

  const setLayers = useCallback((l: CaptureLayers | null) => { layersRef.current = l; }, []);

  const source = useCallback((): Promise<TouchUpSource> | null => {
    const raw = rawRef.current;
    if (!raw) return null;
    if (!sourceRef.current) {
      sourceRef.current = loadTouchUpSource(raw, layersRef.current);
      layersRef.current = null; // decoded: the canvases can go
    }
    return sourceRef.current;
  }, []);

  const startThumbs = useCallback(() => {
    if (thumbsStartedRef.current) return;
    const src = source();
    if (!src) return;
    thumbsStartedRef.current = true;
    const gen = genRef.current;
    void (async () => {
      try {
        const small = shrinkSource(await src, THUMB_DIVISOR);
        if (gen !== genRef.current) return;
        setThumbs((t) => ({ ...t, original: encodeRgba(small.composite, small.w, small.h, 0.8) }));
        for (const l of RETOUCH_LOOKS) {
          const rgba = await gradeSource(small, l.id, 1 / THUMB_DIVISOR);
          if (gen !== genRef.current) return;
          setThumbs((t) => ({ ...t, [l.id]: encodeRgba(rgba, small.w, small.h, 0.8) }));
        }
      } catch (e) {
        console.warn('[touch up] previews failed', e);
      }
    })();
  }, [source]);

  const apply = useCallback(async (choice: TouchUpChoice) => {
    const raw = rawRef.current;
    if (!raw) return;
    wantedRef.current = choice;
    if (choice === 'original') {
      setBusy(null);
      setCapturedDataUrl(raw);
      setLook(null);
      return;
    }
    const cached = cacheRef.current.get(choice);
    if (cached) {
      setBusy(null);
      setCapturedDataUrl(cached);
      setLook(choice);
      return;
    }
    const gen = genRef.current;
    setBusy(choice);
    try {
      const src = await source()!;
      const rgba = await gradeSource(src, choice);
      if (gen !== genRef.current) return;
      const url = encodeRgba(rgba, src.w, src.h);
      cacheRef.current.set(choice, url);
      if (wantedRef.current !== choice) return; // the guest moved on
      setCapturedDataUrl(url);
      setLook(choice);
      setBusy(null);
    } catch (e) {
      // The photo on screen (and what sends) stays as it was.
      console.warn('[touch up] failed', e);
      if (gen === genRef.current && wantedRef.current === choice) {
        setBusy(null);
        haptic('error');
      }
    }
  }, [setCapturedDataUrl, source]);

  // The photo was cleared (retake, take another): forget everything about it,
  // even on a path that did not call reset().
  useEffect(() => {
    if (capturedDataUrl === null && rawRef.current !== null) reset();
  }, [capturedDataUrl, reset]);

  // Entering review: remember the untouched photo, and give a guest who chose
  // a look before the same look again straight away.
  useEffect(() => {
    if (!active || !capturedDataUrl || rawRef.current !== null) return;
    rawRef.current = capturedDataUrl;
    const pref = preferredLook();
    if (pref) void apply(pref);
  }, [active, capturedDataUrl, apply]);

  const onToggleOpen = useCallback(() => {
    haptic('toggle');
    const next = !open;
    setOpen(next);
    if (!next) return;
    startThumbs();
    // First open on an untouched photo: the default look goes on at once,
    // so one tap already does something.
    if (wantedRef.current === null) {
      setPreferredLook(DEFAULT_RETOUCH_ID);
      track('touch_up_picked', { look: DEFAULT_RETOUCH_ID, via: 'open' });
      void apply(DEFAULT_RETOUCH_ID);
    }
  }, [open, apply, startThumbs]);

  const onPick = useCallback((choice: TouchUpChoice) => {
    haptic('select');
    setPreferredLook(choice === 'original' ? null : choice);
    track('touch_up_picked', { look: choice, via: 'strip' });
    void apply(choice);
  }, [apply]);

  if (!active) return { ui: null, reset, setLayers };
  return {
    ui: { look, busy, open, thumbs, originalUrl: rawRef.current, onToggleOpen, onPick },
    reset,
    setLayers,
  };
}
