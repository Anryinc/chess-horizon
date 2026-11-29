/**
 * Who threatens a piece, for the quiz.
 *
 * Immediate: the piece attacks the target right now (a winning capture, a
 * check, or the front of a pin, skewer or fork).
 * Horizon: the attack is not there yet. A pin, skewer or discovery already
 * aims through another piece, or the opponent can build a fork, pin, skewer
 * or discovery in one or two of their moves. A mating net is a forced mate
 * no deeper than two attacker moves.
 */

import {
  BISHOP,
  FLAG_CASTLE,
  KING,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  VALUE,
  WHITE,
  eachSquare,
  moveFlag,
  moveFrom,
  moveTo,
  nameSq,
  onBoard,
  pColor,
  pType,
  sqName,
  type Position,
  Position as PositionClass,
} from '../engine/position.ts';

export type PieceLetter = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type ThreatKind = 'direct' | 'fork' | 'pin' | 'skewer' | 'discovered' | 'mate';

export interface ThreatSource {
  square: string;
  type: PieceLetter;
  /** Attacks the target on the current board. */
  immediate: boolean;
  /** 0 if the threat is already on the board. Otherwise the attacker's move count. */
  inMoves: number;
  kind: ThreatKind;
  reason: string;
}

export interface ThreatQuestion {
  fen: string;
  target: string;
  targetType: PieceLetter;
  targetColor: 'w' | 'b';
  sources: ThreatSource[];
}

export interface Grade {
  correct: string[];
  wrong: string[];
  missed: string[];
  perfect: boolean;
}

const LETTER: PieceLetter[] = ['p', 'p', 'n', 'b', 'r', 'q', 'k'];
const KNIGHT_D = [-33, -31, -18, -14, 14, 18, 31, 33];
const KING_D = [-17, -16, -15, -1, 1, 15, 16, 17];
const BISHOP_D = [-17, -15, 15, 17];
const ROOK_D = [-16, -1, 1, 16];
const KIND_RANK: Record<ThreatKind, number> = {
  direct: 1,
  skewer: 2,
  pin: 3,
  discovered: 4,
  fork: 5,
  mate: 6,
};

interface PinInfo {
  by: number;
  front: boolean;
}
interface DiscoveryInfo {
  by: number;
  blocker: number;
}
interface Geom {
  attackers: Map<number, number[]>;
  forks: Map<number, number[]>;
  pins: Map<number, PinInfo[]>;
  skewers: Map<number, PinInfo[]>;
  discovered: Map<number, DiscoveryInfo[]>;
}

export function threatSources(fen: string, target: string, horizon: number): ThreatSource[] {
  const pos = new PositionClass();
  pos.loadFen(fen);
  const sq = nameSq(target);
  if (!onBoard(sq) || !pos.board[sq]) return [];
  return sourcesOn(pos, sq, clamp(Math.round(horizon), 1, 6));
}

export interface QuestionOptions {
  /** Do not open on this square when another candidate exists. */
  avoid?: string | null;
  rng?: () => number;
}

export function listQuestions(
  fen: string,
  horizon: number,
  prefer?: string | null,
  opts?: QuestionOptions,
): ThreatQuestion[] {
  const pos = new PositionClass();
  pos.loadFen(fen);
  const depth = clamp(Math.round(horizon), 1, 6);
  const tactical: ThreatQuestion[] = [];
  const kings: ThreatQuestion[] = [];
  eachSquare((sq) => {
    if (!pos.board[sq]) return;
    const pc = pos.board[sq];
    const raw = sourcesOn(pos, sq, depth);
    if (!raw.length) return;
    const type = LETTER[pType(pc)] || 'p';
    if (type === 'k') {
      const sources = kingQuizSources(raw);
      if (!sources.length) return;
      kings.push(question(fen, sq, pc, sources));
      return;
    }
    tactical.push(question(fen, sq, pc, raw));
  });
  const rng = opts?.rng ?? Math.random;
  const ordered = [...shuffle(tactical, rng), ...shuffle(kings, rng)];
  if (prefer) moveToFront(ordered, (q) => q.target === prefer);
  else if (opts?.avoid) moveToFront(ordered, (q) => q.target !== opts.avoid);
  return ordered;
}

