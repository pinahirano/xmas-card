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

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
const NO_HEAD = /^[\sーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ、。，．！？!?,.:;)\]」』）】〉》…・’”'"]/u, OPEN = /[「『（(【〈《]$/;
/**
 * 文を、行を分けてよい単位にする。level 0: 助詞や送り仮名を前の語へつなぐ / 1: 語ごと / 2: 1文字ごと。
 * どの場合も、句読点や小さい仮名は行頭に置かない。
 */
function chunks(text, level) {
  const words = level === 2 ? graphemes(text) : segmenter ? [...segmenter.segment(text)].map((s) => s.segment) : text.split(/(?<=\s)/), out = [];
  for (const w of words) {
    const prev = out[out.length - 1], latin = level < 2 && /^[\w'’-]+$/.test(w) && /[\w'’-]$/.test(prev || '');
    if (prev !== undefined && (NO_HEAD.test(w) || OPEN.test(prev) || latin || (level === 0 && /^[\u3041-\u309f]/.test(w) && !/^[おご][\u4e00-\u9fff]/.test(w)) || (level === 1 && /^[\u3041-\u309f]{1,2}$/.test(w)))) out[out.length - 1] += w; else out.push(w);
  }
  return out;
}
/** units を k 個に分け、いちばん長い組が最短になる分け方を返す */
function balance(units, k, size) {
  const n = units.length; if (k >= n) return units.slice();
  const best = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(Infinity)), cut = best.map((r) => r.slice()); best[0][0] = 0;
  for (let j = 1; j <= k; j++) for (let e = j; e <= n; e++) for (let b = j - 1; b < e; b++) { const v = Math.max(best[j - 1][b], size(units.slice(b, e).join('').trim())); if (v < best[j][e] - 0.01) { best[j][e] = v; cut[j][e] = b; } }
  const out = []; for (let j = k, e = n; j > 0; j--) { const b = cut[j][e]; out.unshift(units.slice(b, e).join('')); e = b; }
  return out;
}
/** 本文を枠いっぱいに大きく割り付ける。文字が小さくなりすぎる長文は、順に見せる複数の場面に分ける。 */
export function layoutMessage(text, { family, weight = 500, maxW, maxH, max, min, leading = 1.28 }) {
  const memo = new Map(), em = (t) => { let v = memo.get(t); if (v === undefined) memo.set(t, v = textWidth(t, `${weight} 100px ${family}`) / 100); return v; };
  const page = (body, level) => {
    let best = null; const units = body.split('\n').map((t) => t.trim()).filter(Boolean).map((t) => chunks(t, level));
    for (let n = 1; n <= 6; n++) {
      const lines = units.flatMap((u) => balance(u, n, em).map((t) => t.trim()).filter(Boolean)), width = Math.max(...lines.map(em));
      const size = Math.min(max, maxW / width, maxH / (lines.length * leading));
      // 行を増やすのは、文字がはっきり大きくなるときだけ
      if (!best || size > best.size * 1.12) best = { lines, size, width: width * size };
    }
    const { lines, size, width } = best, lineHeight = size * leading;
    return { lines, size, width, lineHeight, height: lineHeight * lines.length, font: `${weight} ${size}px ${family}` };
  };
  // 十分な大きさになるまで、自然な区切りから順に試す
  const least = (q) => Math.min(...q.map((x) => x.size)), sentences = text.split(/(?<=[。．！？!?\n])/).filter((t) => t.trim());
  let pages = null;
  for (const level of [0, 1, 2]) for (let k = 1; k <= 4; k++) for (const units of k === 1 ? [[text]] : [sentences, chunks(text, level)]) {
    if (units.length < k) continue;
    const next = balance(units, k, (t) => em(t.replace(/\n/g, ''))).filter((t) => t.trim()).map((t) => page(t, level));
    if (!pages || least(next) > least(pages) * 1.05) pages = next;
    if (least(pages) >= min) return pages;
  }
  return pages;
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
