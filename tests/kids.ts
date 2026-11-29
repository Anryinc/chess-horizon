import { START_FEN } from '../src/engine/position.ts';
import { KIDS_SET, PRESETS } from '../src/presets.ts';
import { listKidsQuestions } from '../src/quiz/kids.ts';
import { listQuestions } from '../src/quiz/threats.ts';

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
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
const DEFENDED = '4k3/8/8/3q4/2P5/4n3/8/4K3 w - - 0 1';
const PINNED = 'k3r3/8/8/8/2n5/8/4B3/4K3 w - - 0 1';
const SKEWER = '4q3/8/8/4k3/8/8/8/4R2K b - - 0 1';
const DISCOVERY = 'k3q3/8/8/8/8/8/4B3/4R2K w - - 0 1';
const SCHOLAR = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
const KING_EATS = 'k7/8/8/8/8/8/3p4/4K3 w - - 0 1';

check('висячий ферзь: только пешка, которая бьёт сейчас', () => {
  const list = listKidsQuestions(QUEEN, 'd5', { rng: () => 0 });
  assert(list[0]?.target === 'd5' && list[0].targetType === 'q', JSON.stringify(list[0]));
  assert(list[0].sources.length === 1, JSON.stringify(list[0].sources));
  const src = list[0].sources[0];
  assert(src.square === 'c4' && src.immediate && src.inMoves === 0 && src.kind === 'direct', JSON.stringify(src));
  assert(list.every((q) => q.targetType !== 'k'), 'король стал целью');
});

check('защищённый ферзь не цель, хотя обычный режим его берёт', () => {
  const kids = listKidsQuestions(DEFENDED);
  assert(!kids.some((q) => q.target === 'd5'), JSON.stringify(kids));
  const normal = listQuestions(DEFENDED, 3, 'd5', { rng: () => 0 });
  assert(normal.some((q) => q.target === 'd5'), 'обычный режим потерял ферзя');
});

check('связанный слон, который не может взять, не ответ', () => {
  const list = listKidsQuestions(PINNED);
  assert(!list.some((q) => q.target === 'c4'), JSON.stringify(list));
  assert(list.every((q) => q.sources.every((s) => s.immediate && s.kind === 'direct' && s.inMoves === 0)), JSON.stringify(list));
});

check('линейный удар и вскрышка не создают детский вопрос', () => {
  assert(!listKidsQuestions(SKEWER).some((q) => q.target === 'e8' || q.targetType === 'k'), JSON.stringify(listKidsQuestions(SKEWER)));
  assert(listKidsQuestions(DISCOVERY).length === 0, JSON.stringify(listKidsQuestions(DISCOVERY)));
});

check('мат не спрашивает короля и не тащит матовую сеть', () => {
  const list = listKidsQuestions(SCHOLAR);
  assert(!list.some((q) => q.targetType === 'k'), JSON.stringify(list.map((q) => q.target)));
  assert(list.every((q) => q.sources.every((s) => s.kind === 'direct' && s.immediate)), JSON.stringify(list));
});

check('король может быть ответом, но не целью', () => {
  const list = listKidsQuestions(KING_EATS, 'd2', { rng: () => 0 });
  assert(list[0]?.target === 'd2' && list[0].targetType === 'p', JSON.stringify(list));
  assert(list[0].sources.map((s) => s.square).join() === 'e1', JSON.stringify(list[0].sources));
  assert(!list.some((q) => q.targetType === 'k'), 'король цель');
});

check('старт пуст, повторная цель уходит со первого места', () => {
  assert(listKidsQuestions(START_FEN).length === 0, 'в старте кто-то висит');
  const two = '4k3/8/8/4p3/8/5N2/8/4R2K w - - 0 1';
  const first = listKidsQuestions(two, null, { rng: () => 0 });
  assert(first[0]?.target === 'e5', first.map((q) => q.target).join());
  assert(first[0].sources.map((s) => s.square).join() === 'e1,f3', first[0].sources.map((s) => s.square).join());
  const pair = '4k3/8/8/3q4/2P4r/8/6N1/4K3 w - - 0 1';
  const both = listKidsQuestions(pair, null, { rng: () => 0 });
  assert(both.length >= 2, both.map((q) => q.target).join());
  const next = listKidsQuestions(pair, null, { avoid: both[0].target, rng: () => 0 });
  assert(next[0]?.target !== both[0]?.target, `повтор ${next[0]?.target}`);
});

check('сборник: пешка, конь, слон, ладья, ферзь и только прямые удары', () => {
  const types = new Set<string>();
  for (const item of KIDS_SET) {
    const preset = PRESETS.find((p) => p.id === item.id);
    assert(preset, item.id);
    const q = listKidsQuestions(preset!.fen, item.target, { rng: () => 0 })[0];
    assert(q?.target === item.target, `${item.id}: ${q?.target} ${q?.targetType}`);
    assert(q.targetType !== 'k', item.id);
    assert(q.sources.length >= 1 && q.sources.length <= 2, `${item.id} источников ${q.sources.length}`);
    assert(
      q.sources.every((s) => s.immediate && s.inMoves === 0 && s.kind === 'direct' && s.reason === 'может съесть'),
      JSON.stringify(q.sources),
    );
    types.add(q.targetType);
  }
  for (const type of ['p', 'n', 'b', 'r', 'q']) {
    assert(types.has(type), `нет цели «${type}», есть ${[...types].join(',')}`);
  }
  const two = KIDS_SET.find((item) => item.id === 'kids-two')!;
  const preset = PRESETS.find((p) => p.id === two.id)!;
  const q = listKidsQuestions(preset.fen, two.target)[0];
  assert(q.sources.length === 2, JSON.stringify(q.sources));
});

if (failed) {
  console.error(`\n${failed} детских проверок провалено`);
  process.exit(1);
}
console.log('\nдетский уровень: все проверки прошли');
