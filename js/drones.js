// ドローンショー: 文字の線の中心にLEDを等間隔に並べ、1機ずつ飛ばして隊列を組ませる。
// 3D表示と簡易表示のどちらでも、背景の上に重ねた1枚のキャンバスへ描く。
import { graphemes } from './config.js';
import { clamp, lerp, smooth, rng } from './shots.js';

const isEmoji = (c) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(c);
const isDense = (t) => /[\u3400-\u9fff\uac00-\ud7af]/.test(t);

/** 線画化（Zhang-Suen法）。mask は 0/1、周囲1画素は必ず0。 */
function thin(m, W) {
  let on = []; for (let i = 0; i < m.length; i++) if (m[i]) on.push(i);
  const D = [-W, -W + 1, 1, W + 1, W, W - 1, -1, -W - 1];
  for (let changed = true; changed;) {
    changed = false;
    for (const pass of [0, 1]) {
      const del = [];
      for (const i of on) {
        let b = 0, a = 0; for (let k = 0; k < 8; k++) { const p = m[i + D[k]]; b += p; if (!p && m[i + D[(k + 1) & 7]]) a++; }
        if (b < 2 || b > 6 || a !== 1) continue;
        const n = m[i - W], e = m[i + 1], s = m[i + W], w = m[i - 1];
        if (pass ? n * e * w || n * s * w : n * e * s || e * s * w) continue;
        del.push(i);
      }
      if (del.length) { changed = true; for (const i of del) m[i] = 0; on = on.filter((i) => m[i]); }
    }
  }
  return on;
}

/** 線画を端点と交点で区切ってたどり、各線の上に等間隔の点を置く */
function trace(m, W, on, gap) {
  const D = [1, W, -1, -W, W + 1, W - 1, -W + 1, -W - 1], near = (i) => D.map((d) => i + d).filter((j) => m[j]);
  const node = new Set(on.filter((i) => near(i).length !== 2)), used = new Set(), out = [], cell = new Map();
  const put = (x, y) => {
    const cx = Math.floor(x / gap), cy = Math.floor(y / gap);
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const q of cell.get((cx + a) + ',' + (cy + b)) || []) if (Math.hypot(q[0] - x, q[1] - y) < gap * 0.62) return;
    const k = cx + ',' + cy, p = [x, y]; cell.has(k) ? cell.get(k).push(p) : cell.set(k, [p]); out.push(p);
  };
  const lay = (path) => {
    const P = path.map((_, i) => { let x = 0, y = 0, n = 0; const r = Math.min(3, i, path.length - 1 - i); for (let k = i - r; k <= i + r; k++) { x += path[k] % W; y += (path[k] / W) | 0; n++; } return [x / n, y / n]; });
    const L = [0]; for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const len = L[L.length - 1], n = Math.max(1, Math.round(len / gap));
    for (let k = 0, j = 0; k <= n; k++) { const at = (len * k) / n; while (j < L.length - 2 && L[j + 1] < at) j++; const q = P[Math.min(j + 1, P.length - 1)], f = L[j + 1] > L[j] ? (at - L[j]) / (L[j + 1] - L[j]) : 0; put(lerp(P[j][0], q[0], f), lerp(P[j][1], q[1], f)); }
  };
  const walk = (a, b) => {
    const path = [a, b]; let prev = a, cur = b;
    while (!node.has(cur)) { used.add(cur); const nx = near(cur).find((j) => j !== prev && (node.has(j) || !used.has(j))); if (nx === undefined) break; prev = cur; cur = nx; path.push(cur); }
    return path;
  };
  const paths = [];
  for (const a of node) { const nb = near(a); if (!nb.length) paths.push([a]); for (const b of nb) if (node.has(b)) { if (a < b) paths.push([a, b]); } else if (!used.has(b)) paths.push(walk(a, b)); }
  for (const i of on) if (!node.has(i) && !used.has(i)) { used.add(i); const nb = near(i); if (nb.length) { const p = walk(i, nb[0]); p.push(i); paths.push(p); } }
  // 長い線から置き、交点まわりの短い線は間が空くときだけ足す
  paths.sort((a, b) => b.length - a.length).forEach(lay);
  return out;
}