export function gradeGuesses(sources: { square: string }[], guesses: Iterable<string>): Grade {
  const answer = new Set(sources.map((s) => s.square));
  const picked = new Set(guesses);
  const correct = [...picked].filter((sq) => answer.has(sq)).sort();
  const wrong = [...picked].filter((sq) => !answer.has(sq)).sort();
  const missed = [...answer].filter((sq) => !picked.has(sq)).sort();
  return {
    correct,
    wrong,
    missed,
    perfect: answer.size > 0 && wrong.length === 0 && missed.length === 0,
  };
}

function sourcesOn(pos: Position, target: number, horizon: number): ThreatSource[] {
  const geom = scan(pos);
  const into = new Map<string, ThreatSource>();
  const pc = pos.board[target];
  const victimIsKing = pType(pc) === KING;
  const opp = pColor(pc) ^ 1;

  for (const by of geom.attackers.get(target) ?? []) {
    if (!attackIsLegal(pos, by, target)) continue;
    const kingHit = victimIsKing;
    const winning = kingHit || captureGain(pos, by, target) > 0;
    const fork = (geom.forks.get(target) ?? []).includes(by);
    const pin = (geom.pins.get(target) ?? []).some((p) => p.by === by && p.front);
    const skewer = (geom.skewers.get(target) ?? []).some((p) => p.by === by && p.front);
    if (!winning && !fork && !pin && !skewer) continue;
    const kind: ThreatKind = fork ? 'fork' : pin ? 'pin' : skewer ? 'skewer' : 'direct';
    add(into, pos, by, kind, true, 0, plainReason(kind, 0, kingHit && kind === 'direct'));
  }

  for (const epBy of epAttackers(pos, target)) {
    add(into, pos, epBy, 'direct', true, 0, 'взятие на проходе');
  }

  for (const pin of geom.pins.get(target) ?? []) {
    if (pin.front) continue;
    add(into, pos, pin.by, 'pin', false, 0, 'связка');
  }
  for (const sk of geom.skewers.get(target) ?? []) {
    if (sk.front) continue;
    add(into, pos, sk.by, 'skewer', false, 0, 'линейный удар');
  }
  if (worthy(pc)) {
    for (const disc of geom.discovered.get(target) ?? []) {
      add(into, pos, disc.by, 'discovered', false, 0, 'вскрытая атака');
    }
  }

  const tempi = attackerTempi(horizon, pos.side === opp);
  if (tempi >= 1) lookahead(pos, target, tempi, into);

  if (victimIsKing) {
    for (const src of mateSources(pos, pColor(pc), horizon)) addSource(into, src);
  }

  return [...into.values()].sort((a, b) => a.square.localeCompare(b.square));
}

function lookahead(pos: Position, target: number, tempi: number, into: Map<string, ThreatSource>): void {
  const opp = pColor(pos.board[target]) ^ 1;
  const root = pos.side === opp ? clonePos(pos) : passTurn(pos);
  if (!root || !root.board[target]) return;
  for (const m of root.genLegal()) {
    const origin = moveFrom(m);
    root.make(m);
    noteAfter(root, target, origin, moveTo(m), 1, into);
    if (tempi >= 2 && root.board[target] && root.board[moveTo(m)]) {
      const mid = moveTo(m);
      const passed = passTurn(root);
      if (passed && passed.board[target]) {
        for (const m2 of passed.genLegal()) {
          if (moveFrom(m2) !== mid) continue;
          passed.make(m2);
          noteAfter(passed, target, origin, moveTo(m2), 2, into);
          passed.unmake();
        }
      }
    }
    root.unmake();
  }
}

function noteAfter(
  pos: Position,
  target: number,
  origin: number,
  moverNow: number,
  tempo: number,
  into: Map<string, ThreatSource>,
): void {
  if (!pos.board[target]) return;
  const geom = scan(pos);
  const victim = pos.board[target];
  const victimIsKing = pType(victim) === KING;
  const credit = (by: number, kind: ThreatKind) => {
    const source = by === moverNow ? origin : by;
    const pc = pos.board[by];
    if (!pc || pColor(pc) === pColor(victim)) return;
    add(into, pos, source, kind, false, tempo, plainReason(kind, tempo, false), pType(pc));
  };
  for (const by of geom.forks.get(target) ?? []) credit(by, 'fork');
  if (tempo >= 2) return;
  for (const pin of geom.pins.get(target) ?? []) credit(pin.by, 'pin');
  for (const sk of geom.skewers.get(target) ?? []) credit(sk.by, 'skewer');
  if (worthy(victim)) {
    for (const disc of geom.discovered.get(target) ?? []) credit(disc.by, 'discovered');
  }
  if (pos.attackersOf(target, pColor(victim) ^ 1).includes(moverNow)) {
    const winning = victimIsKing || captureGain(pos, moverNow, target) > 0;
    if (winning) {
      add(into, pos, origin, 'direct', false, 1, plainReason('direct', 1, victimIsKing), pType(pos.board[moverNow]));
    }
  }
}

