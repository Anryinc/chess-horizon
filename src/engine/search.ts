import { evaluateStm, insufficientMaterial } from './eval.ts';
import {
  FLAG_CAPTURE,
  FLAG_EP,
  FLAG_PROMO,
  FLAG_PROMO_CAPTURE,
  VALUE,
  moveFlag,
  moveFrom,
  moveTo,
  pType,
  type Position,
} from './position.ts';

export const MATE = 100_000;
const INF = 1_000_000;
const EXACT = 0;
const UPPER = 1;
const LOWER = 2;
const TT_BITS = 18;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = BigInt(TT_SIZE - 1);

interface TTEntry {
  key: bigint;
  depth: number;
  score: number;
  flag: number;
  move: number;
}

export interface MoveScore {
  move: number;
  score: number;
}

export interface SearchResult {
  bestMove: number;
  score: number;
  depth: number;
  nodes: number;
  pv: number[];
  moveScores: MoveScore[];
  timedOut: boolean;
}

export class Searcher {
  pos: Position;
  nodes = 0;
  aborted = false;
  private deadline = 0;
  private tt: (TTEntry | undefined)[] = new Array(TT_SIZE);
  private killers: number[][] = Array.from({ length: 64 }, () => [0, 0]);
  private history = new Int32Array(16 * 128);
  private pv: number[][] = Array.from({ length: 64 }, () => []);
  private reps: bigint[] = [];

  constructor(pos: Position) {
    this.pos = pos;
  }

  /** Exact score for every legal move, iterative deepening, white-agnostic STM scores. */
  search(maxDepth: number, maxTimeMs: number): SearchResult {
    this.deadline = Date.now() + maxTimeMs;
    this.nodes = 0;
    this.reps = [this.pos.hash];
    let last: SearchResult | null = null;
    let timedOut = false;
    const cap = Math.max(1, maxDepth);
    for (let depth = 1; depth <= cap; depth++) {
      this.aborted = false;
      const res = this.searchRoot(depth);
      if (this.aborted || res.timedOut) {
        timedOut = true;
        break;
      }
      last = res;
      if (Math.abs(res.score) > MATE - 500) break;
    }
    if (!last) {
      return {
        bestMove: 0,
        score: 0,
        depth: 0,
        nodes: this.nodes,
        pv: [],
        moveScores: [],
        timedOut: true,
      };
    }
    return { ...last, timedOut };
  }

  /**
   * If the side to move passes, can the opponent force mate within `depth` plies?
   * Returns the opponent's mate distance in plies, or null.
   */
  nullMoveMate(depth: number, maxTimeMs: number): number | null {
    if (depth < 1 || this.pos.inCheck(this.pos.side)) return null;
    const prevDeadline = this.deadline;
    const prevAborted = this.aborted;
    this.deadline = Date.now() + maxTimeMs;
    this.aborted = false;
    const side = this.pos.side;
    const ep = this.pos.ep;
    const hash = this.pos.hash;
    if (ep >= 0) {
      // ep is part of the hash; clear it the same way make() does.
      this.pos.ep = -1;
      this.pos.hash = this.pos.rehash();
    }
    this.pos.side ^= 1;
    this.pos.hash = this.pos.rehash();
    this.reps.push(this.pos.hash);
    const score = this.negamax(depth, -INF, INF, 1);
    this.reps.pop();
    this.pos.side = side;
    this.pos.ep = ep;
    this.pos.hash = hash;
    const aborted = this.aborted;
    this.deadline = prevDeadline;
    this.aborted = prevAborted;
    if (aborted) return null;
    if (score > MATE - 500) return MATE - score;
    return null;
  }

