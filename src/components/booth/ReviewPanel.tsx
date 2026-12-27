/**
 * Review panel — the moment between "I took a photo" and "it's on the wall".
 *
 * It used to be a form: a challenge chip, a name field, a 100-character
 * textarea, four buttons and a three-link "Or explore" row stacked into a
 * bottom sheet — and then a SECOND full-screen modal with a paragraph of copy
 * in front of Send. In a queue, at an event, that is four decisions and two
 * screens between a guest and the thing they actually wanted.
 *
 * Now: the photo, one big Send, and everything optional folded behind one
 * disclosure the guest can ignore entirely.
 *   • Sending is ONE tap. The confirmation modal is gone; what it was
 *     protecting against — not realising the photo goes public — is stated on
 *     the button's own helper line BEFORE the tap instead of in a dialog after
 *     it. The double-submit latch stays, because that guarded a real bug.
 *   • Name and message are hidden until asked for, EXCEPT when a challenge is
 *     selected: the leaderboard needs a name, so that field is promoted.
 *   • Leaving with an un-sent capture still confirms — that one is not
 *     ceremony, it is the only thing standing between a guest and losing the
 *     shot.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Download, MapPin, Share2, PenLine, RefreshCw, Send, Upload, ChevronDown, Volume2, VolumeX, Aperture, X } from 'lucide-react';
import { GalleryIcon, MediaStackIcon } from '../ui/MediaIcons';
import { getGuestName } from '../../lib/session';
import { haptic } from '../../lib/haptics';
import { Challenge } from '../../types';
import { useEvent } from '../../events/EventContext';
import { useStore } from '../../store';
import { isPlatformBooth } from '../../lib/boothViewport';
import KeepShotActions from './KeepShotActions';
import { isPrivateTry } from '../../lib/privateTry';
import TagEditor from '../tags/TagEditor';
import { useTagSuggestions } from '../tags/useTagSuggestions';
import { EMPTY_TAGGING, isEmptyTagging, type PostTagging } from '../../lib/postTags';
import { RETOUCH_LOOKS, retouchLook } from '../../lib/retouch';
import type { TouchUpChoice, TouchUpUi } from './useTouchUp';
import type { PickedPlace } from '../../wanderwall/geo';
import { dataUrlToBlob } from './capture';
import { useCaptionIdeas } from './useCaptionIdeas';
import PhotoCheckNotice from './PhotoCheckNotice';
import { CaptionIdeas, IdeasButton } from '../magic/moments/guestPhotoAi';
import { themeMagic } from '../magic/Magic';
import { anyPhotoAi, NO_PHOTO_AI, type PhotoAiFeatures } from '../../lib/photoAi/spec';
import { checkNotice } from '../../lib/photoAi/checkNotice';
import { MESSAGE_MAX } from '../../lib/photoAi/captionIdeas';

interface Props {
  dataUrl: string;             // JPEG data-url for image; object URL for video
  mediaType?: 'image' | 'video';
  durationMs?: number;
  onRetake: () => void;
  /** `tagging` = people + hashtags (platform booths only; absent = none). */
  onSend: (guestName: string, message: string, tagging?: PostTagging) => void;
  selectedChallenge?: Challenge | null;
  /** The in-memory capture bytes (videos), so saving skips a re-read. */
  blob?: Blob | null;
  /** Colour Touch up looks (platform photos only; absent = no button).
   *  Booth owns the grade: with a look on, `dataUrl` IS the touched-up photo. */
  touchUp?: TouchUpUi;
  /** Map-only events: where the photo will be pinned. The guest never leaves
   *  the booth, so the place is said (and changed) right here. */
  mapPlace?: {
    place: PickedPlace | null;
    onChange: () => void;
    /** No place known: ask, then run the send. */
    onAskThen: (send: () => void) => void;
  };
  /** What Photo AI does at this event (absent = nothing: the screen is as it always was). */
  photoAi?: PhotoAiFeatures;
  /** Where it was taken, when the booth knows: helps the caption ideas. */
  takenAt?: string;
}