function mateSources(pos: Position, kingColor: number, horizon: number): ThreatSource[] {
  if (pos.genLegal().length === 0 && pos.inCheck(kingColor) && pos.side === kingColor) {
    return netPieces(pos, kingColor, 0, true);
  }
  let searchFrom = pos;
  let passed = false;
  if (pos.side === kingColor) {
    if (pos.inCheck(kingColor)) return [];
    const next = passTurn(pos);
    if (!next) return [];
    searchFrom = next;
    passed = true;
  }
  const depth = Math.min(3, passed ? horizon - 1 : horizon);
  if (depth < 1) return [];
  const pv = searchMate(searchFrom, depth, { n: 0 });
  if (!pv) return [];
  const line = clonePos(searchFrom);
  return netPieces(line, kingColor, Math.ceil(pv.length / 2), false, pv);
}

function searchMate(pos: Position, plies: number, budget: { n: number }): number[] | null {
  if (budget.n++ > 6000 || plies < 1) return null;
  const checks: number[] = [];
  for (const m of pos.genLegal()) {
    pos.make(m);
    if (pos.inCheck()) checks.push(m);
    pos.unmake();
  }
  for (const m of checks) {
    pos.make(m);
    const replies = pos.genLegal();
    if (replies.length === 0) {
      pos.unmake();
      return [m];
    }
    if (plies >= 3 && replies.length <= 14) {
      let sample: number[] | null = null;
      let all = true;
      for (const r of replies) {
        pos.make(r);
        const sub = searchMate(pos, plies - 2, budget);
        pos.unmake();
        if (!sub) {
          all = false;
          break;
        }
        if (!sample) sample = [r, ...sub];
      }
      if (all && sample) {
        pos.unmake();
        return [m, ...sample];
      }
    }
    pos.unmake();
  }
  return null;
}

function netPieces(
  pos: Position,
  kingColor: number,
  inMoves: number,
  already: boolean,
  pv?: number[],
): ThreatSource[] {
  const originOf = new Map<number, number>();
  eachSquare((sq) => {
    if (pos.board[sq]) originOf.set(sq, sq);
  });
  if (pv) {
    for (const m of pv) {
      const from = moveFrom(m);
      const to = moveTo(m);
      const origin = originOf.get(from) ?? from;
      originOf.delete(from);
      originOf.set(to, origin);
      if (moveFlag(m) === FLAG_CASTLE) trackRook(originOf, to);
      pos.make(m);
    }
  }
  const kingSq = pos.kingSq[kingColor];
  const opp = kingColor ^ 1;
  const checkers = new Set(pos.attackersOf(kingSq, opp));
  const involved = new Set<number>(checkers);
  for (const d of KING_D) {
    const t = kingSq + d;
    if (!onBoard(t)) continue;
    const occ = pos.board[t];
    if (occ && pColor(occ) === kingColor) continue;
    for (const a of pos.attackersOf(t, opp)) involved.add(a);
  }
  const out: ThreatSource[] = [];
  for (const sq of involved) {
    const origin = originOf.get(sq);
    if (origin === undefined || !pos.board[sq]) continue;
    const checks = checkers.has(sq);
    const reason = already
      ? checks
        ? 'шах и мат'
        : 'матовая сеть'
      : checks
        ? plainReason('mate', inMoves, false)
        : 'матовая сеть';
    out.push({
      square: sqName(origin),
      type: LETTER[pType(pos.board[sq])] || 'p',
      immediate: already && checks,
      inMoves: already ? 0 : inMoves,
      kind: 'mate',
      reason,
    });
  }
  return out;
}

function trackRook(originOf: Map<number, number>, kingTo: number): void {
  let rFrom = 0;
  let rTo = 0;
  if (kingTo === 0x06) {
    rFrom = 0x07;
    rTo = 0x05;
  } else if (kingTo === 0x02) {
    rFrom = 0x00;
    rTo = 0x03;
  } else if (kingTo === 0x76) {
    rFrom = 0x77;
    rTo = 0x75;
  } else {
    rFrom = 0x70;
    rTo = 0x73;
  }
  const origin = originOf.get(rFrom) ?? rFrom;
  originOf.delete(rFrom);
  originOf.set(rTo, origin);
}

