/**
 * Touch up off the main thread: ~2M pixels of white balance, tone, blur and
 * (Event Glow) bilateral smoothing would freeze the review screen's motion
 * for most of a second on a mid-range phone. The SAME pure `runRetouch` runs
 * here and, as the fallback, on the main thread (components/booth/touchUp.ts).
 * Buffers are TRANSFERRED both ways, never copied.
 */
import { runRetouch, type RetouchJob } from '../../lib/retouch';

export interface RetouchRequest { id: number; job: RetouchJob }
export type RetouchResponse =
  | { id: number; ok: true; rgba: Uint8ClampedArray }
  | { id: number; ok: false; error: string };

interface WorkerScope {
  onmessage: ((e: MessageEvent<RetouchRequest>) => void) | null;
  postMessage(message: RetouchResponse, transfer?: Transferable[]): void;
}
const scope = self as unknown as WorkerScope;

scope.onmessage = (e) => {
  const { id, job } = e.data;
  try {
    const rgba = runRetouch(job);
    scope.postMessage({ id, ok: true, rgba }, [rgba.buffer]);
  } catch (err) {
    scope.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
