/**
 * Danger, protection and square marks.
 *
 * Tactical danger is the uncompensated loss of that piece inside the horizon,
 * found by a dedicated alpha-beta (see hunt.ts), not by counting attacks.
 * SEE is the exchange on the square right now. Pins, forks, skewers and
 * discovered attacks are named when the geometry is there; the search decides
 * whether they actually win material.
 */

import { evaluateStm, evaluateWhite } from './eval.ts';
import { huntPiece, type HuntResult } from './hunt.ts';
import {
  BISHOP,
  KING,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  VALUE,
  WHITE,
  eachSquare,
  moveFrom,
  moveTo,
  onBoard,
  pColor,
  pType,
  sqName,
  uciOf,
  type Position,
  Position as PositionClass,
} from './position.ts';
import { MATE, Searcher } from './search.ts';
import type { Analysis, PieceReport, PlayResult, SquareMark } from '../types.ts';

const KNIGHT_D = [-33, -31, -18, -14, 14, 18, 31, 33];
const KING_D = [-17, -16, -15, -1, 1, 15, 16, 17];
const BISHOP_D = [-17, -15, 15, 17];
const ROOK_D = [-16, -1, 1, 16];
const LETTER = ['', 'p', 'n', 'b', 'r', 'q', 'k'] as const;
const NAME = ['', 'пешка', 'конь', 'слон', 'ладья', 'ферзь', 'король'];

interface Pin {
  absolute: boolean;
  rear: number;
  by: number;
}
interface Skewer {
  front: number;
  by: number;
}
interface Discovery {
  blocker: number;
  by: number;
}
interface Fork {
  by: number;
  others: number[];
}

export function analysisBudget(horizon: number): number {
  if (horizon <= 2) return 340;
  if (horizon === 3) return 560;
  if (horizon <= 4) return 820;
  return 1200;
}

export function analyzeFen(fen: string, horizon: number, full: boolean): Analysis {
  const pos = new PositionClass();
  pos.loadFen(fen);
  return analyze(pos, clamp(Math.round(horizon), 1, 6), full);
}

export function chooseMove(fen: string, depth: number, timeMs: number): PlayResult {
  const pos = new PositionClass();
  pos.loadFen(fen);
  const searcher = new Searcher(pos);
  const res = searcher.search(clamp(depth, 1, 6), timeMs);
  let mateInMoves: number | null = null;
  if (res.score > MATE - 500) mateInMoves = Math.ceil((MATE - res.score) / 2);
  const evalCp = whiteEval(pos, res.score);
  return {
    uci: res.bestMove ? uciOf(res.bestMove) : null,
    evalCp,
    depth: res.depth,
    mateInMoves,
  };
}

