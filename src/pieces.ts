/**
 * Cburnett piece set (Wikimedia Commons, CC BY-SA 3.0).
 * White pieces are light with a dark stroke. Black pieces are filled black,
 * with a light rim added in CSS so they stay distinct on dark and tinted squares.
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

function asPiece(raw: string, color: 'w' | 'b'): string {
  let svg = raw.replace(/<\?xml[\s\S]*?\?>/gi, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '').trim();
  if (color === 'b') {
    // Light rim is in the markup. A CSS filter would repaint the whole
    // glyph cream in mobile WebKit.
    svg = svg
      .replace(/stroke:\s*#000000/gi, 'stroke:#f4efe6')
      .replace(/stroke:\s*#000\b/gi, 'stroke:#f4efe6')
      .replace(/stroke="#000000"/gi, 'stroke="#f4efe6"')
      .replace(/stroke="#000"/gi, 'stroke="#f4efe6"');
  }
  svg = svg.replace(/<svg\b([^>]*)>/i, (_match, attrs: string) => {
    const width = /width="([\d.]+)"/.exec(attrs)?.[1] ?? '45';
    const height = /height="([\d.]+)"/.exec(attrs)?.[1] ?? '45';
    let rest = attrs.replace(/\s(?:width|height)="[^"]*"/g, '').replace(/\sclass="[^"]*"/g, '');
    if (!/\sviewBox=/.test(rest)) rest += ` viewBox="0 0 ${width} ${height}"`;
    const tone = color === 'b' ? 'is-black' : 'is-white';
    return `<svg class="piece-svg ${tone}"${rest}>`;
  });
  // Repeat the fill as a presentation attribute. Some mobile engines ignore
  // a fill that only lives in a style attribute and paint currentColor instead.
  svg = svg.replace(/<(path|circle|polygon|ellipse)\b([^>]*?)>/gi, (full, tag: string, attrs: string) => {
    if (/\sfill=/.test(attrs)) return full;
    const fill = /fill:\s*(#[0-9a-fA-F]{3,8}|none)/.exec(attrs);
    if (!fill) return full;
    return `<${tag}${attrs} fill="${fill[1]}">`;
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
