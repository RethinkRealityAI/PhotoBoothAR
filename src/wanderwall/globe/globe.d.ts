import type { FeedMedia, MapFeed } from '../geo';

export interface GlobeOptions {
  reduced: boolean;
  mobile: boolean;
  /** Container the globe fills with one HTML label per pin. */
  labels?: HTMLElement | null;
  /** The headline block: floating previews keep clear of it. */
  hero?: HTMLElement | null;
  /** Where the planet opens while nothing is pinned yet (the trip's first stop). */
  home?: { lat: number; lng: number } | null;
  /** The planned stops, in order: drawn as a dashed thread of light. */
  route?: readonly { lat: number; lng: number }[];
  /** A small version of a photo for its pin, or null to use the photo itself. */
  thumb?: (url: string) => string | null;
  onSelect: (key: string) => void;
  onHover?: (key: string | null) => void;
  onUserMove?: () => void;
  /** Beamy was tapped. */
  onBobo?: () => void;
  onArrive?: (key: string) => void;
  onLandmark?: () => void;
  onBeamImpact?: (key: string) => void;
  onSummoned?: (loc: { lat: number; lng: number }) => void;
  onSummonEnd?: () => void;
  onHoloRect?: (rect: unknown) => void;
}

export interface Globe {
  setFeed(feed: MapFeed): void;
  /** Spins to a position and raises a beacon there (no pin needed). */
  summon(loc: { lat: number; lng: number }): boolean;
  endSummon(): void;
  readonly summoned: boolean;
  focus(key: string, opts?: { instant?: boolean }): boolean;
  showMedia(item: FeedMedia): void;
  clearFocus(): void;
  /** The newest photo floating over its pin while nothing is open. */
  preview(key: string | null, item?: FeedMedia | null): void;
  ping(key: string): void;
  /** A beam from the sky onto a place: a photo just landed. */
  beam(key: string): boolean;
  glitch(): void;
  readonly video: HTMLVideoElement | null;
  readonly focused: string | null;
  setShift(shift: { x?: number; y?: number }): void;
  resize(): void;
  /** Stops drawing while another view covers the globe. */
  setPaused(paused: boolean): void;
  boboScreen(): { x: number; y: number };
  /** Places guests added that have a drawing or a 3D model of their own. */
  setAdded(list: readonly { place: string; city: string; picture: string | null; model: string | null }[]): void;
  destroy(): void;
}

export function createGlobe(canvas: HTMLCanvasElement, opts: GlobeOptions): Promise<Globe>;
