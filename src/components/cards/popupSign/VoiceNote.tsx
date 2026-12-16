/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Record a voice note for a Pop-up card: up to a minute, in the browser.
 *
 * The microphone opens only when the signer taps Record and closes the
 * moment recording stops (never left open in the background). The file is
 * whatever the browser records natively (WebM/Opus on Chrome and Firefox,
 * MP4/AAC on Safari), at a speech bitrate so a full minute stays well under
 * VOICE_MAX_BYTES. A refused or missing microphone says so plainly and the
 * rest of the card still works.
 */
import { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, Square, Trash2 } from 'lucide-react';
import { VOICE_MAX_BYTES, VOICE_MAX_SEC } from '../../../lib/popupCard';

export interface VoiceClip {
  blob: Blob;
  seconds: number;
  url: string;
}

type Phase = 'idle' | 'recording' | 'denied' | 'unsupported' | 'too-big';

const MIMES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];

function pickMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  return MIMES.find((m) => MediaRecorder.isTypeSupported(m));
}

function fmt(s: number): string {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

export default function VoiceNote({
  clip,
  onClip,
}: {
  clip: VoiceClip | null;
  onClip: (c: VoiceClip | null) => void;
}) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef(0);
  const started = useRef(0);
  const audio = useRef<HTMLAudioElement | null>(null);

  const stopMic = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    window.clearInterval(timer.current);
  };

  // Leaving the page mid-recording must not leave the microphone on.
  useEffect(
    () => () => {
      if (rec.current && rec.current.state !== 'inactive') rec.current.stop();
      stopMic();
    },
    [],
  );

  const start = async () => {
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setPhase('unsupported');
      return;
    }
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setPhase('denied');
      return;
    }
    stream.current = s;
    const mime = pickMime();
    let r: MediaRecorder;
    try {
      r = new MediaRecorder(s, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 48_000 });
    } catch {
      stopMic();
      setPhase('unsupported');
      return;
    }
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    r.onstop = () => {
      stopMic();
      const seconds = Math.min(VOICE_MAX_SEC, Math.round(((performance.now() - started.current) / 1000) * 10) / 10);
      const blob = new Blob(chunks, { type: r.mimeType || mime || 'audio/webm' });
      rec.current = null;
      if (blob.size === 0 || seconds < 0.5) {
        setPhase('idle');
        return;
      }
      if (blob.size > VOICE_MAX_BYTES) {
        setPhase('too-big');
        return;
      }
      setPhase('idle');
      onClip({ blob, seconds, url: URL.createObjectURL(blob) });
    };
    rec.current = r;
    started.current = performance.now();
    setElapsed(0);
    r.start(250);
    setPhase('recording');
    timer.current = window.setInterval(() => {
      const sec = (performance.now() - started.current) / 1000;
      setElapsed(sec);
      if (sec >= VOICE_MAX_SEC && rec.current?.state === 'recording') rec.current.stop();
    }, 200);
  };

  const stop = () => {
    if (rec.current?.state === 'recording') rec.current.stop();
  };

  const remove = () => {
    audio.current?.pause();
    if (clip) URL.revokeObjectURL(clip.url);
    onClip(null);
    setPlaying(false);
  };

  const togglePlay = () => {
    const a = audio.current;
    if (!a) return;
    if (playing) a.pause();
    else void a.play().catch(() => setPlaying(false));
  };

  const box =
    'flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3';

  if (clip) {
    return (
      <div className={box}>
        <audio
          ref={audio}
          src={clip.url}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? 'Pause your voice note' : 'Play your voice note'}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-foil text-[color:var(--on-accent)]"
        >
          {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="ml-0.5 h-4 w-4" aria-hidden />}
        </button>
        <span className="min-w-0 flex-1 font-sans text-[13px] text-brand-fg">
          Voice note · {fmt(clip.seconds)}
        </span>
        <button
          type="button"
          onClick={remove}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 font-sans text-[12px] text-brand-muted/80 hover:text-brand-fg"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden /> Remove
        </button>
      </div>
    );
  }

  if (phase === 'recording') {
    const left = Math.max(0, VOICE_MAX_SEC - elapsed);
    return (
      <div className={box} role="status" aria-live="polite">
        <span className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center">
          <span className="absolute inset-0 animate-ping rounded-full bg-red-500/40" aria-hidden />
          <span className="relative inline-flex h-11 w-11 items-center justify-center rounded-full bg-red-500 text-white">
            <Mic className="h-4 w-4" aria-hidden />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-sans text-[13px] text-brand-fg">Recording… {fmt(elapsed)}</span>
          <span className="block font-sans text-[11px] text-brand-muted/70">{fmt(left)} left</span>
        </span>
        <button
          type="button"
          onClick={stop}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white/[0.1] px-4 font-sans text-[12px] font-medium text-brand-fg"
        >
          <Square className="h-3.5 w-3.5" aria-hidden /> Stop
        </button>
      </div>
    );
  }

  const note =
    phase === 'denied'
      ? 'Microphone is blocked. Allow it in your browser settings to add a voice note.'
      : phase === 'unsupported'
        ? 'This browser cannot record audio. Your card works without it.'
        : phase === 'too-big'
          ? 'That recording came out too large. Please try a shorter one.'
          : `Say it out loud, up to ${VOICE_MAX_SEC} seconds.`;

  return (
    <div className={box}>
      <button
        type="button"
        onClick={() => void start()}
        disabled={phase === 'unsupported'}
        aria-label="Record a voice note"
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.1] text-brand-fg disabled:opacity-40"
      >
        <Mic className="h-4 w-4" aria-hidden />
      </button>
      <span className="min-w-0 flex-1">
        <span className="block font-sans text-[13px] text-brand-fg">Add a voice note</span>
        <span className="block font-sans text-[11px] text-brand-muted/70">{note}</span>
      </span>
    </div>
  );
}
