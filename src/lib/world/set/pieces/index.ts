/**
 * Every kind of piece an AR set can hold, by the name its file uses (`type`).
 * A new kind = a builder beside this file and a row here (docs/AR-SETS.md).
 */
import type { PieceBuilder } from '../build';
import { bookPieces } from './book';
import { book3dPieces } from './book3d';
import { cutout, floorText, letters, model, platform } from './basics';
import { burst, spots } from './light';
import { marqueePieces } from './marquee';
import { marquee3dPieces } from './marquee3d';
import { voyagePieces } from './voyage';
import { voyage3dPieces } from './voyage3d';

export const PIECES: Record<string, PieceBuilder | undefined> = {
  letters, platform, floorText, model, cutout, spots, burst,
  ...bookPieces, ...book3dPieces, ...marqueePieces, ...marquee3dPieces, ...voyagePieces, ...voyage3dPieces,
};
