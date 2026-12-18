/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Where photos go": the event's live wall, a Wanderwall map, or both
 * (lib/photoDestination; stored in events.config.map), and WHICH map:
 * this event's own, another of the host's events, or another organisation's
 * once its owner approves (lib/mapLinks, migration 066). Every host has it,
 * on every plan. The destination save reads the event's saved map first and
 * keeps its route, words and link, so switching the map off and on loses
 * nothing. Platform events only (`source === 'db'`).
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Globe2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fetchMyEvents, updateEventConfig, type HostEventRow } from '../../lib/host';
import { mapHref } from '../../lib/guestFlow';
import {
  destinationPatch, parseMapTarget, PHOTO_DESTINATIONS, readDestination, readMapWall, type PhotoDestination,
} from '../../lib/photoDestination';
import { decideMapLink, listMapLinks, requestMapLink, unlinkMap, type MapLinkRow } from '../../lib/mapLinks';
import { useEvent } from '../../events/EventContext';

const optionClass = (on: boolean) =>
  `pressable rounded-xl p-3 text-left min-h-[56px] transition-colors ${
    on ? 'glass border border-gold-400/60' : 'glass border border-white/5 hover:border-gold-400/30'
  }`;
const smallButton =
  'pressable rounded-lg border border-gold-400/40 px-3 min-h-11 font-sans text-[12px] font-semibold text-gold-300 hover:border-gold-400/70 disabled:opacity-50';