function scan(pos: Position): Geom {
  const attackers = new Map<number, number[]>();
  const forks = new Map<number, number[]>();
  const pins = new Map<number, PinInfo[]>();
  const skewers = new Map<number, PinInfo[]>();
  const discovered = new Map<number, DiscoveryInfo[]>();

  eachSquare((sq) => {
    if (!pos.board[sq]) return;
    attackers.set(sq, pos.attackersOf(sq, pColor(pos.board[sq]) ^ 1));
  });

  eachSquare((sq) => {
    const pc = pos.board[sq];
    if (!pc) return;
    const type = pType(pc);
    if (type !== BISHOP && type !== ROOK && type !== QUEEN) return;
    const dirs = type === BISHOP ? BISHOP_D : type === ROOK ? ROOK_D : BISHOP_D.concat(ROOK_D);
    const color = pColor(pc);
    for (const d of dirs) {
      const found: { sq: number; pc: number }[] = [];
      let t = sq + d;
      while (onBoard(t) && found.length < 2) {
        const occ = pos.board[t];
        if (occ) found.push({ sq: t, pc: occ });
        t += d;
      }
      if (found.length < 2) continue;
      const a = found[0];
      const b = found[1];
      if (pColor(a.pc) !== color && pColor(b.pc) !== color) {
        const av = VALUE[pType(a.pc)];
        const bv = VALUE[pType(b.pc)];
        if (pType(b.pc) === KING || bv > av) {
          push(pins, a.sq, { by: sq, front: true });
          push(pins, b.sq, { by: sq, front: false });
        } else if (av > bv) {
          push(skewers, a.sq, { by: sq, front: true });
          push(skewers, b.sq, { by: sq, front: false });
        }
      } else if (pColor(a.pc) === color && pColor(b.pc) !== color) {
        push(discovered, b.sq, { by: sq, blocker: a.sq });
      }
    }
  });

  eachSquare((sq) => {
    const pc = pos.board[sq];
    if (!pc || pType(pc) === KING || pType(pc) === PAWN) return;
    const targets = attackedSquares(pos, sq).filter((t) => {
      const occ = pos.board[t];
      return pType(occ) === KING || VALUE[pType(occ)] >= 300;
    });
    if (targets.length < 2) return;
    const hasKing = targets.some((t) => pType(pos.board[t]) === KING);
    const heavy = targets.filter((t) => pType(pos.board[t]) !== KING);
    if (hasKing ? heavy.length < 1 : heavy.length < 2) return;
    for (const t of targets) push(forks, t, sq);
  });

  return { attackers, forks, pins, skewers, discovered };
}

function attackedSquares(pos: Position, sq: number): number[] {
  const pc = pos.board[sq];
  const type = pType(pc);
  const enemy = pColor(pc) ^ 1;
  const out: number[] = [];
  const take = (t: number) => {
    if (!onBoard(t)) return;
    const occ = pos.board[t];
    if (occ && pColor(occ) === enemy) out.push(t);
  };
  if (type === PAWN) {
    const dir = pColor(pc) === WHITE ? 16 : -16;
    take(sq + dir - 1);
    take(sq + dir + 1);
  } else if (type === KNIGHT) {
    for (const d of KNIGHT_D) take(sq + d);
  } else if (type === KING) {
    for (const d of KING_D) take(sq + d);
  } else {
    const dirs = type === BISHOP ? BISHOP_D : type === ROOK ? ROOK_D : BISHOP_D.concat(ROOK_D);
    for (const d of dirs) {
      let t = sq + d;
      while (onBoard(t)) {
        const occ = pos.board[t];
        if (occ) {
          if (pColor(occ) === enemy) out.push(t);
          break;
        }
        t += d;
      }
    }
  }
  return out;
}

function epAttackers(pos: Position, target: number): number[] {
  if (pos.ep < 0) return [];
  const victim = pos.side === WHITE ? pos.ep - 16 : pos.ep + 16;
  if (victim !== target || !onBoard(victim)) return [];
  return pos.attackersOf(pos.ep, pos.side).filter((sq) => pType(pos.board[sq]) === PAWN);
}

