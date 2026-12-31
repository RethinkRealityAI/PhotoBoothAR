/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Which photo the welcome page's booth preview shows. It must read as ONE
 * booth screen, but a guest's newest post may be a photo strip (2-3 shots
 * stacked on one 9:16 card) and posts carry no marker for that. So the
 * newest few photos are sampled at 90×160 and classified
 * (scenePage.stripShots): the newest single shot wins; when every candidate
 * is a strip, the newest strip is shown cropped to its first panel.
 *
 * Failure paths: an image that cannot be read (CORS refused, decode error,
 * timeout, no 2D context) counts as a single shot, so the preview never
 * goes blank because the check failed. Results are cached per URL.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Post } from '../../types';
import { transformedUrl } from '../../lib/mediaUrl';
import { boothScreen, type BoothScreen, honoureePhoto, boothShowcase, heroFrameUrl, type ShowcaseCard, STRIP_SAMPLE_H, STRIP_SAMPLE_W, stripPanelCrop, stripShots } from '../../lib/scenePage';
import { buildCatalog } from '../../lib/catalog';
import { effectiveOpeningLookId } from '../../lib/openingLook';
import { useEvent } from '../../events/EventContext';
import { useStore } from '../../store';
import { coverTemplateOfId, normalizeCovers } from '../../lib/cover/spec';
import { useCoverArt } from '../booth/useCoverArt';
import { BOOTH_STANDIN, DECK_PEOPLE } from './samplePhotos';
import { deckPrints, ownFrameUrls, type Print } from '../../lib/printDeck';

/** Newest photos checked before giving up and cropping a strip. */
const MAX_CANDIDATES = 6;
const CHECK_TIMEOUT_MS = 4000;

const verdicts = new Map<string, 0 | 2 | 3>();

function classify(url: string): Promise<0 | 2 | 3> {
  const known = verdicts.get(url);
  if (known !== undefined) return Promise.resolve(known);
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const done = (v: 0 | 2 | 3) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      verdicts.set(url, v);
      resolve(v);
    };
    const timer = setTimeout(() => done(0), CHECK_TIMEOUT_MS);
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = STRIP_SAMPLE_W;
        canvas.height = STRIP_SAMPLE_H;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return done(0);
        ctx.drawImage(img, 0, 0, STRIP_SAMPLE_W, STRIP_SAMPLE_H);
        const { data } = ctx.getImageData(0, 0, STRIP_SAMPLE_W, STRIP_SAMPLE_H);
        const lum = new Float32Array(STRIP_SAMPLE_W * STRIP_SAMPLE_H);
        for (let i = 0; i < lum.length; i += 1) {
          lum[i] = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2];
        }
        done(stripShots(lum, STRIP_SAMPLE_W, STRIP_SAMPLE_H));
      } catch {
        // A tainted canvas (no CORS) throws on getImageData: unknown = single.
        done(0);
      }
    };
    img.onerror = () => done(0);
    img.src = transformedUrl(url, { width: 180 }) ?? url;
  });
}

export interface BoothShot {
  post?: Post;
  /** Set when `post` is a strip: show only its first panel. */
  crop?: { cx: number; cy: number; scale: number };
}

/** `photos` oldest first (scenePage.wallFieldPhotos). */
export function useBoothShot(photos: readonly Post[]): BoothShot {
  const [shot, setShot] = useState<BoothShot>({});
  // The effect re-runs only when the candidate ids change, not on every new
  // array the store hands back.
  const latest = useRef(photos);
  latest.current = photos;
  const key = photos.slice(-MAX_CANDIDATES).map((p) => p.id).join('|');
  useEffect(() => {
    const candidates = latest.current.slice(-MAX_CANDIDATES).reverse();
    if (candidates.length === 0) {
      setShot({});
      return;
    }
    let cancelled = false;
    void (async () => {
      let firstStrip: { post: Post; shots: 2 | 3 } | null = null;
      for (const p of candidates) {
        const shots = await classify(p.image_url);
        if (cancelled) return;
        if (shots === 0) {
          setShot({ post: p });
          return;
        }
        firstStrip ??= { post: p, shots };
      }
      if (!cancelled && firstStrip) setShot({ post: firstStrip.post, crop: stripPanelCrop(firstStrip.shots) });
    })();
    return () => {
      cancelled = true;
    };
  }, [key]);
  return shot;
}

/** The booth's own catalogue, from the store only: the caller's page fetches
 *  the experiences, preset overrides and wall settings. */
function useBoothCatalog() {
  const { config } = useEvent();
  const experiences = useStore((s) => s.experiences);
  const linkedGlobals = useStore((s) => s.linkedGlobals);
  const experiencesLoaded = useStore((s) => s.experiencesLoaded);
  const presetOverrides = useStore((s) => s.presetOverrides);
  return useMemo(
    () => buildCatalog(
      config.arContent,
      experiencesLoaded ? experiences : [],
      presetOverrides,
      experiencesLoaded ? linkedGlobals : [],
      true,
    ),
    [config.arContent, experiences, experiencesLoaded, linkedGlobals, presetOverrides],
  );
}

/** The frame drawn over the booth preview (scenePage.heroFrameUrl). */
export function useHeroFrameUrl(): string | undefined {
  const { config } = useEvent();
  const wallDefault = useStore((s) => s.wallSettings.defaultExperienceId);
  const catalog = useBoothCatalog();
  return useMemo(
    () => heroFrameUrl(catalog, effectiveOpeningLookId(wallDefault, config.defaultExperienceId)),
    [catalog, config.defaultExperienceId, wallDefault],
  );
}

