import { Chess, type Square } from 'chess.js';
import type { Analysis, PieceReport, PlayResult } from './types.ts';
import type { WorkerIn, WorkerOut } from './worker.ts';
import { pieceSvg } from './pieces.ts';
import { APP_VERSION } from './version.ts';
import {
  dangerLevel,
  formatCp,
  movesWord,
  pieceName,
  protectLevel,
  sanToRussian,
  sideName,
} from './notation.ts';
import { KIDS_SET, PRESETS, QUIZ_SET, presetById } from './presets.ts';
import { listKidsQuestions } from './quiz/kids.ts';
import { gradeGuesses, listQuestions, type Grade, type ThreatQuestion, type ThreatSource } from './quiz/threats.ts';

interface Hist {
  san: string;
  from: string;
  to: string;
  promotion?: string;
  fen: string;
}

const HORIZONS = [
  { plies: 2, label: '1 ход', note: '2 полухода: только ближайший ответ.' },
  { plies: 3, label: '3 полухода', note: 'Ход соперника и ваш ответ. Угрозы в один ход видны полностью.' },
  { plies: 4, label: '2 хода', note: '4 полухода: полные два хода обеих сторон.' },
  { plies: 6, label: '3 хода', note: '6 полуходов. Если время выйдет, глубина будет меньше — это написано под кнопками.' },
];

const LAYERS: { id: Layer; label: string }[] = [
  { id: 'danger', label: 'Опасность фигур' },
  { id: 'protection', label: 'Защита' },
  { id: 'favorable', label: 'Выгодные поля' },
  { id: 'dangerous', label: 'Опасные поля' },
];

type Layer = 'danger' | 'protection' | 'favorable' | 'dangerous';

const ENGINE_TIME: Record<number, number> = { 2: 280, 3: 520, 4: 800 };

const boardEl = document.querySelector<HTMLElement>('#board')!;
const ranksEl = document.querySelector<HTMLElement>('#ranks')!;
const filesEl = document.querySelector<HTMLElement>('#files')!;
const statusEl = document.querySelector<HTMLElement>('#status')!;
const movesEl = document.querySelector<HTMLElement>('#moves')!;
const detailEl = document.querySelector<HTMLElement>('#detail-body')!;
const calcEl = document.querySelector<HTMLElement>('#calc')!;
const tipEl = document.querySelector<HTMLElement>('#tip')!;
const ghostEl = document.querySelector<HTMLElement>('#ghost')!;
const promoEl = document.querySelector<HTMLElement>('#promo')!;
const promoPieces = document.querySelector<HTMLElement>('#promo-pieces')!;
const presetEl = document.querySelector<HTMLSelectElement>('#preset')!;
const horizonEl = document.querySelector<HTMLElement>('#horizon')!;
const horizonNote = document.querySelector<HTMLElement>('#horizon-note')!;
const engineEl = document.querySelector<HTMLElement>('#engine')!;
const strengthEl = document.querySelector<HTMLSelectElement>('#strength')!;
const layersEl = document.querySelector<HTMLElement>('#layers')!;
const evalFill = document.querySelector<HTMLElement>('#eval-fill')!;
const evalLabel = document.querySelector<HTMLElement>('#eval-label')!;
const evalBar = document.querySelector<HTMLElement>('#eval')!;
const quizToggle = document.querySelector<HTMLButtonElement>('#quiz-toggle')!;
const quizPanel = document.querySelector<HTMLElement>('#quiz-panel')!;
const boardHint = document.querySelector<HTMLElement>('#board-hint')!;

let startFen = PRESETS[0].fen;
let line: Hist[] = [];
let cursor = 0;
let flipped = false;
let horizon = 3;
let engine: 'off' | 'w' | 'b' = 'off';
let layers: Record<Layer, boolean> = {
  danger: true,
  protection: true,
  favorable: true,
  dangerous: true,
};
let selected: string | null = null;
let focusSq: string | null = null;
let hoverSq: string | null = null;
let analysis: Analysis | null = null;
let seq = 0;
let thinking = false;
let promo: { from: string; to: string; color: 'w' | 'b' } | null = null;
let quizOn = false;
let quizScore = 0;
let quizStreak = 0;
let puzzleCursor = 0;
let kidsCursor = 0;
let preferTarget: string | null = null;
let lastQuizTarget: string | null = null;

type QuizLevel = 'kids' | 'normal';

const QUIZ_LEVEL_KEY = 'horizon.quiz.level';
let quizLevel: QuizLevel = readQuizLevel();

interface QuizRound {
  fen: string;
  horizon: number;
  level: QuizLevel;
  pool: ThreatQuestion[];
  index: number;
  guesses: Set<string>;
  checked: boolean;
  grade: Grade | null;
  hinted: boolean;
}

function readQuizLevel(): QuizLevel {
  try {
    return localStorage.getItem(QUIZ_LEVEL_KEY) === 'kids' ? 'kids' : 'normal';
  } catch {
    return 'normal';
  }
}

function writeQuizLevel(level: QuizLevel): void {
  try {
    localStorage.setItem(QUIZ_LEVEL_KEY, level);
  } catch {
    /* private mode */
  }
}

let round: QuizRound | null = null;

const cells: HTMLElement[] = [];
const arrows = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
let workerAlive = true;

worker.onmessage = (ev: MessageEvent<WorkerOut>) => {
  const msg = ev.data;
  if (msg.id !== seq) return;
  if (msg.kind === 'error') {
    calcEl.classList.remove('busy');
    calcEl.textContent = `Не удалось посчитать: ${msg.message}`;
    thinking = false;
    boardEl.classList.remove('locked');
    return;
  }
  if (msg.kind === 'move') {
    applyEngine(msg.play);
    return;
  }
  analysis = msg.result;
  if (msg.kind === 'partial') {
    calcEl.classList.add('busy');
    calcEl.textContent = 'Статическая оценка на доске, поиск уточняет тактику…';
  } else {
    calcEl.classList.remove('busy');
    calcEl.textContent = readyText(msg.result);
  }
  paintOverlays();
  renderDetail();
};

