/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Beamy's lines for the event status screens (moments/guestBooth
 * GuestStatusScreen). Their own file so EventContext can name one without
 * pulling the booth moments, and every painted backdrop behind them, into the
 * first file each guest downloads.
 */
export const STATUS_LINES = {
  ended: 'Thanks for coming! The booth has closed.',
  notOpen: 'Hang tight! This one isn’t open yet.',
  notFound: 'Hmm, I can’t find that event.',
} as const;
