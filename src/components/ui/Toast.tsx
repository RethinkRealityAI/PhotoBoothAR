/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Lightweight toast notifications for the admin suite. Mount `ToastProvider`
 * once near the root (AdminLayout wraps its Outlet); call `useToast().push()`
 * from any screen underneath it.
 *
 * Success and info auto-dismiss after 3.5s. Errors do NOT: on this surface a
 * toast is how a refund, credit grant or ban reports that it failed, and an
 * operator who looked away for four seconds had no way to learn it had.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'info';
interface ToastItem { id: number; message: string; tone: ToastTone }

const TONE_CLASS: Record<ToastTone, string> = {
  success: 'border-emerald-400/30 text-emerald-300',
  error: 'border-amber-400/30 text-amber-300',
  info: 'border-white/15 text-brand-fg',
};

/** A leading icon per tone, so a glance tells a success from a failure.
 *  Legacy single-event builds keep the text-only toast they shipped with. */
const TONE_ICON: Record<ToastTone, LucideIcon> | null = import.meta.env.VITE_EVENT
  ? null
  : { success: CircleCheck, error: TriangleAlert, info: Info };

/**
 * One toast. An error is a button (it stays until dismissed); the others are
 * plain and leave on their own. Exported so the preview gallery shows the
 * real thing.
 */
export function ToastView({ tone, message, onDismiss }: { tone: ToastTone; message: string; onDismiss?: () => void }) {
  const Icon = TONE_ICON?.[tone];
  const text = tone === 'error' ? (
    <>
      {message}
      <span className="ml-2 opacity-60">— dismiss</span>
    </>
  ) : message;
  const body = Icon ? (
    <span className="flex items-start gap-2">
      <Icon className="mt-px h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0">{text}</span>
    </span>
  ) : text;
  return tone === 'error' ? (
    <button
      onClick={onDismiss}
      className={`glass-strong pointer-events-auto min-h-11 rounded-xl px-4 py-3 text-left font-sans text-xs border shadow-lg animate-rise-in ${TONE_CLASS[tone]}`}
    >
      {body}
    </button>
  ) : (
    <div
      className={`glass-strong rounded-xl px-4 py-3 font-sans text-xs border shadow-lg animate-rise-in ${TONE_CLASS[tone]}`}
    >
      {body}
    </div>
  );
}

interface ToastContextValue { push: (message: string, tone?: ToastTone) => void }
const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const push = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = ++nextId.current;
    setToasts((list) => [...list, { id, message, tone }]);
    if (tone !== 'error') {
      setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 3500);
    }
  }, []);

  const value = useMemo(() => ({ push }), [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* A live region: toasts are how money actions report success or failure,
          and without this a screen-reader user was never told either way. */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="false"
        className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-4 z-[100] flex flex-col gap-2 items-end pointer-events-none sm:left-auto sm:max-w-sm"
      >
        {toasts.map((t) => (
          <ToastView key={t.id} tone={t.tone} message={t.message} onDismiss={() => dismiss(t.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
