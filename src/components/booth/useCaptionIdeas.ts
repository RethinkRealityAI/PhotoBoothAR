/**
 * "Suggest a caption" for a photo that has not been sent yet: asks Photo AI for
 * three ideas and keeps what the panel shows (rules: lib/photoAi/captionIdeas).
 * It never holds anything else up: a guest can send while it is still thinking.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { suggestCaptions } from '../../lib/photoAi/client';
import { answerIdeas, askIdeas, NO_IDEAS, type IdeasState } from '../../lib/photoAi/captionIdeas';
import { getSessionId } from '../../lib/session';

/** `photo` gives the picture as it is right now (null = none at hand). */
export function useCaptionIdeas(eventId: string, photo: () => Promise<Blob | null>, place = ''): { state: IdeasState; ask: () => void } {
  const [state, setState] = useState<IdeasState>(NO_IDEAS);
  const now = useRef(state);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const latest = useRef({ photo, place });
  latest.current = { photo, place };
  const seen = useRef<string[]>([]);

  const ask = useCallback(() => {
    const put = (s: IdeasState) => { now.current = s; if (live.current) setState(s); };
    const asked = askIdeas(now.current);
    if (asked === now.current) return;
    put(asked);
    void (async () => {
      const blob = await latest.current.photo().catch(() => null);
      const res = blob
        ? await suggestCaptions(eventId, getSessionId(eventId), blob, latest.current.place, seen.current)
        : { ok: false as const, error: 'bad_image' };
      if (res.ok) seen.current = [...seen.current, ...res.value].slice(-9);
      put(answerIdeas(now.current, asked.ask, res));
    })();
  }, [eventId]);

  return { state, ask };
}