worker.onerror = () => {
  workerAlive = false;
  calcEl.textContent = 'Воркер не запустился, считаю в основном потоке.';
  void runLocal(currentFen(), seq);
};

function readyText(result: Analysis): string {
  const depth = result.depthReached;
  const asked = result.horizon;
  const cut = depth < asked && result.timedOut
    ? ` Достигнуто ${depth} из ${asked} полуходов — сработал предел времени.`
    : result.mateForcedFor && depth < asked
      ? ' Мат уже доказан, глубже считать не нужно.'
      : '';
  return `Поиск готов: ${depth} ${plyWord(depth)}, ${result.nodes.toLocaleString('ru-RU')} узлов, ${result.timeMs} мс.${cut}`;
}

function plyWord(n: number): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return 'полуход';
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return 'полухода';
  return 'полуходов';
}

function rebuild(): Chess {
  const game = new Chess(startFen);
  for (let i = 0; i < cursor; i++) {
    const h = line[i];
    game.move({
      from: h.from as Square,
      to: h.to as Square,
      promotion: h.promotion,
    });
  }
  return game;
}

function currentFen(): string {
  return rebuild().fen();
}

function boot(): void {
  for (const preset of PRESETS) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = preset.name;
    presetEl.append(opt);
  }
  for (const h of HORIZONS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = h.label;
    b.dataset.plies = String(h.plies);
    b.addEventListener('click', () => {
      horizon = h.plies;
      syncSeg(horizonEl, String(horizon));
      horizonNote.textContent = h.note;
      if (quizOn) {
        preferTarget = round?.pool[round.index]?.target ?? null;
        round = null;
        syncQuiz();
        paintOverlays();
      }
      kick();
    });
    horizonEl.append(b);
  }
  syncSeg(horizonEl, String(horizon));
  horizonNote.textContent = HORIZONS[1].note;

  for (const item of [
    { id: 'off', label: 'Вдвоём' },
    { id: 'b', label: 'Движок за чёрных' },
    { id: 'w', label: 'Движок за белых' },
  ]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = item.label;
    b.dataset.id = item.id;
    b.addEventListener('click', () => {
      engine = item.id as 'off' | 'w' | 'b';
      syncEngine();
      kick();
    });
    engineEl.append(b);
  }
  syncEngine();

  for (const layer of LAYERS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = layer.label;
    b.dataset.layer = layer.id;
    b.setAttribute('aria-pressed', 'true');
    b.addEventListener('click', () => {
      layers[layer.id] = !layers[layer.id];
      b.setAttribute('aria-pressed', layers[layer.id] ? 'true' : 'false');
      paintOverlays();
    });
    layersEl.append(b);
  }

  for (let i = 0; i < 64; i++) {
    const sq = document.createElement('div');
    sq.className = 'sq';
    sq.setAttribute('role', 'gridcell');
    sq.innerHTML = `
      <div class="paint last"></div>
      <div class="paint favorable"></div>
      <div class="paint dangerous"></div>
      <div class="paint cede"></div>
      <div class="bestframe"></div>
      <div class="hint-dot"></div>
      <div class="ring"></div>
      <div class="piece"></div>
      <span class="badge danger"></span>
      <span class="badge prot"></span>
    `;
    sq.addEventListener('pointerdown', onPointerDown);
    sq.addEventListener('pointerenter', onEnter);
    sq.addEventListener('pointerleave', onLeave);
    boardEl.append(sq);
    cells.push(sq);
  }
  arrows.setAttribute('class', 'quiz-arrows');
  arrows.setAttribute('viewBox', '0 0 8 8');
  arrows.setAttribute('aria-hidden', 'true');
  boardEl.append(arrows);
  quizToggle.addEventListener('click', () => {
    quizOn = !quizOn;
    selected = null;
    ghostEl.dataset.from = '';
    ghostEl.classList.add('hidden');
    tipEl.classList.add('hidden');
    if (!quizOn) round = null;
    renderAll();
  });

  document.querySelector<HTMLButtonElement>('#new-game')!.addEventListener('click', () => {
    loadPreset(presetEl.value || 'start');
  });
  document.querySelector<HTMLButtonElement>('#undo')!.addEventListener('click', () => step(-1));
  document.querySelector<HTMLButtonElement>('#forward')!.addEventListener('click', () => step(1));
  document.querySelector<HTMLButtonElement>('#flip')!.addEventListener('click', () => {
    flipped = !flipped;
    renderAll();
  });
  presetEl.addEventListener('change', () => loadPreset(presetEl.value));
  strengthEl.addEventListener('change', () => {
    if (engine !== 'off') kick();
  });

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') closeAbout();
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      step(-1);
    }
  });
  wireAbout();
  registerOffline();

  const params = new URLSearchParams(location.search);
  const initial = presetById(params.get('pos'));
  presetEl.value = initial.id;
  loadPreset(initial.id, false);
}

function wireAbout(): void {
  const dialog = document.querySelector<HTMLElement>('#about');
  const version = document.querySelector<HTMLElement>('#about-version');
  if (!dialog || !version) return;
  version.textContent = APP_VERSION;
  const privacy = new URL('privacy.html', new URL(import.meta.env.BASE_URL, window.location.href));
  document.querySelector<HTMLAnchorElement>('#privacy-link')?.setAttribute('href', privacy.href);
  document.querySelector('#about-open')?.addEventListener('click', () => {
    dialog.classList.remove('hidden');
  });
  document.querySelector('#about-close')?.addEventListener('click', closeAbout);
  dialog.addEventListener('click', (ev) => {
    if (ev.target === dialog) closeAbout();
  });
}

function closeAbout(): void {
  document.querySelector('#about')?.classList.add('hidden');
}

