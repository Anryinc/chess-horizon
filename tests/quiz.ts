import { START_FEN } from '../src/engine/position.ts';
import { PRESETS, QUIZ_SET } from '../src/presets.ts';
import { gradeGuesses, listQuestions, threatSources } from '../src/quiz/threats.ts';

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

function squares(fen: string, target: string, horizon = 3): string[] {
  return threatSources(fen, target, horizon)
    .map((s) => s.square)
    .sort();
}

function one(fen: string, target: string, horizon = 3) {
  const list = threatSources(fen, target, horizon);
  return list;
}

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

const QUEEN = '4k3/8/8/3q4/2P5/8/8/4K3 w - - 0 1';
const FORK = 'r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1';
const PIN = '4k3/8/8/8/4n3/3P4/8/4R2K b - - 0 1';
const SKEWER = '4q3/8/8/4k3/8/8/8/4R2K b - - 0 1';
const DISCOVERY = '4k3/8/8/8/8/8/4B3/4R2K w - - 0 1';
const FORK_SOON = 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1';
const FORK_TWO = 'r3k3/8/8/8/8/2N5/8/4K3 w - - 0 1';
const DOUBLE = '4k3/8/8/3q4/2P5/2N5/8/4K3 w - - 0 1';
const SCHOLAR = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
const SCHOLAR_THREAT = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 4 4';
const BACKRANK = '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1';
const EP = 'rnbqkbnr/ppp2ppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
const DEFENDED = '4k3/8/2p1p3/3p4/3Q4/8/8/4K3 w - - 0 1';

check('висячий ферзь — пешка бьёт сейчас', () => {
  const src = one(QUEEN, 'd5');
  assert(squares(QUEEN, 'd5').join() === 'c4', squares(QUEEN, 'd5').join());
  assert(src[0].immediate && src[0].kind === 'direct' && src[0].reason === 'прямая атака', src[0].reason);
});

check('защищённая пешка не вопрос', () => {
  assert(squares(DEFENDED, 'd5').length === 0, squares(DEFENDED, 'd5').join());
});

check('вилка коня — и ладья, и король', () => {
  const rook = one(FORK, 'a8');
  assert(rook.length === 1 && rook[0].square === 'c7' && rook[0].kind === 'fork' && rook[0].immediate, JSON.stringify(rook));
  const king = one(FORK, 'e8');
  assert(king.some((s) => s.square === 'c7' && s.kind === 'fork' && s.immediate), JSON.stringify(king));
});

check('связка: конь бьют ладья и пешка, король только по линии', () => {
  const knight = one(PIN, 'e4');
  const ids = knight.map((s) => `${s.square}:${s.kind}:${s.immediate}`).sort();
  assert(ids.includes('e1:pin:true'), ids.join(' '));
  assert(ids.includes('d3:direct:true'), ids.join(' '));
  const king = one(PIN, 'e8');
  assert(king.length === 1 && king[0].square === 'e1' && king[0].kind === 'pin' && !king[0].immediate, JSON.stringify(king));
  assert(king[0].reason === 'связка', king[0].reason);
});

check('линейный удар по ферзю ещё не бьёт', () => {
  const queen = one(SKEWER, 'e8');
  assert(queen.length === 1 && queen[0].square === 'e1' && queen[0].kind === 'skewer' && !queen[0].immediate, JSON.stringify(queen));
  assert(queen[0].reason === 'линейный удар', queen[0].reason);
});

check('вскрытая атака идёт от ладьи', () => {
  const king = one(DISCOVERY, 'e8');
  assert(king.some((s) => s.square === 'e1' && s.kind === 'discovered' && !s.immediate), JSON.stringify(king));
  assert(!king.some((s) => s.square === 'e2' && s.kind === 'discovered'), JSON.stringify(king));
});

check('вилка через 1 ход, а через 2 хода только на большем горизонте', () => {
  const soon = one(FORK_SOON, 'a8', 2);
  assert(soon.length === 1 && soon[0].square === 'd5' && soon[0].kind === 'fork' && !soon[0].immediate, JSON.stringify(soon));
  assert(soon[0].reason === 'вилка через 1 ход', soon[0].reason);
  assert(squares(FORK_TWO, 'a8', 2).length === 0, `рано: ${squares(FORK_TWO, 'a8', 2).join()}`);
  const later = one(FORK_TWO, 'a8', 3);
  assert(later.some((s) => s.square === 'c3' && s.kind === 'fork' && s.reason === 'вилка через 2 хода'), JSON.stringify(later));
});

check('два непосредственных удара', () => {
  const src = one(DOUBLE, 'd5');
  assert(src.map((s) => s.square).sort().join() === 'c3,c4', JSON.stringify(src));
  assert(src.every((s) => s.immediate && s.kind === 'direct'), JSON.stringify(src));
});