export default function PhotoDestinationSetting() {
  const { eventId, eventUuid, config, source, refreshConfig } = useEvent();
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [events, setEvents] = useState<HostEventRow[]>([]);
  const [links, setLinks] = useState<MapLinkRow[]>([]);
  const [other, setOther] = useState('');

  const usable = source === 'db' && typeof eventUuid === 'string' && eventUuid !== '';
  const current: PhotoDestination = config.mapOnly ? 'map' : config.mapEnabled ? 'both' : 'wall';

  const reload = useCallback(async () => {
    const [mine, rows] = await Promise.all([fetchMyEvents(), listMapLinks(eventId)]);
    setEvents(mine ?? []);
    setLinks(rows ?? []);
  }, [eventId]);

  useEffect(() => {
    if (usable && current !== 'wall') void reload();
  }, [usable, current, reload]);

  if (!usable) return null;

  const done = async (ok: boolean, good: string, bad = 'Couldn’t save. Nothing was changed.') => {
    if (ok) await Promise.all([refreshConfig(), reload()]);
    setSaving(false);
    setNote(ok ? { text: good, bad: false } : { text: bad, bad: true });
  };

  const choose = async (next: PhotoDestination) => {
    setSaving(true);
    setNote(null);
    // HANDLED FAILURES: an unreadable event or a refused write changes nothing
    // and says so; the page keeps showing what is really saved.
    const { data, error } = await supabase.from('events').select('config').eq('id', eventUuid).maybeSingle();
    const saved = error || !data ? null : ((data.config ?? {}) as Record<string, unknown>);
    const ok = saved !== null && await updateEventConfig(eventUuid, { map: destinationPatch(saved.map, next) });
    await done(ok, 'Saved. Guests see it on their next visit to the booth.');
  };

  const backToOwnMap = async () => {
    setSaving(true);
    setNote(null);
    await done(await unlinkMap(eventId), 'Saved. Photos go to this event’s own map.');
  };

  const join = async (target: string | null) => {
    if (target === null || target === eventId) {
      setNote({ text: 'That is not a map link. Paste the address of the map, for example beamwall.app/wanderwall/their-event.', bad: true });
      return;
    }
    setSaving(true);
    setNote(null);
    const res = await requestMapLink(eventId, target);
    if (res === 'approved') { setOther(''); await done(true, 'Linked. New photos from this event land on that map.'); return; }
    if (res === 'pending') { setOther(''); await done(true, 'Request sent. The link starts when that map’s host approves it.'); return; }
    await done(false, '', res === 'not_found'
      ? 'No map was found there. Check the link, and that the other event has its map switched on.'
      : res === 'bad_map'
        ? 'That event posts to another map itself, so it cannot be joined.'
        : res === 'busy'
          ? 'That map has too many requests waiting. Ask its host to answer them first.'
          : 'Couldn’t send the request. Nothing was changed.');
  };

  const decide = async (row: MapLinkRow, approve: boolean) => {
    setSaving(true);
    setNote(null);
    let ok = await decideMapLink(row.sourceSlug, row.mapSlug, approve);
    // An event of the host's own has no request to answer: unlink it directly.
    if (!ok && !approve && events.some((e) => e.slug === row.sourceSlug)) ok = await unlinkMap(row.sourceSlug);
    await done(ok, approve ? `${row.sourceName} now posts to this map.` : `${row.sourceName} no longer posts to this map.`);
  };

  const ownMaps = events.filter((e) =>
    e.slug !== eventId && e.status !== 'archived'
    && readDestination(e.config?.map) !== 'wall' && readMapWall(e.config?.map, e.slug) === null);
  const outgoing = links.filter((l) => l.direction === 'out' && l.status !== 'approved');
  const incoming = links.filter((l) => l.direction === 'in');
  const linkedName = config.mapWall
    ? (events.find((e) => e.slug === config.mapWall)?.name ?? links.find((l) => l.mapSlug === config.mapWall)?.mapName ?? config.mapWall)
    : null;

  return (
    <section className="glass-strong rounded-2xl border border-gold-400/20 p-6 animate-rise-in" aria-labelledby="photo-destination-title">
      <h2 id="photo-destination-title" className="font-label uppercase tracking-luxe text-[10px] text-gold-300 mb-1 flex items-center gap-2">
        <Globe2 className="w-3.5 h-3.5" aria-hidden />Where photos go
      </h2>
      <p className="font-sans text-[11px] text-champagne/40 mb-4">
        The live wall, the Wanderwall map, or both. Wanderwall pins each photo where it was taken on a live globe.
      </p>
      <div role="radiogroup" aria-label="Where photos go" className="grid gap-2 sm:grid-cols-3">
        {PHOTO_DESTINATIONS.map((d) => (
          <button
            key={d.id}
            type="button"
            role="radio"
            aria-checked={current === d.id}
            disabled={saving || current === d.id}
            onClick={() => void choose(d.id)}
            className={`${optionClass(current === d.id)} min-h-[72px]`}
          >
            <span className="block font-sans text-sm font-semibold text-ivory">{d.label}</span>
            <span className="mt-0.5 block font-sans text-[11px] leading-snug text-champagne/55">{d.helper}</span>
          </button>
        ))}
      </div>

      {current !== 'wall' && (
        <>
          <h3 className="mt-5 mb-2 font-sans text-[12px] font-semibold text-ivory">Which map</h3>
          <div role="radiogroup" aria-label="Which map" className="grid gap-2 sm:grid-cols-2">
            <button type="button" role="radio" aria-checked={!config.mapWall} disabled={saving || !config.mapWall}
              onClick={() => void backToOwnMap()} className={optionClass(!config.mapWall)}>
              <span className="block font-sans text-sm font-semibold text-ivory">This event’s own map</span>
              <span className="mt-0.5 block font-sans text-[11px] text-champagne/55">Only this event’s photos.</span>
            </button>
            {config.mapWall && !ownMaps.some((e) => e.slug === config.mapWall) && (
              <button type="button" role="radio" aria-checked disabled className={optionClass(true)}>
                <span className="block font-sans text-sm font-semibold text-ivory">{linkedName}</span>
                <span className="mt-0.5 block font-sans text-[11px] text-champagne/55">A shared map.</span>
              </button>
            )}
            {ownMaps.map((e) => (
              <button key={e.slug} type="button" role="radio" aria-checked={config.mapWall === e.slug}
                disabled={saving || config.mapWall === e.slug} onClick={() => void join(e.slug)} className={optionClass(config.mapWall === e.slug)}>
                <span className="block font-sans text-sm font-semibold text-ivory">{e.name}</span>
                <span className="mt-0.5 block font-sans text-[11px] text-champagne/55">The map of another of your events.</span>
              </button>
            ))}
          </div>

          <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(ev) => { ev.preventDefault(); void join(parseMapTarget(other)); }}>
            <label className="min-w-[220px] flex-1 font-sans text-[11px] text-champagne/55">
              Join a map from another organisation
              <input
                value={other}
                onChange={(ev) => setOther(ev.target.value)}
                placeholder="Paste the map’s link"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                className="mt-1 block w-full min-h-11 rounded-lg border border-white/10 bg-white/5 px-3 font-sans text-sm text-ivory placeholder:text-champagne/30"
              />
            </label>
            <button type="submit" className={smallButton} disabled={saving || other.trim() === ''}>Ask to join</button>
          </form>
          {outgoing.map((l) => (
            <p key={l.mapSlug} className="mt-2 font-sans text-[12px] text-champagne/70">
              {l.status === 'pending'
                ? `Waiting for ${l.mapName}’s host to approve. Until then photos stay on this event’s own map.`
                : `${l.mapName}’s host declined the request.`}
            </p>
          ))}

          {incoming.length > 0 && (
            <>
              <h3 className="mt-5 mb-2 font-sans text-[12px] font-semibold text-ivory">Events on this map</h3>
              <ul className="grid gap-2">
                {incoming.map((l) => (
                  <li key={l.sourceSlug} className="glass flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 p-3">
                    <span className="font-sans text-sm text-ivory">
                      {l.sourceName}
                      <span className="ml-2 font-sans text-[11px] text-champagne/55">{l.status === 'pending' ? 'asks to post here' : 'posts here'}</span>
                    </span>
                    <span className="flex gap-2">
                      {l.status === 'pending' && (
                        <button type="button" className={smallButton} disabled={saving} onClick={() => void decide(l, true)}>Approve</button>
                      )}
                      <button type="button" className={smallButton} disabled={saving} onClick={() => void decide(l, false)}>
                        {l.status === 'pending' ? 'Decline' : 'Remove'}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 min-h-6">
        {current !== 'wall' && (
          <Link to={mapHref(eventId, config.mapWall)} className="font-sans text-[12px] text-gold-300 underline underline-offset-2">
            Open the map{linkedName ? ` (shared: ${linkedName})` : ''}
          </Link>
        )}
        {note && <p role="status" className={`font-sans text-[12px] ${note.bad ? 'text-red-300' : 'text-champagne/70'}`}>{note.text}</p>}
      </div>
    </section>
  );
}