function analyze(pos: Position, horizon: number, full: boolean): Analysis {
  const started = Date.now();
  const stm = pos.side;
  const inCheck = pos.inCheck(stm);
  const maps = collect(pos);

  let depthReached = 0;
  let timedOut = false;
  let nodes = 0;
  let pv: number[] = [];
  let moveScores: { move: number; score: number }[] = [];
  let stmScore = evaluateStm(pos);
  let mateForcedFor: 'w' | 'b' | null = null;
  let mateInMoves: number | null = null;
  let mateThreatFor: 'w' | 'b' | null = null;
  let mateThreatInMoves: number | null = null;

  const hunts = new Map<number, HuntResult>();

  if (full) {
    const budget = analysisBudget(horizon);
    const searcher = new Searcher(pos);
    const res = searcher.search(horizon, Math.round(budget * 0.58));
    depthReached = res.depth;
    timedOut = res.timedOut;
    pv = res.pv;
    moveScores = res.moveScores;
    if (res.depth > 0) stmScore = res.score;
    if (res.score > MATE - 500) {
      mateForcedFor = stm === WHITE ? 'w' : 'b';
      mateInMoves = Math.max(1, Math.ceil((MATE - res.score) / 2));
    } else if (res.score < -(MATE - 500)) {
      mateForcedFor = stm === WHITE ? 'b' : 'w';
      mateInMoves = Math.max(1, Math.ceil((MATE + res.score) / 2));
    }
    if (!mateForcedFor) {
      const left = Math.max(30, budget - (Date.now() - started));
      const plies = searcher.nullMoveMate(horizon, Math.min(180, left));
      if (plies && plies > 0) {
        mateThreatFor = stm === WHITE ? 'w' : 'b';
        mateThreatInMoves = Math.max(1, Math.ceil(plies / 2));
      }
    }
    nodes += searcher.nodes;

    const deadline = started + budget;
    const jobs = rankJobs(pos, maps, horizon);
    for (const job of jobs) {
      if (Date.now() > deadline) break;
      const cap = horizon <= 3 ? 14000 : horizon <= 4 ? 7000 : 4000;
      const hunt = huntPiece(pos, job.sq, job.depth, cap, deadline);
      nodes += hunt.nodes;
      if (hunt.complete) hunts.set(job.sq, hunt);
    }
  }

  const pieces: PieceReport[] = [];
  const squares: Record<string, SquareMark> = {};

  eachSquare((sq) => {
    const pc = pos.board[sq];
    if (!pc) return;
    const report = reportPiece(
      pos,
      sq,
      maps,
      hunts.get(sq) ?? null,
      pv,
      depthReached,
      mateForcedFor,
      mateInMoves,
      mateThreatFor,
      mateThreatInMoves,
      inCheck,
      full,
    );
    pieces.push(report);
    if (pColor(pc) === stm && report.tactical >= 48) {
      const mark = squares[report.square] ?? emptyMark();
      mark.cede = report.tactical;
      squares[report.square] = mark;
    }
  });

  if (full && moveScores.length) {
    const staticEval = evaluateStm(pos);
    const bestByDest = new Map<string, number>();
    for (const row of moveScores) {
      const to = sqName(moveTo(row.move));
      const prev = bestByDest.get(to);
      if (prev === undefined || row.score > prev) bestByDest.set(to, row.score);
    }
    for (const [to, score] of bestByDest) {
      const klass = classify(score, staticEval);
      if (!klass.favorable && !klass.dangerous) continue;
      const mark = squares[to] ?? emptyMark();
      mark.favorable = klass.favorable;
      mark.dangerous = klass.dangerous;
      squares[to] = mark;
    }
    if (pv.length) {
      const from = sqName(moveFrom(pv[0]));
      const to = sqName(moveTo(pv[0]));
      const a = squares[from] ?? emptyMark();
      a.best = true;
      squares[from] = a;
      const b = squares[to] ?? emptyMark();
      b.best = true;
      squares[to] = b;
    }
  }

  return {
    fen: pos.toFen(),
    horizon,
    depthReached,
    nodes,
    timeMs: Date.now() - started,
    evalCp: full ? whiteEval(pos, stmScore) : evaluateWhite(pos),
    pvUci: pv.map(uciOf),
    bestUci: pv.length ? uciOf(pv[0]) : null,
    mateForcedFor,
    mateInMoves,
    mateThreatFor,
    mateThreatInMoves,
    inCheck,
    partial: !full,
    timedOut: full && timedOut,
    pieces,
    squares,
  };
}

