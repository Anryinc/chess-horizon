export interface Preset {
  id: string;
  name: string;
  fen: string;
  focus: string | null;
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const PRESETS: Preset[] = [
  { id: 'start', name: 'Начальная позиция', fen: START_FEN, focus: null },
  {
    id: 'queen',
    name: 'Висячий ферзь',
    fen: '4k3/8/8/3q4/2P5/8/8/4K3 w - - 0 1',
    focus: 'd5',
  },
  {
    id: 'fork',
    name: 'Вилка коня',
    fen: 'r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1',
    focus: 'a8',
  },
  {
    id: 'pin',
    name: 'Связка',
    fen: '4k3/8/8/8/4n3/3P4/8/4R2K b - - 0 1',
    focus: 'e4',
  },
  {
    id: 'skewer',
    name: 'Линейный удар',
    fen: '4q3/8/8/4k3/8/8/8/4R2K b - - 0 1',
    focus: 'e8',
  },
  {
    id: 'mate',
    name: 'Мат в один ход',
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    focus: 'h5',
  },
  {
    id: 'threat',
    name: 'Угроза мата',
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 4 4',
    focus: 'e8',
  },
  {
    id: 'ep',
    name: 'Взятие на проходе',
    fen: 'rnbqkbnr/ppp2ppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3',
    focus: 'e5',
  },
  {
    id: 'castle',
    name: 'Рокировка',
    fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1',
    focus: 'e1',
  },
  {
    id: 'promo',
    name: 'Превращение',
    fen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1',
    focus: 'a7',
  },
  {
    id: 'stalemate',
    name: 'Пат',
    fen: 'k7/8/1Q6/8/8/8/8/7K b - - 0 1',
    focus: 'a8',
  },
  {
    id: 'discovery',
    name: 'Вскрытая атака',
    fen: 'k3q3/8/8/8/8/8/4B3/4R2K w - - 0 1',
    focus: 'e8',
  },
  {
    id: 'bishop',
    name: 'Висячий слон',
    fen: '4k3/8/8/3b4/2P5/8/8/4K3 w - - 0 1',
    focus: 'd5',
  },
  {
    id: 'pawn',
    name: 'Висячая пешка',
    fen: '4k3/8/8/8/4p3/2N5/8/4K3 w - - 0 1',
    focus: 'e4',
  },
  {
    id: 'fork-soon',
    name: 'Вилка в один ход',
    fen: 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1',
    focus: 'a8',
  },
  {
    id: 'fork-two',
    name: 'Вилка в два хода',
    fen: 'r3k3/8/8/8/8/2N5/8/4K3 w - - 0 1',
    focus: 'a8',
  },
  {
    id: 'double',
    name: 'Два удара',
    fen: '4k3/8/8/3q4/2P5/2N5/8/4K3 w - - 0 1',
    focus: 'd5',
  },
  {
    id: 'backrank',
    name: 'Мат по последней горизонтали',
    fen: '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1',
    focus: 'g8',
  },
  {
    id: 'kids-pawn',
    name: 'Детям: пешка',
    fen: '4k3/8/8/8/4p3/2N5/8/4K3 w - - 0 1',
    focus: 'e4',
  },
  {
    id: 'kids-knight',
    name: 'Детям: конь',
    fen: '4k3/8/8/8/3n4/2P5/8/4K1B1 w - - 0 1',
    focus: 'd4',
  },
  {
    id: 'kids-bishop',
    name: 'Детям: слон',
    fen: '4k3/8/8/3b4/2P5/8/8/4K3 w - - 0 1',
    focus: 'd5',
  },
  {
    id: 'kids-rook',
    name: 'Детям: ладья',
    fen: '4k3/8/8/8/8/1N6/8/r3K3 w - - 0 1',
    focus: 'a1',
  },
  {
    id: 'kids-queen',
    name: 'Детям: ферзь',
    fen: '4k3/8/8/3q4/2P5/8/8/4K3 w - - 0 1',
    focus: 'd5',
  },
  {
    id: 'kids-two',
    name: 'Детям: два удара',
    fen: '4k3/8/8/4p3/8/5N2/8/4R2K w - - 0 1',
    focus: 'e5',
  },
];

/** Tactical positions the quiz can open when the live game has nobody under threat. */
export const QUIZ_SET: { id: string; target: string }[] = [
  { id: 'queen', target: 'd5' },
  { id: 'fork', target: 'a8' },
  { id: 'bishop', target: 'd5' },
  { id: 'pin', target: 'e4' },
  { id: 'pawn', target: 'e4' },
  { id: 'skewer', target: 'e8' },
  { id: 'discovery', target: 'e8' },
  { id: 'fork-soon', target: 'a8' },
  { id: 'fork-two', target: 'a8' },
  { id: 'double', target: 'd5' },
  { id: 'ep', target: 'd5' },
  { id: 'mate', target: 'e8' },
  { id: 'threat', target: 'e8' },
  { id: 'backrank', target: 'g8' },
];

/** Hanging pieces a child can see: one or two pieces attack them right now. */
export const KIDS_SET: { id: string; target: string }[] = [
  { id: 'kids-pawn', target: 'e4' },
  { id: 'kids-knight', target: 'd4' },
  { id: 'kids-bishop', target: 'd5' },
  { id: 'kids-rook', target: 'a1' },
  { id: 'kids-queen', target: 'd5' },
  { id: 'kids-two', target: 'e5' },
];

export function presetById(id: string | null): Preset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}
