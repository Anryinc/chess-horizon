import {
  BISHOP,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  VALUE,
  WHITE,
  eachSquare,
  pColor,
  pType,
  type Position,
} from './position.ts';

/** Piece-square tables from White's point of view, index = rank * 8 + file (a1 = 0). */
const PST: number[][] = [
  [],
  [
    0, 0, 0, 0, 0, 0, 0, 0, 4, 6, 6, -8, -8, 6, 6, 4, 2, 2, -2, 8, 8, -2, 2, 2, 0, 0, 0, 12, 12, 0,
    0, 0, 2, 2, 6, 14, 14, 6, 2, 2, 6, 6, 10, 16, 16, 10, 6, 6, 16, 16, 16, 16, 16, 16, 16, 16, 0, 0,
    0, 0, 0, 0, 0, 0,
  ],
  [
    -20, -10, -8, -8, -8, -8, -10, -20, -10, -4, 0, 2, 2, 0, -4, -10, -8, 2, 6, 8, 8, 6, 2, -8, -8, 4,
    8, 10, 10, 8, 4, -8, -8, 2, 8, 10, 10, 8, 2, -8, -8, 0, 4, 8, 8, 4, 0, -8, -10, -4, 0, 2, 2, 0, -4,
    -10, -20, -10, -8, -8, -8, -8, -10, -20,
  ],
  [
    -8, -4, -4, -4, -4, -4, -4, -8, -4, 2, 2, 2, 2, 2, 2, -4, -4, 4, 6, 6, 6, 6, 4, -4, -4, 2, 6, 8,
    8, 6, 2, -4, -4, 4, 6, 8, 8, 6, 4, -4, -4, 6, 6, 6, 6, 6, 6, -4, -4, 2, 2, 2, 2, 2, 2, -4, -8,
    -4, -4, -4, -4, -4, -4, -8,
  ],
  [
    -4, -2, 0, 2, 2, 0, -2, -4, -6, -2, 0, 0, 0, 0, -2, -6, -4, 0, 2, 2, 2, 2, 0, -4, 0, 0, 2, 4, 4,
    2, 0, 0, 0, 0, 2, 4, 4, 2, 0, 0, -4, 0, 2, 2, 2, 2, 0, -4, -2, 2, 4, 6, 6, 4, 2, -2, 0, 0, 2,
    4, 4, 2, 0, 0,
  ],
  [
    -10, -6, -4, -2, -2, -4, -6, -10, -6, 0, 2, 2, 2, 2, 0, -6, -4, 2, 4, 4, 4, 4, 2, -4, 0, 2, 4,
    6, 6, 4, 2, 0, -2, 2, 4, 6, 6, 4, 2, -2, -4, 2, 4, 4, 4, 4, 2, -4, -6, 0, 2, 2, 2, 2, 0,
    -6, -10, -6, -4, -2, -2, -4, -6, -10,
  ],
  [
    -12, -12, -8, -8, -8, -8, -12, -12, -12, -8, -4, -4, -4, -4, -8, -12, -8, -4, 4, 6, 6, 4, -4, -8,
    -8, -4, 8, 10, 10, 8, -4, -8, -6, -4, 8, 10, 10, 8, -4, -6, -4, 0, 6, 8, 8, 6, 0, -4, 4, 6, 4, 0,
    0, 4, 6, 4, 2, 8, 4, -4, -8, -4, 10, 2,
  ],
];

function sq64(sq: number): number {
  return ((sq >>> 4) << 3) + (sq & 7);
}

/** Material plus a small piece-square term. White-positive centipawns. */
export function evaluateWhite(pos: Position): number {
  let score = 0;
  eachSquare((sq) => {
    const pc = pos.board[sq];
    if (!pc) return;
    const type = pType(pc);
    const color = pColor(pc);
    const idx = color === WHITE ? sq64(sq) : sq64(sq) ^ 56;
    const term = VALUE[type] + (PST[type][idx] ?? 0);
    score += color === WHITE ? term : -term;
  });
  return score;
}

export function evaluateStm(pos: Position): number {
  const w = evaluateWhite(pos);
  return pos.side === WHITE ? w : -w;
}

/** K vs K, K+N vs K, K+B vs K, bishops all on one color. */
export function insufficientMaterial(pos: Position): boolean {
  let knights = 0;
  let bishops = 0;
  let bishopColor = -1;
  let sameColor = true;
  let extra = false;
  eachSquare((sq) => {
    const pc = pos.board[sq];
    if (!pc) return;
    const type = pType(pc);
    if (type === PAWN || type === ROOK || type === QUEEN) extra = true;
    else if (type === KNIGHT) knights++;
    else if (type === BISHOP) {
      const color = ((sq >>> 4) + (sq & 7)) & 1;
      if (bishopColor === -1) bishopColor = color;
      else if (bishopColor !== color) sameColor = false;
      bishops++;
    }
  });
  if (extra) return false;
  if (knights === 0 && bishops === 0) return true;
  if (knights === 1 && bishops === 0) return true;
  if (knights === 0 && bishops === 1) return true;
  if (knights === 0 && bishops > 0 && sameColor) return true;
  return false;
}