function reportPiece(
  pos: Position,
  sq: number,
  maps: Maps,
  hunt: HuntResult | null,
  pv: number[],
  depthReached: number,
  mateForcedFor: 'w' | 'b' | null,
  mateInMoves: number | null,
  mateThreatFor: 'w' | 'b' | null,
  mateThreatInMoves: number | null,
  inCheck: boolean,
  full: boolean,
): PieceReport {
  const pc = pos.board[sq];
  const type = pType(pc);
  const owner = pColor(pc);
  const value = VALUE[type];
  const color = owner === WHITE ? 'w' : 'b';
  const opp = owner ^ 1;
  const attackers = maps.attackers.get(sq) ?? [];
  const defenders = maps.defenders.get(sq) ?? [];
  const seeCp = attackers.length ? pos.see(sq, opp) : 0;
  const pin = maps.pins.get(sq) ?? null;
  const skewer = maps.skewers.get(sq) ?? null;
  const discovery = maps.discovered.get(sq) ?? null;
  const fork = maps.forks.get(sq) ?? null;

  const searched = !!hunt?.complete;
  let lossCp = 0;
  if (hunt?.complete) {
    lossCp = hunt.lossCp;
  } else {
    const immediate = Math.max(0, seeCp);
    lossCp = pos.side === owner ? Math.round(immediate * 0.4) : immediate;
  }

  const searchPct = clamp(Math.round((lossCp / value) * 100), 0, 100);
  let motif = 0;
  if (pin) motif += pin.absolute ? (attackers.length ? 26 : 14) : 12;
  if (fork) motif += 16;
  if (skewer) motif += 18;
  if (discovery) motif += 12;
  const tactical = Math.max(searchPct, motif ? Math.min(42, motif) : 0);

  const forced =
    !!hunt?.complete &&
    (hunt.ownerMated ? type === KING : lossCp >= value * 0.72 && type !== KING);

  let strategic = 0;
  const reasonsS: string[] = [];
  if (mateForcedFor === color) {
    if (type === KING) {
      strategic = 100;
      reasonsS.push(`Форсированный мат в ${mateInMoves} ${movesWord(mateInMoves ?? 1)}.`);
    } else {
      strategic = 42;
      reasonsS.push('Этой стороне уже форсирован мат.');
    }
  } else if (mateThreatFor === color) {
    if (type === KING) {
      strategic = (mateThreatInMoves ?? 2) <= 1 ? 88 : 74;
      reasonsS.push(
        `Угроза мата в ${mateThreatInMoves} ${movesWord(mateThreatInMoves ?? 1)}: если не ответить, соперник матует в горизонте.`,
      );
    } else {
      strategic = 22;
      reasonsS.push('У стороны есть угроза мата, её нужно закрыть ближайшим ходом.');
    }
  }
  if (inCheck && type === KING && pos.side === owner && strategic < 100) {
    strategic = Math.max(strategic, 52);
    reasonsS.push('Король под шахом.');
  }
  if (forced && type !== KING) {
    strategic = Math.max(strategic, clamp(searchPct, 60, 100));
    reasonsS.push('Потеря фигуры форсирована: лучшая защита её не спасает.');
  } else if (forced && type === KING && hunt?.ownerMated) {
    reasonsS.push('Поиск по этой фигуре тоже видит мат.');
  }
  if (!reasonsS.length) reasonsS.push('В горизонте нет ни мата, ни форсированной потери.');

  const stays = full ? staysDefended(pos, pv, sq, owner) : seeCp <= 0 ? true : false;

  let protection: number;
  const reasonsP: string[] = [];
  if (!attackers.length) {
    protection = lossCp > value * 0.35 ? 36 : 100;
    reasonsP.push(protection === 100 ? 'Поле сейчас не атаковано.' : 'Прямой атаки нет, но поиск находит потерю.');
  } else if (seeCp <= 0) {
    protection = clamp(66 + defenders.length * 9 - Math.max(0, attackers.length - 1) * 7, 46, 96);
    reasonsP.push(`Размен на поле для атакующего невыгоден (${seeCp} сп).`);
  } else {
    protection = clamp(Math.round(64 - (seeCp / value) * 60), 4, 55);
    reasonsP.push(`SEE: атакующий забирает ${seeCp} сп.`);
  }
  if (defenders.some((d) => maps.pins.get(d)?.absolute)) {
    protection = Math.min(protection, 60);
    reasonsP.push('Среди защитников есть связанная фигура.');
  }
  if (stays === true) {
    protection = Math.min(100, protection + 5);
    reasonsP.push('После 1–2 ходов главного варианта фигура остаётся защищённой.');
  } else if (stays === false) {
    protection = Math.max(0, protection - 14);
    reasonsP.push('После вероятных ответов фигура не удерживается.');
  }
  if (forced) protection = Math.min(protection, 18);

  const reasonsT: string[] = [];
  if (seeCp > 0) {
    reasonsT.push(
      pos.side !== owner
        ? `Сейчас ход соперника: SEE даёт ему ${seeCp} сп на этом поле.`
        : `Если отдать темп, SEE на поле равен ${seeCp} сп в пользу соперника.`,
    );
  } else if (attackers.length) {
    reasonsT.push('Поле атаковано, но статический размен атакующему невыгоден.');
  } else {
    reasonsT.push('Прямого взятия нет.');
  }
  if (attackers.length) {
    const weakest = attackers.reduce((a, b) =>
      VALUE[pType(pos.board[a])] < VALUE[pType(pos.board[b])] ? a : b,
    );
    if (VALUE[pType(pos.board[weakest])] < value && seeCp > 0) {
      reasonsT.push(`Бьёт более слабая фигура: ${label(pos, weakest)}.`);
    }
  }
  if (pin) {
    reasonsT.push(
      pin.absolute
        ? `Абсолютная связка к королю, линия от ${label(pos, pin.by)}.`
        : `Связка к ${label(pos, pin.rear)}, линия от ${label(pos, pin.by)}.`,
    );
  }
  if (skewer) {
    reasonsT.push(`Линейный удар от ${label(pos, skewer.by)}: впереди ${label(pos, skewer.front)}.`);
  }
  if (discovery) {
    reasonsT.push(
      `Вскрытая атака: если ${label(pos, discovery.blocker)} уйдёт с линии, бьёт ${label(pos, discovery.by)}.`,
    );
  }
  if (fork) {
    const others = fork.others.map((s) => label(pos, s)).join(', ');
    reasonsT.push(`Вилка от ${label(pos, fork.by)}: под боем также ${others}.`);
  }
  if (searched) {
    const depth = depthReached;
    if (hunt?.ownerMated && type === KING) {
      reasonsT.push('Поиск заканчивается матом этому королю.');
    } else if ((hunt?.lossCp ?? 0) > 0) {
      reasonsT.push(`Поиск (${depth} пл. позиции): некомпенсированная потеря ${hunt?.lossCp} сп.`);
    } else {
      reasonsT.push('Поиск в горизонте не находит потери этой фигуры.');
    }
    if ((hunt?.lossCp ?? 0) < 50 && (pin || fork || skewer || discovery)) {
      reasonsT.push('Геометрический мотив есть, материал в горизонте не теряется.');
    }
  } else if (full) {
    reasonsT.push('Отдельный поиск по фигуре не успел завершиться, цифра опирается на SEE.');
  } else {
    reasonsT.push('Пока только статическая оценка, поиск ещё считается.');
  }

  reasonsP.unshift(
    `Атакующих: ${attackers.length ? attackers.map((s) => label(pos, s)).join(', ') : 'нет'}.`,
    `Защитников: ${defenders.length ? defenders.map((s) => label(pos, s)).join(', ') : 'нет'}.`,
  );

  return {
    square: sqName(sq),
    type: LETTER[type] || 'p',
    color,
    tactical,
    strategic,
    protection,
    seeCp,
    searchLossCp: searched ? (hunt?.lossCp ?? 0) : lossCp,
    attackers: attackers.map((s) => label(pos, s)),
    defenders: defenders.map((s) => label(pos, s)),
    staysDefended: stays,
    forced,
    searched,
    reasonsTactical: reasonsT,
    reasonsStrategic: reasonsS,
    reasonsProtection: reasonsP,
  };
}

