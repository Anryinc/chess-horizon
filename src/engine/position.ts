/** 0x88 chess position: legal moves, make/unmake, attack maps, SEE. */

export const WHITE = 0;
export const BLACK = 1;
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

export const VALUE = [0, 100, 320, 330, 500, 900, 20000];

export const FLAG_QUIET = 0;
export const FLAG_CAPTURE = 1;
export const FLAG_EP = 2;
export const FLAG_CASTLE = 3;
export const FLAG_PROMO = 4;
export const FLAG_PROMO_CAPTURE = 5;

export const START_FEN =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const KNIGHT_D = [-33, -31, -18, -14, 14, 18, 31, 33];
const KING_D = [-17, -16, -15, -1, 1, 15, 16, 17];
const BISHOP_D = [-17, -15, 15, 17];
const ROOK_D = [-16, -1, 1, 16];

const CASTLE_MASK = new Uint8Array(128).fill(15);
CASTLE_MASK[0x00] = 15 ^ 2;
CASTLE_MASK[0x07] = 15 ^ 1;
CASTLE_MASK[0x04] = 15 ^ 3;
CASTLE_MASK[0x70] = 15 ^ 8;
CASTLE_MASK[0x77] = 15 ^ 4;
CASTLE_MASK[0x74] = 15 ^ 12;

function mask64(x: bigint): bigint {
  return x & 0xffffffffffffffffn;
}

