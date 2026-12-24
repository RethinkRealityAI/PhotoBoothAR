/**
 * "Where was this?": the sheet a guest picks a photo's place in. Used by the
 * map (Wanderwall.tsx) and, without leaving the camera, by the booth of an
 * event whose photos go only to the map (components/booth/BoothPlacePicker).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LocateFixed, MapPin, Search, X } from 'lucide-react';
import { track } from '../lib/telemetry';
import { readLastPlace, rememberPlace, suggestPlace } from '../lib/placeMemory';
import { LANDMARKS, type Landmark } from './landmarkData';
import {
  flagEmoji, landmarkPlace, nearbyFirst, nearestCity, nearestLandmarks, placeHintLandmarks, searchCities, searchLandmarks,
  type CityRow, type PickedPlace,
} from './geo';
import { loadCities } from './mapData';
import { sfx } from './globe/sfx';
import countriesJson from './countries.json';
import './wanderwall.css';

const COUNTRIES = countriesJson as unknown as Record<string, [string, number, number]>;
/** Country buttons shown before "More countries". */
const FIRST_COUNTRIES = 4;

export interface PickerShot {
  id: string;
  imageUrl: string;
  isVideo: boolean;
}

function cityPlace(c: CityRow): PickedPlace {
  return { lat: c[3], lng: c[4], place: '', city: c[0], country: COUNTRIES[c[2]]?.[0] ?? c[2], cc: c[2] };
}

const samePlace = (a: PickedPlace | null, b: PickedPlace) => !!a && a.place === b.place && a.city === b.city && a.cc === b.cc;