interface Maps {
  attackers: Map<number, number[]>;
  defenders: Map<number, number[]>;
  pins: Map<number, Pin>;
  skewers: Map<number, Skewer>;
  discovered: Map<number, Discovery>;
  forks: Map<number, Fork>;
}

function collect(pos: Position): Maps {
  const attackers = new Map<number, number[]>();
  const defenders = new Map<number, number[]>();
  eachSquare((sq) => {
    if (!pos.board[sq]) return;
    const owner = pColor(pos.board[sq]);
    attackers.set(sq, pos.attackersOf(sq, owner ^ 1));
    defenders.set(sq, pos.attackersOf(sq, owner));
  });

  const pins = new Map<number, Pin>();
  const skewers = new Map<number, Skewer>();
  const discovered = new Map<number, Discovery>();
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
          if (!pins.has(a.sq)) pins.set(a.sq, { absolute: pType(b.pc) === KING, rear: b.sq, by: sq });
        } else if (av > bv && !skewers.has(b.sq)) {
          skewers.set(b.sq, { front: a.sq, by: sq });
        }
      } else if (pColor(a.pc) === color && pColor(b.pc) !== color && !discovered.has(b.sq)) {
        discovered.set(b.sq, { blocker: a.sq, by: sq });
      }
    }
  });

  const forks = new Map<number, Fork>();
  eachSquare((sq) => {
    const pc = pos.board[sq];
    if (!pc || pType(pc) === KING) return;
    const targets = attackedSquares(pos, sq).filter((t) => {
      const occ = pos.board[t];
      return pType(occ) === KING || VALUE[pType(occ)] >= 300;
    });
    if (targets.length < 2) return;
    const hasKing = targets.some((t) => pType(pos.board[t]) === KING);
    const heavy = targets.filter((t) => pType(pos.board[t]) !== KING);
    if (hasKing ? heavy.length < 1 : heavy.length < 2) return;
    for (const t of targets) {
      forks.set(t, { by: sq, others: targets.filter((x) => x !== t) });
    }
  });

  return { attackers, defenders, pins, skewers, discovered, forks };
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

