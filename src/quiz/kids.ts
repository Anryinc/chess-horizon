/**
 * Kids quiz: who can capture an undefended piece right now.
 * No pins, forks, skewers, discoveries, x-rays, horizon threats or mate nets.
 */

import {
  KING,
  WHITE,
  eachSquare,
  pColor,
  pType,
  sqName,
  type Position,
  Position as PositionClass,
} from '../engine/position.ts';
import type { PieceLetter, QuestionOptions, ThreatQuestion, ThreatSource } from './threats.ts';

const LETTER: PieceLetter[] = ['p', 'p', 'n', 'b', 'r', 'q', 'k'];

export function listKidsQuestions(
  fen: string,
  prefer?: string | null,
  opts?: QuestionOptions,
): ThreatQuestion[] {
  const pos = new PositionClass();
  pos.loadFen(fen);
  const questions: ThreatQuestion[] = [];
  eachSquare((sq) => {
    const pc = pos.board[sq];
    if (!pc || pType(pc) === KING) return;
    const color = pColor(pc);
    if (pos.attackersOf(sq, color).length > 0) return;
    const attackers = pos
      .attackersOf(sq, color ^ 1)
      .filter((from) => canCapture(pos, from, sq));
    if (!attackers.length) return;
    const sources: ThreatSource[] = attackers
      .map((from) => ({
        square: sqName(from),
        type: LETTER[pType(pos.board[from])] || 'p',
        immediate: true,
        inMoves: 0,
        kind: 'direct' as const,
        reason: 'может съесть',
      }))
      .sort((a, b) => a.square.localeCompare(b.square));
    questions.push({
      fen,
      target: sqName(sq),
      targetType: LETTER[pType(pc)] || 'p',
      targetColor: color === WHITE ? 'w' : 'b',
      sources,
    });
  });
  const rng = opts?.rng ?? Math.random;
  const ordered = shuffle(questions, rng);
  if (prefer) moveToFront(ordered, (q) => q.target === prefer);
  else if (opts?.avoid) moveToFront(ordered, (q) => q.target !== opts.avoid);
  return ordered;
}

function canCapture(pos: Position, from: number, to: number): boolean {
  const mover = pos.board[from];
  const victim = pos.board[to];
  if (!mover || !victim || pColor(mover) === pColor(victim) || pType(victim) === KING) return false;
  const color = pColor(mover);
  const kingFrom = pos.kingSq[color];
  pos.board[from] = 0;
  pos.board[to] = mover;
  if (pType(mover) === KING) pos.kingSq[color] = to;
  const safe = !pos.isAttacked(pos.kingSq[color], color ^ 1);
  pos.board[to] = victim;
  pos.board[from] = mover;
  pos.kingSq[color] = kingFrom;
  return safe;
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const swap = out[i];
    out[i] = out[j];
    out[j] = swap;
  }
  return out;
}

function moveToFront<T>(items: T[], pick: (item: T) => boolean): void {
  const i = items.findIndex(pick);
  if (i > 0) {
    const [item] = items.splice(i, 1);
    items.unshift(item);
  }
}