function registerOffline(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const scope = new URL(import.meta.env.BASE_URL, window.location.href);
  navigator.serviceWorker.register(new URL('sw.js', scope), { scope: scope.href }).catch(() => {
    /* The page still plays from bundled files or the network. */
  });
}

function syncSeg(root: HTMLElement, value: string): void {
  for (const btn of root.querySelectorAll('button')) {
    const on = (btn.dataset.plies ?? btn.dataset.id) === value;
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

function syncEngine(): void {
  for (const btn of engineEl.querySelectorAll('button')) {
    btn.setAttribute('aria-pressed', btn.dataset.id === engine ? 'true' : 'false');
  }
}

function loadPreset(id: string, resetSelect = true): void {
  const preset = presetById(id);
  if (resetSelect) presetEl.value = preset.id;
  startFen = preset.fen;
  line = [];
  cursor = 0;
  selected = null;
  focusSq = preset.focus;
  if (quizOn && preset.focus && !preferTarget) preferTarget = preset.focus;
  promo = null;
  promoEl.classList.add('hidden');
  renderAll();
}

function step(dir: number): void {
  const next = cursor + dir;
  if (next < 0 || next > line.length) return;
  cursor = next;
  selected = null;
  renderAll();
}

function renderAll(): void {
  const game = rebuild();
  renderCoords();
  renderPieces(game);
  renderStatus(game);
  renderMoves();
  syncQuiz();
  paintOverlays();
  renderDetail();
  kick(game);
}

function renderCoords(): void {
  const files = flipped ? 'hgfedcba' : 'abcdefgh';
  const ranks = flipped ? '12345678' : '87654321';
  filesEl.replaceChildren();
  ranksEl.replaceChildren();
  for (const ch of files) {
    const s = document.createElement('span');
    s.textContent = ch;
    filesEl.append(s);
  }
  for (const ch of ranks) {
    const s = document.createElement('span');
    s.textContent = ch;
    ranksEl.append(s);
  }
  evalBar.classList.toggle('flipped', flipped);
}

function sqAt(index: number): string {
  const row = Math.floor(index / 8);
  const col = index % 8;
  const file = flipped ? 7 - col : col;
  const rank = flipped ? row : 7 - row;
  return 'abcdefgh'[file] + String(rank + 1);
}

function renderPieces(game: Chess): void {
  const last = cursor > 0 ? line[cursor - 1] : null;
  const legal = !quizOn && selected ? legalTargets(game, selected) : new Set<string>();
  for (let i = 0; i < 64; i++) {
    const name = sqAt(i);
    const cell = cells[i];
    cell.dataset.sq = name;
    const file = name.charCodeAt(0) - 97;
    const rank = name.charCodeAt(1) - 49;
    cell.classList.toggle('light', (file + rank) % 2 === 1);
    cell.classList.toggle('dark', (file + rank) % 2 === 0);
    cell.classList.toggle('selected', selected === name);
    const piece = game.get(name as Square);
    const holder = cell.querySelector<HTMLElement>('.piece')!;
    holder.innerHTML = piece ? pieceSvg(piece.type, piece.color) : '';
    const who = piece ? `${sideName(piece.color)} ${pieceName(piece.type)}` : 'пусто';
    cell.setAttribute('aria-label', `${name}, ${who}`);
    cell.querySelector('.paint.last')!.classList.toggle('on', !!last && (last.from === name || last.to === name));
    const quiet = legal.has(name) && !game.get(name as Square);
    const capture = legal.has(name) && !!game.get(name as Square);
    cell.classList.toggle('quiet-hint', quiet);
    cell.classList.toggle('capture-hint', capture);
  }
}

function legalTargets(game: Chess, from: string): Set<string> {
  const moves = game.moves({ square: from as Square, verbose: true });
  return new Set(moves.map((m) => m.to));
}

function renderStatus(game: Chess): void {
  let text = 'Ход белых';
  let tone = '';
  if (game.isCheckmate()) {
    text = `Мат. Победа ${game.turn() === 'w' ? 'чёрных' : 'белых'}`;
    tone = 'bad';
  } else if (game.isStalemate()) {
    text = 'Пат. Ничья';
    tone = 'draw';
  } else if (game.isThreefoldRepetition()) {
    text = 'Ничья: троекратное повторение позиции';
    tone = 'draw';
  } else if (game.isInsufficientMaterial()) {
    text = 'Ничья: недостаточно материала';
    tone = 'draw';
  } else if (game.isDraw()) {
    text = 'Ничья: правило пятидесяти ходов';
    tone = 'draw';
  } else if (game.isCheck()) {
    text = `Шах. Ход ${game.turn() === 'w' ? 'белых' : 'чёрных'}`;
    tone = 'check';
  } else {
    text = `Ход ${game.turn() === 'w' ? 'белых' : 'чёрных'}`;
  }
  if (thinking) text += ' · движок думает';
  statusEl.textContent = text;
  statusEl.className = `status ${tone}`;
}

function renderMoves(): void {
  movesEl.replaceChildren();
  if (!line.length) {
    const empty = document.createElement('li');
    empty.textContent = 'Ходов пока нет.';
    movesEl.append(empty);
    return;
  }
  const rows = Math.ceil(line.length / 2);
  for (let r = 0; r < rows; r++) {
    const li = document.createElement('li');
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = String(r + 1);
    li.append(num);
    li.append(moveButton(r * 2));
    li.append(line[r * 2 + 1] ? moveButton(r * 2 + 1) : document.createElement('span'));
    movesEl.append(li);
  }
}

function moveButton(index: number): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = sanToRussian(line[index].san);
  if (index === cursor - 1) btn.classList.add('current');
  btn.addEventListener('click', () => {
    cursor = index + 1;
    selected = null;
    renderAll();
  });
  return btn;
}

function paintOverlays(): void {
  if (quizOn) {
    paintQuizBoard();
    return;
  }
  clearQuizMarks();
  const fresh = analysis && analysis.fen === currentFen();
  const bySq = new Map<string, PieceReport>();
  if (fresh && analysis) for (const p of analysis.pieces) bySq.set(p.square, p);
  for (const cell of cells) {
    const name = cell.dataset.sq ?? '';
    const mark = fresh ? analysis!.squares[name] : undefined;
    const piece = bySq.get(name);
    cell.querySelector('.favorable')!.classList.toggle('on', !!(layers.favorable && mark && mark.favorable >= 35));
    cell.querySelector('.dangerous')!.classList.toggle('on', !!(layers.dangerous && mark && mark.dangerous >= 35));
    cell.querySelector('.cede')!.classList.toggle('on', !!(layers.dangerous && mark && mark.cede >= 48));
    cell.querySelector('.bestframe')!.classList.toggle('on', !!(layers.favorable && mark?.best));

    const ring = cell.querySelector('.ring')!;
    const badge = cell.querySelector<HTMLElement>('.badge.danger')!;
    const prot = cell.querySelector<HTMLElement>('.badge.prot')!;
    ring.className = 'ring';
    badge.className = 'badge danger';
    prot.className = 'badge prot';
    if (layers.danger && piece && (piece.tactical >= 12 || piece.strategic >= 45)) {
      const mateish = piece.strategic >= 50 && piece.strategic > piece.tactical;
      const level = mateish ? 'mate' : piece.tactical >= 60 ? 'high' : piece.tactical >= 25 ? 'mid' : 'low';
      ring.classList.add('on', level);
      if (piece.tactical >= 15) {
        badge.textContent = String(piece.tactical);
        badge.classList.add('on');
      } else if (piece.strategic >= 70) {
        badge.textContent = 'М';
        badge.classList.add('on', 'mate');
      }
    }
    if (layers.protection && piece && (piece.attackers.length > 0 || piece.protection < 90)) {
      prot.textContent = String(piece.protection);
      prot.classList.add('on');
      if (piece.protection < 40) prot.classList.add('weak');
      else if (piece.protection < 75) prot.classList.add('mid');
    }
  }
  if (fresh && analysis) {
    const pct = winPercent(analysis.evalCp);
    const whiteShare = flipped ? 100 - pct : pct;
    evalFill.style.setProperty('--white', `${whiteShare}%`);
    evalLabel.textContent = analysis.mateForcedFor
      ? `мат ${analysis.mateInMoves}`
      : formatCp(analysis.evalCp);
  }
}

function winPercent(cp: number): number {
  const x = Math.max(-1200, Math.min(1200, cp));
  return 100 / (1 + Math.exp(-x / 280));
}

function renderDetail(): void {
  if (quizOn) {
    detailEl.replaceChildren();
    return;
  }
  const game = rebuild();
  const fresh = analysis && analysis.fen === game.fen();
  const sq = focusSq ?? hoverSq;
  const piece = fresh && sq ? analysis!.pieces.find((p) => p.square === sq) : undefined;
  detailEl.replaceChildren();
  if (!fresh || !analysis) {
    detailEl.textContent = 'Разбор появится, как только поиск вернёт позицию.';
    return;
  }
  if (analysis.mateForcedFor) {
    detailEl.append(banner(
      `Форсированный мат в ${analysis.mateInMoves} ${movesWord(analysis.mateInMoves ?? 1)}. Побеждают ${sideName(analysis.mateForcedFor)}.`,
      'forced',
    ));
  } else if (analysis.mateThreatFor) {
    detailEl.append(banner(
      `Угроза мата в ${analysis.mateThreatInMoves} ${movesWord(analysis.mateThreatInMoves ?? 1)} против ${sideName(analysis.mateThreatFor)}. Если не ответить, соперник матует внутри горизонта.`,
      'threat',
    ));
  } else if (analysis.inCheck) {
    detailEl.append(banner('Шах. Поиск уже учитывает обязательный ответ.', 'check'));
  }

  const head = document.createElement('p');
  head.className = 'note';
  const pv = pvRussian(game.fen(), analysis.pvUci);
  head.textContent = `Оценка ${formatCp(analysis.evalCp)} (белые). Лучший ход: ${pv[0] ?? '—'}. Линия: ${pv.join(' ') || '—'}.`;
  detailEl.append(head);

  if (!piece) {
    const intro = document.createElement('p');
    intro.textContent =
      'Тактика — некомпенсированная потеря фигуры внутри горизонта, от 0 до 100. Стратегия — мат и форсированная потеря. Защита — число атакующих и защитников, выгодность размена (SEE) и устойчивость после главного варианта.';
    detailEl.append(intro);
    const list = document.createElement('ul');
    list.className = 'threat-list';
    const ranked = analysis.pieces
      .slice()
      .sort((a, b) => Math.max(b.tactical, b.strategic) - Math.max(a.tactical, a.strategic))
      .slice(0, 4);
    for (const item of ranked) {
      if (Math.max(item.tactical, item.strategic) < 12 && item.protection > 85) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<span>${pieceName(item.type)} ${item.square}, ${sideName(item.color)}</span><span>${item.tactical} / ${item.strategic} / ${item.protection}</span>`;
      b.addEventListener('click', () => {
        focusSq = item.square;
        renderDetail();
      });
      const li = document.createElement('li');
      li.append(b);
      list.append(li);
    }
    if (!list.childElementCount) {
      const calm = document.createElement('p');
      calm.textContent = 'В горизонте нет острой тактики: фигуры не висят, мата не видно.';
      detailEl.append(calm);
    } else {
      const cap = document.createElement('p');
      cap.className = 'kicker';
      cap.textContent = 'Острее всего · тактика / стратегия / защита';
      detailEl.append(cap, list);
    }
    return;
  }

  const title = document.createElement('p');
  title.innerHTML = `<b>${cap(pieceName(piece.type))} ${piece.square}</b> · ${sideName(piece.color)}`;
  detailEl.append(title);
  detailEl.append(meters(piece));
  detailEl.append(reasonBlock('Тактика', piece.reasonsTactical));
  detailEl.append(reasonBlock('Стратегия', piece.reasonsStrategic));
  detailEl.append(reasonBlock('Защита', piece.reasonsProtection));
  const see = document.createElement('p');
  see.className = 'note';
  see.textContent = piece.searched
    ? `Поиск по фигуре завершён. SEE для атакующего: ${piece.seeCp} сп. Потеря по поиску: ${piece.searchLossCp} сп.`
    : `Цифра пока от SEE (${piece.seeCp} сп), отдельный поиск ещё не подтвердил линию.`;
  detailEl.append(see);
}

function banner(text: string, kind: string): HTMLElement {
  const el = document.createElement('div');
  el.className = `banner ${kind}`;
  el.textContent = text;
  return el;
}

function meters(piece: PieceReport): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'meters';
  wrap.append(
    meter('Тактическая опасность', piece.tactical, dangerLevel(piece.tactical), 'tac'),
    meter('Стратегическая опасность', piece.strategic, dangerLevel(piece.strategic), 'str'),
    meter('Защита', piece.protection, protectLevel(piece.protection), 'pro'),
  );
  return wrap;
}

function meter(label: string, value: number, word: string, kind: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'meter';
  box.innerHTML = `<span><b>${label}</b><b>${value} · ${word}</b></span><div class="bar ${kind}"><i style="width:${value}%"></i></div>`;
  return box;
}

function reasonBlock(title: string, items: string[]): HTMLElement {
  const wrap = document.createElement('div');
  const h = document.createElement('p');
  h.className = 'kicker';
  h.textContent = title;
  const ul = document.createElement('ul');
  ul.className = 'reasons';
  for (const item of items) {
    const li = document.createElement('li');
    li.textContent = item;
    ul.append(li);
  }
  wrap.append(h, ul);
  return wrap;
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function pvRussian(fen: string, ucis: string[]): string[] {
  const game = new Chess(fen);
  const out: string[] = [];
  for (const uci of ucis) {
    const mv = game.move({
      from: uci.slice(0, 2) as Square,
      to: uci.slice(2, 4) as Square,
      promotion: uci[4],
    });
    if (!mv) break;
    out.push(sanToRussian(mv.san));
  }
  return out;
}

function kick(game = rebuild()): void {
  seq += 1;
  const id = seq;
  const fen = game.fen();
  thinking = false;
  boardEl.classList.remove('locked');
  if (engineShouldMove(game)) {
    thinking = true;
    boardEl.classList.add('locked');
    renderStatus(game);
    calcEl.classList.add('busy');
    calcEl.textContent = 'Движок выбирает ход…';
    const depth = Number(strengthEl.value) || 3;
    post({ id, kind: 'play', fen, depth, timeMs: ENGINE_TIME[depth] ?? 500 });
    return;
  }
  calcEl.classList.add('busy');
  calcEl.textContent = 'Считаю варианты…';
  post({ id, kind: 'analyze', fen, horizon });
}

function engineShouldMove(game: Chess): boolean {
  if (engine === 'off' || cursor !== line.length || game.isGameOver()) return false;
  return game.turn() === engine;
}

function post(msg: WorkerIn): void {
  if (!workerAlive) {
    void runLocal(msg.kind === 'analyze' ? msg.fen : msg.fen, msg.id, msg);
    return;
  }
  worker.postMessage(msg);
}

async function runLocal(fen: string, id: number, msg?: WorkerIn): Promise<void> {
  const mod = await import('./engine/analyze.ts');
  if (id !== seq) return;
  try {
    if (msg?.kind === 'play') {
      const play = mod.chooseMove(fen, msg.depth, msg.timeMs);
      if (id !== seq) return;
      applyEngine(play);
      return;
    }
    const partial = mod.analyzeFen(fen, horizon, false);
    if (id !== seq) return;
    analysis = partial;
    paintOverlays();
    renderDetail();
    const full = mod.analyzeFen(fen, horizon, true);
    if (id !== seq) return;
    analysis = full;
    calcEl.classList.remove('busy');
    calcEl.textContent = readyText(full);
    paintOverlays();
    renderDetail();
  } catch (err) {
    calcEl.classList.remove('busy');
    calcEl.textContent = `Не удалось посчитать: ${err instanceof Error ? err.message : String(err)}`;
  }
}

function applyEngine(play: PlayResult): void {
  thinking = false;
  boardEl.classList.remove('locked');
  if (!play.uci) {
    kick();
    return;
  }
  commit(play.uci.slice(0, 2), play.uci.slice(2, 4), play.uci[4]);
}

function onPointerDown(ev: PointerEvent): void {
  if (promo || thinking) return;
  const cell = (ev.currentTarget as HTMLElement);
  const sq = cell.dataset.sq;
  if (!sq) return;
  if (quizOn) {
    guessSquare(sq);
    return;
  }
  const game = rebuild();
  const piece = game.get(sq as Square);
  if (selected && legalTargets(game, selected).has(sq)) {
    tryMove(selected, sq);
    return;
  }
  if (!piece && selected && !game.isGameOver()) return;
  if (!piece || piece.color !== game.turn() || game.isGameOver()) {
    selected = null;
    focusSq = piece ? sq : focusSq;
    renderPieces(game);
    renderDetail();
    return;
  }
  selected = sq;
  focusSq = sq;
  renderPieces(game);
  renderDetail();
  try {
    cell.setPointerCapture?.(ev.pointerId);
  } catch {
    /* Синтетический указатель или жест уже отпущен. */
  }
  ghostEl.innerHTML = pieceSvg(piece.type, piece.color);
  ghostEl.style.left = `${ev.clientX}px`;
  ghostEl.style.top = `${ev.clientY}px`;
  ghostEl.dataset.from = sq;
  ghostEl.dataset.x = String(ev.clientX);
  ghostEl.dataset.y = String(ev.clientY);
  ghostEl.dataset.moved = '0';
  ghostEl.classList.add('hidden');
}

function onPointerMove(ev: PointerEvent): void {
  if (!ghostEl.dataset.from) return;
  const dx = ev.clientX - Number(ghostEl.dataset.x);
  const dy = ev.clientY - Number(ghostEl.dataset.y);
  if (Math.hypot(dx, dy) > 6) {
    ghostEl.dataset.moved = '1';
    ghostEl.classList.remove('hidden');
  }
  ghostEl.style.left = `${ev.clientX}px`;
  ghostEl.style.top = `${ev.clientY}px`;
}

function onPointerUp(ev: PointerEvent): void {
  if (!ghostEl.dataset.from) return;
  const from = ghostEl.dataset.from;
  const moved = ghostEl.dataset.moved === '1';
  ghostEl.dataset.from = '';
  ghostEl.classList.add('hidden');
  if (!moved) return;
  const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.sq');
  const to = target?.dataset.sq;
  if (to) tryMove(from, to);
}

function onEnter(ev: PointerEvent): void {
  const sq = (ev.currentTarget as HTMLElement).dataset.sq ?? null;
  hoverSq = sq;
  showTip(ev, sq);
  if (!focusSq) renderDetail();
}

function onLeave(): void {
  hoverSq = null;
  tipEl.classList.add('hidden');
  if (!focusSq) renderDetail();
}

function showTip(ev: PointerEvent, sq: string | null): void {
  if (quizOn || !sq || !analysis || analysis.fen !== currentFen()) {
    tipEl.classList.add('hidden');
    return;
  }
  const piece = analysis.pieces.find((p) => p.square === sq);
  if (!piece) {
    tipEl.classList.add('hidden');
    return;
  }
  tipEl.innerHTML = `<b>${cap(pieceName(piece.type))} ${piece.square}</b><br>
    Тактика ${piece.tactical} · ${dangerLevel(piece.tactical)}<br>
    Стратегия ${piece.strategic} · ${dangerLevel(piece.strategic)}<br>
    Защита ${piece.protection} · ${protectLevel(piece.protection)}`;
  tipEl.classList.remove('hidden');
  const pad = 14;
  const rect = tipEl.getBoundingClientRect();
  let x = ev.clientX + pad;
  let y = ev.clientY + pad;
  if (x + rect.width > window.innerWidth - 8) x = ev.clientX - rect.width - pad;
  if (y + rect.height > window.innerHeight - 8) y = ev.clientY - rect.height - pad;
  tipEl.style.left = `${Math.max(8, x)}px`;
  tipEl.style.top = `${Math.max(8, y)}px`;
}

function tryMove(from: string, to: string): void {
  const game = rebuild();
  const moves = game.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
  if (!moves.length) return;
  if (moves.some((m) => m.promotion)) {
    const piece = game.get(from as Square);
    promo = { from, to, color: piece?.color ?? 'w' };
    openPromo();
    return;
  }
  commit(from, to);
}

function openPromo(): void {
  promoPieces.replaceChildren();
  if (!promo) return;
  for (const type of ['q', 'r', 'b', 'n']) {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = pieceSvg(type, promo.color);
    b.setAttribute('aria-label', pieceName(type));
    b.addEventListener('click', () => {
      const pending = promo;
      promo = null;
      promoEl.classList.add('hidden');
      if (pending) commit(pending.from, pending.to, type);
    });
    promoPieces.append(b);
  }
  promoEl.classList.remove('hidden');
  promoEl.onclick = (ev) => {
    if (ev.target === promoEl) {
      promo = null;
      promoEl.classList.add('hidden');
    }
  };
}

function commit(from: string, to: string, promotion?: string): void {
  const game = rebuild();
  const mv = game.move({
    from: from as Square,
    to: to as Square,
    promotion,
  });
  if (!mv) return;
  line = line.slice(0, cursor);
  line.push({
    san: mv.san,
    from,
    to,
    promotion: mv.promotion,
    fen: game.fen(),
  });
  cursor = line.length;
  selected = null;
  focusSq = to;
  renderAll();
}

const PLAY_HINT =
  'Клик или перетаскивание — ход. Наведите на фигуру или щёлкните её: справа разложатся тактика, стратегия и защита.';
const QUIZ_HINT =
  'Нажимайте фигуры соперника — это ответы. Фигура с меткой «цель» под угрозой. Затем нажмите «Проверить».';
const KIDS_HINT =
  'Нажми фигуры, которые могут съесть цель. Потом «Проверить». «Подсказка» рисует стрелки.';

function syncQuiz(): void {
  document.body.classList.toggle('quiz-on', quizOn);
  quizToggle.setAttribute('aria-pressed', quizOn ? 'true' : 'false');
  quizPanel.hidden = !quizOn;
  boardHint.textContent = quizOn ? (quizLevel === 'kids' ? KIDS_HINT : QUIZ_HINT) : PLAY_HINT;
  if (!quizOn) {
    round = null;
    clearArrows();
    return;
  }
  const fen = currentFen();
  const stale =
    !round ||
    round.fen !== fen ||
    round.level !== quizLevel ||
    (quizLevel === 'normal' && round.horizon !== horizon);
  if (stale) {
    const prefer = preferTarget ?? PRESETS.find((p) => p.fen === fen)?.focus ?? null;
    const avoid = { avoid: lastQuizTarget };
    round = {
      fen,
      horizon,
      level: quizLevel,
      pool: quizLevel === 'kids' ? listKidsQuestions(fen, prefer, avoid) : listQuestions(fen, horizon, prefer, avoid),
      index: 0,
      guesses: new Set(),
      checked: false,
      grade: null,
      hinted: false,
    };
    preferTarget = null;
  }
  renderQuiz();
}

function renderQuiz(): void {
  quizPanel.replaceChildren();
  if (!round) return;
  appendLevelSwitch(quizPanel);
  quizPanel.append(para('quiz-score', `Счёт ${quizScore} · серия ${quizStreak}`));
  const kids = round.level === 'kids';
  const q = round.pool[round.index];
  if (!q) {
    quizPanel.append(para('quiz-ask', kids ? 'Здесь некого съесть.' : 'В этой позиции в выбранном горизонте нет фигуры под угрозой.'));
    quizPanel.append(para(
      'note',
      kids
        ? 'Нет пешки или фигуры без защиты, которую можно взять сразу.'
        : 'Нет ни прямого удара, ни вилки, связки, линейного удара, вскрытой атаки или матовой сети.',
    ));
    const actions = document.createElement('div');
    actions.className = 'quiz-actions';
    actions.append(actionButton(kids ? 'Давай задачу' : 'Задача из сборника', loadQuizPuzzle));
    quizPanel.append(actions);
    return;
  }
  lastQuizTarget = q.target;
  quizPanel.append(para('quiz-ask', kids ? 'Кто может съесть эту фигуру?' : 'Какие фигуры угрожают этой фигуре?'));
  quizPanel.append(para('quiz-target-name', `${pieceHeading(q.targetType, q.targetColor)} ${q.target}`));
  const note = round.checked
    ? kids
      ? 'Зелёным отмечены те, кто правда может съесть. Красным — лишние. Жёлтым — кого пропустили. Стрелка показывает, кто бьёт.'
      : 'Зелёным отмечены верные фигуры, красным — лишние, жёлтой рамкой — пропущенные. Сплошная стрелка бьёт сейчас, пунктир — угроза внутри горизонта.'
    : round.hinted
      ? 'Стрелки показывают, кто может съесть. Нажми эти фигуры и потом «Проверить».'
      : kids
        ? `Отмечено: ${round.guesses.size}. Можно выбрать несколько фигур.`
        : `Отмечено: ${round.guesses.size}. Можно выбрать несколько фигур соперника.`;
  quizPanel.append(para('note', note));
  const actions = document.createElement('div');
  actions.className = 'quiz-actions';
  const checkBtn = actionButton('Проверить', gradeRound);
  checkBtn.disabled = round.checked;
  actions.append(checkBtn);
  if (kids) {
    const hintBtn = actionButton('Подсказка', showHint);
    hintBtn.disabled = round.checked || round.hinted;
    actions.append(hintBtn);
  }
  actions.append(actionButton(kids ? 'Дальше' : 'Следующий вопрос', quizNext));
  quizPanel.append(actions);
  if (!round.checked || !round.grade) return;
  const g = round.grade;
  quizPanel.append(para(
    g.perfect ? 'quiz-summary ok' : 'quiz-summary bad',
    kids
      ? g.perfect
        ? 'Молодец!'
        : 'Почти! Вот кто может её съесть.'
      : g.perfect
        ? 'Верно. Все угрозы найдены.'
        : `Угадано ${g.correct.length} из ${q.sources.length}.`,
  ));
  const list = document.createElement('ul');
  list.className = 'quiz-result';
  const game = rebuild();
  for (const src of q.sources) {
    const hit = g.correct.includes(src.square);
    const line = kids ? kidsSourceText(src, hit) : `${sourceText(src)}${hit ? '' : ' · пропущено'}`;
    list.append(para('li', line));
    list.lastElementChild!.classList.add(hit ? 'ok' : 'miss');
  }
  for (const sq of g.wrong) {
    const piece = game.get(sq as Square);
    const name = piece ? `${cap(pieceName(piece.type))} ${sq}` : sq;
    const li = para('li', kids ? `${name} её не ест` : `${name} — не угрожает`);
    li.classList.add('bad');
    list.append(li);
  }
  quizPanel.append(list);
}

function appendLevelSwitch(parent: HTMLElement): void {
  const seg = document.createElement('div');
  seg.className = 'seg quiz-level';
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Сложность викторины');
  for (const item of [
    { id: 'kids' as const, label: 'Детский' },
    { id: 'normal' as const, label: 'Обычный' },
  ]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = item.label;
    btn.dataset.id = item.id;
    btn.setAttribute('aria-pressed', quizLevel === item.id ? 'true' : 'false');
    btn.addEventListener('click', () => setQuizLevel(item.id));
    seg.append(btn);
  }
  parent.append(seg);
}

function setQuizLevel(level: QuizLevel): void {
  if (quizLevel === level) return;
  quizLevel = level;
  writeQuizLevel(level);
  round = null;
  renderAll();
}

function showHint(): void {
  if (!round || round.level !== 'kids' || round.checked || round.hinted) return;
  round.hinted = true;
  renderQuiz();
  paintOverlays();
}

function guessSquare(sq: string): void {
  if (!round || round.checked) return;
  const q = round.pool[round.index];
  if (!q || sq === q.target) return;
  const piece = rebuild().get(sq as Square);
  if (!piece || piece.color === q.targetColor) return;
  if (round.guesses.has(sq)) round.guesses.delete(sq);
  else round.guesses.add(sq);
  renderQuiz();
  paintOverlays();
}

function gradeRound(): void {
  if (!round || round.checked) return;
  const q = round.pool[round.index];
  if (!q) return;
  const grade = gradeGuesses(q.sources, round.guesses);
  round.grade = grade;
  round.checked = true;
  if (grade.perfect) {
    quizScore += 1;
    quizStreak += 1;
  } else {
    quizStreak = 0;
  }
  renderQuiz();
  paintOverlays();
}

function quizNext(): void {
  if (round && round.index < round.pool.length - 1) {
    round.index += 1;
    round.guesses = new Set();
    round.checked = false;
    round.grade = null;
    round.hinted = false;
    renderQuiz();
    paintOverlays();
    return;
  }
  loadQuizPuzzle();
}

function loadQuizPuzzle(): void {
  const set = quizLevel === 'kids' ? KIDS_SET : QUIZ_SET;
  const fen = currentFen();
  const cursor = quizLevel === 'kids' ? kidsCursor : puzzleCursor;
  for (let i = 0; i < set.length; i++) {
    const item = set[(cursor + i) % set.length];
    const preset = presetById(item.id);
    if (preset.fen === fen) continue;
    const next = (cursor + i + 1) % set.length;
    if (quizLevel === 'kids') kidsCursor = next;
    else puzzleCursor = next;
    preferTarget = item.target;
    loadPreset(item.id);
    return;
  }
}

function paintQuizBoard(): void {
  const q = round?.pool[round.index];
  const grade = round?.checked ? round.grade : null;
  for (const cell of cells) {
    const name = cell.dataset.sq ?? '';
    cell.querySelector('.favorable')!.classList.remove('on');
    cell.querySelector('.dangerous')!.classList.remove('on');
    cell.querySelector('.cede')!.classList.remove('on');
    cell.querySelector('.bestframe')!.classList.remove('on');
    cell.querySelector('.ring')!.className = 'ring';
    cell.querySelector('.badge.danger')!.className = 'badge danger';
    cell.querySelector('.badge.prot')!.className = 'badge prot';
    cell.classList.remove('q-target', 'q-guess', 'q-ok', 'q-bad', 'q-miss', 'quiet-hint', 'capture-hint');
    if (!q) continue;
    if (name === q.target) cell.classList.add('q-target');
    if (!grade) {
      if (round?.guesses.has(name)) cell.classList.add('q-guess');
      continue;
    }
    if (grade.correct.includes(name)) cell.classList.add('q-ok');
    else if (grade.wrong.includes(name)) cell.classList.add('q-bad');
    else if (grade.missed.includes(name)) cell.classList.add('q-miss');
  }
  if (q && (grade || (round?.level === 'kids' && round.hinted))) drawArrows(q, grade ? 'grade' : 'hint');
  else clearArrows();
  if (analysis && analysis.fen === currentFen()) {
    const pct = winPercent(analysis.evalCp);
    const whiteShare = flipped ? 100 - pct : pct;
    evalFill.style.setProperty('--white', `${whiteShare}%`);
    evalLabel.textContent = analysis.mateForcedFor ? `мат ${analysis.mateInMoves}` : formatCp(analysis.evalCp);
  }
}

function clearQuizMarks(): void {
  for (const cell of cells) cell.classList.remove('q-target', 'q-guess', 'q-ok', 'q-bad', 'q-miss');
  clearArrows();
}

function drawArrows(q: ThreatQuestion, tone: 'grade' | 'hint'): void {
  clearArrows();
  const end = centerOf(q.target);
  const kids = round?.level === 'kids';
  for (const src of q.sources) {
    const start = centerOf(src.square);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const pad = 0.42;
    const soon = !kids && tone === 'grade' && !src.immediate;
    const color = tone === 'hint' ? '#f0c14a' : soon ? '#fbbf24' : '#4ade80';
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', (start.x + ux * pad).toFixed(3));
    line.setAttribute('y1', (start.y + uy * pad).toFixed(3));
    line.setAttribute('x2', (end.x - ux * pad).toFixed(3));
    line.setAttribute('y2', (end.y - uy * pad).toFixed(3));
    line.setAttribute('stroke', color);
    line.setAttribute('stroke-width', '0.08');
    line.setAttribute('stroke-linecap', 'round');
    if (soon) line.setAttribute('stroke-dasharray', '0.16 0.12');
    line.setAttribute('marker-end', soon ? 'url(#quiz-arrow-soon)' : tone === 'hint' ? 'url(#quiz-arrow-hint)' : 'url(#quiz-arrow-now)');
    arrows.append(line);
  }
}

function clearArrows(): void {
  arrows.replaceChildren(
    arrowMarker('quiz-arrow-now', '#4ade80'),
    arrowMarker('quiz-arrow-soon', '#fbbf24'),
    arrowMarker('quiz-arrow-hint', '#f0c14a'),
  );
}

function arrowMarker(id: string, color: string): SVGDefsElement {
  const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
  marker.setAttribute('id', id);
  marker.setAttribute('markerWidth', '0.34');
  marker.setAttribute('markerHeight', '0.34');
  marker.setAttribute('refX', '0.28');
  marker.setAttribute('refY', '0.17');
  marker.setAttribute('orient', 'auto');
  marker.setAttribute('markerUnits', 'userSpaceOnUse');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M0,0 L0.34,0.17 L0,0.34 Z');
  path.setAttribute('fill', color);
  marker.append(path);
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  defs.append(marker);
  return defs;
}

function centerOf(sq: string): { x: number; y: number } {
  const file = sq.charCodeAt(0) - 97;
  const rank = Number(sq[1]) - 1;
  const col = flipped ? 7 - file : file;
  const row = flipped ? rank : 7 - rank;
  return { x: col + 0.5, y: row + 0.5 };
}

function sourceText(src: ThreatSource): string {
  const when = src.immediate ? 'бьёт сейчас' : 'в горизонте';
  return `${cap(pieceName(src.type))} ${src.square} — ${src.reason}, ${when}`;
}

function kidsSourceText(src: ThreatSource, hit: boolean): string {
  const name = `${cap(pieceName(src.type))} ${src.square}`;
  return hit ? `${name} может её съесть` : `${name} тоже может её съесть`;
}

function pieceHeading(type: string, color: 'w' | 'b'): string {
  const fem = type === 'p' || type === 'r';
  const adj = color === 'w' ? (fem ? 'Белая' : 'Белый') : (fem ? 'Чёрная' : 'Чёрный');
  return `${adj} ${pieceName(type)}`;
}

function para(className: string, text: string): HTMLElement {
  const tag = className === 'li' ? 'li' : 'p';
  const node = document.createElement(tag);
  if (className !== 'li') node.className = className;
  node.textContent = text;
  return node;
}

function actionButton(label: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  return btn;
}

boot();
