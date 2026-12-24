// 名前や見出しの行割りと寸法、箱の名札。
import { graphemes } from './config.js';

const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
export function textWidth(text, font) { ctx.font = font; return ctx.measureText(text).width; }

/** 意味の切れ目（空白・中黒など）を優先し、なければ中央付近で2行に分ける */
function split(line, font) {
  const g = graphemes(line), soft = g.map((c, i) => i > 0 && i < g.length && (/\s/.test(c) || /[・、。,，&＆/／|｜~〜-]/.test(g[i - 1])));
  const useSoft = soft.some(Boolean);
  let best = null;
  for (let i = 1; i < g.length; i++) {
    if (useSoft && !soft[i]) continue;
    const a = g.slice(0, i).join('').trimEnd(), b = g.slice(i).join('').trimStart();
    if (!a || !b) continue;
    const w = Math.max(textWidth(a, font), textWidth(b, font));
    if (!best || w < best.w) best = { w, lines: [a, b] };
  }
  return best ? best.lines : [line];
}

/** 枠に収まる文字サイズと行割りを返す。まず縮小し、小さくなりすぎるときは2行にする。 */
export function layoutText(text, { family, weight = 700, size, maxW, minScale = 0.62, leading = 1.15 }) {
  const font = (s) => `${weight} ${s}px ${family}`;
  const fit = (lines) => Math.min(size, (size * maxW) / Math.max(1, ...lines.map((l) => textWidth(l, font(size)))));
  let lines = text.split('\n'), s = fit(lines);
  if (lines.length === 1 && s < size * minScale) {
    const two = split(text, font(size)), s2 = Math.min(fit(two), size * 0.72);
    if (s2 > s * 1.12) { lines = two; s = s2; }
  }
  const width = Math.max(...lines.map((l) => textWidth(l, font(s))));
  return { lines, size: s, font: font(s), width, lineHeight: s * leading, height: s * leading * lines.length };
}

/** 箱の名札。戻り値の w, h は箱の寸法と同じ単位。長い名前では面を広げる。 */
export function drawTag(label, name, style, maxW) {
  const S = 640, H0 = 0.52, inner = (w) => (w - 0.16) * S;
  let w = 0.92, L = layoutText(name, { family: style.displayFont, size: 0.25 * S, maxW: inner(w), minScale: 0.8, leading: 1.1 });
  if (L.size < 0.2 * S) { w = maxW; L = layoutText(name, { family: style.displayFont, size: 0.25 * S, maxW: inner(w), minScale: 0.6, leading: 1.1 }); }
  const lab = layoutText(label || ' ', { family: style.bodyFont, weight: 600, size: 0.105 * S, maxW: inner(w) });
  const hpx = Math.max(H0 * S, lab.height + L.height + 0.13 * S), c = document.createElement('canvas'); c.width = Math.round(w * S); c.height = Math.round(hpx);
  const g = c.getContext('2d'), W = c.width, H = c.height;
  g.beginPath(); g.roundRect(6, 6, W - 12, H - 12, 34); g.fillStyle = '#fbf0d6'; g.fill(); g.lineWidth = 7; g.strokeStyle = '#d3a24a'; g.stroke();
  g.beginPath(); g.arc(40, 40, 11, 0, 7); g.fillStyle = '#8c6428'; g.fill();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#6d4a22';
  const y0 = (H - lab.height - L.height) / 2; g.font = lab.font; g.fillText(label, W / 2, y0 + lab.height / 2);
  g.fillStyle = '#3c210c'; g.font = L.font; L.lines.forEach((t, i) => g.fillText(t, W / 2, y0 + lab.height + L.lineHeight * (i + 0.5)));
  return { canvas: c, w, h: H / S };
}
