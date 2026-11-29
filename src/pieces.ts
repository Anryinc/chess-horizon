/**
 * Cburnett piece set (Wikimedia Commons, CC BY-SA 3.0).
 * Fills and strokes are left exactly as drawn. The only markup change is one
 * HTML needs: XML self-closing tags are expanded, otherwise innerHTML nests
 * the eye, mane and crown inside the previous path and they never paint.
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

const VOID_SHAPE = 'path|circle|rect|ellipse|polygon|polyline|line|use';

function asPiece(raw: string, color: 'w' | 'b'): string {
  let svg = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  svg = svg.replace(/<\?xml[\s\S]*?\?>/gi, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '').trim();
  svg = svg.replace(
    new RegExp(`<(${VOID_SHAPE})\\b([^>]*?)\\s*/>`, 'gi'),
    '<$1$2></$1>',
  );
  svg = svg.replace(/<svg\b([^>]*)>/i, (_match, attrs: string) => {
    const width = /width="([\d.]+)"/.exec(attrs)?.[1] ?? '45';
    const height = /height="([\d.]+)"/.exec(attrs)?.[1] ?? '45';
    let rest = attrs.replace(/\s(?:width|height)="[^"]*"/g, '').replace(/\sclass="[^"]*"/g, '');
    if (!/\sviewBox=/.test(` ${rest}`)) rest += ` viewBox="0 0 ${width} ${height}"`;
    const tone = color === 'b' ? 'is-black' : 'is-white';
    return `<svg class="piece-svg ${tone}"${rest}>`;
  });
  return svg;
}

const READY: Record<string, Record<'w' | 'b', string>> = {};
for (const [type, colors] of Object.entries(SET)) {
  READY[type] = { w: asPiece(colors.w, 'w'), b: asPiece(colors.b, 'b') };
}

export function pieceSvg(type: string, color: 'w' | 'b'): string {
  return READY[type]?.[color] ?? READY.p[color];
}