const TOUCH_UP_CHOICES: { id: TouchUpChoice; label: string }[] = [
  { id: 'original', label: 'Original' },
  ...RETOUCH_LOOKS.map((l) => ({ id: l.id, label: l.label })),
];

export default function ReviewPanel({
  dataUrl, mediaType = 'image', durationMs,
  onRetake, onSend, selectedChallenge, blob, touchUp, mapPlace, photoAi = NO_PHOTO_AI, takenAt = '',
}: Props) {
  const { eventId, config, basePath, source } = useEvent();
  /** Platform booths get separate labelled Download and Share buttons (real
   *  file; see KeepShotActions for iPhone) and the 10px type floor.
   *  Legacy events keep the two icon buttons exactly as shipped. */
  const platform = isPlatformBooth(source);
  /** Platform micro-type floor: 10px. Legacy keeps its original sizes. */
  const micro = (legacy: string) => (platform ? 'text-[10px]' : legacy);
  const navigate = useNavigate();
  const copy = useStore((s) => s.copy);
  const reduced = useReducedMotion() ?? false;
  const [guestName, setGuestName] = useState(() => getGuestName(eventId));
  const [message, setMessage] = useState('');
  /** One-way latch: the panel is unmounted by the Booth the instant the send
   *  starts, but a double-tap inside the same frame must not fire onSend twice. */
  const [submitted, setSubmitted] = useState(false);
  const [extrasOpen, setExtrasOpen] = useState(false);
  /** Review plays the clip muted so autoplay is allowed; this tap (a real
   *  gesture) turns the sound on, so the guest can hear what they recorded. */
  const [soundOn, setSoundOn] = useState(false);
  // "Or explore" leave-confirm: the capture in review is un-sent, so leaving
  // destroys it — intercept the link and ask first (client-side navigation via
  // react-router, event-scoped by basePath; the old raw hrefs full-reloaded
  // onto the default event and lost the shot).
  const [leaveTarget, setLeaveTarget] = useState<string | null>(null);
  /** Holding the photo shows the untouched capture (before/after). */
  const [peekOriginal, setPeekOriginal] = useState(false);
  const comparable = !!touchUp?.look && !!touchUp.originalUrl;
  const shownPhoto = comparable && peekOriginal ? touchUp!.originalUrl! : dataUrl;
  const nameInputRef = useRef<HTMLInputElement>(null);
  /** Photo tags: platform booths, never the private homepage demo (its wall
   *  is this phone alone, so there is nobody to find the photo). */
  const taggingOn = platform && !isPrivateTry(eventId);
  const [tagging, setTagging] = useState<PostTagging>(EMPTY_TAGGING);
  const tagSuggestions = useTagSuggestions(taggingOn && extrasOpen);
  const tagged = !isEmptyTagging(tagging);

  // ── Photo AI: caption ideas and the honest line (lib/photoAi) ──────────
  const magic = useMemo(() => themeMagic(config.theme, config.accentHexes), [config.theme, config.accentHexes]);
  const videoRef = useRef<HTMLVideoElement>(null);
  /** The message and its ideas alone, opened by "Suggest a caption". */
  const [captionOpen, setCaptionOpen] = useState(false);
  const captions = useCaptionIdeas(eventId, () => (mediaType === 'video' ? stillOf(videoRef.current) : Promise.resolve(dataUrlToBlob(dataUrl))), takenAt);
  const notice = checkNotice(photoAi, mediaType === 'video' ? 'video' : 'photo');
  const openCaption = () => {
    haptic('tap');
    setExtrasOpen(false);
    setCaptionOpen(true);
    if (message.trim() === '' && captions.state.phase === 'idle') captions.ask();
  };
  const newIdeas = () => { haptic('tap'); captions.ask(); };

  // Challenge photos must carry a name so the leaderboard can crown winners.
  const nameRequired = !!selectedChallenge;
  const nameMissing = nameRequired && guestName.trim().length < 2;

  // A required name is not an "extra" — surface it without a tap, and put the
  // cursor in it, so the one blocking field is never hidden behind a chevron.
  useEffect(() => {
    if (!nameMissing) return;
    setCaptionOpen(false);
    setExtrasOpen(true);
  }, [nameMissing]);

  // Resolve the real container from the blob so the saved file's extension
  // matches its bytes (recordings may be .webm or .mp4 depending on the browser;
  // a hardcoded extension produces files players treat as corrupt).
  const extFromMime = (type: string): string => {
    if (/mp4/.test(type)) return 'mp4';
    if (/webm/.test(type)) return 'webm';
    if (/png/.test(type)) return 'png';
    return mediaType === 'video' ? 'webm' : 'jpg';
  };

  async function resolveFile(): Promise<{ blob: Blob; filename: string }> {
    const blob = await (await fetch(dataUrl)).blob();
    const ext = mediaType === 'video' ? extFromMime(blob.type) : 'jpg';
    return { blob, filename: `${config.copy.filePrefix}-${Date.now()}.${ext}` };
  }

  async function handleDownload() {
    haptic('tap');
    const { blob, filename } = await resolveFile();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function handleShare() {
    haptic('tap');
    if (!navigator.share) { handleDownload(); return; }
    try {
      const { blob, filename } = await resolveFile();
      const file = new File([blob], filename, { type: blob.type });
      await navigator.share({ files: [file], title: copy.shareTitle });
    } catch { /* cancelled */ }
  }

  function handleSendPress() {
    if (submitted) return;
    if (nameMissing) {
      // Don't just refuse — take them to the thing that is blocking them.
      haptic('error');
      setCaptionOpen(false);
      setExtrasOpen(true);
      nameInputRef.current?.focus();
      return;
    }
    const send = () => {
      setSubmitted(true);
      haptic('capture');
      onSend(guestName.trim(), message.trim(), taggingOn && tagged ? tagging : undefined);
    };
    if (mapPlace && mapPlace.place === null) { haptic('tap'); mapPlace.onAskThen(send); return; }
    send();
  }

  const durationSec = durationMs ? Math.round(durationMs / 1000) : 0;
  const noun = mediaType === 'video' ? 'video' : 'photo';

  /** Says what the tap DOES, before the tap. */
  const helper = nameMissing
    ? 'Add your name below to send your challenge entry'
    : isPrivateTry(eventId)
      ? 'It lands on your own private wall. Only you can see it.'
      : config.mapOnly
        ? (mapPlace?.place ? 'Everyone sees it on the map. Your camera stays open.' : 'Pick the place once, and it lands on the map for everyone.')
        : config.quickSend
          ? 'Everyone sees it on the live wall. Your camera stays open.'
          : `Everyone at ${copy.eventName} will see it on the live wall.`;

  const extrasLabel = captionOpen
    ? 'Done'
    : extrasOpen
      ? 'Hide extras'
      : tagged && taggingOn
        ? `Tagged · ${[...tagging.people, ...tagging.tags.map((t) => `#${t}`)].slice(0, 3).join(' ')}`
        : photoAi.captions
          ? 'Names and tags'
          : taggingOn ? 'Tag friends, add a name or note' : 'Add a name or note';

  const messageField = (
    <div className="relative">
      <textarea
        placeholder="Leave a message for the wall… (optional)"
        value={message}
        onChange={(e) => setMessage(e.target.value.slice(0, MESSAGE_MAX))}
        maxLength={MESSAGE_MAX}
        rows={2}
        className="w-full bg-noir-800/60 border border-gold-400/20 rounded-xl px-4 py-3 font-sans text-sm text-ivory placeholder-champagne/30 outline-none focus:border-gold-400/50 transition-colors resize-none"
      />
      <span className={`absolute bottom-2 right-3 font-label ${micro('text-[8px]')} uppercase tracking-wide ${platform ? 'text-champagne/45' : 'text-champagne/25'}`}>
        {message.length}/{MESSAGE_MAX}
      </span>
    </div>
  );
  const ideas = photoAi.captions && (
    <CaptionIdeas
      state={captions.state}
      message={message}
      onPick={(c) => { haptic('select'); setMessage(c); }}
      magic={magic}
      disabled={submitted}
    />
  );

  return (
    <div className="absolute inset-0 z-40 flex flex-col items-center justify-end bg-noir-900/90 backdrop-blur-sm">
      {/* Preview — min-h-0 lets the tall 9:16 capture shrink to fit the space
          left above the controls instead of overflowing off the top. */}
      <div className="flex-1 min-h-0 w-full relative flex items-center justify-center px-4 py-3">
        <motion.div
          className="relative flex h-full w-full items-center justify-center"
          // The send-off's beam takes over immediately; this is the half-beat
          // of lift that makes the hand-off feel like one motion rather than a
          // cut to another screen.
          animate={submitted && !reduced ? { scale: 1.05, y: -18, opacity: 0.85 } : { scale: 1, y: 0, opacity: 1 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        >
          {mediaType === 'video' ? (
            <video
              ref={videoRef}
              src={dataUrl}
              autoPlay
              loop
              muted={!soundOn}
              playsInline
              className="max-h-full max-w-full object-contain rounded-2xl shadow-2xl"
              style={{ border: '1px solid rgba(var(--accent-rgb),0.2)' }}
            />
          ) : (
            <img
              src={shownPhoto}
              alt={touchUp?.look ? (peekOriginal ? 'Your photo, before the touch up' : `Your photo, ${(retouchLook(touchUp.look)?.label ?? 'touched up')}`) : 'Your captured photo'}
              draggable={false}
              onPointerDown={comparable ? () => setPeekOriginal(true) : undefined}
              onPointerUp={comparable ? () => setPeekOriginal(false) : undefined}
              onPointerLeave={comparable ? () => setPeekOriginal(false) : undefined}
              onPointerCancel={comparable ? () => setPeekOriginal(false) : undefined}
              onContextMenu={comparable ? (e) => e.preventDefault() : undefined}
              className={`max-h-full max-w-full object-contain rounded-2xl shadow-2xl glow-soft${comparable ? ' select-none [-webkit-touch-callout:none]' : ''}`}
              style={{ border: '1px solid rgba(var(--accent-rgb),0.2)' }}
            />
          )}
          {/* A shine sweeps the photo as the touch up lands. */}
          <AnimatePresence>
            {touchUp?.look && !touchUp.busy && !reduced && (
              <motion.span
                key={`shine-${touchUp.look}`}
                aria-hidden
                initial={{ x: '-130%', opacity: 0 }}
                animate={{ x: ['-130%', '130%'], opacity: [0, 1, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.9, ease: [0.4, 0, 0.2, 1] }}
                className="pointer-events-none absolute inset-y-0 left-1/2 w-1/2 -translate-x-1/2 -skew-x-12"
                style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.32), transparent)' }}
              />
            )}
          </AnimatePresence>
        </motion.div>
        {touchUp && (
          <TouchUpControls touchUp={touchUp} disabled={submitted} peeking={peekOriginal} comparable={comparable} reduced={reduced} />
        )}
        {mediaType === 'video' && (
          <button
            type="button"
            onClick={() => { haptic('toggle'); setSoundOn((on) => !on); }}
            aria-label={soundOn ? 'Mute video' : 'Play video with sound'}
            aria-pressed={soundOn}
            className="absolute top-4 left-4 glass rounded-full h-11 min-w-11 px-3 flex items-center justify-center gap-1.5 text-champagne/85"
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            {!soundOn && <span className="font-label text-[10px] uppercase tracking-wide">Sound</span>}
          </button>
        )}
        {mediaType === 'video' && durationSec > 0 && (
          <div className="absolute top-6 right-6 glass rounded-full px-2.5 py-1 flex items-center gap-1.5">
            <div className="w-1.5 h-1.5 rounded-full bg-red-400" />
            <span className={`font-label ${micro('text-[9px]')} uppercase tracking-wide text-champagne/70`}>{durationSec}s</span>
          </div>
        )}
      </div>

      {/* Controls. `pb-safe-bottom` COMPOSES with the design padding via
          --safe-bottom (src/index.css) — a bare env() would win the cascade and
          zero the padding on every non-notch device. Without it the Send button
          sat under the iPhone home indicator. */}
      <div className={`w-full${config.mapOnly || anyPhotoAi(photoAi) ? ' max-w-[520px]' : ''} glass-strong rounded-t-3xl px-5 pt-5 pb-safe-bottom [--safe-bottom:1.25rem] space-y-3`}>
        {/* Challenge chip (legacy only: platform keeps this screen to the
            photo and its few actions). */}
        {selectedChallenge && !platform && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gold-400/10 border border-gold-400/20">
            <span className="text-lg">{selectedChallenge.emoji}</span>
            <div>
              <p className={`font-label ${micro('text-[9px]')} uppercase tracking-wide text-gold-400`}>Challenge</p>
              <p className="font-sans text-xs text-champagne/70">{selectedChallenge.title}</p>
            </div>
          </div>
        )}

        {/* Where it will be pinned: said before the tap, changed in a sheet. */}
        {mapPlace?.place && (
          <button
            type="button"
            onClick={() => { haptic('tap'); mapPlace.onChange(); }}
            disabled={submitted}
            className="pressable glass flex min-h-12 w-full items-center gap-3 rounded-2xl px-3.5 text-left"
          >
            <MapPin className="h-5 w-5 shrink-0" style={{ color: 'var(--color-accent)' }} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-sans text-[15px] font-semibold leading-tight text-ivory">{mapPlace.place.place || mapPlace.place.city}</span>
              <span className="block truncate font-sans text-[12px] leading-snug text-champagne/70">
                {[mapPlace.place.place ? mapPlace.place.city : '', mapPlace.place.country].filter(Boolean).join(', ')}
              </span>
            </span>
            <span className="shrink-0 font-sans text-[13px] font-semibold text-ivory/85">Change</span>
          </button>
        )}

        {/* THE decision — one tap. */}
        <div className="flex gap-3">
          <button
            onClick={() => { haptic('toggle'); onRetake(); }}
            disabled={submitted}
            className="pressable glass rounded-2xl px-4 min-h-[56px] flex items-center gap-2 text-champagne/70 hover:text-ivory transition-colors text-sm font-label uppercase tracking-wide disabled:opacity-40"
          >
            <RefreshCw className="w-4 h-4" />
            Retake
          </button>
          <button
            onClick={handleSendPress}
            disabled={submitted}
            aria-label={mapPlace && mapPlace.place === null ? `Choose the place, then pin your ${noun} on the map` : config.mapOnly ? `Send your ${noun} and pin it on the map` : `Send your ${noun} to the live wall`}
            className="flex-1 bg-foil glow-accent text-[color:var(--on-accent)] font-label uppercase tracking-luxe text-sm rounded-2xl px-5 min-h-[56px] flex items-center justify-center gap-2.5 hover:brightness-110 transition-all active:scale-[0.97] disabled:opacity-70 disabled:pointer-events-none"
          >
            {config.mapOnly ? <MapPin className="w-4 h-4" /> : <Send className="w-4 h-4" />}
            {submitted ? 'Beaming…' : mapPlace ? (mapPlace.place ? 'Pin it' : 'Pick a place') : config.mapOnly ? 'Pin it on the map' : 'Send to the wall'}
          </button>
        </div>

        {/* Says what the tap DOES, before the tap — which is the job the
            full-screen confirmation modal used to do afterwards. */}
        {notice
          ? !captionOpen && <PhotoCheckNotice notice={notice} magic={magic}>{helper}</PhotoCheckNotice>
          : <p className="text-center font-sans text-[11px] leading-snug text-champagne/45">{helper}</p>}

        {/* Keep it: Download and Share, side by side, never one forced into
            the other. Its own row so both labels fit on a 390px phone. */}
        {platform && !captionOpen && (
          <KeepShotActions dataUrl={dataUrl} blob={blob} mediaType={mediaType} tone="glass" />
        )}

        {/* Everything optional, behind one control. */}
        <div className="flex items-center gap-2">
          {/* The caption has its own door: one tap and three ideas are on
              their way, without the rest of the extras. */}
          {photoAi.captions && !extrasOpen && (captionOpen
            ? <IdeasButton state={captions.state} onAsk={newIdeas} disabled={submitted} className="flex-1" />
            : message.trim() !== '' || captions.state.phase !== 'idle'
              ? (
                <button
                  type="button"
                  onClick={openCaption}
                  className="pressable glass flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-3 font-sans text-[13px] font-semibold text-ivory"
                >
                  <PenLine className="h-4 w-4 shrink-0" style={{ color: 'var(--color-accent)' }} aria-hidden />
                  <span className="truncate">{message.trim() || 'Caption'}</span>
                </button>
              )
              : <IdeasButton state={captions.state} onAsk={openCaption} disabled={submitted} className="flex-1" />
          )}
          <button
            onClick={() => {
              haptic('tap');
              if (captionOpen) setCaptionOpen(false);
              else setExtrasOpen((o) => !o);
            }}
            aria-expanded={extrasOpen || captionOpen}
            className={`pressable glass flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 ${photoAi.captions ? 'min-w-0 font-sans text-[13px] font-semibold text-champagne/80' : 'font-label text-[10px] uppercase tracking-wide text-champagne/60'} hover:text-ivory transition-colors`}
          >
            <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${extrasOpen || captionOpen ? 'rotate-180' : ''}`} />
            <span className="truncate">{extrasLabel}</span>
          </button>
          {!platform && (
          <button
            onClick={handleDownload}
            className="pressable glass rounded-xl min-h-11 min-w-11 flex items-center justify-center text-champagne/70 hover:text-gold-400 transition-colors"
            title="Save to device"
            aria-label="Save to device"
          >
            <Download className="w-4 h-4" />
          </button>
          )}
          {!platform && typeof navigator !== 'undefined' && navigator.share && (
            <button
              onClick={handleShare}
              className="pressable glass rounded-xl min-h-11 min-w-11 flex items-center justify-center text-champagne/70 hover:text-gold-400 transition-colors"
              title="Share"
              aria-label="Share"
            >
              <Share2 className="w-4 h-4" />
            </button>
          )}
        </div>

        <AnimatePresence initial={false}>
          {captionOpen && (
            <motion.div
              key="caption"
              initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
              animate={reduced ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
              exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="overflow-hidden"
            >
              <div className="max-h-[42dvh] space-y-3 overflow-y-auto overscroll-contain pt-1 hide-scrollbar">
                {messageField}
                {ideas}
              </div>
            </motion.div>
          )}
          {extrasOpen && (
            <motion.div
              key="extras"
              initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
              animate={reduced ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
              exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="overflow-hidden"
            >
              {/* Capped and scrollable: with tags open the sheet must never
                  push Send off the top of a short phone. */}
              <div className={taggingOn ? 'space-y-3 pt-1 max-h-[42dvh] overflow-y-auto overscroll-contain hide-scrollbar' : 'space-y-3 pt-1'}>
                <input
                  ref={nameInputRef}
                  type="text"
                  placeholder={nameRequired ? 'Your name (required for challenges)' : 'Your name (optional)'}
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value.slice(0, 60))}
                  maxLength={60}
                  className={`w-full bg-noir-800/60 border rounded-xl px-4 py-3 font-sans text-sm text-ivory placeholder-champagne/30 outline-none transition-colors ${
                    nameMissing ? 'border-gold-400/60 focus:border-gold-400' : 'border-gold-400/20 focus:border-gold-400/50'
                  }`}
                />
                {taggingOn && (
                  <div className="rounded-2xl border border-gold-400/15 bg-noir-800/30 p-3">
                    <TagEditor
                      value={tagging}
                      onChange={setTagging}
                      presets={tagSuggestions.presets}
                      popularTags={tagSuggestions.popularTags}
                      nameSuggestions={tagSuggestions.nameSuggestions}
                      selfName={guestName.trim() || tagSuggestions.selfName}
                    />
                  </div>
                )}
                {messageField}
                {photoAi.captions && <IdeasButton state={captions.state} onAsk={newIdeas} disabled={submitted} className="w-full" />}
                {ideas}

                {/* Explore — reachable whether or not you send to the wall.
                    Legacy only: platform guests get the live wall's menu bar
                    on the Sent! screen instead of a third row of links here. */}
                {!platform && <div className="flex gap-2">
                  {([
                    { to: `${basePath}/wall`, icon: <GalleryIcon size={15} />, label: 'Wall' },
                    { to: `${basePath}/me`, icon: <MediaStackIcon size={15} />, label: 'My Media' },
                    { to: `${basePath}/upload`, icon: <Upload size={15} />, label: 'Upload' },
                  ] as const).map((l) => (
                    <Link
                      key={l.to}
                      to={l.to}
                      onClick={(e) => {
                        // The capture on screen is un-sent — confirm before leaving.
                        e.preventDefault();
                        setLeaveTarget(l.to);
                      }}
                      className="flex-1 glass rounded-xl px-3 min-h-11 flex items-center justify-center gap-1.5 text-champagne/70 hover:text-gold-300 border border-gold-400/15 hover:border-gold-400/35 transition-colors"
                    >
                      {l.icon}
                      <span className={`font-label uppercase tracking-wide ${micro('text-[9px]')}`}>{l.label}</span>
                    </Link>
                  ))}
                </div>}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Leave-confirm dialog — the un-sent capture would be lost */}
      <AnimatePresence>
        {leaveTarget && (
          <motion.div
            className="absolute inset-0 z-50 flex items-center justify-center p-6 bg-noir-900/80 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLeaveTarget(null)}
          >
            <motion.div
              className="glass-strong rounded-3xl border border-gold-400/20 p-7 w-full max-w-xs text-center"
              initial={{ scale: 0.9, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 16 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="font-serif text-2xl text-ivory mb-1.5">Leave the booth?</h3>
              <p className="font-sans text-[13px] text-champagne/65 leading-relaxed mb-6">
                Your {noun} hasn&rsquo;t been sent — leave anyway? You can save it to your device first.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setLeaveTarget(null)}
                  className="flex-1 bg-foil glow-accent text-[color:var(--on-accent)] font-label uppercase tracking-luxe text-[11px] rounded-xl px-4 min-h-11 hover:brightness-110 transition-all active:scale-95"
                >
                  Stay
                </button>
                <button
                  onClick={() => navigate(leaveTarget)}
                  className="flex-1 glass rounded-xl px-4 min-h-11 font-label uppercase tracking-luxe text-[11px] text-champagne/70 hover:text-ivory transition-colors"
                >
                  Leave anyway
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The picture the clip shows right now, small, for the caption ideas. */
async function stillOf(video: HTMLVideoElement | null): Promise<Blob | null> {
  if (!video || video.videoWidth === 0) return null;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.8); });
}

/**
 * Touch up: one lens button, then a strip of the looks as live thumbnails of
 * THIS photo, so a guest picks by eye instead of by name. The first open
 * already puts Natural Fix on; Original is always one tap away.
 */
function TouchUpControls({ touchUp, disabled, peeking, comparable, reduced }: {
  touchUp: TouchUpUi;
  disabled: boolean;
  peeking: boolean;
  comparable: boolean;
  reduced: boolean;
}) {
  const { look, busy, open, thumbs } = touchUp;
  const current: TouchUpChoice = busy ?? look ?? 'original';
  const pillLabel = busy ? 'Touching up…' : look ? (retouchLook(look)?.label ?? 'Touch up') : 'Touch up';
  return (
    <>
      <div className="absolute top-4 right-4 flex flex-col items-end gap-1.5">
        <button
          type="button"
          onClick={touchUp.onToggleOpen}
          disabled={disabled}
          aria-expanded={open}
          aria-label={open ? 'Close Touch up' : look ? `Touch up: ${(retouchLook(look)?.label ?? 'Touch up')}. Change look` : 'Touch up your photo'}
          className={`pressable flex min-h-11 items-center gap-1.5 rounded-full px-4 font-label text-[11px] uppercase tracking-wide transition-all disabled:opacity-80 ${
            look ? 'bg-foil text-[color:var(--on-accent)] glow-accent' : 'liquid-glass-raised text-ivory'
          }`}
        >
          {open
            ? <X className="h-4 w-4" aria-hidden />
            : <Aperture className={`h-4 w-4${busy && !reduced ? ' animate-spin [animation-duration:1.6s]' : ''}`} aria-hidden />}
          {pillLabel}
        </button>
        {comparable && !open && (
          <span className="rounded-full bg-black/40 px-2.5 py-1 font-sans text-[10px] text-ivory/85 backdrop-blur-sm" aria-hidden>
            {peeking ? 'Before' : 'Hold photo to compare'}
          </span>
        )}
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            key="looks"
            role="radiogroup"
            aria-label="Touch up looks"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: reduced ? 0.12 : 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-x-3 bottom-3 z-10"
          >
            {/* liquid-glass-raised sets position: relative, so the glass is an
                inner layer and the positioning stays on the wrapper. */}
            <div className="mx-auto flex max-w-sm justify-center gap-2 rounded-3xl liquid-glass-raised p-2.5">
            {TOUCH_UP_CHOICES.map((c, i) => {
              const selected = current === c.id;
              const grading = busy === c.id;
              const thumb = thumbs[c.id];
              return (
                <motion.button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => { if (!selected || grading) touchUp.onPick(c.id); }}
                  initial={reduced ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: reduced ? 0 : 0.04 * i, duration: 0.24 }}
                  className="pressable group flex min-w-0 flex-1 flex-col items-center gap-1.5"
                >
                  <span
                    className={`relative block aspect-[9/16] w-full max-w-[64px] overflow-hidden rounded-xl transition-all ${
                      selected ? 'ring-2 ring-[color:var(--color-accent)] ring-offset-2 ring-offset-black/40' : 'ring-1 ring-white/15 opacity-85 group-hover:opacity-100'
                    }`}
                  >
                    {thumb
                      ? <img src={thumb} alt="" draggable={false} className="h-full w-full object-cover" />
                      : <span className={`block h-full w-full bg-white/10${reduced ? '' : ' animate-pulse'}`} />}
                    {grading && (
                      <span className="absolute inset-0 grid place-items-center bg-black/35">
                        <Aperture className={`h-5 w-5 text-white${reduced ? '' : ' animate-spin [animation-duration:1.6s]'}`} aria-hidden />
                      </span>
                    )}
                  </span>
                  <span className={`w-full text-center font-sans text-[10px] leading-tight ${selected ? 'text-ivory font-semibold' : 'text-ivory/70'}`}>
                    {c.label}
                  </span>
                </motion.button>
              );
            })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
