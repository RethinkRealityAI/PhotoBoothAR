/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The person a guest page draws under a bare frame: the event's guest of
 * honour when the host gave us their photo (scenePage.honoureePhoto), else
 * the stock stand-in. Safe outside <EventProvider> (the host wizard's intro
 * preview), where it is always the stock stand-in.
 */
import { useOptionalEvent } from '../../events/EventContext';
import { honoureePhoto } from '../../lib/scenePage';
import { BOOTH_STANDIN, SHOWCASE_STANDIN, standinFor } from './samplePhotos';

export function useStandin(kind: 'booth' | 'showcase' = 'booth'): string {
  const event = useOptionalEvent();
  return standinFor(honoureePhoto(event?.config), kind === 'showcase' ? SHOWCASE_STANDIN : BOOTH_STANDIN);
}
