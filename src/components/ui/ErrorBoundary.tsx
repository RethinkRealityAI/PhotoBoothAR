/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ErrorBoundary — the app's first error boundary. Wrap it around subtrees whose
 * failure must degrade locally instead of blanking the whole app (React unmounts
 * everything up to the nearest boundary on an uncaught render error — e.g. a 3D
 * view whose CDN-hosted asset/font fetch throws inside the R3F tree).
 * Renders a liquid-glass fallback with a Try-again that remounts the children.
 *
 * Platform builds show Beamy in the fallback (and in the route loader,
 * RouteLoading below). Both must paint when a chunk has failed and with NO
 * provider above them, so they are plain markup here: a plain <img> of the
 * still, the global qc-* classes (styles/createMagic.css is in index.css),
 * no hooks, nothing lazy, nothing from components/magic (it pulls the painted
 * backdrops into the entry chunk). Legacy single-event builds keep the
 * fallback they shipped with, byte for byte.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Mail, RotateCcw } from 'lucide-react';
import { endFirstLook } from '../../lib/eventBoot';
import { reportError, SUPPORT_EMAIL } from '../../lib/errorReport';
import { redactUrl } from '../../lib/supportModel';
import { openSupportDialog } from '../../lib/supportStore';
import { motionAttrs } from '../../lib/beamyMotion';
import LivelyBeamy from '../magic/LivelyBeamy';

const IS_LEGACY_BUILD = ((import.meta.env.VITE_EVENT as string | undefined) ?? '').trim() !== '';

/** The cut-out still (same file as components/magic BEAMY_STILL; the service worker keeps it). */
const BEAMY_STILL = '/mascot/beamy-greet.webp';

