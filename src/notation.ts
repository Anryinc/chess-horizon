const PIECE_RU: Record<string, string> = {
  p: 'пешка',
  n: 'конь',
  b: 'слон',
  r: 'ладья',
  q: 'ферзь',
  k: 'король',
};

export function pieceName(type: string): string {
  return PIECE_RU[type] ?? 'фигура';
}

export function sideName(color: 'w' | 'b'): string {
  return color === 'w' ? 'белые' : 'чёрные';
}

/** Short algebraic with Russian piece letters: Кf3, Ф:h5, Крe1, e8Ф. */
export function sanToRussian(san: string): string {
  return san
    .replaceAll('K', 'Кр')
    .replaceAll('Q', 'Ф')
    .replaceAll('R', 'Л')
    .replaceAll('B', 'С')
    .replaceAll('N', 'К')
    .replaceAll('x', ':');
}

export function dangerLevel(n: number): string {
  if (n >= 60) return 'высокая';
  if (n >= 25) return 'средняя';
  return 'низкая';
}

export function protectLevel(n: number): string {
  if (n >= 75) return 'надёжная';
  if (n >= 45) return 'достаточная';
  return 'слабая';
}

export function formatCp(cp: number): string {
  const pawns = cp / 100;
  const abs = Math.abs(pawns).toFixed(2);
  if (pawns > 0.004) return `+${abs}`;
  if (pawns < -0.004) return `−${abs}`;
  return '0.00';
}

export function movesWord(n: number): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return 'ход';
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return 'хода';
  return 'ходов';
}
