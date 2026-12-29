/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sends photos in the background, so the camera is live again the moment a
 * guest taps send: to the map (map-only events), or to the live wall (events
 * with `config.quickSend`, whose jobs have no place and nothing to pin).
 *
 * One job = one photo: send the post, then pin it to its place. The store lives
 * at module level, so jobs keep going when the guest opens the map and comes
 * back. A photo that did not send STAYS in the list until it is retried or
 * dismissed: nothing is lost behind a cheerful message.
 *
 * With Photo AI on, the photo is out of sight for the 2 to 3 seconds it is
 * looked at (`checking`), so "pinned" is only said once the server says it is up.
 *
 * No React and no Supabase here: the caller brings `send` and `pin`, and the
 * whole flow is tested in pinQueue.test.ts.
 */
import type { PickedPlace } from '../wanderwall/geo';
import { followLanding, HELD_LINE, type Landing, type LandingAnswer } from './photoAi/landing';

export type SendOutcome =
  | {
      ok: true;
      postId: string;
      token: string;
      pendingApproval: boolean;
      /** Out of sight until Photo AI has looked at it. */
      checking?: boolean;
    }
  | { ok: false; error: string };
export type PinOutcome = { ok: true } | { ok: false; error: string };

/**
 * One shot, one post, however many attempts it takes. On a weak connection the
 * first upload can still be alive when a second one starts, and both used to
 * post (four shots landed twice on Dec 29 2026). The attempt whose file is up
 * first creates the post; every other attempt gets that same answer.
 */
export interface OnePost<T> {
  /** Run one whole attempt. Answers as soon as ANY attempt has landed. */
  attempt: (run: () => Promise<T>) => Promise<T>;
  /** The step that creates the post. Rejects when it failed: then the next attempt may try its own. */
  create: (run: () => Promise<T>) => Promise<T>;
}

export function createOnePost<T>(): OnePost<T> {
  let creating: Promise<T> | null = null;
  let done = false;
  let land!: (v: T) => void;
  const landed = new Promise<T>((r) => { land = r; });
  return {
    attempt: (run) => (done ? landed : Promise.race([run(), landed])),
    create: async (run) => {
      while (creating) {
        try { return await creating; } catch { /* that one did not land: look again */ }
      }
      const mine = run();
      creating = mine;
      try {
        const v = await mine;
        done = true;
        land(v);
        return v;
      } catch (e) {
        creating = null;
        throw e;
      }
    },
  };
}

export interface PinJobInput {
  /** Where to pin it. Null = it goes to the live wall and is done once sent. */
  place: PickedPlace | null;
  /** `geo.placeKey` of the place, for the link to it ('' without a place). */
  placeKey: string;
  thumbUrl: string;
  isVideo: boolean;
  /** Uploads the post. May run again on a retry. */
  send: () => Promise<SendOutcome>;
  pin: (post: { id: string; token: string }, place: PickedPlace) => Promise<PinOutcome>;
  /** Where a photo that is being looked at stands now. Null = no answer. */
  look?: (post: { id: string; token: string }) => Promise<LandingAnswer | null>;
  /** How long one upload may take before the guest is told. */
  timeoutMs: number;
  /** Lets a failed photo be saved to the phone. */
  save: () => void;
  /** Frees the thumbnail. Called once, when the job leaves the list. */
  release: () => void;
}

export interface PinJob extends PinJobInput {
  id: number;
  status: 'waiting' | 'sending' | 'pinning' | 'done' | 'failed';
  error: string | null;
  postId: string | null;
  token: string | null;
  pendingApproval: boolean;
  landing: Landing;
  /** Goes up with every upload attempt, so a late answer to an old one is told apart. */
  attempt: number;
  /** The page was in the background during this attempt: phones cut uploads off there. */
  interrupted: boolean;
  /** How often this photo was sent again without a tap. */
  autoRetries: number;
}

/** Nothing left to wait for: pinned (or on the wall), and we know whether it shows. */
export const settled = (job: Pick<PinJob, 'status' | 'landing'>): boolean => job.status === 'done' && job.landing !== 'checking';