function makeRng(seed: bigint): () => bigint {
  let x = mask64(seed);
  return () => {
    x = mask64(x + 0x9e3779b97f4a7c15n);
    let z = x;
    z = mask64((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
    z = mask64((z ^ (z >> 27n)) * 0x94d049bb133111ebn);
    return z ^ (z >> 31n);
  };
}

const rand = makeRng(0x6f1a2c3d4e5f6071n);
const Z_PIECE: bigint[][] = Array.from({ length: 16 }, () =>
  Array.from({ length: 128 }, () => rand()),
);
const Z_SIDE = rand();
const Z_CASTLE = Array.from({ length: 16 }, () => rand());
const Z_EP = Array.from({ length: 8 }, () => rand());

export function piece(color: number, type: number): number {
  return (color << 3) | type;
}
export function pType(p: number): number {
  return p & 7;
}
export function pColor(p: number): number {
  return p >>> 3;
}
export function fileOf(sq: number): number {
  return sq & 7;
}
export function rankOf(sq: number): number {
  return sq >>> 4;
}
export function onBoard(sq: number): boolean {
  return (sq & 0x88) === 0;
}
export function sqIndex(file: number, rank: number): number {
  return (rank << 4) + file;
}
export function sqName(sq: number): string {
  return 'abcdefgh'[fileOf(sq)] + String(rankOf(sq) + 1);
}
export function nameSq(name: string): number {
  return name.charCodeAt(0) - 97 + ((name.charCodeAt(1) - 49) << 4);
}
export function moveFrom(m: number): number {
  return m & 0x7f;
}
export function moveTo(m: number): number {
  return (m >>> 7) & 0x7f;
}
export function moveFlag(m: number): number {
  return (m >>> 14) & 7;
}
export function movePromo(m: number): number {
  return (m >>> 17) & 7;
}
export function encodeMove(from: number, to: number, flag: number, promo = 0): number {
  return from | (to << 7) | (flag << 14) | (promo << 17);
}
export function isCaptureFlag(flag: number): boolean {
  return flag === FLAG_CAPTURE || flag === FLAG_EP || flag === FLAG_PROMO_CAPTURE;
}
const PROMO_CHAR = ['', '', 'n', 'b', 'r', 'q'];

export function uciOf(m: number): string {
  let u = sqName(moveFrom(m)) + sqName(moveTo(m));
  const promo = movePromo(m);
  if (promo) u += PROMO_CHAR[promo];
  return u;
}

const CHAR_TO_PIECE: Record<string, number> = {
  P: piece(WHITE, PAWN),
  N: piece(WHITE, KNIGHT),
  B: piece(WHITE, BISHOP),
  R: piece(WHITE, ROOK),
  Q: piece(WHITE, QUEEN),
  K: piece(WHITE, KING),
  p: piece(BLACK, PAWN),
  n: piece(BLACK, KNIGHT),
  b: piece(BLACK, BISHOP),
  r: piece(BLACK, ROOK),
  q: piece(BLACK, QUEEN),
  k: piece(BLACK, KING),
};

const PIECE_CHAR = new Array<string>(16).fill('?');
for (const [ch, pc] of Object.entries(CHAR_TO_PIECE)) PIECE_CHAR[pc] = ch;

interface Undo {
  move: number;
  mover: number;
  captured: number;
  capturedSq: number;
  ep: number;
  castling: number;
  halfmove: number;
  fullmove: number;
  hash: bigint;
}

export class Position {
  board = new Int8Array(128);
  side = WHITE;
  castling = 0;
  ep = -1;
  halfmove = 0;
  fullmove = 1;
  kingSq = [0, 0];
  hash = 0n;
  private undos: Undo[] = [];

  loadFen(fen: string): void {
    this.board.fill(0);
    const parts = fen.trim().split(/\s+/);
    const rows = parts[0].split('/');
    for (let r = 0; r < 8; r++) {
      let f = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          f += ch.charCodeAt(0) - 48;
        } else {
          const pc = CHAR_TO_PIECE[ch];
          const sq = ((7 - r) << 4) + f;
          this.board[sq] = pc;
          if (pType(pc) === KING) this.kingSq[pColor(pc)] = sq;
          f++;
        }
      }
    }
    this.side = parts[1] === 'b' ? BLACK : WHITE;
    this.castling = 0;
    const rights = parts[2] ?? '-';
    if (rights.includes('K')) this.castling |= 1;
    if (rights.includes('Q')) this.castling |= 2;
    if (rights.includes('k')) this.castling |= 4;
    if (rights.includes('q')) this.castling |= 8;
    const ep = parts[3] ?? '-';
    this.ep = ep === '-' || ep === undefined ? -1 : nameSq(ep);
    this.halfmove = Number(parts[4] ?? 0);
    this.fullmove = Number(parts[5] ?? 1);
    this.undos.length = 0;
    this.hash = this.rehash();
  }

  /** Ep square is written only when a pawn can actually take it (chess.js-compatible). */
  toFen(): string {
    let placement = '';
    for (let r = 7; r >= 0; r--) {
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const pc = this.board[(r << 4) + f];
        if (!pc) empty++;
        else {
          if (empty) {
            placement += empty;
            empty = 0;
          }
          placement += PIECE_CHAR[pc];
        }
      }
      if (empty) placement += empty;
      if (r) placement += '/';
    }
    let rights = '';
    if (this.castling & 1) rights += 'K';
    if (this.castling & 2) rights += 'Q';
    if (this.castling & 4) rights += 'k';
    if (this.castling & 8) rights += 'q';
    if (!rights) rights = '-';
    const ep = this.ep >= 0 && this.epCapturePossible() ? sqName(this.ep) : '-';
    const side = this.side === WHITE ? 'w' : 'b';
    return `${placement} ${side} ${rights} ${ep} ${this.halfmove} ${this.fullmove}`;
  }

  rehash(): bigint {
    let h = 0n;
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) {
        sq += 7;
        continue;
      }
      const pc = this.board[sq];
      if (pc) h ^= Z_PIECE[pc][sq];
    }
    if (this.side === BLACK) h ^= Z_SIDE;
    h ^= Z_CASTLE[this.castling];
    if (this.ep >= 0) h ^= Z_EP[fileOf(this.ep)];
    return h;
  }

  inCheck(color = this.side): boolean {
    return this.isAttacked(this.kingSq[color], color ^ 1);
  }

  isAttacked(sq: number, byColor: number): boolean {
    const board = this.board;
    if (byColor === WHITE) {
      const a = sq - 15;
      const b = sq - 17;
      if (onBoard(a) && board[a] === 1) return true;
      if (onBoard(b) && board[b] === 1) return true;
    } else {
      const a = sq + 15;
      const b = sq + 17;
      if (onBoard(a) && board[a] === 9) return true;
      if (onBoard(b) && board[b] === 9) return true;
    }
    const knight = piece(byColor, KNIGHT);
    for (let i = 0; i < 8; i++) {
      const t = sq + KNIGHT_D[i];
      if (onBoard(t) && board[t] === knight) return true;
    }
    const king = piece(byColor, KING);
    for (let i = 0; i < 8; i++) {
      const t = sq + KING_D[i];
      if (onBoard(t) && board[t] === king) return true;
    }
    const bishop = piece(byColor, BISHOP);
    const queen = piece(byColor, QUEEN);
    for (let i = 0; i < 4; i++) {
      const d = BISHOP_D[i];
      let t = sq + d;
      while (onBoard(t)) {
        const pc = board[t];
        if (pc) {
          if (pc === bishop || pc === queen) return true;
          break;
        }
        t += d;
      }
    }
    const rook = piece(byColor, ROOK);
    for (let i = 0; i < 4; i++) {
      const d = ROOK_D[i];
      let t = sq + d;
      while (onBoard(t)) {
        const pc = board[t];
        if (pc) {
          if (pc === rook || pc === queen) return true;
          break;
        }
        t += d;
      }
    }
    return false;
  }

  attackersOf(sq: number, byColor: number): number[] {
    const board = this.board;
    const list: number[] = [];
    if (byColor === WHITE) {
      const a = sq - 15;
      const b = sq - 17;
      if (onBoard(a) && board[a] === 1) list.push(a);
      if (onBoard(b) && board[b] === 1) list.push(b);
    } else {
      const a = sq + 15;
      const b = sq + 17;
      if (onBoard(a) && board[a] === 9) list.push(a);
      if (onBoard(b) && board[b] === 9) list.push(b);
    }
    const knight = piece(byColor, KNIGHT);
    for (let i = 0; i < 8; i++) {
      const t = sq + KNIGHT_D[i];
      if (onBoard(t) && board[t] === knight) list.push(t);
    }
    const king = piece(byColor, KING);
    for (let i = 0; i < 8; i++) {
      const t = sq + KING_D[i];
      if (onBoard(t) && board[t] === king) list.push(t);
    }
    const bishop = piece(byColor, BISHOP);
    const queen = piece(byColor, QUEEN);
    for (let i = 0; i < 4; i++) {
      const d = BISHOP_D[i];
      let t = sq + d;
      while (onBoard(t)) {
        const pc = board[t];
        if (pc) {
          if (pc === bishop || pc === queen) list.push(t);
          break;
        }
        t += d;
      }
    }
    const rook = piece(byColor, ROOK);
    for (let i = 0; i < 4; i++) {
      const d = ROOK_D[i];
      let t = sq + d;
      while (onBoard(t)) {
        const pc = board[t];
        if (pc) {
          if (pc === rook || pc === queen) list.push(t);
          break;
        }
        t += d;
      }
    }
    return list;
  }

  /**
   * Static exchange on `to` for `byColor`, using the cheapest attacker first.
   * Positive means `byColor` wins material. Ignores pins; the tree search does not.
   */
  see(to: number, byColor: number): number {
    return this.seeRec(to, byColor, 0);
  }

  /** SEE of a concrete capture (first attacker is the mover). */
  seeMove(m: number): number {
    const from = moveFrom(m);
    const to = moveTo(m);
    const flag = moveFlag(m);
    const mover = this.board[from];
    const color = pColor(mover);
    let victim: number;
    let victimSq = to;
    if (flag === FLAG_EP) {
      victimSq = color === WHITE ? to - 16 : to + 16;
      victim = this.board[victimSq];
    } else {
      victim = this.board[to];
    }
    if (!victim) return 0;
    if (pType(victim) === KING) return 20000;
    const promo = movePromo(m);
    let placed = mover;
    let bonus = 0;
    if (promo) {
      placed = piece(color, promo);
      bonus = VALUE[promo] - VALUE[PAWN];
    }
    this.board[from] = 0;
    if (flag === FLAG_EP) this.board[victimSq] = 0;
    this.board[to] = placed;
    const opp = this.seeRec(to, color ^ 1, 0);
    this.board[to] = flag === FLAG_EP ? 0 : victim;
    if (flag === FLAG_EP) this.board[victimSq] = victim;
    this.board[from] = mover;
    return VALUE[pType(victim)] + bonus - Math.max(0, opp);
  }

  genLegal(): number[] {
    const pseudo: number[] = [];
    this.genPseudo(pseudo);
    const legal: number[] = [];
    for (let i = 0; i < pseudo.length; i++) {
      const m = pseudo[i];
      this.make(m);
      const us = this.side ^ 1;
      const ok = !this.isAttacked(this.kingSq[us], this.side);
      this.unmake();
      if (ok) legal.push(m);
    }
    return legal;
  }

  legalUci(): string[] {
    return this.genLegal().map(uciOf).sort();
  }

  make(m: number): void {
    const from = moveFrom(m);
    const to = moveTo(m);
    const flag = moveFlag(m);
    const promo = movePromo(m);
    const mover = this.board[from];
    const color = pColor(mover);
    const type = pType(mover);
    const undo: Undo = {
      move: m,
      mover,
      captured: 0,
      capturedSq: to,
      ep: this.ep,
      castling: this.castling,
      halfmove: this.halfmove,
      fullmove: this.fullmove,
      hash: this.hash,
    };

    if (this.ep >= 0) this.hash ^= Z_EP[fileOf(this.ep)];
    this.ep = -1;
    this.board[from] = 0;
    this.hash ^= Z_PIECE[mover][from];

    if (type === PAWN) this.halfmove = 0;
    else this.halfmove++;

    if (flag === FLAG_EP) {
      const capSq = color === WHITE ? to - 16 : to + 16;
      const cap = this.board[capSq];
      undo.captured = cap;
      undo.capturedSq = capSq;
      this.hash ^= Z_PIECE[cap][capSq];
      this.board[capSq] = 0;
      this.board[to] = mover;
      this.hash ^= Z_PIECE[mover][to];
      this.halfmove = 0;
    } else if (flag === FLAG_CASTLE) {
      this.board[to] = mover;
      this.hash ^= Z_PIECE[mover][to];
      this.kingSq[color] = to;
      let rFrom = 0;
      let rTo = 0;
      if (to === 0x06) {
        rFrom = 0x07;
        rTo = 0x05;
      } else if (to === 0x02) {
        rFrom = 0x00;
        rTo = 0x03;
      } else if (to === 0x76) {
        rFrom = 0x77;
        rTo = 0x75;
      } else {
        rFrom = 0x70;
        rTo = 0x73;
      }
      const rook = this.board[rFrom];
      this.board[rFrom] = 0;
      this.board[rTo] = rook;
      this.hash ^= Z_PIECE[rook][rFrom];
      this.hash ^= Z_PIECE[rook][rTo];
    } else if (flag === FLAG_PROMO || flag === FLAG_PROMO_CAPTURE) {
      if (flag === FLAG_PROMO_CAPTURE) {
        const cap = this.board[to];
        undo.captured = cap;
        this.hash ^= Z_PIECE[cap][to];
      }
      const np = piece(color, promo);
      this.board[to] = np;
      this.hash ^= Z_PIECE[np][to];
      this.halfmove = 0;
    } else {
      if (flag === FLAG_CAPTURE) {
        const cap = this.board[to];
        undo.captured = cap;
        this.hash ^= Z_PIECE[cap][to];
        this.halfmove = 0;
      }
      this.board[to] = mover;
      this.hash ^= Z_PIECE[mover][to];
      if (type === KING) this.kingSq[color] = to;
      if (type === PAWN && Math.abs(to - from) === 32) {
        this.ep = (from + to) >> 1;
        this.hash ^= Z_EP[fileOf(this.ep)];
      }
    }

    const newCastle = this.castling & CASTLE_MASK[from] & CASTLE_MASK[to];
    if (newCastle !== this.castling) {
      this.hash ^= Z_CASTLE[this.castling];
      this.hash ^= Z_CASTLE[newCastle];
      this.castling = newCastle;
    }

    if (color === BLACK) this.fullmove++;
    this.side ^= 1;
    this.hash ^= Z_SIDE;
    this.undos.push(undo);
  }

  unmake(): void {
    const u = this.undos.pop();
    if (!u) return;
    const m = u.move;
    const from = moveFrom(m);
    const to = moveTo(m);
    const flag = moveFlag(m);
    const color = pColor(u.mover);

    if (flag === FLAG_EP) {
      this.board[to] = 0;
      this.board[from] = u.mover;
      this.board[u.capturedSq] = u.captured;
    } else if (flag === FLAG_CASTLE) {
      this.board[to] = 0;
      this.board[from] = u.mover;
      let rFrom = 0;
      let rTo = 0;
      if (to === 0x06) {
        rFrom = 0x07;
        rTo = 0x05;
      } else if (to === 0x02) {
        rFrom = 0x00;
        rTo = 0x03;
      } else if (to === 0x76) {
        rFrom = 0x77;
        rTo = 0x75;
      } else {
        rFrom = 0x70;
        rTo = 0x73;
      }
      this.board[rFrom] = this.board[rTo];
      this.board[rTo] = 0;
      this.kingSq[color] = from;
    } else {
      this.board[from] = u.mover;
      this.board[to] = u.captured;
      if (pType(u.mover) === KING) this.kingSq[color] = from;
    }

    this.side ^= 1;
    this.ep = u.ep;
    this.castling = u.castling;
    this.halfmove = u.halfmove;
    this.fullmove = u.fullmove;
    this.hash = u.hash;
  }

  perft(depth: number): number {
    if (depth === 0) return 1;
    const moves = this.genLegal();
    if (depth === 1) return moves.length;
    let n = 0;
    for (let i = 0; i < moves.length; i++) {
      this.make(moves[i]);
      n += this.perft(depth - 1);
      this.unmake();
    }
    return n;
  }

  private epCapturePossible(): boolean {
    if (this.ep < 0) return false;
    const list = this.attackersOf(this.ep, this.side);
    for (let i = 0; i < list.length; i++) {
      if (pType(this.board[list[i]]) === PAWN) return true;
    }
    return false;
  }

  private seeRec(to: number, byColor: number, depth: number): number {
    if (depth > 20) return 0;
    const victim = this.board[to];
    if (!victim || pColor(victim) === byColor) return 0;
    const from = this.smallestAttacker(to, byColor);
    if (from < 0) return 0;
    if (pType(victim) === KING) return 20000;
    const mover = this.board[from];
    const mt = pType(mover);
    let placed = mover;
    let bonus = 0;
    const tr = rankOf(to);
    if (mt === PAWN && ((byColor === WHITE && tr === 7) || (byColor === BLACK && tr === 0))) {
      placed = piece(byColor, QUEEN);
      bonus = VALUE[QUEEN] - VALUE[PAWN];
    }
    this.board[from] = 0;
    this.board[to] = placed;
    const opp = this.seeRec(to, byColor ^ 1, depth + 1);
    this.board[to] = victim;
    this.board[from] = mover;
    return VALUE[pType(victim)] + bonus - Math.max(0, opp);
  }

  private smallestAttacker(to: number, byColor: number): number {
    const list = this.attackersOf(to, byColor);
    let best = -1;
    let bestV = 99999;
    for (let i = 0; i < list.length; i++) {
      const from = list[i];
      const v = VALUE[pType(this.board[from])];
      if (v < bestV) {
        bestV = v;
        best = from;
      }
    }
    return best;
  }

  private genPseudo(out: number[]): void {
    const board = this.board;
    const color = this.side;
    const enemy = color ^ 1;
    const dir = color === WHITE ? 16 : -16;
    const startRank = color === WHITE ? 1 : 6;
    const prePromo = color === WHITE ? 6 : 1;
    const wk = piece(WHITE, KING);
    const wr = piece(WHITE, ROOK);
    const bk = piece(BLACK, KING);
    const br = piece(BLACK, ROOK);

    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) {
        sq += 7;
        continue;
      }
      const pc = board[sq];
      if (!pc || pColor(pc) !== color) continue;
      const type = pType(pc);

      if (type === PAWN) {
        const one = sq + dir;
        if (onBoard(one) && board[one] === 0) {
          if (rankOf(sq) === prePromo) this.pushPromos(out, sq, one, false);
          else {
            out.push(encodeMove(sq, one, FLAG_QUIET));
            if (rankOf(sq) === startRank) {
              const two = sq + dir * 2;
              if (board[two] === 0) out.push(encodeMove(sq, two, FLAG_QUIET));
            }
          }
        }
        const caps = [sq + dir - 1, sq + dir + 1];
        for (let i = 0; i < 2; i++) {
          const t = caps[i];
          if (!onBoard(t)) continue;
          const tgt = board[t];
          if (tgt && pColor(tgt) === enemy) {
            if (rankOf(sq) === prePromo) this.pushPromos(out, sq, t, true);
            else out.push(encodeMove(sq, t, FLAG_CAPTURE));
          } else if (t === this.ep) {
            out.push(encodeMove(sq, t, FLAG_EP));
          }
        }
      } else if (type === KNIGHT) {
        this.pushLeaps(out, sq, KNIGHT_D, enemy);
      } else if (type === BISHOP) {
        this.pushSlides(out, sq, BISHOP_D, enemy);
      } else if (type === ROOK) {
        this.pushSlides(out, sq, ROOK_D, enemy);
      } else if (type === QUEEN) {
        this.pushSlides(out, sq, BISHOP_D, enemy);
        this.pushSlides(out, sq, ROOK_D, enemy);
      } else if (type === KING) {
        this.pushLeaps(out, sq, KING_D, enemy);
      }
    }

    if (color === WHITE) {
      if (this.castling & 1 && board[4] === wk && board[7] === wr && !board[5] && !board[6]) {
        if (!this.isAttacked(4, BLACK) && !this.isAttacked(5, BLACK) && !this.isAttacked(6, BLACK)) {
          out.push(encodeMove(4, 6, FLAG_CASTLE));
        }
      }
      if (
        this.castling & 2 &&
        board[4] === wk &&
        board[0] === wr &&
        !board[1] &&
        !board[2] &&
        !board[3]
      ) {
        if (!this.isAttacked(4, BLACK) && !this.isAttacked(3, BLACK) && !this.isAttacked(2, BLACK)) {
          out.push(encodeMove(4, 2, FLAG_CASTLE));
        }
      }
    } else {
      if (
        this.castling & 4 &&
        board[0x74] === bk &&
        board[0x77] === br &&
        !board[0x75] &&
        !board[0x76]
      ) {
        if (
          !this.isAttacked(0x74, WHITE) &&
          !this.isAttacked(0x75, WHITE) &&
          !this.isAttacked(0x76, WHITE)
        ) {
          out.push(encodeMove(0x74, 0x76, FLAG_CASTLE));
        }
      }
      if (
        this.castling & 8 &&
        board[0x74] === bk &&
        board[0x70] === br &&
        !board[0x71] &&
        !board[0x72] &&
        !board[0x73]
      ) {
        if (
          !this.isAttacked(0x74, WHITE) &&
          !this.isAttacked(0x73, WHITE) &&
          !this.isAttacked(0x72, WHITE)
        ) {
          out.push(encodeMove(0x74, 0x72, FLAG_CASTLE));
        }
      }
    }
  }

  private pushPromos(out: number[], from: number, to: number, capture: boolean): void {
    const flag = capture ? FLAG_PROMO_CAPTURE : FLAG_PROMO;
    out.push(encodeMove(from, to, flag, QUEEN));
    out.push(encodeMove(from, to, flag, ROOK));
    out.push(encodeMove(from, to, flag, BISHOP));
    out.push(encodeMove(from, to, flag, KNIGHT));
  }

  private pushLeaps(out: number[], from: number, deltas: number[], enemy: number): void {
    const board = this.board;
    for (let i = 0; i < deltas.length; i++) {
      const t = from + deltas[i];
      if (!onBoard(t)) continue;
      const pc = board[t];
      if (!pc) out.push(encodeMove(from, t, FLAG_QUIET));
      else if (pColor(pc) === enemy) out.push(encodeMove(from, t, FLAG_CAPTURE));
    }
  }

  private pushSlides(out: number[], from: number, deltas: number[], enemy: number): void {
    const board = this.board;
    for (let i = 0; i < deltas.length; i++) {
      const d = deltas[i];
      let t = from + d;
      while (onBoard(t)) {
        const pc = board[t];
        if (!pc) out.push(encodeMove(from, t, FLAG_QUIET));
        else {
          if (pColor(pc) === enemy) out.push(encodeMove(from, t, FLAG_CAPTURE));
          break;
        }
        t += d;
      }
    }
  }
}

export function eachSquare(fn: (sq: number) => void): void {
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    fn(sq);
  }
}