/** Read once per render, no hook: these render where hooks are not allowed (a class) or not wanted. */
function reducedNow(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const STILL_SIZE = { sm: 'h-14', md: 'h-24', lg: 'h-32 lg:h-44' } as const;

/** Beamy, bobbing over a soft glow, with an optional bubble. Decorative. */
export function StaticBeamy({ line, size = 'md', pulse = false }: { line?: string; size?: keyof typeof STILL_SIZE; pulse?: boolean }) {
  return (
    <div className="relative flex shrink-0 flex-col items-center" aria-hidden>
      {line && <p className="qc-bubble relative mb-3 max-w-[240px] text-center !text-[14px]">{line}</p>}
      {/* LivelyBeamy is plain markup too (no hook, no provider, nothing lazy). */}
      <LivelyBeamy glow={<div className={`qc-beamy-glow${pulse ? ' mg-pulse' : ''}`} />}>
        <img
          src={BEAMY_STILL}
          alt=""
          width={360}
          height={330}
          decoding="async"
          className={`qc-beamy relative w-auto ${STILL_SIZE[size]} drop-shadow-[0_14px_22px_rgba(10,8,40,0.45)]`}
        />
      </LivelyBeamy>
    </div>
  );
}

/**
 * The route loader on platform pages (App.tsx's Suspense fallback): Beamy
 * over a pulsing glow. The wrapper keeps `bw-boot-delay`, so a chunk that
 * arrives quickly shows only the page background, never a blink.
 */
export function RouteLoading({ contained = false }: { contained?: boolean }) {
  return (
    <div
      role="status"
      aria-label="Loading"
      {...motionAttrs(reducedNow())}
      className={`qc-root flex items-center justify-center app-bg ${contained ? 'h-full min-h-[260px] w-full' : 'h-full w-full'}`}
    >
      <div aria-hidden className="bw-boot-delay flex flex-col items-center gap-3">
        <StaticBeamy size="md" pulse />
        <span className="font-label text-[11px] uppercase tracking-luxe text-brand-muted/80">Loading</span>
      </div>
    </div>
  );
}

export interface CrashFallbackProps {
  label: string;
  fullScreen?: boolean;
  /** Gallery only: keep the full-screen card inside its box instead of the viewport. */
  contained?: boolean;
  onRetry: () => void;
  onReport: () => void;
  mailtoHref: string;
}

const linkBtn =
  'inline-flex min-h-11 items-center gap-1.5 px-2 text-[12px] text-brand-muted underline-offset-4 transition-colors hover:text-brand-fg hover:underline';

/**
 * The platform crash fallback: a calm glass card with Beamy, the honest line
 * and every way on (reload, try again, report, and the email last resort).
 * Props only and no hooks, so the class boundary can render it directly.
 */
export function CrashFallback({ label, fullScreen = false, contained = false, onRetry, onReport, mailtoHref }: CrashFallbackProps) {
  const motion = motionAttrs(reducedNow());
  if (fullScreen) {
    return (
      <div {...motion} className={`qc-root ${contained ? 'absolute' : 'fixed'} inset-0 z-[100] overflow-y-auto bg-brand-bg`}>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(60% 50% at 30% 20%, color-mix(in srgb, var(--qc-a) 22%, transparent), transparent 70%), radial-gradient(55% 45% at 80% 90%, color-mix(in srgb, var(--qc-b) 18%, transparent), transparent 70%)',
          }}
        />
        <div className="relative mx-auto flex min-h-full w-full max-w-4xl flex-col items-center justify-center gap-6 px-4 py-10 lg:flex-row lg:gap-14">
          <StaticBeamy size="lg" line="Oops, that one tripped me up." />
          <div className="liquid-glass w-full max-w-md rounded-3xl px-6 py-8 text-center shadow-[0_24px_90px_rgba(0,0,0,0.45)] sm:px-8 lg:text-left">
            <p className="font-serif text-2xl text-brand-fg">Something went wrong</p>
            <p className="mt-3 text-sm leading-relaxed text-brand-muted">
              The {label} hit an unexpected error. Reloading usually fixes it, and nothing you saved is lost.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex min-h-11 items-center gap-1.5 rounded-full bg-foil px-5 py-2.5 font-label text-[11px] font-bold uppercase tracking-luxe text-[color:var(--on-accent)] glow-accent transition active:scale-[0.98]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                Reload
              </button>
              <button
                type="button"
                onClick={onRetry}
                className="min-h-11 rounded-full liquid-glass-raised px-5 py-2.5 font-label text-[11px] font-semibold uppercase tracking-luxe text-brand-fg transition"
              >
                Try again
              </button>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-2 lg:justify-start">
              <button type="button" onClick={onReport} className={linkBtn}>
                <AlertTriangle className="h-3 w-3" aria-hidden />
                Something broke? Tell us
              </button>
              {/* Last resort: if the database is down, the ticket cannot be filed. */}
              <a href={mailtoHref} className={linkBtn}>
                <Mail className="h-3 w-3" aria-hidden />
                or email us directly
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div {...motion} className="qc-root absolute inset-0 flex items-center justify-center overflow-y-auto p-3 text-center">
      {/* Mostly opaque: it can land over a light 3D scene or a QR tile. */}
      <div className="liquid-glass flex max-w-xs flex-col items-center gap-2 rounded-3xl bg-brand-bg/85 px-5 py-5">
        <StaticBeamy size="sm" />
        <p className="text-sm font-medium text-brand-fg">The {label} hit a snag.</p>
        <p className="text-[12px] text-brand-muted">Your work is safe.</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 flex min-h-11 items-center gap-1.5 rounded-full liquid-glass-raised px-5 py-2 font-label text-[11px] uppercase tracking-widest text-brand-fg transition-colors"
        >
          <RotateCcw className="h-3 w-3" aria-hidden />
          Try again
        </button>
        <div className="flex flex-wrap items-center justify-center">
          <button type="button" onClick={onReport} className={linkBtn}>Something broke? Tell us</button>
          <a href={mailtoHref} className={linkBtn}>or email us directly</a>
        </div>
      </div>
    </div>
  );
}

/** "Something broke — tell us" mailto with the error message prefilled.
 *
 *  Kept as the LAST-RESORT channel even now that a ticket system exists: if the
 *  database is unreachable, filing a ticket is exactly what cannot work, and
 *  email is the only thing left. The page URL is redacted for the same reason
 *  errorReport.ts redacts it — a recovery link in the fragment is a
 *  session-granting secret, and prefilling one into the user's mail client
 *  would post it to our inbox. */