/** Trying again gives the same answer: only saving the photo helps. */
const PERMANENT = new Set(['video_not_allowed', 'quota_exceeded', 'post_limit_reached', 'storage_full', 'not_yours', 'map_off', 'bad_place']);
export const canRetry = (job: Pick<PinJob, 'error'>): boolean => job.error !== null && !PERMANENT.has(job.error);

export interface PinQueue {
  add: (input: PinJobInput) => number;
  retry: (id: number) => void;
  /** Try every photo again that a bad connection stopped. */
  retryAll: () => void;
  /** The connection is back: the same without a tap, but never beside a request that is still open. */
  resumeAll: () => void;
  dismiss: (id: number) => void;
  clearDone: () => void;
  subscribe: (fn: () => void) => () => void;
  /** Stable between changes (useSyncExternalStore). Oldest first. */
  jobs: () => readonly PinJob[];
}

/** Whether the page is in front, so a photo the phone cut off can go again. */
export interface PageWatch {
  hidden: () => boolean;
  onChange: (fn: () => void) => void;
}

const browserPage = (): PageWatch | null =>
  typeof document === 'undefined' || typeof document.addEventListener !== 'function'
    ? null
    : { hidden: () => document.hidden, onChange: (fn) => document.addEventListener('visibilitychange', fn) };

/** Sends again by itself this often, then it is the guest's call. */
const MAX_AUTO_RETRIES = 2;

/** Uploads at once. Two keeps a clip from holding up the photos behind it. */
const PARALLEL = 2;

