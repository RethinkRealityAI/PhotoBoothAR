/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Settings, "Photo AI": the host's five switches (events.config.photoAi, only
 * "off" is stored). The database decides what really runs (photo_ai_for), so a
 * switch that is on but does nothing says why. Mounted only where Photo AI is
 * offered (Settings asks), never on coded events.
 */
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Sparkles } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { updateEventConfig } from '../../lib/host';
import { fetchPhotoAi, forgetPhotoAi } from '../../lib/photoAi/client';
import { whyNot } from '../../lib/photoAi/moderation';
import { anyPhotoAi, hostSwitchPatch, PHOTO_AI_FEATURES, readHostSwitches, type PhotoAiFeature, type PhotoAiFeatures } from '../../lib/photoAi/spec';
import { useEvent } from '../../events/EventContext';
import { useStudioBase } from './studioBase';
import Switch from '../photoAi/Switch';
import TripStories from '../photoAi/TripStories';
import { FEATURE_ICON } from '../photoAi/featureIcons';

type Note = { feature: PhotoAiFeature; text: string; bad: boolean };

export default function PhotoAiSetting({ onMapSetting }: { onMapSetting: () => void }) {
  const { eventId, eventUuid, config } = useEvent();
  const base = useStudioBase();
  const [host, setHost] = useState<PhotoAiFeatures | null>(null);
  /** What the database really runs. Null = unknown: a failed read also answers
   *  "nothing", and that must never be shown to a host as "paused". */
  const [running, setRunning] = useState<PhotoAiFeatures | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<PhotoAiFeature | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [stories, setStories] = useState(false);

  const readConfig = useCallback(async (): Promise<Record<string, unknown> | null> => {
    const { data, error } = await supabase.from('events').select('config').eq('id', eventUuid ?? '').maybeSingle();
    return error || !data ? null : ((data.config ?? {}) as Record<string, unknown>);
  }, [eventUuid]);

  const load = useCallback(async () => {
    setFailed(false);
    const [cfg, now] = await Promise.all([readConfig(), fetchPhotoAi(eventId)]);
    if (cfg === null) { setFailed(true); return; }
    setHost(readHostSwitches(cfg));
    setRunning(anyPhotoAi(now) ? now : null);
  }, [eventId, readConfig]);
  useEffect(() => { void load(); }, [load]);

  const flip = async (feature: PhotoAiFeature, on: boolean) => {
    if (!eventUuid || !host || saving) return;
    setSaving(feature);
    setNote(null);
    setHost({ ...host, [feature]: on });
    // HANDLED FAILURES: an unreadable event or a refused write changes nothing,
    // the switch goes back and says so.
    const cfg = await readConfig();
    const ok = cfg !== null && await updateEventConfig(eventUuid, hostSwitchPatch(cfg, feature, on));
    if (ok) {
      forgetPhotoAi();
      const now = await fetchPhotoAi(eventId);
      setRunning(anyPhotoAi(now) ? now : null);
      setNote({
        feature,
        bad: false,
        text: feature === 'safety' && !on
          ? 'Saved. New photos are no longer looked at for safety. You can still hide any photo yourself in Moderation.'
          : on ? 'Saved. It is switched on.' : 'Saved. It is switched off.',
      });
    } else {
      setHost(host);
      setNote({ feature, bad: true, text: `That did not save. It is still ${host[feature] ? 'on' : 'off'}.` });
    }
    setSaving(null);
  };

  // Wide screens: the card steps out of the page's narrow column, so five
  // switches sit side by side instead of becoming a scroll.
  return (
    <div className="lg:relative lg:left-1/2 lg:w-[min(60rem,calc(100vw-5rem))] lg:-translate-x-1/2">
    <section className="glass-strong rounded-2xl border border-gold-400/20 p-4 sm:p-6 animate-rise-in" aria-labelledby="photo-ai-title">
      <h2 id="photo-ai-title" className="flex items-center gap-2 font-serif text-xl text-ivory">
        <Sparkles className="h-5 w-5 text-gold-300" aria-hidden />Photo AI
      </h2>
      <p className="mt-1.5 font-sans text-[13px] leading-relaxed text-champagne/80">
        Google’s Gemini looks at each new photo once. It never recognises who is in it. If it cannot look, the photo goes up anyway.
      </p>

      {failed ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="font-sans text-[13px] text-red-300">Your switches did not load.</p>
          <button type="button" onClick={() => void load()} className="min-h-11 rounded-full glass px-5 font-sans text-[13px] font-medium text-ivory">Try again</button>
        </div>
      ) : (
        <ul className="mt-2 grid lg:grid-cols-2 lg:gap-x-10">
          {PHOTO_AI_FEATURES.map((f) => {
            const Icon = FEATURE_ICON[f.id];
            const why = host
              ? whyNot(f.id, { hostOn: host[f.id], effective: running?.[f.id] ?? host[f.id], mapEnabled: config.mapEnabled === true, mapWall: config.mapWall })
              : null;
            const blocked = why === 'no_map' || why === 'elsewhere';
            const on = host !== null && host[f.id] && !blocked;
            return (
              <Fragment key={f.id}>
                <li className={`grid content-start grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-t border-white/10 py-4 first:border-t-0 sm:gap-y-0.5 ${f.id === 'safety' ? 'lg:col-span-2' : ''}`}>
                  <span className={`grid h-10 w-10 place-items-center rounded-xl transition-colors sm:row-span-2 sm:self-start ${on ? 'bg-gold-400/20 text-gold-300' : 'bg-white/[0.06] text-champagne/60'}`}>
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <p className="font-sans text-[15px] font-semibold leading-snug text-ivory">{f.label}</p>
                  {host === null
                    ? <span className="h-7 w-12 animate-pulse rounded-full bg-white/10" aria-hidden />
                    : <Switch on={on} label={f.label} disabled={saving !== null || blocked} onChange={(v) => void flip(f.id, v)} />}
                  <div className="col-span-3 sm:col-span-2 sm:col-start-2">
                    <p className="font-sans text-[13px] leading-snug text-champagne/85">{f.what}</p>
                    <p className="mt-1 font-sans text-xs leading-snug text-champagne/70">{f.how}</p>
                    {why === 'no_map' && (
                      <p className="mt-1 font-sans text-[13px] leading-snug text-champagne/85">
                        This event has no map yet.{' '}
                        <button type="button" onClick={onMapSetting} className="inline-flex min-h-11 items-center font-medium text-gold-300 underline underline-offset-2">Turn on Wanderwall</button>
                      </p>
                    )}
                    {why === 'elsewhere' && (
                      <p className="mt-1.5 font-sans text-[13px] leading-snug text-champagne/85">These photos go to a shared map, so its host has the stories.</p>
                    )}
                    {why === 'paused' && saving === null && (
                      <p className="mt-1.5 font-sans text-[13px] leading-snug text-amber-300">Beamwall has paused this for now. Your switch is kept.</p>
                    )}
                    {saving === f.id && <p role="status" className="mt-1.5 font-sans text-[13px] text-champagne/80">Saving</p>}
                    {note?.feature === f.id && (
                      <p role={note.bad ? 'alert' : 'status'} className={`mt-1.5 font-sans text-[13px] leading-snug ${note.bad ? 'text-red-300' : 'text-champagne/90'}`}>{note.text}</p>
                    )}
                    {f.id === 'safety' && on && (
                      <Link to={`${base}/moderation`} className="-mb-2.5 inline-flex min-h-11 items-center font-sans text-[13px] font-medium text-gold-300 underline underline-offset-2">Open Moderation</Link>
                    )}
                    {f.id === 'story' && host !== null && !blocked && (
                      <button type="button" aria-expanded={stories} onClick={() => setStories((v) => !v)} className="-mb-2.5 inline-flex min-h-11 items-center gap-1.5 font-sans text-[13px] font-medium text-gold-300">
                        Your stories<ChevronDown className={`h-4 w-4 transition-transform ${stories ? 'rotate-180' : ''}`} aria-hidden />
                      </button>
                    )}
                  </div>
                </li>
                {f.id === 'story' && stories && !blocked && <li className="pb-2 pt-1 lg:col-span-2"><TripStories mapSlug={eventId} /></li>}
              </Fragment>
            );
          })}
        </ul>
      )}
    </section>
    </div>
  );
}
