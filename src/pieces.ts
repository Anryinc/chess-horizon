/** Original geometric pieces. White keeps a dark outline, black a light rim, so both read on either square. */

const SHAPES: Record<string, string> = {
  p: `
    <path d="M23 7.2c-3.2 0-5.6 2.4-5.6 5.3 0 1.6 1.1 3.3 2.3 4.3-2 .8-3.4 2.3-3.4 4.2 0 2 1.5 3.6 3.6 4.2-.7 2.4-2.4 6.6-3.7 12.3h13.6c-1.3-5.7-3-9.9-3.7-12.3 2.1-.6 3.6-2.2 3.6-4.2 0-1.9-1.4-3.4-3.4-4.2 1.2-1 2.3-2.7 2.3-4.3 0-2.9-2.4-5.3-5.6-5.3z"/>
  `,
  r: `
    <path d="M12.5 38.6h21v-3H12.5z"/>
    <path d="M15 35.6h16l-1.5-15.4h-13z"/>
    <path d="M12.2 20.2h21.6v-4.4h-4.4V19h-3.2v-3.2h-6.4V19h-3.2v-3.2h-4.4z"/>
  `,
  n: `
    <path d="M15 38.6h17.2v-2.6c0-.8-2.2-1.4-3.8-2 3.4-1.4 6.6-4 7.4-7.6.7-2.8 0-5.2-1.6-6.8l2.4-4.4-3.2 1c-.6-2.8-2.8-5.6-6-6.4-2.2-.6-4.2 0-5.4 1.4-2 2.2-2 5-1 7l-5.4 4.4 2.8 2.2c-2.4 1.6-3.6 4-3.2 6.8.3 2.2.8 4.2 1.4 5.8-1 .4-2 .8-2 1.6v2.6z"/>
    <circle cx="18.2" cy="16.6" r="1.15" fill="EYE" stroke="none"/>
  `,
  b: `
    <circle cx="23" cy="8.2" r="2.15"/>
    <path d="M23 11.2c-5.6 3.6-8.4 8.4-7.6 15.2.2 1.6 1.5 2.6 3.2 2.8h8.8c1.7-.2 3-1.2 3.2-2.8.8-6.8-2-11.6-7.6-15.2z"/>
    <path d="M23 16.2v7.2" fill="none"/>
    <path d="M15.2 32.4h15.6l1.2 2.4H14z"/>
    <path d="M12.8 38.6h20.4v-3.1H12.8z"/>
  `,
  q: `
    <path d="M12.2 38.6h21.6v-3H12.2z"/>
    <path d="M14.4 35.6h17.2L29.2 22l4.6-6.4-5.4 3.4L23 8.8l-5.4 10.2-5.4-3.4 4.6 6.4z"/>
    <circle cx="10.6" cy="14.6" r="1.7"/>
    <circle cx="23" cy="8.2" r="1.9"/>
    <circle cx="35.4" cy="14.6" r="1.7"/>
  `,
  k: `
    <path d="M21.2 4.4h3.6V7.6h3.2v3.2h-3.2v3.2h-3.6v-3.2H18V7.6h3.2z"/>
    <path d="M12.6 38.6h20.8v-3H12.6z"/>
    <path d="M15.4 35.6h15.2l-1.5-8.2c3.2-1.2 5.2-3.8 5.2-6.8 0-4.4-3.8-7.4-8.3-7.4s-8.3 3-8.3 7.4c0 3 2 5.6 5.2 6.8z"/>
  `,
};

export function pieceSvg(type: string, color: 'w' | 'b'): string {
  const fill = color === 'w' ? '#fbf7f0' : '#1b1714';
  const ink = color === 'w' ? '#2a2118' : '#f6efe2';
  const shape = (SHAPES[type] ?? SHAPES.p).replaceAll('fill="EYE"', `fill="${ink}"`);
  return `<svg viewBox="0 0 46 46" class="piece-svg" aria-hidden="true">
    <g fill="${fill}" stroke="${ink}" stroke-width="1.55" stroke-linejoin="round" stroke-linecap="round">${shape}</g>
  </svg>`;
}