export default function PlacePicker({
  shots, initialShotId, hint, initialPlace, confirmLabel, busyLabel, onClose, onConfirm,
}: {
  shots: PickerShot[];
  initialShotId: string | null;
  /** Name of the Frame the photo was shot with; places it names lead the list. */
  hint: string | null;
  /** Already chosen (the booth's "Change"). Absent = what the Frame or the last pick suggests. */
  initialPlace?: PickedPlace | null;
  confirmLabel: string;
  busyLabel: string;
  onClose: () => void;
  /** Resolves with the line to show when it did not work, or null. */
  onConfirm: (place: PickedPlace, shotId: string) => Promise<string | null>;
}) {
  const [shotId, setShotId] = useState(initialShotId ?? shots[0]?.id ?? null);
  const shot = shots.find((s) => s.id === shotId) ?? shots[0] ?? null;
  const hinted = useMemo(() => placeHintLandmarks(hint), [hint]);
  const [picked, setPicked] = useState<PickedPlace | null>(() => initialPlace
    ?? suggestPlace({ hint, hinted: hinted.map(landmarkPlace), last: readLastPlace(), nowMs: Date.now() }));
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState<string | null>(null);
  // Country buttons never scroll sideways: the first few show, "More" opens the rest.
  const [allCountries, setAllCountries] = useState(false);
  const [near, setNear] = useState<{ landmark: Landmark; km: number }[] | null>(null);
  const [nearCity, setNearCity] = useState<CityRow | null>(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [cities, setCities] = useState<CityRow[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = useMemo(() => readLastPlace()?.place ?? null, []);

  // the city list is only needed for typed searches and "my city"
  useEffect(() => {
    if (query.trim().length < 2 || cities) return;
    let off = false;
    loadCities().then((c) => { if (!off) setCities(c); }).catch(() => { /* landmarks still search */ });
    return () => { off = true; };
  }, [query, cities]);

  const locate = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setLocError('This browser cannot share a location. Search for the place instead.');
      return;
    }
    setLocating(true);
    setLocError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        const found = nearestLandmarks(lat, lng, 6, 120);
        setNear(found);
        setLocating(false);
        if (found[0] && found[0].km < 1.5) setPicked(landmarkPlace(found[0].landmark));
        loadCities()
          .then((c) => {
            setCities(c);
            const city = nearestCity(lat, lng, c);
            setNearCity(city);
            if (city && !(found[0] && found[0].km < 1.5)) setPicked((p) => p ?? cityPlace(city));
          })
          .catch(() => { /* landmarks alone are fine */ });
        track('wanderwall_located', { landmarks: found.length });
      },
      (err) => {
        setLocating(false);
        setLocError(err.code === err.PERMISSION_DENIED
          ? 'Location is switched off for this site. Search for the place instead.'
          : 'Could not find you just now. Search for the place instead.');
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  }, []);

  // Frozen at open, so the list never reorders under a finger.
  const [ordered] = useState(() => nearbyFirst(LANDMARKS, picked ?? last));
  const countryChips = useMemo(() => {
    const seen = new Map<string, string>();
    // the country the guest is in (their last pick, or this pick) leads
    for (const l of ordered) if (!seen.has(l.cc)) seen.set(l.cc, l.country);
    return [...seen.entries()];
  }, [ordered]);

  const q = query.trim();
  const landmarkHits = q ? searchLandmarks(q, 10) : [];
  const cityHits = q && cities ? searchCities(q, cities, 6) : [];
  const browse = !q ? ordered.filter((l) => (country ? l.cc === country : true)).slice(0, country ? 40 : 12) : [];

  const LandmarkRow = ({ l, km }: { l: Landmark; km?: number }) => {
    const p = landmarkPlace(l);
    return (
      <button type="button" className={`ww-place${samePlace(picked, p) ? ' is-on' : ''}`} onClick={() => { sfx.tap(); setPicked(p); }}>
        <span className="ww-emoji" aria-hidden>{l.emoji}</span>
        <span style={{ minWidth: 0 }}>
          <b>{l.name}</b>
          <small>{l.city}, {l.country}</small>
        </span>
        {km !== undefined && <span className="ww-km">{km < 1 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`}</span>}
      </button>
    );
  };
  const CityRowBtn = ({ c, label }: { c: CityRow; label?: string }) => {
    const p = cityPlace(c);
    return (
      <button type="button" className={`ww-place${samePlace(picked, p) ? ' is-on' : ''}`} onClick={() => { sfx.tap(); setPicked(p); }}>
        <span className="ww-emoji" aria-hidden>{flagEmoji(c[2]) || '📍'}</span>
        <span style={{ minWidth: 0 }}>
          <b>{c[0]}</b>
          <small>{label ?? [c[1], COUNTRIES[c[2]]?.[0] ?? c[2]].filter(Boolean).join(', ')}</small>
        </span>
      </button>
    );
  };

  const confirm = async () => {
    if (!shot || !picked || saving) return;
    setSaving(true);
    setError(null);
    const problem = await onConfirm(picked, shot.id);
    setSaving(false);
    if (problem !== null) { setError(problem); return; }
    rememberPlace(picked, hint);
  };

  return (
    <>
      <div className="ww-scrim" onClick={onClose} />
      <section className="ww-sheet is-pick ww-glass" role="dialog" aria-modal="true" aria-labelledby="wwPickTitle">
        <div className="ww-sheet-head">
          <h2 id="wwPickTitle" className="ww-display">Where was this?</h2>
          <button type="button" className="ww-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="ww-sheet-body">
          <div className="ww-pick">
            {shot && (
              <div className="ww-pick-shot">
                {shot.isVideo
                  ? <video src={shot.imageUrl} muted loop autoPlay playsInline />
                  : <img src={shot.imageUrl} alt="Your photo" />}
              </div>
            )}
            <div className="ww-pick-side">
              {shots.length > 1 && (
                <div className="ww-shots">
                  {shots.slice(0, 12).map((s) => (
                    <button key={s.id} type="button" className={`ww-thumb${s.id === shot?.id ? ' is-on' : ''}`} onClick={() => setShotId(s.id)} aria-label="Choose this photo">
                      {s.isVideo ? <video src={s.imageUrl} muted playsInline preload="metadata" /> : <img src={s.imageUrl} alt="" loading="lazy" />}
                    </button>
                  ))}
                </div>
              )}
              <button type="button" className="ww-btn ww-btn-primary ww-pick-locate" onClick={locate} disabled={locating}>
                <LocateFixed size={18} />{locating ? 'Finding you…' : near ? 'Find me again' : 'Use my location'}
              </button>
            </div>
            <div className="ww-pick-rest">
              <p className="ww-note">Your exact position stays on this phone. Only the place you pick is saved.</p>
              {locError && <p className="ww-err">{locError}</p>}

              {hinted.length > 0 && !q && (
                <>
                  <h3 className="ww-h">From your Frame</h3>
                  <div className="ww-places">{hinted.map((l) => <LandmarkRow key={l.id} l={l} />)}</div>
                </>
              )}

              {last && !q && (
                <>
                  <h3 className="ww-h">Same as last time</h3>
                  <div className="ww-places">
                    <button type="button" className={`ww-place${samePlace(picked, last) ? ' is-on' : ''}`} onClick={() => setPicked(last)}>
                      <span className="ww-emoji" aria-hidden>{flagEmoji(last.cc) || '📍'}</span>
                      <span style={{ minWidth: 0 }}><b>{last.place || last.city}</b><small>{[last.place ? last.city : '', last.country].filter(Boolean).join(', ')}</small></span>
                    </button>
                  </div>
                </>
              )}

              {near && !q && (
                <>
                  <h3 className="ww-h">Near you</h3>
                  <div className="ww-places">
                    {nearCity && <CityRowBtn c={nearCity} label="Just the city" />}
                    {near.map((n) => <LandmarkRow key={n.landmark.id} l={n.landmark} km={n.km} />)}
                  </div>
                  {near.length === 0 && !nearCity && <p className="ww-note">No famous spots within reach. Search for your city below.</p>}
                </>
              )}

              <h3 className="ww-h">Find a place</h3>
              <div className="ww-search">
                <Search size={18} aria-hidden />
                <input
                  type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                  placeholder="Landmark or city" aria-label="Search for a landmark or city" autoComplete="off" enterKeyHint="search"
                />
              </div>

              {q ? (
                <div className="ww-places" style={{ marginTop: 10 }}>
                  {landmarkHits.map((l) => <LandmarkRow key={l.id} l={l} />)}
                  {cityHits.map((c) => <CityRowBtn key={`${c[0]}|${c[2]}|${c[3]}`} c={c} />)}
                  {landmarkHits.length === 0 && cityHits.length === 0 && (
                    <p className="ww-note">{q.length < 2 || cities ? 'Nothing by that name yet. Try the city.' : 'Searching…'}</p>
                  )}
                </div>
              ) : (
                <>
                  <div className="ww-chips" style={{ marginTop: 10 }}>
                    <button type="button" className={`ww-chip${country === null ? ' is-on' : ''}`} onClick={() => setCountry(null)}>Top spots</button>
                    {(allCountries ? countryChips : countryChips.slice(0, FIRST_COUNTRIES)).map(([cc, name]) => (
                      <button key={cc} type="button" className={`ww-chip${country === cc ? ' is-on' : ''}`} onClick={() => setCountry(cc)}>{flagEmoji(cc)} {name}</button>
                    ))}
                    {!allCountries && countryChips.length > FIRST_COUNTRIES && (
                      <button type="button" className="ww-chip" onClick={() => setAllCountries(true)} aria-expanded={false}>More countries</button>
                    )}
                  </div>
                  <div className="ww-places" style={{ marginTop: 10 }}>
                    {browse.map((l) => <LandmarkRow key={l.id} l={l} />)}
                  </div>
                </>
              )}
              {error && <p className="ww-err" role="alert">{error}</p>}
            </div>
          </div>
        </div>
        <div className="ww-sheet-foot">
          <p>
            {picked ? <><b>{flagEmoji(picked.cc)} {picked.place || picked.city}</b>{[picked.place ? picked.city : '', picked.country].filter(Boolean).join(', ')}</> : 'Pick a place to pin this photo.'}
          </p>
          <button type="button" className="ww-btn ww-btn-gold" disabled={!picked || !shot || saving} onClick={confirm}>
            <MapPin size={18} />{saving ? busyLabel : confirmLabel}
          </button>
        </div>
      </section>
    </>
  );
}