/** Longest the phone screen waits for an opening cover to be drawn before
 *  falling back to the catalogue frame. */
const COVER_DRAW_TIMEOUT_MS = 4000;

/**
 * When the opening Look is one of the event's magazine covers (platform
 * only), that cover's art drawn on this device. Covers are drawn at runtime
 * (useCoverArt), so they are never in the catalogue heroFrameUrl reads.
 * `pending` while it is being drawn; a cover that fails to draw (or takes
 * longer than COVER_DRAW_TIMEOUT_MS) stops being pending with no url, and
 * the screen falls back to the catalogue frame.
 */
function useOpeningCover(): { pending: boolean; url?: string } {
  const { config, source } = useEvent();
  const wallDefault = useStore((s) => s.wallSettings.defaultExperienceId);
  const template = source === 'db'
    ? coverTemplateOfId(effectiveOpeningLookId(wallDefault, config.defaultExperienceId))
    : null;
  const rawCovers = config.arContent.covers;
  const covers = useMemo(
    () => (template === null ? [] : normalizeCovers(rawCovers).filter((c) => c.template === template)),
    [template, rawCovers],
  );
  const art = useCoverArt(covers, config.copy.eventName, []);
  const [timedOut, setTimedOut] = useState(false);
  const wanted = covers.length > 0;
  useEffect(() => {
    setTimedOut(false);
    if (!wanted) return;
    const t = setTimeout(() => setTimedOut(true), COVER_DRAW_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [wanted, template]);
  if (!wanted || template === null) return { pending: false };
  const url = art[template];
  if (url !== undefined) return { pending: false, url };
  return { pending: !timedOut };
}

/** The looks floating round the booth preview (scenePage.boothShowcase). */
export function useBoothShowcase(max = 6): ShowcaseCard[] {
  const catalog = useBoothCatalog();
  return useMemo(() => boothShowcase(catalog, max), [catalog, max]);
}

/** Longest the phone screen waits for its pictures to decode before showing
 *  them anyway (a slow image then paints in place rather than never). */
const SCREEN_DECODE_TIMEOUT_MS = 3500;

/** `shared`: the booth's canvas draws this same picture, and only a CORS
 *  request can be drawn from. Asking the same way here means one download
 *  instead of two (BoothViewfinder asks the same way again). */
function decodeImage(url: string, shared: boolean): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    if (shared) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => { img.decode ? img.decode().then(resolve, () => resolve()) : resolve(); };
    img.onerror = () => resolve(); // a broken image must not hold the screen
    img.src = url;
  });
}

/** The splash pages' phone screen: the event's frame on a stand-in guest,
 *  or a finished booth look (scenePage.boothScreen). Never a wall photo.
 *
 *  null until the event's looks have loaded AND the screen's pictures have
 *  decoded: before that the hero frame is unknown, and showing the no-frame
 *  fallback, then the bare stand-in, then the framed shot made the phone
 *  swap pictures three times on every load. The viewfinder shows its own
 *  empty screen meanwhile, and the finished screen arrives once. */
export function useBoothScreen(): BoothScreen | null {
  const { config } = useEvent();
  const heroUrl = useHeroFrameUrl();
  const cover = useOpeningCover();
  const frameUrl = cover.url ?? heroUrl;
  const experiencesLoaded = useStore((s) => s.experiencesLoaded);
  const target = useMemo(
    () => (experiencesLoaded && !cover.pending ? boothScreen(frameUrl, BOOTH_STANDIN, honoureePhoto(config)) : null),
    [experiencesLoaded, cover.pending, frameUrl, config],
  );
  const [shown, setShown] = useState<BoothScreen | null>(null);
  useEffect(() => {
    if (!target) return;
    let alive = true;
    const urls = [target.photo, target.frame].filter((u): u is string => typeof u === 'string' && u !== '');
    const timer = setTimeout(() => { if (alive) setShown(target); }, SCREEN_DECODE_TIMEOUT_MS);
    void Promise.all(urls.map((u) => decodeImage(u, u === target.frame))).then(() => {
      clearTimeout(timer);
      if (alive) setShown(target);
    });
    return () => { alive = false; clearTimeout(timer); };
  }, [target]);
  return shown;
}

/**
 * The front door's deck of prints (lib/printDeck). Empty until the opening
 * shot is ready (useBoothScreen), then that shot alone; the prints behind it
 * join together once their pictures have decoded, so nothing ever pops in
 * half drawn and the first paint never waits for them. A deck picked by hand
 * (`config.deck`) needs no Looks, so it starts at once.
 */
export function usePrintDeck(): Print[] {
  const { config } = useEvent();
  const catalog = useBoothCatalog();
  const screen = useBoothScreen();
  const prints = useMemo(
    () => config.deck ?? (screen ? deckPrints({
      screen,
      frames: ownFrameUrls(catalog),
      own: honoureePhoto(config),
      splash: config.splashPhotos,
      people: DECK_PEOPLE,
    }) : []),
    [screen, catalog, config],
  );
  const key = prints.map((p) => p.id).join('|');
  const [ready, setReady] = useState('');
  const latest = useRef(prints);
  latest.current = prints;
  useEffect(() => {
    if (latest.current.length < 2) return;
    let alive = true;
    const urls = new Map<string, boolean>();
    for (const p of latest.current.slice(1)) {
      urls.set(p.photo, false);
      if (p.frame) urls.set(p.frame, true);
    }
    void Promise.all([...urls].map(([u, shared]) => decodeImage(u, shared))).then(() => { if (alive) setReady(key); });
    return () => { alive = false; };
  }, [key]);
  return ready === key ? prints : prints.slice(0, 1);
}