check('мат в один: ферзь и слон матовой сети', () => {
  const king = one(SCHOLAR, 'e8', 2);
  const ids = king.map((s) => s.square).sort();
  assert(ids.join() === 'c4,h5', `источники ${ids.join()} ${JSON.stringify(king)}`);
  const queen = king.find((s) => s.square === 'h5');
  const bishop = king.find((s) => s.square === 'c4');
  assert(queen && !queen.immediate && queen.reason.startsWith('мат'), queen?.reason);
  assert(bishop && bishop.reason === 'матовая сеть' && !bishop.immediate, bishop?.reason);
});

check('угроза мата, когда ход защищающегося', () => {
  const king = one(SCHOLAR_THREAT, 'e8', 3);
  assert(king.map((s) => s.square).sort().join() === 'c4,h5', JSON.stringify(king));
  assert(king.every((s) => !s.immediate), 'кто-то уже бьёт короля');
});

check('мат ладьёй по восьмой', () => {
  const king = one(BACKRANK, 'g8', 2);
  assert(king.length === 1 && king[0].square === 'a1' && king[0].kind === 'mate', JSON.stringify(king));
});

check('взятие на проходе', () => {
  const pawn = one(EP, 'd5', 2);
  assert(pawn.some((s) => s.square === 'e5' && s.immediate && s.reason === 'взятие на проходе'), JSON.stringify(pawn));
});

check('начальная позиция без угроз', () => {
  assert(listQuestions(START_FEN, 3).length === 0, 'в старте кто-то под ударом');
  assert(listQuestions(START_FEN, 4).length === 0, 'в старте на 4 полуходах кто-то под ударом');
});

check('предпочтительная цель встаёт первой', () => {
  const list = listQuestions(PIN, 3, 'e4', { rng: () => 0 });
  assert(list[0]?.target === 'e4', list.map((q) => `${q.target}:${q.targetType}`).join());
  assert(!list.some((q) => q.target === 'e8'), 'король за связкой стал целью');
});

check('король не вытесняет тактическую фигуру', () => {
  const queen = listQuestions(QUEEN, 3, null, { rng: () => 0 });
  assert(queen[0]?.targetType === 'q' && queen[0].target === 'd5', queen.map((q) => q.targetType).join());
  assert(!queen.some((q) => q.targetType === 'k'), 'король без шаха');

  const fork = listQuestions(FORK, 3, null, { rng: () => 0 });
  assert(fork[0]?.targetType === 'r', `первая ${fork[0]?.targetType}`);
  assert(fork.some((q) => q.target === 'e8' && q.targetType === 'k'), 'шах королю пропал');
  const again = listQuestions(FORK, 3, null, { avoid: fork[0].target, rng: () => 0 });
  assert(again[0]?.target !== fork[0]?.target, `повтор ${again[0]?.target}`);

  const mate = listQuestions(SCHOLAR, 2, 'e8', { rng: () => 0 });
  assert(mate.some((q) => q.target === 'e8'), 'мат не спросил короля');
});

check('сборник даёт ферзя, ладью, слона, коня и пешку', () => {
  const types = new Set<string>();
  for (const item of QUIZ_SET) {
    const preset = PRESETS.find((p) => p.id === item.id);
    assert(preset, item.id);
    const q = listQuestions(preset!.fen, 3, item.target, { rng: () => 0 })[0];
    assert(q?.target === item.target, `${item.id}: ${q?.target} ${q?.targetType} вместо ${item.target}`);
    types.add(q.targetType);
  }
  for (const type of ['q', 'r', 'b', 'n', 'p']) {
    assert(types.has(type), `нет цели «${type}», есть ${[...types].join(',')}`);
  }
});

check('проверка ответа', () => {
  const sources = [{ square: 'e1' }, { square: 'd3' }];
  const perfect = gradeGuesses(sources, ['d3', 'e1']);
  assert(perfect.perfect && perfect.wrong.length === 0 && perfect.missed.length === 0, JSON.stringify(perfect));
  const mixed = gradeGuesses(sources, ['e1', 'h1']);
  assert(!mixed.perfect && mixed.correct.join() === 'e1' && mixed.wrong.join() === 'h1' && mixed.missed.join() === 'd3', JSON.stringify(mixed));
  const empty = gradeGuesses(sources, []);
  assert(!empty.perfect && empty.missed.join() === 'd3,e1', JSON.stringify(empty));
});

if (failed) {
  console.error(`\n${failed} проверок викторины провалено`);
  process.exit(1);
}
console.log('\nвикторина: все проверки прошли');
