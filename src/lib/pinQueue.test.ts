import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOnePost, createPinQueue, trayView, unsafeToLeave, type PinJobInput, type PinOutcome, type SendOutcome } from './pinQueue';
import type { LandingAnswer } from './photoAi/landing';

const place = { lat: 9.5, lng: 100, place: 'Chaweng Beach', city: 'Ko Samui', country: 'Thailand', cc: 'TH' };
const okSend = (id = 'p1'): SendOutcome => ({ ok: true, postId: id, token: `t-${id}`, pendingApproval: false });
const input = (over: Partial<PinJobInput> = {}): PinJobInput => ({
  place, placeKey: 'TH:ko-samui', thumbUrl: 'blob:x', isVideo: false, timeoutMs: 1000,
  send: async () => okSend(), pin: async (): Promise<PinOutcome> => ({ ok: true }), save: () => {}, release: () => {}, ...over,
});
const flush = () => vi.advanceTimersByTimeAsync(0);
function gate<T>() {
  let open!: (v: T) => void;
  const p = new Promise<T>((r) => { open = r; });
  return { p, open };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('pinQueue', () => {
  it('sends, then pins that post to its place', async () => {
    const q = createPinQueue();
    const pin = vi.fn(async (): Promise<PinOutcome> => ({ ok: true }));
    q.add(input({ pin }));
    await flush();
    expect(pin).toHaveBeenCalledWith({ id: 'p1', token: 't-p1' }, place);
    expect(q.jobs()[0].status).toBe('done');
    expect(unsafeToLeave(q.jobs())).toBe(false);
  });

  it('takes more photos while the first is still going up, two at a time', async () => {
    const q = createPinQueue();
    const gates = [gate<SendOutcome>(), gate<SendOutcome>(), gate<SendOutcome>()];
    gates.forEach((g) => q.add(input({ send: () => g.p })));
    await flush();
    expect(q.jobs().map((j) => j.status)).toEqual(['sending', 'sending', 'waiting']);
    gates[1].open(okSend('b'));
    await flush();
    expect(q.jobs().map((j) => j.status)).toEqual(['sending', 'done', 'sending']);
  });

  it('keeps a failed photo and sends it again on retry', async () => {
    const q = createPinQueue();
    const release = vi.fn();
    const send = vi.fn<() => Promise<SendOutcome>>().mockResolvedValueOnce({ ok: false, error: 'network' }).mockResolvedValueOnce(okSend());
    const id = q.add(input({ send, release }));
    await flush();
    expect(q.jobs()[0]).toMatchObject({ status: 'failed', error: 'network' });
    expect(unsafeToLeave(q.jobs())).toBe(true);
    expect(release).not.toHaveBeenCalled();
    q.retry(id);
    await flush();
    expect(q.jobs()[0].status).toBe('done');
  });

  it('never posts twice when only the pin failed', async () => {
    const q = createPinQueue();
    const send = vi.fn(async () => okSend());
    const pin = vi.fn<() => Promise<PinOutcome>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: true });
    q.add(input({ send, pin }));
    await flush();
    expect(q.jobs()[0].status).toBe('failed');
    expect(unsafeToLeave(q.jobs())).toBe(false); // the post is in
    q.retryAll();
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(q.jobs()[0].status).toBe('done');
  });

  it('uses a slow upload that lands after the guest was told it failed', async () => {
    const q = createPinQueue();
    const g = gate<SendOutcome>();
    q.add(input({ send: () => g.p }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(q.jobs()[0].status).toBe('failed');
    g.open(okSend());
    await flush();
    expect(q.jobs()[0].status).toBe('done');
  });

  it('ignores the late answer once a new attempt is running', async () => {
    const q = createPinQueue();
    const a = gate<SendOutcome>();
    const b = gate<SendOutcome>();
    const send = vi.fn<() => Promise<SendOutcome>>().mockReturnValueOnce(a.p).mockReturnValueOnce(b.p);
    const id = q.add(input({ send }));
    await vi.advanceTimersByTimeAsync(1000);
    q.retry(id);
    a.open(okSend('old'));
    await flush();
    expect(q.jobs()[0]).toMatchObject({ status: 'sending', postId: null });
    b.open(okSend('new'));
    await flush();
    expect(q.jobs()[0]).toMatchObject({ status: 'done', postId: 'new' });
  });

  describe('the phone is locked or the app switched mid-upload', () => {
    function fakePage() {
      let hidden = false;
      let fn = () => {};
      return { hidden: () => hidden, onChange: (f: () => void) => { fn = f; }, set: (h: boolean) => { hidden = h; fn(); } };
    }
    const dead: SendOutcome = { ok: false, error: 'network' };

    it('sends again by itself when the guest is back', async () => {
      const page = fakePage();
      const q = createPinQueue(page);
      const a = gate<SendOutcome>();
      const send = vi.fn<() => Promise<SendOutcome>>().mockReturnValueOnce(a.p).mockResolvedValueOnce(okSend());
      q.add(input({ send }));
      page.set(true);
      a.open(dead);
      await flush();
      expect(q.jobs()[0].status).toBe('failed');
      expect(send).toHaveBeenCalledTimes(1); // not while the phone is locked
      page.set(false);
      await flush();
      expect(send).toHaveBeenCalledTimes(2);
      expect(q.jobs()[0].status).toBe('done');
    });

    it('also when the failure is only delivered after the return', async () => {
      const page = fakePage();
      const q = createPinQueue(page);
      const a = gate<SendOutcome>();
      const send = vi.fn<() => Promise<SendOutcome>>().mockReturnValueOnce(a.p).mockResolvedValueOnce(okSend());
      q.add(input({ send }));
      page.set(true);
      page.set(false);
      a.open(dead);
      await flush();
      expect(q.jobs()[0].status).toBe('done');
    });

    it('never while the old upload may still land: that would post twice', async () => {
      const page = fakePage();
      const q = createPinQueue(page);
      const a = gate<SendOutcome>();
      const send = vi.fn<() => Promise<SendOutcome>>().mockReturnValueOnce(a.p).mockResolvedValue(okSend('twice'));
      q.add(input({ send }));
      page.set(true);
      await vi.advanceTimersByTimeAsync(1000); // told it is late, request still open
      page.set(false);
      await flush();
      expect(send).toHaveBeenCalledTimes(1);
      a.open(okSend('first'));
      await flush();
      expect(q.jobs()[0]).toMatchObject({ status: 'done', postId: 'first' });
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('stops after two tries, and leaves a plain failure or a full event to the guest', async () => {
      const page = fakePage();
      const q = createPinQueue(page);
      const gates = [gate<SendOutcome>(), gate<SendOutcome>(), gate<SendOutcome>()];
      let n = 0;
      const send = vi.fn(() => gates[n++].p);
      q.add(input({ send }));
      for (const g of gates) { page.set(true); g.open(dead); await flush(); page.set(false); await flush(); }
      expect(send).toHaveBeenCalledTimes(3);
      expect(q.jobs()[0].status).toBe('failed');

      const plain = vi.fn(async () => dead);
      q.add(input({ send: plain }));
      await flush();
      const full = gate<SendOutcome>();
      const fullSend = vi.fn(() => full.p);
      q.add(input({ send: fullSend }));
      page.set(true);
      full.open({ ok: false, error: 'post_limit_reached' });
      await flush();
      page.set(false);
      await flush();
      expect(plain).toHaveBeenCalledTimes(1);
      expect(fullSend).toHaveBeenCalledTimes(1);
    });
  });

  describe('the connection comes and goes', () => {
    const dead: SendOutcome = { ok: false, error: 'network' };

    it('sends the waiting shots again once another one gets through, without a tap', async () => {
      const q = createPinQueue();
      const a = vi.fn<() => Promise<SendOutcome>>().mockResolvedValueOnce(dead).mockResolvedValueOnce(okSend('a'));
      const b = vi.fn<() => Promise<SendOutcome>>().mockResolvedValueOnce(dead).mockResolvedValueOnce(okSend('b'));
      const full = vi.fn(async (): Promise<SendOutcome> => ({ ok: false, error: 'post_limit_reached' }));
      q.add(input({ send: a })); q.add(input({ send: b })); q.add(input({ send: full }));
      await flush();
      expect(q.jobs().map((j) => j.status)).toEqual(['failed', 'failed', 'failed']);
      q.add(input({ send: async () => okSend('c') }));
      await flush();
      expect(q.jobs().map((j) => j.status)).toEqual(['done', 'done', 'failed', 'done']);
      expect(full).toHaveBeenCalledTimes(1);
    });

    it('pins a sent shot whose pin was lost', async () => {
      const q = createPinQueue();
      const pin = vi.fn<() => Promise<PinOutcome>>().mockResolvedValueOnce({ ok: false, error: 'network' }).mockResolvedValueOnce({ ok: true });
      const send = vi.fn(async () => okSend());
      q.add(input({ pin, send }));
      await flush();
      expect(q.jobs()[0].status).toBe('failed');
      q.resumeAll();
      await flush();
      expect(q.jobs()[0].status).toBe('done');
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('waits for a request that is still open before going again', async () => {
      const page = { hidden: () => false, onChange: () => {} };
      const q = createPinQueue(page);
      const a = gate<SendOutcome>();
      const send = vi.fn<() => Promise<SendOutcome>>().mockReturnValueOnce(a.p).mockResolvedValueOnce(okSend());
      q.add(input({ send }));
      await vi.advanceTimersByTimeAsync(1000);
      q.resumeAll();
      await flush();
      expect(send).toHaveBeenCalledTimes(1);
      a.open(dead);
      await flush();
      expect(send).toHaveBeenCalledTimes(2);
      expect(q.jobs()[0].status).toBe('done');
    });
  });

  describe('one shot, one post', () => {
    /** A send in two steps, like the real one: the file goes up, then the post is created. */
    function shot() {
      const one = createOnePost<SendOutcome>();
      const uploads: ReturnType<typeof gate<void>>[] = [];
      const create = vi.fn(async (): Promise<SendOutcome> => okSend(`p${create.mock.calls.length}`));
      const send = () => one.attempt(async () => {
        const g = gate<void>();
        uploads.push(g);
        await g.p;
        return one.create(create);
      });
      return { send, uploads, create };
    }

    it('makes one post when "Try again" overtakes an upload that is merely slow', async () => {
      const q = createPinQueue();
      const { send, uploads, create } = shot();
      const pin = vi.fn(async (): Promise<PinOutcome> => ({ ok: true }));
      const id = q.add(input({ send, pin }));
      await vi.advanceTimersByTimeAsync(1000);
      q.retry(id);
      await flush();
      expect(uploads).toHaveLength(2);
      uploads[0].open(); // the old one lands first
      await flush();
      expect(q.jobs()[0]).toMatchObject({ status: 'done', postId: 'p1', token: 't-p1' });
      uploads[1].open(); // and the new one after it
      await flush();
      expect(create).toHaveBeenCalledTimes(1);
      expect(pin).toHaveBeenCalledTimes(1);
    });

    it('shares the answer when both files are up at the same moment', async () => {
      const one = createOnePost<string>();
      const g = gate<string>();
      const second = vi.fn(async () => 'second');
      const a = one.create(() => g.p);
      const b = one.create(second);
      g.open('first');
      expect(await Promise.all([a, b])).toEqual(['first', 'first']);
      expect(second).not.toHaveBeenCalled();
      expect(await one.attempt(async () => 'third')).toBe('first');
    });

    it('lets the next attempt create it when the first one failed', async () => {
      const one = createOnePost<string>();
      const a = one.create(async () => { throw new Error('offline'); });
      const b = one.create(async () => 'second');
      await expect(a).rejects.toThrow('offline');
      expect(await b).toBe('second');
    });
  });

  it('does not retry what can only fail again', async () => {
    const q = createPinQueue();
    const send = vi.fn(async (): Promise<SendOutcome> => ({ ok: false, error: 'post_limit_reached' }));
    q.add(input({ send }));
    await flush();
    q.retryAll();
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('frees the thumbnail once, when the photo leaves the list', async () => {
    const q = createPinQueue();
    const release = vi.fn();
    q.add(input({ release }));
    await flush();
    q.clearDone();
    q.clearDone();
    expect(release).toHaveBeenCalledTimes(1);
    expect(q.jobs()).toEqual([]);
  });

  it('keeps one snapshot between changes', async () => {
    const q = createPinQueue();
    q.add(input());
    await flush();
    expect(q.jobs()).toBe(q.jobs());
  });
});

describe('a photo Photo AI looks at first', () => {
  const sendChecking = async (): Promise<SendOutcome> => ({ ok: true, postId: 'p1', token: 't-p1', pendingApproval: false, checking: true });

  it('is not called pinned before it shows on the map', async () => {
    const q = createPinQueue();
    const look = vi.fn(async (): Promise<LandingAnswer> => ({ status: 'ok', approved: true }));
    q.add(input({ send: sendChecking, look }));
    await flush();
    expect(q.jobs()[0]).toMatchObject({ status: 'done', landing: 'checking' });
    expect(trayView(q.jobs())).toMatchObject({ tone: 'busy', onMap: false });
    expect(unsafeToLeave(q.jobs())).toBe(false); // the photo is in
    q.clearDone();
    expect(q.jobs()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2500);
    expect(look).toHaveBeenCalledWith({ id: 'p1', token: 't-p1' });
    expect(trayView(q.jobs())).toMatchObject({ tone: 'done', onMap: true, title: 'Pinned to Chaweng Beach' });
  });

  it('leaves a held photo to the host, with no link and no reason', async () => {
    const q = createPinQueue();
    q.add(input({ send: sendChecking, look: async () => ({ status: 'flagged', approved: false }) }));
    q.add(input());
    await vi.advanceTimersByTimeAsync(2500);
    expect(trayView(q.jobs())).toMatchObject({ tone: 'done', onMap: false, title: '2 shots sent', line: 'The host will take a look at one of them first.' });
    q.dismiss(q.jobs()[1].id);
    expect(trayView(q.jobs())).toMatchObject({ title: 'Sent', line: 'The host will take a look at this one first.' });
  });

  it('stops asking about a photo that left the list', async () => {
    const q = createPinQueue();
    const look = vi.fn(async (): Promise<LandingAnswer> => ({ status: 'checking', approved: false }));
    const id = q.add(input({ send: sendChecking, look }));
    await vi.advanceTimersByTimeAsync(2500);
    q.dismiss(id);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(look).toHaveBeenCalledTimes(1);
  });

  it('keeps the words of an event whose host approves every photo', async () => {
    const q = createPinQueue();
    const look = vi.fn(async (): Promise<LandingAnswer> => ({ status: 'ok', approved: false }));
    q.add(input({ send: async () => ({ ok: true, postId: 'p', token: 't', pendingApproval: true, checking: true }), look }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(look).not.toHaveBeenCalled();
    expect(trayView(q.jobs())?.line).toBe('On the map once the hosts approve');
  });
});

describe('trayView', () => {
  it('says nothing for an empty queue', () => { expect(trayView([])).toBeNull(); });

  it('names the place while it goes up and when it lands', async () => {
    const q = createPinQueue();
    const g = gate<SendOutcome>();
    q.add(input({ send: () => g.p }));
    expect(trayView(q.jobs())).toMatchObject({ tone: 'busy', title: 'Pinning to Chaweng Beach' });
    g.open(okSend());
    await flush();
    expect(trayView(q.jobs())).toMatchObject({ tone: 'done', title: 'Pinned to Chaweng Beach' });
  });

  it('puts a failure first, and says when hosts must approve', async () => {
    const q = createPinQueue();
    q.add(input({ send: async () => ({ ok: true, postId: 'p', token: 't', pendingApproval: true }) }));
    await flush();
    expect(trayView(q.jobs())?.line).toBe('On the map once the hosts approve');
    q.add(input({ send: async () => ({ ok: false, error: 'network' }) }));
    await flush();
    expect(trayView(q.jobs())).toMatchObject({ tone: 'failed', failed: 1 });
  });
});

describe('a photo for the live wall (no place)', () => {
  const wall = (over: Partial<PinJobInput> = {}) => input({ place: null, placeKey: '', ...over });

  it('is done once it is sent, and never pinned', async () => {
    const q = createPinQueue();
    const pin = vi.fn(async (): Promise<PinOutcome> => ({ ok: true }));
    const g = gate<SendOutcome>();
    q.add(wall({ pin, send: () => g.p }));
    expect(trayView(q.jobs())).toMatchObject({ tone: 'busy', title: 'Sending your photo' });
    // No token: a wall photo has nothing to prove.
    g.open({ ok: true, postId: 'p1', token: '', pendingApproval: false });
    await flush();
    expect(pin).not.toHaveBeenCalled();
    expect(trayView(q.jobs())).toMatchObject({ tone: 'done', title: 'On the live wall', onWall: true, onMap: false });
  });

  it('is not called on the wall while a host still has to approve it', async () => {
    const q = createPinQueue();
    q.add(wall({ send: async () => ({ ok: true, postId: 'p1', token: 't', pendingApproval: true }) }));
    await flush();
    expect(trayView(q.jobs())).toMatchObject({ tone: 'done', title: 'Sent', line: 'On the live wall once the hosts approve', onWall: false });
  });

  it('stays, names the wall and can be sent again when it did not go', async () => {
    const q = createPinQueue();
    const send = vi.fn<() => Promise<SendOutcome>>().mockResolvedValueOnce({ ok: false, error: 'network' }).mockResolvedValueOnce(okSend());
    q.add(wall({ send }));
    await flush();
    expect(trayView(q.jobs())).toMatchObject({ tone: 'failed', title: 'Your photo is not on the live wall' });
    q.retryAll();
    await flush();
    expect(trayView(q.jobs())).toMatchObject({ tone: 'done', onWall: true });
  });
});
