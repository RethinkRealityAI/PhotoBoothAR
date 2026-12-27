/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Bon Voyage" (public/ar-sets/bon-voyage): a small living ocean round the
 * guest, ports that come up out of it, a ship that sails round them, and a
 * sign of bulb letters overhead.
 */
import type { PieceBuilder } from '../build';
import { boat, port, ship } from './voyageFleet';
import { route, sea } from './voyageSea';
import { bulbSign } from './voyageSign';
import { goldFoil, skyLanterns } from './voyageSky';

export const voyagePieces: Record<string, PieceBuilder> = { sea, route, port, ship, boat, bulbSign, skyLanterns, goldFoil };
