// Turns text into a QR code and draws it in a chosen style, as SVG and on a canvas.
// The shapes use the same sizes as the app (QrShapes.kt).

import { qrcode } from './vendor/qrcode-generator.js';
import { utf8 } from './qr-forms.js';

/** White modules kept around the code so that scanners can find it. */
export const QUIET = 4;
export const MODULE_SHAPES = ['SQUARE', 'ROUNDED', 'DOTS', 'CLASSY'];
export const EYE_SHAPES = ['SQUARE', 'ROUNDED', 'CIRCLE'];

const ALPHANUMERIC = /^[0-9A-Z $%*+\-./:]+$/;

/**
 * The modules of the code for [text], or null when it does not fit in one code.
 * Like the app: digits only and A-Z text use their compact modes, and text with
 * other letters is stored as UTF-8 and marked as such.
 */
export function makeMatrix(text, level = 'M') {
  if (text === '') return null;
  let mode;
  let data = text;
  if (/^[0-9]+$/.test(text)) mode = 'Numeric';
  else if (ALPHANUMERIC.test(text)) mode = 'Alphanumeric';
  else {
    const ascii = /^[\x00-\x7F]*$/.test(text);
    mode = ascii ? 'Byte' : 'Utf8Eci';
    // The library takes one character per byte.
    data = Array.from(utf8(text), (byte) => String.fromCharCode(byte)).join('');
  }
  const qr = qrcode(0, level);
  qr.addData(data, mode);
  try {
    qr.make();
  } catch {
    return null;
  }
  const size = qr.getModuleCount();
  const dark = new Uint8Array(size * size);
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) dark[r * size + c] = qr.isDark(r, c) ? 1 : 0;
  return { size, version: (size - 17) / 4, isDark: (r, c) => r >= 0 && c >= 0 && r < size && c < size && dark[r * size + c] === 1 };
}

// ------------------------------------------------------------ path building

const K = 0.5522847498;

const num = (value) => {
  const text = (Math.round(value * 1000) / 1000).toString();
  return text === '-0' ? '0' : text;
};

class Path {
  constructor() { this.parts = []; }
  move(x, y) { this.parts.push('M' + num(x) + ' ' + num(y)); }
  line(x, y) { this.parts.push('L' + num(x) + ' ' + num(y)); }
  cubic(a, b, c, d, x, y) { this.parts.push('C' + [a, b, c, d, x, y].map(num).join(' ')); }
  close() { this.parts.push('Z'); }
  toString() { return this.parts.join(''); }
}

/** A rectangle whose corners [tl, tr, br, bl] may each be rounded. */
function rounded(p, x, y, w, h, [tl, tr, br, bl]) {
  const limit = Math.min(w, h) / 2;
  [tl, tr, br, bl] = [tl, tr, br, bl].map((r) => Math.max(0, Math.min(r, limit)));
  p.move(x + tl, y);
  p.line(x + w - tr, y);
  if (tr > 0) p.cubic(x + w - tr + K * tr, y, x + w, y + tr - K * tr, x + w, y + tr);
  p.line(x + w, y + h - br);
  if (br > 0) p.cubic(x + w, y + h - br + K * br, x + w - br + K * br, y + h, x + w - br, y + h);
  p.line(x + bl, y + h);
  if (bl > 0) p.cubic(x + bl - K * bl, y + h, x, y + h - bl + K * bl, x, y + h - bl);
  p.line(x, y + tl);
  if (tl > 0) p.cubic(x, y + tl - K * tl, x + tl - K * tl, y, x + tl, y);
  p.close();
}

const all = (r) => [r, r, r, r];

function module(p, shape, x, y) {
  switch (shape) {
    case 'ROUNDED': return rounded(p, x, y, 1, 1, all(0.35));
    case 'DOTS': return rounded(p, x + 0.06, y + 0.06, 0.88, 0.88, all(0.44));
    case 'CLASSY': return rounded(p, x, y, 1, 1, [0.5, 0, 0.5, 0]);
    default: return rounded(p, x, y, 1, 1, all(0));
  }
}

