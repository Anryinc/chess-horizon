/**
 * Cburnett piece set (Wikimedia Commons, CC BY-SA 3.0).
 * Pieces are images, not inline SVG. Android auto-dark recolors inline
 * fills (every black shape becomes white) and cannot restyle an <img>.
 * The drawing itself is unchanged, including eyes, manes and crown lines.
 */
import bB from './assets/pieces/bB.svg?raw';
import bK from './assets/pieces/bK.svg?raw';
import bN from './assets/pieces/bN.svg?raw';
import bP from './assets/pieces/bP.svg?raw';
import bQ from './assets/pieces/bQ.svg?raw';
import bR from './assets/pieces/bR.svg?raw';
import wB from './assets/pieces/wB.svg?raw';
import wK from './assets/pieces/wK.svg?raw';
import wN from './assets/pieces/wN.svg?raw';
import wP from './assets/pieces/wP.svg?raw';
import wQ from './assets/pieces/wQ.svg?raw';
import wR from './assets/pieces/wR.svg?raw';

const SET: Record<string, Record<'w' | 'b', string>> = {
  p: { w: wP, b: bP },
  n: { w: wN, b: bN },
  b: { w: wB, b: bB },
  r: { w: wR, b: bR },
  q: { w: wQ, b: bQ },
  k: { w: wK, b: bK },
};

function svgDocument(raw: string): string {
  let svg = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  svg = svg.replace(/<\?xml[\s\S]*?\?>/gi, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '').trim();
  svg = svg.replace(/<svg\b([^>]*)>/i, (_match, attrs: string) => {
    const width = /width="([\d.]+)"/.exec(attrs)?.[1] ?? '45';
    const height = /height="([\d.]+)"/.exec(attrs)?.[1] ?? '45';
    let rest = attrs;
    if (!/\sxmlns=/.test(` ${rest}`)) rest += ' xmlns="http://www.w3.org/2000/svg"';
    if (!/\sviewBox=/.test(` ${rest}`)) rest += ` viewBox="0 0 ${width} ${height}"`;
    return `<svg${rest}><style>svg{color-scheme:light only}</style>`;
  });
  return svg;
}

function asImg(raw: string): string {
  const href = `data:image/svg+xml,${encodeURIComponent(svgDocument(raw))}`;
  return `<img class="piece-img" alt="" draggable="false" src="${href}">`;
}

const READY: Record<string, Record<'w' | 'b', string>> = {};
for (const [type, colors] of Object.entries(SET)) {
  READY[type] = { w: asImg(colors.w), b: asImg(colors.b) };
}

export function pieceSvg(type: string, color: 'w' | 'b'): string {
  return READY[type]?.[color] ?? READY.p[color];
}
