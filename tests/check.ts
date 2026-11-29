import { Chess } from 'chess.js';
import { analyzeFen } from '../src/engine/analyze.ts';
import { evaluateWhite } from '../src/engine/eval.ts';
import { Position, START_FEN, sqName } from '../src/engine/position.ts';
import { MATE, Searcher } from '../src/engine/search.ts';

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

function setsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

const PERFT: { fen: string; counts: number[] }[] = [
  { fen: START_FEN, counts: [20, 400, 8902, 197281] },
  {
    fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    counts: [48, 2039, 97862],
  },
  {
    fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
    counts: [14, 191, 2812, 43238],
  },
  {
    fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
    counts: [6, 264, 9467],
  },
  {
    fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
    counts: [44, 1486, 62379],
  },
];

let failed = 0;
function check(name: string, fn: () => void): void {
  const t = Date.now();
  try {
    fn();
    console.log(`ok  ${name} (${Date.now() - t} мс)`);
  } catch (err) {
    failed++;
    console.error(`FAIL ${name}`);
    console.error(err);
  }
}

check('perft', () => {
  for (const row of PERFT) {
    const pos = new Position();
    pos.loadFen(row.fen);
    for (let d = 1; d <= row.counts.length; d++) {
      const n = pos.perft(d);
      assert(n === row.counts[d - 1], `${row.fen} depth ${d}: ${n} !== ${row.counts[d - 1]}`);
    }
  }
});

check('fen и хеш на случайных партиях', () => {
  for (let g = 0; g < 30; g++) {
    const chess = new Chess();
    const pos = new Position();
    pos.loadFen(chess.fen());
    for (let ply = 0; ply < 60 && !chess.isGameOver(); ply++) {
      assert(pos.toFen() === chess.fen(), `fen\n${pos.toFen()}\n${chess.fen()}`);
      assert(pos.hash === pos.rehash(), 'hash desync before move');
      const mine = pos.legalUci();
      const theirs = chess
        .moves({ verbose: true })
        .map((m) => m.from + m.to + (m.promotion ?? ''))
        .sort();
      assert(
        setsEqual(mine, theirs),
        `moves\nfen ${chess.fen()}\nmine ${mine.join(' ')}\ntheirs ${theirs.join(' ')}`,
      );
      const moves = chess.moves({ verbose: true });
      const pick = moves[(g * 17 + ply * 13) % moves.length];
      chess.move(pick);
      const uci = pick.from + pick.to + (pick.promotion ?? '');
      const encoded = pos.genLegal().find((m) => {
        const { uciOf } = requireUci();
        return uciOf(m) === uci;
      });
      assert(encoded !== undefined, `missing ${uci}`);
      pos.make(encoded!);
      assert(pos.hash === pos.rehash(), `hash desync after ${uci}`);
    }
    while (pos['undos'].length) {
      pos.unmake();
      assert(pos.hash === pos.rehash(), 'hash desync after unmake');
    }
  }
});

function requireUci(): { uciOf: (m: number) => string } {
  return { uciOf: (m: number) => sqFromMove(m) };
}

function sqFromMove(m: number): string {
  const from = m & 0x7f;
  const to = (m >>> 7) & 0x7f;
  const promo = (m >>> 17) & 7;
  const chars = ['', '', 'n', 'b', 'r', 'q'];
  return sqName(from) + sqName(to) + (promo ? chars[promo] : '');
}

check('SEE', () => {
  const hanging = new Position();
  hanging.loadFen('4k3/8/8/3q4/2P5/8/8/4K3 w - - 0 1');
  const d5 = (4 << 4) + 3;
  assert(hanging.see(d5, 0) === 900, `hanging queen see ${hanging.see(d5, 0)}`);

  const equal = new Position();
  equal.loadFen('4k3/8/2p1p3/3p4/2P5/8/8/4K3 w - - 0 1');
  const d5b = (4 << 4) + 3;
  assert(equal.see(d5b, 0) === 0, `equal pawn see ${equal.see(d5b, 0)}`);

  const bad = new Position();
  bad.loadFen('4k3/8/2p5/3p4/8/3Q4/8/4K3 w - - 0 1');
  const d5c = (4 << 4) + 3;
  const seeBad = bad.see(d5c, 0);
  assert(seeBad < 0, `queen takes guarded pawn ${seeBad}`);
});

