/* Modo escuro gerado no build: cada cor escrita no CSS vira light-dark(original, versão escura).
   O papel da cor (fundo, texto ou borda) decide a versão escura. Para ajustar um caso à mão,
   escreva uma regra com [data-theme=dark] no seletor: essas regras não são alteradas. */
type Lch = { l: number; c: number; h: number; a: number };
interface Declaration { prop: string; value: string; parent?: { type: string; selector?: string; name?: string } }

const COLOR = /url\([^)]*\)|#[\da-f]{3,8}\b|rgba?\([\d\s.,%/]+\)|(?<![\w-])(?:white|black)(?![\w-])/gi;

function parse(text: string): Lch | null {
  let rgb: number[], a = 1;
  if (text.startsWith('#')) {
    let hex = text.slice(1);
    if (hex.length < 5) hex = [...hex].map(x => x + x).join('');
    if (hex.length !== 6 && hex.length !== 8) return null;
    rgb = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    if (hex.length === 8) a = parseInt(hex.slice(6), 16) / 255;
  } else if (/^rgb/i.test(text)) {
    if (text.includes('%')) return null;
    const n = text.match(/[\d.]+/g)!.map(Number);
    rgb = n.slice(0, 3).map(x => x / 255);
    a = n[3] ?? 1;
  } else rgb = text.toLowerCase() === 'white' ? [1, 1, 1] : [0, 0, 0];
  const [r, g, b] = rgb.map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4) as [number, number, number];
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, B = .0259040371 * l + .7827717662 * m - .808675766 * s;
  return { l: .2104542553 * l + .793617785 * m - .0040720468 * s, c: Math.hypot(A, B), h: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360, a };
}

const isNeutral = (x: Lch) => x.c < .05;
// Cores vivas e véus escuros transparentes ficam; o resto ganha um leve tom azulado, como a página.
const cool = (x: Lch): Lch => x.c < .006 ? { ...x, c: .006, h: 265 } : x;
const background = (x: Lch): Lch => x.c > .1 || x.a < 1 && x.l < .5 ? x
  : x.l >= .8 ? cool({ ...x, l: Math.min(.225 + (1 - x.l) * .9, .4), c: Math.min(x.c * 1.4, .07) })
  : x.l < .35 && isNeutral(x) ? cool({ ...x, l: .4 }) : x;
const text = (x: Lch): Lch => x.l >= .75 ? x : isNeutral(x) ? { ...x, l: Math.min(.95 - (x.l - .15) * .5, .95) } : { ...x, l: Math.max(x.l, .74) };
const border = (x: Lch): Lch => x.l >= .75 ? { ...x, l: .25 + (1 - x.l) * .9, c: Math.min(x.c, .06) } : isNeutral(x) && x.l < .45 ? { ...x, l: .88 } : x;

function role(prop: string): ((x: Lch) => Lch) | null {
  // Variáveis do CSS dizem o papel no nome: --x-soft, --x-line, --x-muted.
  if (/^background|^--.*(soft|surface)$/.test(prop)) return background;
  if (/^(color|fill|stroke|text-decoration|caret-color|--grey|--.*(muted|secondary)$)/.test(prop)) return text;
  // Sombras transparentes continuam escuras; contornos opacos seguem as bordas.
  if (prop === 'box-shadow') return x => x.a < 1 ? x : border(x);
  if (/^(border|outline|--.*(edge|line)$)/.test(prop)) return border;
  return null;
}

export function dark(prop: string, value: string): string {
  const convert = role(prop);
  if (!convert || value.includes('light-dark(')) return value;
  return value.replace(COLOR, original => {
    const x = original.startsWith('url') ? null : parse(original);
    if (!x) return original;
    const y = convert(x), n = (v: number) => +v.toFixed(3);
    return y === x ? original : `light-dark(${original},oklch(${n(y.l)} ${n(y.c)} ${n(y.h)}${y.a < 1 ? `/${n(y.a)}` : ''}))`;
  });
}

/** Plugin do PostCSS. */
export const darkMode = {
  postcssPlugin: 'modo-escuro',
  Declaration(d: Declaration) {
    if (d.parent?.selector?.includes('data-theme')) return;
    const value = dark(d.prop, d.value);
    if (value !== d.value) d.value = value;
  }
};