  private searchRoot(depth: number): SearchResult {
    const moves = this.order(this.pos.genLegal(), 0, this.ttMove());
    if (moves.length === 0) {
      const score = this.pos.inCheck(this.pos.side) ? -MATE : 0;
      return {
        bestMove: 0,
        score,
        depth,
        nodes: this.nodes,
        pv: [],
        moveScores: [],
        timedOut: false,
      };
    }
    let bestScore = -INF;
    let bestMove = 0;
    const moveScores: MoveScore[] = [];
    for (let i = 0; i < moves.length; i++) {
      if (this.aborted || Date.now() > this.deadline) {
        this.aborted = true;
        break;
      }
      const m = moves[i];
      this.pos.make(m);
      this.reps.push(this.pos.hash);
      const score = -this.negamax(depth - 1, -INF, INF, 1);
      this.reps.pop();
      this.pos.unmake();
      if (this.aborted) break;
      moveScores.push({ move: m, score });
      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
        const line = [m];
        const child = this.pv[1];
        for (let k = 0; k < child.length; k++) line.push(child[k]);
        this.pv[0] = line;
      }
    }
    if (this.aborted || moveScores.length !== moves.length) {
      return {
        bestMove: 0,
        score: 0,
        depth,
        nodes: this.nodes,
        pv: [],
        moveScores: [],
        timedOut: true,
      };
    }
    this.store(depth, bestScore, EXACT, bestMove, 0);
    return {
      bestMove,
      score: bestScore,
      depth,
      nodes: this.nodes,
      pv: this.pv[0].slice(),
      moveScores,
      timedOut: false,
    };
  }

  private negamax(depth: number, alpha: number, beta: number, ply: number): number {
    this.nodes++;
    if ((this.nodes & 2047) === 0 && Date.now() > this.deadline) {
      this.aborted = true;
      return 0;
    }
    if (this.repetitions() >= 3) return 0;

    const inCheck = this.pos.inCheck(this.pos.side);
    if (depth <= 0) return this.qsearch(alpha, beta, ply, inCheck);

    const drawn =
      !inCheck && (this.pos.halfmove >= 100 || insufficientMaterial(this.pos));
    if (drawn) return 0;

    const alphaOrig = alpha;
    const tt = this.pos.halfmove >= 90 ? null : this.probe(depth, ply);
    if (tt && this.repetitions() < 2) {
      if (tt.flag === EXACT) return tt.score;
      if (tt.flag === LOWER && tt.score >= beta) return tt.score;
      if (tt.flag === UPPER && tt.score <= alpha) return tt.score;
    }

    const moves = this.order(this.pos.genLegal(), ply, tt?.move ?? this.ttMove());
    if (moves.length === 0) {
      if (inCheck) return -(MATE - ply);
      return 0;
    }
    let bestScore = -INF;
    let bestMove = 0;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      this.pos.make(m);
      this.reps.push(this.pos.hash);
      let score: number;
      if (i === 0) {
        score = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
      } else {
        score = -this.negamax(depth - 1, -alpha - 1, -alpha, ply + 1);
        if (!this.aborted && score > alpha && score < beta) {
          score = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
        }
      }
      this.reps.pop();
      this.pos.unmake();
      if (this.aborted) return 0;
      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
        const line = this.pv[ply];
        const child = this.pv[ply + 1];
        line.length = 0;
        line.push(m);
        for (let k = 0; k < child.length; k++) line.push(child[k]);
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (!isTactical(m)) {
          const row = this.killers[ply];
          if (row[0] !== m) {
            row[1] = row[0];
            row[0] = m;
          }
          const pc = this.pos.board[moveFrom(m)];
          this.history[(pc << 7) | moveTo(m)] += depth * depth;
        }
        break;
      }
    }

    let flag = EXACT;
    if (bestScore <= alphaOrig) flag = UPPER;
    else if (bestScore >= beta) flag = LOWER;
    if (this.pos.halfmove < 90) this.store(depth, bestScore, flag, bestMove, ply);
    return bestScore;
  }

  private qsearch(alpha: number, beta: number, ply: number, inCheck: boolean): number {
    this.nodes++;
    if ((this.nodes & 2047) === 0 && Date.now() > this.deadline) {
      this.aborted = true;
      return 0;
    }
    if (ply > 48) return evaluateStm(this.pos);

    if (!inCheck) {
      const stand = evaluateStm(this.pos);
      if (stand >= beta) return beta;
      if (stand > alpha) alpha = stand;
    }

    const moves = this.pos.genLegal().filter((m) => inCheck || isTactical(m));
    if (moves.length === 0) {
      if (inCheck) return -(MATE - ply);
      return alpha;
    }

    const ordered = this.order(moves, ply, 0);
    for (let i = 0; i < ordered.length; i++) {
      const m = ordered[i];
      if (!inCheck && isCaptureFlag(moveFlag(m)) && this.pos.seeMove(m) < 0) continue;
      this.pos.make(m);
      const giving = this.pos.inCheck(this.pos.side);
      const score = -this.qsearch(-beta, -alpha, ply + 1, giving);
      this.pos.unmake();
      if (this.aborted) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  private order(moves: number[], ply: number, hashMove: number): number[] {
    const killers = this.killers[ply] ?? [0, 0];
    const scored = moves.map((m) => {
      let s = 0;
      if (m === hashMove) s = 2_000_000;
      else if (isCaptureFlag(moveFlag(m)) || moveFlag(m) === FLAG_PROMO) {
        const see = this.pos.seeMove(m);
        const victim = victimValue(this.pos, m);
        const attacker = VALUE[pType(this.pos.board[moveFrom(m)])] || 100;
        s = 1_000_000 + see * 8 + victim * 4 - attacker;
      } else if (m === killers[0]) s = 900_000;
      else if (m === killers[1]) s = 890_000;
      else {
        const pc = this.pos.board[moveFrom(m)];
        s = this.history[(pc << 7) | moveTo(m)] ?? 0;
      }
      return { m, s };
    });
    scored.sort((a, b) => b.s - a.s);
    return scored.map((x) => x.m);
  }

  private repetitions(): number {
    const h = this.pos.hash;
    let c = 0;
    for (let i = this.reps.length - 1; i >= 0; i--) {
      if (this.reps[i] === h) {
        c++;
        if (c >= 3) return c;
      }
    }
    return c;
  }

  private ttMove(): number {
    const idx = Number(this.pos.hash & TT_MASK);
    const e = this.tt[idx];
    if (e && e.key === this.pos.hash) return e.move;
    return 0;
  }

  private probe(depth: number, ply: number): { score: number; flag: number; move: number } | null {
    const idx = Number(this.pos.hash & TT_MASK);
    const e = this.tt[idx];
    if (!e || e.key !== this.pos.hash || e.depth < depth) return null;
    return { score: fromTt(e.score, ply), flag: e.flag, move: e.move };
  }

  private store(depth: number, score: number, flag: number, move: number, ply: number): void {
    const idx = Number(this.pos.hash & TT_MASK);
    const prev = this.tt[idx];
    if (prev && prev.key === this.pos.hash && prev.depth > depth) return;
    this.tt[idx] = {
      key: this.pos.hash,
      depth,
      score: toTt(score, ply),
      flag,
      move,
    };
  }
}

function isTactical(m: number): boolean {
  const f = moveFlag(m);
  return f === FLAG_CAPTURE || f === FLAG_EP || f === FLAG_PROMO || f === FLAG_PROMO_CAPTURE;
}

function isCaptureFlag(f: number): boolean {
  return f === FLAG_CAPTURE || f === FLAG_EP || f === FLAG_PROMO_CAPTURE;
}

function victimValue(pos: Position, m: number): number {
  const flag = moveFlag(m);
  if (flag === FLAG_EP) return VALUE[1];
  if (flag === FLAG_PROMO) return 0;
  const pc = pos.board[moveTo(m)];
  return pc ? VALUE[pType(pc)] : 0;
}

function toTt(score: number, ply: number): number {
  if (score > MATE - 500) return score + ply;
  if (score < -(MATE - 500)) return score - ply;
  return score;
}

function fromTt(score: number, ply: number): number {
  if (score > MATE - 500) return score - ply;
  if (score < -(MATE - 500)) return score + ply;
  return score;
}