check('мат в 1', () => {
  const pos = new Position();
  pos.loadFen('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
  const s = new Searcher(pos);
  const res = s.search(3, 2000);
  assert(res.score > MATE - 500, `score ${res.score}`);
  assert(Math.ceil((MATE - res.score) / 2) === 1, `mate dist ${MATE - res.score}`);
  const best = sqFromMove(res.bestMove);
  assert(best === 'h5f7', `best ${best}`);
});

function piece(fen: string, square: string) {
  const a = analyzeFen(fen, 3, true);
  const p = a.pieces.find((x) => x.square === square);
  assert(p, `нет фигуры ${square}`);
  return { a, p: p! };
}

check('висячий ферзь', () => {
  const fen = '4k3/8/8/3q4/2P5/8/8/4K3 w - - 0 1';
  const { a, p } = piece(fen, 'd5');
  assert(p.tactical >= 80, `tactical ${p.tactical} ${p.reasonsTactical.join(' | ')}`);
  assert((a.squares.d5?.favorable ?? 0) >= 50, `favorable ${a.squares.d5?.favorable}`);
  console.log('   ферзь', p.tactical, 'защита', p.protection, 'глубина', a.depthReached, a.timeMs + 'мс');
});

check('вилка', () => {
  const fen = 'r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1';
  const { a, p } = piece(fen, 'a8');
  assert(p.tactical >= 70, `rook tactical ${p.tactical} ${p.reasonsTactical.join(' | ')}`);
  assert(p.reasonsTactical.some((r) => r.includes('Вилка')), 'нет мотива вилки');
  const king = a.pieces.find((x) => x.square === 'e8');
  assert(king && king.strategic >= 45, `king strategic ${king?.strategic}`);
  console.log('   ладья', p.tactical, 'король', king?.strategic, a.timeMs + 'мс', 'мат', a.mateForcedFor);
});

check('связка', () => {
  const fen = '4k3/8/8/8/4n3/3P4/8/4R2K b - - 0 1';
  const { p } = piece(fen, 'e4');
  assert(p.tactical >= 70, `knight tactical ${p.tactical} ${p.reasonsTactical.join(' | ')}`);
  assert(p.reasonsTactical.some((r) => r.includes('вязк')), p.reasonsTactical.join(' | '));
  assert(p.forced, 'потеря не форсирована');
  console.log('   конь', p.tactical, 'защита', p.protection, p.reasonsProtection[0]);
});

check('линейный удар', () => {
  const fen = '4q3/8/8/4k3/8/8/8/4R2K b - - 0 1';
  const { a, p } = piece(fen, 'e8');
  assert(p.tactical >= 70, `queen tactical ${p.tactical} ${p.reasonsTactical.join(' | ')}`);
  assert(!a.mateForcedFor, `ложный мат ${a.mateForcedFor} ${a.mateInMoves}`);
  console.log('   ферзь', p.tactical, p.reasonsTactical.find((r) => r.includes('Линейный')));
});

check('угроза мата в начальной не объявлена', () => {
  const a = analyzeFen(START_FEN, 3, true);
  assert(!a.mateForcedFor && !a.mateThreatFor, `мат ${a.mateForcedFor} угроза ${a.mateThreatFor}`);
  assert(a.depthReached >= 2, `depth ${a.depthReached}`);
  console.log('   старт', a.depthReached, 'пл.', a.nodes, 'узлов', a.timeMs + 'мс', 'оценка', a.evalCp);
});

check('оценка не NaN', () => {
  const pos = new Position();
  pos.loadFen(START_FEN);
  const ev = evaluateWhite(pos);
  assert(Number.isFinite(ev), String(ev));
});

if (failed) {
  console.error(`\n${failed} проверок провалено`);
  process.exit(1);
}
console.log('\nвсе проверки прошли');