const EYES = {
  SQUARE: { outer: 0, hole: 0, ball: 0 },
  ROUNDED: { outer: 2, hole: 1.2, ball: 0.8 },
  CIRCLE: { outer: 3.5, hole: 2.5, ball: 1.5 },
};

/** True inside one of the three big corner squares. */
export function inEye(size, r, c) {
  return (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
}

/**
 * The outlines of a styled code, in module units, with the quiet zone included.
 * modules and balls are filled normally; eyes (frames with a hole) with the even-odd rule.
 */
export function paths(matrix, style) {
  const { size } = matrix;
  const modules = new Path();
  const eyes = new Path();
  const balls = new Path();
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix.isDark(r, c) && !inEye(size, r, c)) module(modules, style.module, c + QUIET, r + QUIET);
    }
  }
  const look = EYES[style.eye] || EYES.SQUARE;
  for (const [r, c] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    const x = c + QUIET;
    const y = r + QUIET;
    rounded(eyes, x, y, 7, 7, all(look.outer));
    rounded(eyes, x + 1, y + 1, 5, 5, all(look.hole));
    rounded(balls, x + 2, y + 2, 3, 3, all(look.ball));
  }
  return { width: size + 2 * QUIET, modules: modules.toString(), eyes: eyes.toString(), balls: balls.toString() };
}

// ------------------------------------------------------------ output

const COLOUR = /^#[0-9a-f]{6}$/i;
const safeColour = (value, fallback) => (COLOUR.test(value) ? value.toLowerCase() : fallback);

/** A complete SVG file. */
export function svg(matrix, style) {
  const p = paths(matrix, style);
  const fg = safeColour(style.foreground, '#000000');
  const bg = safeColour(style.background, '#ffffff');
  const crisp = style.module === 'SQUARE' ? ' shape-rendering="crispEdges"' : '';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + p.width + ' ' + p.width + '" width="1024" height="1024">'
    + '<rect width="' + p.width + '" height="' + p.width + '" fill="' + bg + '"/>'
    + (p.modules ? '<path fill="' + fg + '"' + crisp + ' d="' + p.modules + '"/>' : '')
    + '<path fill="' + fg + '" fill-rule="evenodd" d="' + p.eyes + '"/>'
    + '<path fill="' + fg + '" d="' + p.balls + '"/>'
    + '</svg>';
}

/** Draws the code on [canvas] with whole pixels per module, about [target] pixels wide. */
export function draw(canvas, matrix, style, target = 1024) {
  const p = paths(matrix, style);
  const cell = Math.max(2, Math.round(target / p.width));
  canvas.width = p.width * cell;
  canvas.height = p.width * cell;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = safeColour(style.background, '#ffffff');
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(cell, 0, 0, cell, 0, 0);
  ctx.fillStyle = safeColour(style.foreground, '#000000');
  if (p.modules) ctx.fill(new Path2D(p.modules));
  ctx.fill(new Path2D(p.eyes), 'evenodd');
  ctx.fill(new Path2D(p.balls));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return canvas;
}

// ------------------------------------------------------------ colours

function luminance(hex) {
  const value = parseInt(hex.slice(1), 16);
  const channel = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((value >> 16) & 0xff) + 0.7152 * channel((value >> 8) & 0xff) + 0.0722 * channel(value & 0xff);
}

export function contrast(a, b) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** The same advice as the app gives, or null when the colours are fine. */
export function colourWarning(foreground, background) {
  const fg = safeColour(foreground, '#000000');
  const bg = safeColour(background, '#ffffff');
  if (contrast(fg, bg) < 3) return 'Low contrast: choose a darker code or a lighter background.';
  if (luminance(fg) > luminance(bg)) return 'Light code on a dark background does not work in some scanners.';
  return null;
}
