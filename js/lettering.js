// 名前や見出しの行割りと寸法、署名の描画と粒の目標点、箱の名札。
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

/**
 * 署名を描き、同じ画素から粒の目標点を取り出す。
 * cx, cy は画面上の中心（CSS px）。粒と最終文字はこの1つの計算結果を共有する。
 */
export function drawSignature(canvas, L, cx, cy, dpr, gold) {
  const pad = Math.ceil(L.size * 0.6), w = Math.ceil(L.width + pad * 2), h = Math.ceil(L.height + pad * 2);
  const left = cx - w / 2, top = cy - h / 2;
  canvas.width = Math.ceil(w * dpr); canvas.height = Math.ceil(h * dpr);
  Object.assign(canvas.style, { width: canvas.width / dpr + 'px', height: canvas.height / dpr + 'px', transform: `translate(${left}px,${top}px)` });
  const each = (g, fn) => L.lines.forEach((t, i) => fn(t, w / 2, pad + L.lineHeight * (i + 0.5)));
  const setup = (g) => { g.font = L.font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; };

  const g = canvas.getContext('2d'); g.scale(dpr, dpr); setup(g);
  g.save(); g.shadowColor = '#ff9d2ecc'; g.shadowBlur = L.size * 0.32 * dpr; g.fillStyle = '#e8932c'; each(g, (t, x, y) => g.fillText(t, x, y)); g.restore();
  g.lineWidth = Math.max(1.5, L.size * 0.045); g.strokeStyle = '#4a2a0a'; each(g, (t, x, y) => g.strokeText(t, x, y));
  each(g, (t, x, y) => {
    const f = g.createLinearGradient(0, y - L.size * 0.46, 0, y + L.size * 0.46);
    f.addColorStop(0, '#fff8dc'); f.addColorStop(0.45, '#ffe7a3'); f.addColorStop(1, gold); g.fillStyle = f; g.fillText(t, x, y);
  });

  // 粒の目標点
  try {
    const k = Math.min(2, Math.max(1, 420 / w)), m = document.createElement('canvas'); m.width = Math.ceil(w * k); m.height = Math.ceil(h * k);
    const q = m.getContext('2d', { willReadFrequently: true }); q.scale(k, k); setup(q); q.fillStyle = '#fff'; each(q, (t, x, y) => q.fillText(t, x, y));
    const d = q.getImageData(0, 0, m.width, m.height).data; let area = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 120) area++;
    if (!area) throw new Error('empty mask');
    const want = Math.min(4000, Math.max(1500, area / (k * k) / 3.2)), step = Math.max(0.5, Math.sqrt(area / want)), pts = [];
    for (let y = step / 2; y < m.height; y += step) for (let x = step / 2; x < m.width; x += step) if (d[((y | 0) * m.width + (x | 0)) * 4 + 3] > 120) pts.push(left + x / k, top + y / k);
    // 発生順が左から右へ偏らないよう混ぜる
    for (let i = pts.length / 2 - 1, s = 1; i > 0; i--) { s = (s * 48271) % 2147483647; const j = s % (i + 1); for (const o of [0, 1]) [pts[i * 2 + o], pts[j * 2 + o]] = [pts[j * 2 + o], pts[i * 2 + o]]; }
    return { points: Float32Array.from(pts), size: step / k };
  } catch {
    // 字形を取り出せないときは、署名の位置へ集めてから実文字へつなぐ
    const pts = []; for (let i = 0; i < 1500; i++) { const a = i * 2.39996, r = Math.sqrt(i / 1500); pts.push(cx + Math.cos(a) * r * L.width * 0.5, cy + Math.sin(a) * r * L.height * 0.35); }
    return { points: Float32Array.from(pts), size: 2 };
  }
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