export function createPinQueue(page: PageWatch | null = null): PinQueue {
  let list: readonly PinJob[] = [];
  let nextId = 1;
  const listeners = new Set<() => void>();
  const find = (id: number) => list.find((j) => j.id === id);
  const set = (next: readonly PinJob[]) => { list = next; for (const fn of [...listeners]) fn(); };
  const patch = (id: number, p: Partial<PinJob>) => set(list.map((j) => (j.id === id ? { ...j, ...p } : j)));

  const pump = () => {
    for (;;) {
      if (list.filter((j) => j.status === 'sending').length >= PARALLEL) return;
      const next = list.find((j) => j.status === 'waiting');
      if (!next) return;
      void upload(next.id); // runs on; every outcome lands in the list
    }
  };

  /**
   * Locking the phone or switching apps mid-upload kills the request (#282),
   * and the guest, thinking it went, never sees the failure. Such a photo goes
   * again as soon as the page is in front. Only once its request has really
   * ended: one that is merely slow may still land, and would post twice.
   */
  const resume = (id: number) => {
    const job = find(id);
    if (!job || job.status !== 'failed' || job.error !== 'network' || job.postId !== null) return;
    if (!job.interrupted || !ended.has(id) || job.autoRetries >= MAX_AUTO_RETRIES || page === null || page.hidden()) return;
    patch(id, { status: 'waiting', error: null, autoRetries: job.autoRetries + 1 });
    pump();
  };
  /**
   * The connection works again (the phone says so, or a photo just landed): all
   * shots a dead connection stopped go again. Not counted as an auto retry:
   * each call needs a new sign of life, so it cannot loop.
   */
  const resumeAll = (except?: number) => {
    for (const j of list) {
      if (j.id === except || j.status !== 'failed' || j.error !== 'network') continue;
      if (j.postId !== null) void pin(j.id);
      else if (ended.has(j.id)) patch(j.id, { status: 'waiting', error: null });
      else patch(j.id, { interrupted: true }); // still open: goes again when it ends
    }
    pump();
  };
  /** Jobs whose latest request has answered (or died), so nothing of it can still land. */
  const ended = new Set<number>();
  page?.onChange(() => {
    if (page.hidden()) list.filter((j) => j.status === 'sending' || (j.status === 'failed' && !ended.has(j.id))).forEach((j) => patch(j.id, { interrupted: true }));
    else list.forEach((j) => resume(j.id));
  });

  async function upload(id: number): Promise<void> {
    const job = find(id)!;
    const attempt = job.attempt + 1;
    ended.delete(id);
    patch(id, { status: 'sending', error: null, attempt, interrupted: page?.hidden() ?? false });
    const sending = job.send().catch((): SendOutcome => ({ ok: false, error: 'network' }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((r) => { timer = setTimeout(() => r('late'), job.timeoutMs); });
    const first = await Promise.race([sending, late]);
    clearTimeout(timer);
    if (first === 'late') {
      if (find(id)) patch(id, { status: 'failed', error: 'network' });
      pump();
      // A slow upload that lands after all is used, unless the guest already
      // started a new attempt (then this one's answer belongs to nobody).
      const out = await sending;
      const now = find(id);
      if (!now || now.status !== 'failed' || now.attempt !== attempt) return;
      ended.add(id);
      if (out.ok) await sent(id, out);
      else resume(id);
      return;
    }
    if (find(id)) {
      if (first.ok === true) void sent(id, first); // pins on its own; the slot is free
      else {
        ended.add(id);
        patch(id, { status: 'failed', error: first.error });
        resume(id);
      }
    }
    pump();
  }

  async function sent(id: number, out: Extract<SendOutcome, { ok: true }>): Promise<void> {
    const checking = out.checking === true && !out.pendingApproval;
    resumeAll(id); // this one got through, so the others can
    patch(id, { postId: out.postId, token: out.token, pendingApproval: out.pendingApproval, landing: checking ? 'checking' : 'up' });
    if (checking) {
      const look = find(id)?.look;
      const stop = followLanding(
        async () => {
          if (!find(id)) { stop(); return null; } // the guest let it go
          return look ? look({ id: out.postId, token: out.token }) : null;
        },
        (landing) => { if (find(id)) patch(id, { landing }); },
      );
    }
    // A wall photo has arrived; only the map asks for a second step.
    if (find(id)?.place === null) patch(id, { status: 'done', error: null });
    else await pin(id);
  }

  async function pin(id: number): Promise<void> {
    const job = find(id);
    if (!job || job.place === null || job.postId === null || job.token === null) return;
    patch(id, { status: 'pinning', error: null });
    const res = await job.pin({ id: job.postId, token: job.token }, job.place).catch((): PinOutcome => ({ ok: false, error: 'network' }));
    if (!find(id)) return;
    patch(id, res.ok === true ? { status: 'done', error: null } : { status: 'failed', error: res.error });
  }

  const retry = (id: number) => {
    const job = find(id);
    if (!job || job.status !== 'failed' || !canRetry(job)) return;
    // The post is in already: only the pin is missing. Never send it twice.
    if (job.postId !== null) { void pin(id); return; }
    patch(id, { status: 'waiting', error: null });
    pump();
  };
  const drop = (gone: (j: PinJob) => boolean) => {
    const out = list.filter(gone);
    if (out.length === 0) return;
    set(list.filter((j) => !gone(j)));
    out.forEach((j) => { ended.delete(j.id); j.release(); });
  };

  return {
    add: (input) => {
      const id = nextId++;
      set([...list, { ...input, id, status: 'waiting', error: null, postId: null, token: null, pendingApproval: false, landing: 'up', attempt: 0, interrupted: false, autoRetries: 0 }]);
      pump();
      return id;
    },
    retry,
    retryAll: () => list.forEach((j) => retry(j.id)),
    resumeAll: () => resumeAll(),
    dismiss: (id) => drop((j) => j.id === id),
    clearDone: () => drop(settled),
    subscribe: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    jobs: () => list,
  };
}

/** The app's one queue. */
export const pinQueue = createPinQueue(browserPage());

/** Photos that would be lost if the page closed now. */
export const unsafeToLeave = (jobs: readonly PinJob[]): boolean =>
  jobs.some((j) => j.postId === null && j.status !== 'done' && j.error !== 'not_yours');

const nameOf = (p: PickedPlace) => p.place || p.city;
/** What the photo was sent to, in the guest's words. */
const screenOf = (job: Pick<PinJob, 'place'>) => (job.place === null ? 'live wall' : 'map');
const plural = (n: number, video: boolean) => (n === 1 ? (video ? 'video' : 'photo') : `${n} shots`);

export interface TrayView {
  tone: 'busy' | 'done' | 'failed';
  title: string;
  line: string;
  /** The photo shown: the failed one, else the newest. */
  job: PinJob;
  /** True when a tap can show the photo on the map. */
  onMap: boolean;
  /** True when a tap can show the photo on the live wall. */
  onWall: boolean;
  /** Every failed photo when `tone` is 'failed'. */
  failed: number;
}

function failLine(job: PinJob): string {
  switch (job.error) {
    case 'event_not_live': return 'This event is not taking photos right now.';
    case 'post_limit_reached':
    case 'quota_exceeded': return 'This event has reached its photo limit.';
    case 'storage_full': return 'This event has no space left for photos.';
    case 'video_not_allowed': return 'This event takes photos only.';
    case 'not_yours': return 'It was sent, but this phone cannot pin it.';
    case 'map_off': return 'The map is switched off for this event.';
    default: return job.postId !== null ? 'It was sent, but is not on the map yet.' : 'Your connection dropped. The photo is safe here.';
  }
}

/** What the booth's little note says about everything in the queue. Null = nothing to say. */
export function trayView(jobs: readonly PinJob[]): TrayView | null {
  if (jobs.length === 0) return null;
  const { arrived, ...view } = describe(jobs);
  return { ...view, onMap: arrived && view.job.place !== null, onWall: arrived && view.job.place === null };
}

/** `arrived` = everyone can see it now, so the note may link to it. */
function describe(jobs: readonly PinJob[]): Omit<TrayView, 'onMap' | 'onWall'> & { arrived: boolean } {
  const failed = jobs.filter((j) => j.status === 'failed');
  if (failed.length > 0) {
    const job = failed[0];
    return { tone: 'failed', job, arrived: false, failed: failed.length, title: failed.length === 1 ? `Your ${plural(1, job.isVideo)} is not on the ${screenOf(job)}` : `${failed.length} shots are not on the ${screenOf(job)}`, line: failLine(job) };
  }
  const newest = jobs[jobs.length - 1];
  const busy = jobs.filter((j) => !settled(j));
  if (busy.length > 0) {
    const job = busy[busy.length - 1];
    const one = busy.length === 1;
    const title = job.place === null
      ? (one ? `Sending your ${plural(1, job.isVideo)}` : `Sending ${busy.length} shots`)
      : (one ? `Pinning to ${nameOf(job.place)}` : `Pinning ${busy.length} shots`);
    return { tone: 'busy', job, arrived: false, failed: 0, title, line: 'Keep shooting' };
  }
  const done = jobs.length;
  const sentTitle = done === 1 ? 'Sent' : `${done} shots sent`;
  if (newest.pendingApproval) return { tone: 'done', job: newest, arrived: false, failed: 0, title: sentTitle, line: `On the ${screenOf(newest)} once the hosts approve` };
  const held = jobs.filter((j) => j.landing === 'held');
  if (held.length > 0) {
    return {
      tone: 'done', job: held[held.length - 1], arrived: false, failed: 0, title: sentTitle,
      line: done === 1 ? HELD_LINE : `The host will take a look at ${held.length === 1 ? 'one of them' : `${held.length} of them`} first.`,
    };
  }
  if (newest.landing === 'late') return { tone: 'done', job: newest, arrived: false, failed: 0, title: sentTitle, line: `On the ${screenOf(newest)} as soon as it has been checked` };
  if (newest.place === null) return { tone: 'done', job: newest, arrived: true, failed: 0, title: done === 1 ? 'On the live wall' : `${done} shots on the live wall`, line: 'Tap to see it' };
  return { tone: 'done', job: newest, arrived: true, failed: 0, title: done === 1 ? `Pinned to ${nameOf(newest.place)}` : `${done} shots pinned`, line: 'See it on the map' };
}
