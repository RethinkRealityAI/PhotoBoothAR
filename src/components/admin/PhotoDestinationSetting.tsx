/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Where photos go": the event's live wall, its Wanderwall map, or both
 * (lib/photoDestination; stored in events.config.map). Shown to platform
 * admins only for now: Wanderwall is headed for a paid plan, so until its
 * plan gate exists we switch it on for a host rather than hand every host
 * the switch. The save reads the event's saved map first and keeps its
 * route, words and link, so switching the map off and on loses nothing.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Globe2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { checkIsPlatformAdmin } from '../../lib/admin';
import { updateEventConfig } from '../../lib/host';
import { mapHref } from '../../lib/guestFlow';
import { destinationPatch, PHOTO_DESTINATIONS, type PhotoDestination } from '../../lib/photoDestination';
import { useEvent } from '../../events/EventContext';

export default function PhotoDestinationSetting() {
  const { eventId, eventUuid, config, source, refreshConfig } = useEvent();
  const [admin, setAdmin] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);

  useEffect(() => {
    let off = false;
    void checkIsPlatformAdmin().then((yes) => { if (!off) setAdmin(yes); }, () => { /* not an admin */ });
    return () => { off = true; };
  }, []);

  if (source !== 'db' || !admin || typeof eventUuid !== 'string' || eventUuid === '') return null;

  const current: PhotoDestination = config.mapOnly ? 'map' : config.mapEnabled ? 'both' : 'wall';

  const choose = async (next: PhotoDestination) => {
    setSaving(true);
    setNote(null);
    // HANDLED FAILURES: an unreadable event or a refused write changes nothing
    // and says so; the page keeps showing what is really saved.
    const { data, error } = await supabase.from('events').select('config').eq('id', eventUuid).maybeSingle();
    const saved = error || !data ? null : ((data.config ?? {}) as Record<string, unknown>);
    const ok = saved !== null && await updateEventConfig(eventUuid, { map: destinationPatch(saved.map, next) });
    if (ok) await refreshConfig();
    setSaving(false);
    setNote(ok
      ? { text: 'Saved. Guests see it on their next visit to the booth.', bad: false }
      : { text: 'Couldn’t save. Nothing was changed.', bad: true });
  };

  return (
    <section className="glass-strong rounded-2xl border border-gold-400/20 p-6 animate-rise-in" aria-labelledby="photo-destination-title">
      <h2 id="photo-destination-title" className="font-label uppercase tracking-luxe text-[10px] text-gold-300 mb-1 flex items-center gap-2">
        <Globe2 className="w-3.5 h-3.5" aria-hidden />Where photos go
      </h2>
      <p className="font-sans text-[11px] text-champagne/40 mb-4">
        The live wall, the Wanderwall map, or both. Only Beamwall admins see this switch for now.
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
            className={`pressable rounded-xl p-3 text-left min-h-[72px] transition-colors ${
              current === d.id ? 'glass border border-gold-400/60' : 'glass border border-white/5 hover:border-gold-400/30'
            }`}
          >
            <span className="block font-sans text-sm font-semibold text-ivory">{d.label}</span>
            <span className="mt-0.5 block font-sans text-[11px] leading-snug text-champagne/55">{d.helper}</span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 min-h-6">
        {current !== 'wall' && (
          <Link to={mapHref(eventId, config.mapWall)} className="font-sans text-[12px] text-gold-300 underline underline-offset-2">
            Open the map{config.mapWall ? ` (shared: ${config.mapWall})` : ''}
          </Link>
        )}
        {note && <p role="status" className={`font-sans text-[12px] ${note.bad ? 'text-red-300' : 'text-champagne/70'}`}>{note.text}</p>}
      </div>
    </section>
  );
}
