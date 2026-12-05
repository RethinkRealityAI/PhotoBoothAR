/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What TagEditor offers: the host's hashtags, popular hashtags and names
 * already on the wall, the guest's own name and the names this device tagged
 * before. The wall's names are read once per event per minute, only when an
 * editor is actually open (`enabled`), never on page load.
 */
import { useEffect, useMemo, useState } from 'react';
import { fetchTagCorpus } from '../../lib/db';
import { eventPresetHashtags, tagStats } from '../../lib/postTags';
import { getCoverNames, getGuestName, getTaggedNames } from '../../lib/session';
import { useEvent } from '../../events/EventContext';

type Corpus = Awaited<ReturnType<typeof fetchTagCorpus>>;
const cache = new Map<string, { at: number; rows: Corpus }>();
const FRESH_MS = 60_000;

export interface TagSuggestions {
  presets: string[];
  popularTags: string[];
  nameSuggestions: string[];
  selfName: string;
}

export function useTagSuggestions(enabled: boolean, tick = 0): TagSuggestions {
  const { eventId, config } = useEvent();
  const [rows, setRows] = useState<Corpus>(() => cache.get(eventId)?.rows ?? []);

  useEffect(() => {
    if (!enabled) return;
    const hit = cache.get(eventId);
    if (hit && Date.now() - hit.at < FRESH_MS) { setRows(hit.rows); return; }
    let live = true;
    void fetchTagCorpus(eventId).then((r) => {
      cache.set(eventId, { at: Date.now(), rows: r });
      if (live) setRows(r);
    });
    return () => { live = false; };
  }, [enabled, eventId]);

  return useMemo(() => {
    void tick; // localStorage is not reactive: callers bump it after a post
    const stats = tagStats(rows);
    const selfName = getGuestName(eventId);
    return {
      presets: eventPresetHashtags(config),
      popularTags: stats.tags.slice(0, 8).map((t) => t.label),
      nameSuggestions: [
        ...getCoverNames(eventId),
        ...getTaggedNames(eventId),
        ...stats.people.slice(0, 12).map((p) => p.label),
      ],
      selfName,
    };
  }, [rows, config, eventId, tick]);
}
