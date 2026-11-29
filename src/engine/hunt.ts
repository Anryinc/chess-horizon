/**
 * Per-piece forcing search.
 * The score is the uncompensated material loss of one tracked piece:
 * the attacker maximises it, the owner minimises it, recaptures go through SEE.
 */

import { MATE } from './search.ts';
import {
  FLAG_CAPTURE,
  FLAG_EP,
  FLAG_PROMO,
  FLAG_PROMO_CAPTURE,
  KING,
  VALUE,
  WHITE,
  isCaptureFlag,
  moveFlag,
  moveFrom,
  movePromo,
  moveTo,
  pColor,
  pType,
  type Position,
} from './position.ts';

export interface HuntResult {
  lossCp: number;
  ownerMated: boolean;
  matePlies: number | null;
  nodes: number;
  complete: boolean;
}

interface Track {
  sq: number;
  alive: boolean;
  value: number;
}

const INF = 1_000_000;

export function huntPiece(
  pos: Position,
  targetSq: number,
  depth: number,
  nodeCap: number,
  deadline: number,
): HuntResult {
  const pc = pos.board[targetSq];
  if (!pc) {
    return { lossCp: 0, ownerMated: false, matePlies: null, nodes: 0, complete: true };
  }
  const owner = pColor(pc);
  const track: Track = { sq: targetSq, alive: true, value: VALUE[pType(pc)] };
  const state = { nodes: 0, complete: true, cap: nodeCap, deadline };
  // Any line that wins essentially the whole piece is enough; a saved piece scores 0.
  const score = nm(pos, depth, -INF, track.value - 8, track, owner, 0, state, depth);
  if (!state.complete) {
    return { lossCp: 0, ownerMated: false, matePlies: null, nodes: state.nodes, complete: false };
  }
  const ownerScore = pos.side === owner ? score : -score;
  if (ownerScore < -(MATE - 500)) {
    return {
      lossCp: pType(pc) === KING ? VALUE[KING] : 0,
      ownerMated: true,
      matePlies: MATE + ownerScore,
      nodes: state.nodes,
      complete: true,
    };
  }
  if (ownerScore > MATE - 500) {
    return { lossCp: 0, ownerMated: false, matePlies: null, nodes: state.nodes, complete: true };
  }
  return {
    lossCp: Math.max(0, Math.min(20000, -Math.round(ownerScore))),
    ownerMated: false,
    matePlies: null,
    nodes: state.nodes,
    complete: true,
  };
}

interface Run {
  nodes: number;
  complete: boolean;
  cap: number;
  deadline: number;
}

function nm(
  pos: Position,
  depth: number,
  alpha: number,
  beta: number,
  tr: Track,
  owner: number,
  ply: number,
  run: Run,
  horizon: number,
): number {
  run.nodes++;
  if ((run.nodes & 255) === 0 && (run.nodes > run.cap || Date.now() > run.deadline)) {
    run.complete = false;
    return 0;
  }
  if (!tr.alive) return 0;

  if (depth <= 0) {
    const loss = pos.side !== owner ? Math.max(0, pos.see(tr.sq, pos.side)) : 0;
    return pos.side === owner ? -loss : loss;
  }

  const inCheck = pos.inCheck(pos.side);
  let moves = pos.genLegal();
  if (moves.length === 0) {
    if (inCheck) return -(MATE - ply);
    return 0;
  }

  if (!inCheck && horizon > 3 && ply >= 2) {
    const forcing = moves.filter((m) => {
      const flag = moveFlag(m);
      if (flag !== 0) return true;
      return moveFrom(m) === tr.sq;
    });
    if (forcing.length === 0) {
      const loss = pos.side !== owner ? Math.max(0, pos.see(tr.sq, pos.side)) : 0;
      return pos.side === owner ? -loss : loss;
    }
    moves = forcing;
  }

  moves = orderHunt(pos, moves, tr);
  let best = -INF;
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const next = stepTrack(tr, m, pos);
    let score: number;
    if (tr.alive && !next.alive) {
      const bonus = movePromo(m) ? VALUE[movePromo(m)] - VALUE[1] : 0;
      pos.make(m);
      const recapture = Math.max(0, pos.see(moveTo(m), owner));
      const loss = tr.value + bonus - recapture;
      pos.unmake();
      if (!run.complete) return 0;
      score = loss;
    } else {
      pos.make(m);
      score = -nm(pos, depth - 1, -beta, -alpha, next, owner, ply + 1, run, horizon);
      pos.unmake();
      if (!run.complete) return 0;
    }
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta || (pos.side === owner && best >= 0)) break;
  }
  return best;
}

function stepTrack(tr: Track, m: number, pos: Position): Track {
  if (!tr.alive) return tr;
  const from = moveFrom(m);
  const to = moveTo(m);
  const flag = moveFlag(m);
  if (flag === FLAG_EP) {
    const capSq = pos.side === WHITE ? to - 16 : to + 16;
    if (capSq === tr.sq) return { sq: tr.sq, alive: false, value: tr.value };
  }
  if ((flag === FLAG_CAPTURE || flag === FLAG_PROMO_CAPTURE) && to === tr.sq) {
    return { sq: to, alive: false, value: tr.value };
  }
  if (from === tr.sq) {
    const promo = movePromo(m);
    return { sq: to, alive: true, value: promo ? VALUE[promo] : tr.value };
  }
  return tr;
}

function orderHunt(pos: Position, moves: number[], tr: Track): number[] {
  const scored = moves.map((m) => {
    const flag = moveFlag(m);
    const to = moveTo(m);
    const from = moveFrom(m);
    let s = 0;
    if (tr.alive && flag === FLAG_EP) {
      const capSq = pos.side === WHITE ? to - 16 : to + 16;
      if (capSq === tr.sq) s = 2_000_000 + tr.value;
    }
    if (tr.alive && to === tr.sq && isCaptureFlag(flag)) s = 2_000_000 + VALUE[pType(pos.board[to])];
    else if (isCaptureFlag(flag)) {
      const victim = flag === FLAG_EP ? 100 : VALUE[pType(pos.board[to])];
      s = 1_000_000 + victim * 8 - VALUE[pType(pos.board[from])];
    } else if (flag === FLAG_PROMO) s = 900_000;
    else if (from === tr.sq) s = 400_000;
    return { m, s };
  });
  scored.sort((a, b) => b.s - a.s);
  return scored.map((x) => x.m);
}