function supportMailto(label: string, error: Error): string {
  const subject = `Beamwall problem report — ${label}`;
  const body =
    `Hi — something broke in the ${label}.\n\n` +
    `Error: ${String(error.message || error).slice(0, 500)}\n` +
    `Page: ${redactUrl(window.location.href, 300)}\n\n` +
    `What I was doing:\n`;
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

interface Props {
  /** Short label for what failed, e.g. "3D view" (shown in the fallback). */
  label: string;
  /** Full-screen variant for the app-root boundary: centered on its own dark
   *  backdrop, and offers a hard page reload in addition to a remount (a
   *  whole-app crash usually can't be recovered by remounting alone). */
  fullScreen?: boolean;
  /** Render NOTHING on error instead of a fallback. For boundaries around
   *  non-essential overlays: the default fallback is `absolute inset-0`, so a
   *  crash in a closed dialog would paint an error panel across the whole app.
   *  The error is still reported — it is the UI that stays silent. */
  silent?: boolean;
  /** Called once a crash is caught (after it is reported), so the owner can
   *  switch to its own fallback, e.g. the homepage's no-3D layout. */
  onCatch?: () => void;
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary] ${this.props.label} crashed`, error);
    reportError(error, {
      source: 'error-boundary',
      boundary: this.props.label,
      componentStack: info.componentStack?.slice(0, 2_000) ?? null,
    });
    if (this.props.fullScreen) endFirstLook();
    this.props.onCatch?.();
  }

  /** Open the report dialog already describing what crashed, so the user is not
   *  asked to explain a stack trace they never saw. */
  private reportPrefill() {
    const err = this.state.error;
    return {
      source: 'error_boundary' as const,
      category: 'bug' as const,
      subject: `The ${this.props.label} hit an error`,
      diagnostics: {
        boundary: this.props.label,
        error: String(err?.message ?? err ?? '').slice(0, 500),
      },
    };
  }

  render() {
    if (!this.state.error) return this.props.children;
    const { label, fullScreen, silent } = this.props;
    if (silent) return null;
    if (!IS_LEGACY_BUILD) {
      return (
        <CrashFallback
          label={label}
          fullScreen={fullScreen}
          onRetry={() => this.setState({ error: null })}
          onReport={() => openSupportDialog(this.reportPrefill())}
          mailtoHref={supportMailto(label, this.state.error)}
        />
      );
    }
    if (fullScreen) {
      return (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-brand-bg px-8 text-center">
          <AlertTriangle className="h-8 w-8 text-amber-400" />
          <p className="max-w-xs font-serif text-xl text-brand-fg">Something went wrong.</p>
          <p className="max-w-xs text-sm leading-relaxed text-brand-muted/70">
            The {label} hit an unexpected error. Reloading usually fixes it — nothing you saved is lost.
          </p>
          <div className="mt-2 flex items-center gap-3">
            <button
              onClick={() => window.location.reload()}
              className="flex min-h-11 items-center gap-1.5 rounded-full bg-foil px-5 py-2.5 font-label uppercase tracking-luxe text-[10px] font-bold text-white glow-accent transition active:scale-[0.98]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reload
            </button>
            <button
              onClick={() => this.setState({ error: null })}
              className="min-h-11 rounded-full liquid-glass-raised px-5 py-2.5 font-label uppercase tracking-luxe text-[10px] font-semibold text-brand-fg transition"
            >
              Try again
            </button>
          </div>
          <div className="mt-1 flex flex-col items-center gap-1.5">
            <button
              onClick={() => openSupportDialog(this.reportPrefill())}
              className="flex min-h-11 items-center gap-1.5 px-2 text-[11px] text-brand-muted/80 underline-offset-4 transition-colors hover:text-brand-fg hover:underline"
            >
              <AlertTriangle className="h-3 w-3" />
              Something broke — tell us
            </button>
            {/* Last resort: if the database is down, the ticket cannot be filed. */}
            <a
              href={supportMailto(label, this.state.error)}
              className="flex min-h-11 items-center gap-1.5 px-2 text-[11px] text-brand-muted/70 underline-offset-4 transition-colors hover:text-brand-fg hover:underline"
            >
              <Mail className="h-3 w-3" />
              or email us directly
            </a>
          </div>
        </div>
      );
    }
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
        <AlertTriangle className="w-7 h-7 text-amber-400" />
        <p className="font-label text-[10px] uppercase tracking-widest text-brand-muted">
          The {label} hit a snag — your work is safe.
        </p>
        <button
          onClick={() => this.setState({ error: null })}
          className="flex min-h-11 items-center gap-1.5 rounded-full liquid-glass px-5 py-2 text-[10px] font-label uppercase tracking-widest text-accent-2 hover:text-brand-fg transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          Try again
        </button>
        <button
          onClick={() => openSupportDialog(this.reportPrefill())}
          className="inline-flex min-h-11 items-center px-2 text-[11px] text-brand-muted/80 underline-offset-4 transition-colors hover:text-brand-fg hover:underline"
        >
          Something broke — tell us
        </button>
        <a
          href={supportMailto(label, this.state.error)}
          className="inline-flex min-h-11 items-center px-2 text-[11px] text-brand-muted/70 underline-offset-4 transition-colors hover:text-brand-fg hover:underline"
        >
          or email us directly
        </a>
      </div>
    );
  }
}