const cache = new Map();
/** 文字 → 点の並び。座標は文字サイズを1とした、行の中心からの相対値 [x, y, 色|null] */
function dotsOf(line, family, weight, gapEm) {
  const key = [line, family, weight, gapEm.toFixed(3)].join('|'); if (cache.has(key)) return cache.get(key);
  const em = isDense(line) ? 100 : 72, c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), font = `${weight} ${em}px ${family}`;
  g.font = font; const width = g.measureText(line).width, pad = em * 0.4, W = Math.ceil(width + pad * 2), H = Math.ceil(em * 1.7);
  c.width = W; c.height = H;
  const parts = graphemes(line), emoji = parts.some(isEmoji), draw = (want) => {
    g.clearRect(0, 0, W, H); g.font = font; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    if (!emoji) { if (!want) g.fillText(line, pad, H / 2); } else { let s = ''; for (const p of parts) { if (isEmoji(p) === want) g.fillText(p, pad + g.measureText(s).width, H / 2); s += p; } }
    return g.getImageData(0, 0, W, H).data;
  };
  const out = [], push = (x, y, col) => out.push([(x - W / 2) / em, (y - H / 2) / em, col]), gap = gapEm * em;
  const d = draw(false), m = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (d[(y * W + x) * 4 + 3] > 110) m[y * W + x] = 1;
  // 点（iやjの点、句読点など）は線画化で消えることがあるので、消えたかたまりは中心に1点置く
  const full = m.slice(), on = thin(m, W), seen = new Uint8Array(W * H);
  for (let i = 0; i < full.length; i++) if (full[i] && !seen[i]) {
    let sx = 0, sy = 0, n = 0, kept = false; const q = [i]; seen[i] = 1;
    while (q.length) { const j = q.pop(); n++; sx += j % W; sy += (j / W) | 0; kept ||= !!m[j]; for (const o of [1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1]) if (full[j + o] && !seen[j + o]) { seen[j + o] = 1; q.push(j + o); } }
    if (!kept && n > 6) push(sx / n, sy / n, null);
  }
  for (const [x, y] of trace(m, W, on, gap)) push(x, y, null);
  if (emoji) {
    const e = draw(true), k = gap * 0.95;
    for (let y = k / 2, r = 0; y < H; y += k * 0.87, r++) for (let x = (r % 2 ? k : k / 2); x < W; x += k) {
      const i = ((y | 0) * W + (x | 0)) * 4; if (e[i + 3] < 130) continue;
      const v = [e[i], e[i + 1], e[i + 2]], top = Math.max(...v, 1); if (top < 60) continue;
      push(x, y, '#' + v.map((q) => Math.round((q / top) * 7) * 36).map((q) => q.toString(16).padStart(2, '0')).join(''));
    }
  }
  if (cache.size > 24) cache.clear(); cache.set(key, out); return out;
}

const sprites = new Map();
function sprite(color) {
  if (sprites.has(color)) return sprites.get(color);
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, '#ffffff'); r.addColorStop(0.08, '#ffffff'); r.addColorStop(0.19, color); r.addColorStop(0.27, color + '55'); r.addColorStop(0.55, color + '16'); r.addColorStop(1, color + '00');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); sprites.set(color, c); return c;
}

const ease = (k) => k * k * k * (k * (k * 6 - 15) + 10);

export class Drones {
  constructor(canvas, { reduced }) { this.canvas = canvas; this.g = canvas.getContext('2d'); this.reduced = reduced; this.sets = {}; this.dirty = false; }