function attackIsLegal(pos: Position, from: number, to: number): boolean {
  const mover = pos.board[from];
  const victim = pos.board[to];
  if (!mover || !victim) return false;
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

function captureGain(pos: Position, from: number, to: number): number {
  const mover = pos.board[from];
  const victim = pos.board[to];
  if (!mover || !victim || pType(victim) === KING) return 0;
  const color = pColor(mover);
  pos.board[from] = 0;
  pos.board[to] = mover;
  const back = pos.see(to, color ^ 1);
  pos.board[to] = victim;
  pos.board[from] = mover;
  return VALUE[pType(victim)] - Math.max(0, back);
}

function add(
  into: Map<string, ThreatSource>,
  pos: Position,
  sq: number,
  kind: ThreatKind,
  immediate: boolean,
  inMoves: number,
  reason: string,
  type = pType(pos.board[sq]),
): void {
  if (!onBoard(sq)) return;
  addSource(into, {
    square: sqName(sq),
    type: LETTER[type] || 'p',
    immediate,
    inMoves: immediate ? 0 : inMoves,
    kind,
    reason,
  });
}

function addSource(into: Map<string, ThreatSource>, draft: ThreatSource): void {
  const prev = into.get(draft.square);
  if (!prev) {
    into.set(draft.square, draft);
    return;
  }
  if (prev.immediate && !draft.immediate && draft.kind !== 'mate') return;
  if (prev.inMoves === 0 && draft.inMoves > 0 && draft.kind !== 'mate') return;
  const draftBetter =
    KIND_RANK[draft.kind] > KIND_RANK[prev.kind] ||
    (KIND_RANK[draft.kind] === KIND_RANK[prev.kind] && draft.inMoves < prev.inMoves);
  const prefer = draftBetter ? draft : prev;
  const immediate = prev.immediate || draft.immediate;
  into.set(draft.square, {
    ...prefer,
    immediate,
    inMoves: immediate ? 0 : prefer.inMoves,
    reason: immediate && prefer.kind !== 'mate' ? plainReason(prefer.kind, 0, false) : prefer.reason,
  });
}

function plainReason(kind: ThreatKind, inMoves: number, kingCheck: boolean): string {
  if (kind === 'mate') return `мат${via(inMoves)}`;
  if (kingCheck && kind === 'direct') return inMoves <= 0 ? 'шах' : `шах${via(inMoves)}`;
  const name =
    kind === 'fork'
      ? 'вилка'
      : kind === 'pin'
        ? 'связка'
        : kind === 'skewer'
          ? 'линейный удар'
          : kind === 'discovered'
            ? 'вскрытая атака'
            : 'прямая атака';
  return name + via(inMoves);
}

function worthy(pc: number): boolean {
  return pType(pc) === KING || VALUE[pType(pc)] >= 300;
}

function via(inMoves: number): string {
  if (inMoves <= 0) return '';
  const n10 = inMoves % 10;
  const n100 = inMoves % 100;
  const word =
    n10 === 1 && n100 !== 11 ? 'ход' : n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? 'хода' : 'ходов';
  return ` через ${inMoves} ${word}`;
}

function attackerTempi(horizon: number, attackerToMove: boolean): number {
  let n = 0;
  for (let ply = attackerToMove ? 1 : 2; ply <= horizon; ply += 2) n++;
  return Math.min(2, n);
}

function question(fen: string, sq: number, pc: number, sources: ThreatSource[]): ThreatQuestion {
  return {
    fen,
    target: sqName(sq),
    targetType: LETTER[pType(pc)] || 'p',
    targetColor: pColor(pc) === WHITE ? 'w' : 'b',
    sources,
  };
}

/** Checkers now, or the mating net. A pin behind the king and a possible check next move are not enough. */
function kingQuizSources(sources: ThreatSource[]): ThreatSource[] {
  const mates = sources.filter((s) => s.kind === 'mate');
  const checks = sources.filter((s) => s.immediate);
  if (mates.length) {
    const bySq = new Map<string, ThreatSource>();
    for (const src of [...checks, ...mates]) bySq.set(src.square, src);
    return [...bySq.values()].sort((a, b) => a.square.localeCompare(b.square));
  }
  return checks;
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

function passTurn(pos: Position): Position | null {
  if (pos.inCheck()) return null;
  const parts = pos.toFen().split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  parts[4] = String(Number(parts[4] ?? 0) + 1);
  if (parts[1] === 'w') parts[5] = String(Number(parts[5] ?? 1) + 1);
  const next = new PositionClass();
  next.loadFen(parts.join(' '));
  return next;
}

function clonePos(pos: Position): Position {
  const next = new PositionClass();
  next.loadFen(pos.toFen());
  return next;
}

function push<T>(map: Map<number, T[]>, key: number, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}
