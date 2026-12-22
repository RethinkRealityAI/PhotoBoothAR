/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Fetch another page's code before it is asked for. The list of files each page
 * needs is already in the HTML (lib/eventBoot chunkTable, left on
 * window.__bwChunks by the boot script; legacy builds have none, so all of this
 * does nothing there).
 *
 *  - prefetchRoutesIdle: once a guest page has settled, the pages its tabs lead
 *    to, one at a time and at low priority. Files only land in the browser's
 *    cache: nothing runs, and a failed download costs nothing later.
 *  - preloadPath: a finger just went down on a link. The page is certain
 *    enough to load for real, a tenth of a second before the tap lands.
 */
import { EVENT_SEGMENT_ROUTES, parseEventPath, PLATFORM_PATH_ROUTES, type BootRoute } from './eventBoot';

export interface ChunkTable {
  files: string[];
  routes: Record<string, number[]>;
}

/** The boot script's table, or null (legacy build, dev server, odd page). */
export function readChunkTable(raw: unknown): ChunkTable | null {
  const t = raw as Partial<ChunkTable> | null | undefined;
  if (!t || !Array.isArray(t.files) || typeof t.routes !== 'object' || t.routes === null) return null;
  return t as ChunkTable;
}

export function filesFor(table: ChunkTable | null, route: BootRoute | null): string[] {
  if (table === null || route === null || !Object.prototype.hasOwnProperty.call(table.routes, route)) return [];
  return table.routes[route].map((i) => table.files[i]).filter((f): f is string => typeof f === 'string');
}

/** Which page a link leads to, if it is one we know the files of. */
export function routeForPath(pathname: string): BootRoute | null {
  const ev = parseEventPath(pathname);
  if (ev) return ev.route;
  return Object.prototype.hasOwnProperty.call(PLATFORM_PATH_ROUTES, pathname) ? PLATFORM_PATH_ROUTES[pathname] : null;
}

/** Is this connection one to spend ahead on? */
export function mayPrefetch(conn: { saveData?: boolean; effectiveType?: string } | undefined): boolean {
  if (!conn) return true; // Safari says nothing
  return conn.saveData !== true && conn.effectiveType !== 'slow-2g' && conn.effectiveType !== '2g';
}

const table = () => readChunkTable((globalThis as { __bwChunks?: unknown }).__bwChunks);
const asked = new Set<string>();

/** Low-priority downloads of these pages' files, one after another. Returns a stop. */
export function prefetchRoutesIdle(segments: readonly (keyof typeof EVENT_SEGMENT_ROUTES)[], delayMs = 2500): () => void {
  let stopped = false;
  const conn = typeof navigator === 'undefined' ? undefined
    : (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (!mayPrefetch(conn)) return () => {};
  const files = [...new Set(segments.flatMap((s) => filesFor(table(), EVENT_SEGMENT_ROUTES[s] ?? null)))];
  if (files.length === 0) return () => {};
  const run = async () => {
    for (const f of files) {
      if (stopped) return;
      if (asked.has(f)) continue;
      asked.add(f);
      try {
        const r = await fetch(f, { priority: 'low' } as RequestInit);
        await r.arrayBuffer();
      } catch {
        asked.delete(f);
        return; // the connection has better things to do
      }
    }
  };
  const t = setTimeout(() => { void run(); }, delayMs);
  return () => { stopped = true; clearTimeout(t); };
}

/** The guest is pressing a link to `pathname`: load that page's code now. */
export function preloadPath(pathname: string): void {
  for (const f of filesFor(table(), routeForPath(pathname))) {
    const key = `now:${f}`;
    if (asked.has(key)) continue;
    asked.add(key);
    const link = document.createElement('link');
    link.rel = 'modulepreload';
    link.crossOrigin = '';
    link.href = f;
    document.head.appendChild(link);
  }
}
