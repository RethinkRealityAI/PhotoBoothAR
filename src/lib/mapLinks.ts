/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Which Wanderwall an event feeds (migration 066). An event posts to its own
 * map, to another event's map in the same organisation (linked at once), or
 * to another organisation's map once that map's owner approves the request.
 * The four RPCs below are the only writers of `events.config.map.wall` the
 * app uses; each checks on the server that the caller belongs to the event
 * it is acting for.
 *
 * HANDLED FAILURES: every call resolves to a plain result; a refused or
 * failed request is `'error'` / `null`, never a throw, and changes nothing.
 */
import { supabase } from './supabase';

export type MapLinkStatus = 'pending' | 'approved' | 'declined';
export type MapLinkRequest = MapLinkStatus | 'not_found' | 'bad_map' | 'busy' | 'error';

export interface MapLinkRow {
  /** 'out' = a map this event asked to post to; 'in' = an event posting (or asking to post) here. */
  direction: 'out' | 'in';
  sourceSlug: string;
  sourceName: string;
  mapSlug: string;
  mapName: string;
  status: MapLinkStatus;
}

const REQUEST_RESULTS: readonly string[] = ['approved', 'pending', 'not_found', 'bad_map', 'busy'];

/** Post this event's photos to another map. Same organisation = 'approved' at once. */
export async function requestMapLink(sourceSlug: string, mapSlug: string): Promise<MapLinkRequest> {
  const { data, error } = await supabase.rpc('request_map_link', { p_source: sourceSlug, p_map: mapSlug });
  if (error || typeof data !== 'string' || !REQUEST_RESULTS.includes(data)) {
    if (error) console.error('[mapLinks] request', error);
    return 'error';
  }
  return data as MapLinkRequest;
}

/** Back to this event's own map (and withdraw anything it asked for). */
export async function unlinkMap(sourceSlug: string): Promise<boolean> {
  const { error } = await supabase.rpc('unlink_map', { p_source: sourceSlug });
  if (error) console.error('[mapLinks] unlink', error);
  return !error;
}

/** The map's owner says yes or no to an event (also ends a link approved earlier). */
export async function decideMapLink(sourceSlug: string, mapSlug: string, approve: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('decide_map_link', { p_source: sourceSlug, p_map: mapSlug, p_approve: approve });
  if (error) console.error('[mapLinks] decide', error);
  return !error && (data === 'approved' || data === 'declined');
}

/** Links and requests around one of the caller's events. Null = could not read. */
export async function listMapLinks(slug: string): Promise<MapLinkRow[] | null> {
  const { data, error } = await supabase.rpc('list_map_links', { p_slug: slug });
  if (error || !Array.isArray(data)) {
    if (error) console.error('[mapLinks] list', error);
    return null;
  }
  return (data as Record<string, unknown>[]).flatMap((r) => {
    const status = r.status;
    if ((r.direction !== 'out' && r.direction !== 'in') || (status !== 'pending' && status !== 'approved' && status !== 'declined')) return [];
    return [{
      direction: r.direction,
      sourceSlug: String(r.source_slug ?? ''),
      sourceName: String(r.source_name ?? r.source_slug ?? ''),
      mapSlug: String(r.map_slug ?? ''),
      mapName: String(r.map_name ?? r.map_slug ?? ''),
      status,
    }];
  });
}