function rankJobs(
  pos: Position,
  maps: Maps,
  horizon: number,
): { sq: number; depth: number }[] {
  const jobs: { sq: number; depth: number; rank: number }[] = [];
  eachSquare((sq) => {
    const pc = pos.board[sq];
    if (!pc) return;
    const type = pType(pc);
    const attacked = (maps.attackers.get(sq)?.length ?? 0) > 0;
    const motif = maps.pins.has(sq) || maps.skewers.has(sq) || maps.discovered.has(sq) || maps.forks.has(sq);
    let rank = 10;
    if (type === KING) rank = 100;
    else if (attacked) rank = 80 + VALUE[type] / 100;
    else if (type === QUEEN) rank = 70;
    else if (motif) rank = 64;
    else if (type === ROOK) rank = 36;
    const deep = rank >= 60;
    const depth = deep ? horizon : Math.min(2, horizon);
    jobs.push({ sq, depth, rank });
  });
  jobs.sort((a, b) => b.rank - a.rank);
  return jobs;
}

function staysDefended(pos: Position, pv: number[], origin: number, owner: number): boolean | null {
  if (!pos.board[origin]) return null;
  if (!pv.length) return pos.see(origin, owner ^ 1) <= 0;
  let sq = origin;
  let alive = true;
  const limit = Math.min(2, pv.length);
  let applied = 0;
  for (let i = 0; i < limit; i++) {
    const m = pv[i];
    const from = moveFrom(m);
    const to = moveTo(m);
    const flag = m >>> 14 & 7;
    let nextSq: number = sq;
    let nextAlive: boolean = alive;
    if (alive) {
      if (flag === 2) {
        const capSq = pos.side === WHITE ? to - 16 : to + 16;
        if (capSq === sq) nextAlive = false;
      } else if ((flag === 1 || flag === 5) && to === sq) nextAlive = false;
      else if (from === sq) nextSq = to;
    }
    pos.make(m);
    applied++;
    sq = nextSq;
    alive = nextAlive;
    if (!alive) break;
  }
  const safe = alive ? pos.see(sq, owner ^ 1) <= 0 : false;
  for (let i = 0; i < applied; i++) pos.unmake();
  return safe;
}

function classify(score: number, staticEval: number): { favorable: number; dangerous: number } {
  if (score > MATE - 500) return { favorable: 100, dangerous: 0 };
  if (score < -(MATE - 500)) return { favorable: 0, dangerous: 100 };
  const gain = score - staticEval;
  if (gain >= 80) return { favorable: clamp(Math.round(gain / 4), 38, 100), dangerous: 0 };
  if (gain <= -80) return { favorable: 0, dangerous: clamp(Math.round(-gain / 4), 38, 100) };
  return { favorable: 0, dangerous: 0 };
}

function whiteEval(pos: Position, stmScore: number): number {
  if (stmScore > MATE - 500) return pos.side === WHITE ? 2500 : -2500;
  if (stmScore < -(MATE - 500)) return pos.side === WHITE ? -2500 : 2500;
  return pos.side === WHITE ? stmScore : -stmScore;
}

function label(pos: Position, sq: number): string {
  const pc = pos.board[sq];
  if (!pc) return sqName(sq);
  return `${NAME[pType(pc)]} ${sqName(sq)}`;
}

function movesWord(n: number): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return 'ход';
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return 'хода';
  return 'ходов';
}

function emptyMark(): SquareMark {
  return { favorable: 0, dangerous: 0, cede: 0, best: false };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}