  resize(w, h, dpr) { this.w = w; this.h = h; this.dpr = Math.min(dpr, 2); this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr); }

  /** L: layoutText の結果。cx, cy は中心（CSS px）。描けないときは false を返し、呼び出し側が通常の文字を出す。 */
  setText(key, L, family, weight, cx, cy, color) {
    try {
      const dense = L.lines.some(isDense), gap = clamp(L.size * (dense ? 0.052 : 0.076), dense ? 2 : 2.7, 9), pts = [];
      L.lines.forEach((t, i) => { for (const [x, y, col] of dotsOf(t, family, weight, gap / L.size)) pts.push([cx + x * L.size, cy + (i + 0.5 - L.lines.length / 2) * L.lineHeight + y * L.size, col]); });
      if (!pts.length) throw new Error('no dots');
      pts.sort((a, b) => a[0] - b[0]);
      const r = rng(pts.length + key.length * 97);
      this.sets[key] = { gap, color, dots: pts.map(([x, y, col]) => ({ x, y, col: col || color, a: r(), b: r(), c: r(), d: r() })) };
      return true;
    } catch (e) { console.warn('ドローンの隊列を作れないため、通常の文字で表示します。', e.message); delete this.sets[key]; return false; }
  }

  /**
   * 見せる順に並べた場面を、同じ機体で描き分ける。frames: [{ key, hold }]
   * 機数の少ない場面では、余った機体は消灯して待つ。
   */
  arrange(frames) {
    this.frames = frames; const sets = frames.map((f) => this.sets[f.key]), n = Math.max(0, ...sets.map((s) => s?.dots.length || 0)), { w, h } = this, r = rng(n + 5);
    this.fleet = []; if (!n) return;
    const spread = (set) => {
      const dots = set?.dots || [], m = dots.length, out = new Array(n).fill(null); if (!m) return null;
      dots.forEach((d, i) => { out[Math.floor(((i + 0.5) * n) / m)] = { x: d.x, y: d.y, col: d.col, gap: set.gap, lit: 1 }; });
      return out.map((q, i) => { if (q) return q; const d = dots[Math.min(m - 1, Math.floor((i * m) / n))]; return { x: d.x + (r() - 0.5) * w * 0.12, y: d.y - r() * h * 0.1, col: d.col, gap: set.gap, lit: 0 }; });
    };
    const P = sets.map(spread), any = P.find(Boolean), bw = Math.min(w * 0.86, h * 1.25), bh = h * 0.27, rows = Math.max(4, Math.round(Math.sqrt((n * bh) / bw))), cols = Math.ceil(n / rows);
    for (let i = 0; i < n; i++) {
      const c = Math.floor(i / rows), row = i % rows;
      this.fleet.push({ at: P.map((p) => (p ? p[i] : { ...any[i], lit: 0 })), a: r(), b: r(), c: r(), d: r(), gx: w / 2 + ((c + 0.5) / cols - 0.5) * bw, gy: h * 0.09 + ((row + 0.5) / rows) * bh + Math.sin((c / cols) * Math.PI * 2) * h * 0.018 });
    }
  }

  /** いまの場面 from から次の to へ、t(0〜1) まで進んだか */
  phase(G, tm) {
    const { morph } = tm.droneShow, F = this.frames, total = F.reduce((s, f) => s + f.hold + morph, 0);
    let c = Math.max(0, G - tm.giftTap.signature) % total, i = 0; while (i < F.length - 1 && c >= F[i].hold + morph) { c -= F[i].hold + morph; i++; }
    return { from: i, to: (i + 1) % F.length, t: clamp((c - F[i].hold) / morph) };
  }
  /** 見えている場面の番号と濃さ */
  showing(G, tm) { const { from, to, t } = this.phase(G, tm); return t < 0.5 ? { i: from, a: 1 - smooth(t, 0.25, 0.5) } : { i: to, a: smooth(t, 0.5, 0.75) }; }

  led(d, x, y, size, alpha, now, formed) {
    const g = this.g, s = size, wave = formed * Math.pow(Math.max(0, Math.sin(d.x * 0.009 + d.y * 0.004 - now * 0.0016)), 10);
    g.globalAlpha = clamp(alpha * (0.88 + 0.12 * Math.sin(now * 0.004 + d.a * 40)));
    g.drawImage(sprite(d.col), x - s / 2, y - s / 2, s, s);
    if (wave > 0.05) { g.globalAlpha = clamp(alpha * wave * 0.8); g.drawImage(sprite('#ffffff'), x - s * 0.5, y - s * 0.5, s, s); }
  }

  render(v, tm, mouth) {
    const { T, S, G, now } = v, { g, w, h, sets, reduced } = this, gt = tm.giftTap, scene = tm.scene.intro;
    const intro = sets.intro && S < 1300, show = G >= 0;
    if (!intro && !show && !this.dirty) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, w, h); this.dirty = !!(intro || show);
    g.globalCompositeOperation = 'lighter';
    const hover = (d, k) => [Math.sin(now * 0.0013 + d.a * 50) * k, Math.cos(now * 0.0011 + d.b * 50) * k];

    if (intro) for (const d of sets.intro.dots) {
      const size = sets.intro.gap * 3.5, jig = Math.min(0.7, sets.intro.gap * 0.12);
      if (reduced) { this.led(d, d.x, d.y, size, S < 0 ? smooth(T, 200, 900) : 1 - smooth(S, 0, 400), 0, 1); continue; }
      // 左右の空から飛来し、到着画面の表示時刻までに隊列を組む
      const k = ease(clamp((T - d.a * scene * 0.24) / (scene * 0.7))), side = d.x < w / 2 ? -1 : 1, arc = Math.sin(k * Math.PI);
      let x = lerp(w / 2 + side * w * (0.35 + d.b * 0.45), d.x, k), y = lerp(-h * 0.06 + d.c * h * 0.5, d.y, k) - arc * h * 0.05 * (d.d - 0.3), al = smooth(k, 0, 0.12);
      if (S >= 0) { const q = clamp((S - d.b * 320) / 950), e = q * q; x += (d.x - w / 2) * e * 0.9 + (d.a - 0.5) * w * 0.25 * e; y -= e * h * (0.35 + d.c * 0.35); al *= 1 - smooth(q, 0.45, 1); }
      if (al <= 0) continue; const [jx, jy] = hover(d, jig); this.led(d, x + jx, y + jy, size, al, now, k);
    }

    if (show && this.fleet) {
      const { from, to, t } = this.phase(G, tm), at = gt.signature;
      for (const d of this.fleet) {
        const A = d.at[from], B = d.at[to];
        if (reduced) {
          // 動きを抑える設定では、飛ばずにその場で入れ替わる
          const k = smooth(G, at - 420, at), out = 1 - smooth(t, 0, 0.5), into = smooth(t, 0.5, 1);
          if (A.lit && out > 0) this.led({ ...d, x: A.x, y: A.y, col: A.col }, A.x, A.y, A.gap * 3.5, k * out, 0, 1);
          if (B.lit && into > 0) this.led({ ...d, x: B.x, y: B.y, col: B.col }, B.x, B.y, B.gap * 3.5, k * into, 0, 1);
          continue;
        }
        // 箱から離陸 → 空で格子の隊列 → 見出し ⇄ 名前
        const age = G - 260 - d.a * Math.max(200, gt.frameSet - 1950); if (age <= 0) continue;
        const up = ease(clamp(age / 1250)), e = ease(clamp((G - (at - 1020 + d.b * 260)) / 740)), sw = Math.sin(up * Math.PI);
        const m = ease(clamp((t - d.b * 0.25) / 0.75)), arc = Math.sin(m * Math.PI);
        const tx = lerp(A.x, B.x, m) + arc * (d.a - 0.5) * w * 0.1, ty = lerp(A.y, B.y, m) + arc * (d.c - 0.5) * h * 0.12;
        const px = lerp(mouth.x, d.gx, up) + Math.sin(d.c * 6.28 + age * 0.004) * w * 0.035 * sw, py = lerp(mouth.y, d.gy, up) - sw * h * 0.05 * d.d;
        const gap = lerp(A.gap, B.gap, m), size = gap * 3.5, [jx, jy] = hover(d, Math.min(0.7, gap * 0.12) * (1 + (1 - e) * 1.5 + arc));
        const x = lerp(px, tx, e) + jx, y = lerp(py, ty, e) + Math.sin(e * Math.PI) * h * 0.03 * (d.c - 0.5) + jy;
        const lit = lerp(1, lerp(A.lit, B.lit, m), e), al = smooth(age, 0, 220) * lerp(0.8, 1, e) * lit, s = lerp(Math.max(size * 0.85, 8), size, e), formed = e * (1 - arc);
        if (al < 0.01) continue;
        if (A.col === B.col) { this.led({ a: d.a, x: lerp(A.x, B.x, m), y: lerp(A.y, B.y, m), col: A.col }, x, y, s, al, now, formed); continue; }
        if (m < 1) this.led({ a: d.a, x: A.x, y: A.y, col: A.col }, x, y, s, al * (1 - m), now, formed);
        if (m > 0) this.led({ a: d.a, x: B.x, y: B.y, col: B.col }, x, y, s, al * m, now, formed);
      }
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
}
