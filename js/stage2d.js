// 3D描画を使えない環境向けの簡易描画。操作と演出の順序は本編と同じ。
import { TREE, STAR_TOP, BOX, lerp, prog, smooth, clamp, rng, treeRadius, starIdle, starPath, project, solveShots, cameraPose, meteor, GIFTS, SLEIGH_Z, sleigh, giftAt } from './shots.js';
import { drawTag } from './lettering.js';

export class Stage2D {
  constructor(canvas, config, { reduced }) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.tm = config.timingMs; this.reduced = reduced; this.onBurst = () => {};
    this.moon = new Image(); this.moon.src = new URL('../assets/moon.jpg', import.meta.url).href;
    const r = rng(3); this.flakes = Array.from({ length: 170 }, () => [r(), r(), r()]); this.stars = Array.from({ length: 130 }, () => [r(), r() * 0.6, r()]);
    this.bulbs = Array.from({ length: 150 }, (_, i) => { const p = 1 - Math.pow(1 - (i + 0.5) / 150, 0.62), a = 2 * Math.PI * (TREE.turns * p + (i % 3) / 3); return { p, a, c: ['#ffcf70', '#ff6a55', '#ffe2a0', '#7fc4ff', '#ffcf70', '#8dffa8'][i % 6] }; });
    this.mouth = { x: 0, y: 0 }; this.star = { x: 0, y: 0, r: 0 }; this.gift = { x: 0, y: 0, w: 0, h: 0 }; this.fw = [];
  }
  async prepare() { try { await this.moon.decode(); } catch { /* 読めないときは月の光だけにする */ } }
  lower() { return false; }
  raise() { return false; }
  resize(w, h, dpr, final) { Object.assign(this, { w, h, final }); this.dpr = Math.min(dpr, 2); this.c.width = w * this.dpr; this.c.height = h * this.dpr; this.asp = w / h; this.shots = solveShots(this.asp, final); const e = (goal, a, b) => { for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (project(this.shots.C, this.asp, [m, 6.5, SLEIGH_Z])[0] < goal) a = m; else b = m; } return a; }; this.ext = [e(0, -60, 0) - 7.2, e(100, 0, 60) + 3.2]; }
  setTag(l, n, s) { this.tagArt = drawTag(l, n, s, BOX.w * 0.9); }
  reset() { this.from = null; this.fw = []; this.nextFw = null; }
  starTapped(v) { this.from = starIdle(v.now); }
  render(v) {
    const { g, w, h, tm } = this, { S, G, now } = v, st = tm.starTap, gt = tm.giftTap, pose = cameraPose(this.shots, v, tm);
    const P = (x, y, z) => { const s = project(pose, this.asp, [x, y, z]); return [(s[0] * w) / 100, (s[1] * h) / 100]; };
    const glow = (x, y, r, c, a) => { if (a <= 0 || r <= 0) return; const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, c); q.addColorStop(1, '#0000'); g.globalAlpha = clamp(a); g.globalCompositeOperation = 'lighter'; g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; };
    const poly = (p, c) => { g.beginPath(); p.forEach((q) => g.lineTo(...q)); g.closePath(); g.fillStyle = c; g.fill(); };
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const hz = clamp(P(0, 3, -90)[1], h * 0.2, h * 1.2), sky = g.createLinearGradient(0, 0, 0, hz); sky.addColorStop(0, '#040a1f'); sky.addColorStop(1, '#17458a'); g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.fillStyle = '#dbe9ff'; for (const [x, y, s] of this.stars) { g.globalAlpha = 0.3 + s * 0.6; g.fillRect(x * w, y * hz, 1 + s, 1 + s); } g.globalAlpha = 1;
    for (let i = 0; i < 3; i++) { const y = hz * (0.42 + i * 0.12) + Math.sin(now * 0.0002 + i) * 12, q = g.createLinearGradient(0, y - h * 0.22, 0, y); q.addColorStop(0, '#0000'); q.addColorStop(1, `rgba(60,225,70,${G > gt.frameSet ? 0.08 : 0.17})`); g.fillStyle = q; g.fillRect(0, y - h * 0.22, w, h * 0.22); }
    const m = [(this.final.moonX / 100) * w, (this.final.moonY / 100) * h]; const ma = S < 0 ? 0.25 : 1; glow(...m, h * 0.2, '#6f9fe8', 0.5 * ma); g.globalAlpha = ma; if (this.moon.naturalWidth) { const mr = h * 0.054; g.save(); g.beginPath(); g.arc(...m, mr, 0, 7); g.clip(); g.drawImage(this.moon, m[0] - mr, m[1] - mr, mr * 2, mr * 2); g.restore(); } g.globalAlpha = 1;
    const mt = this.reduced ? null : meteor(now);
    if (mt) {
      const at = (k) => [(lerp(mt.x0, mt.x1, k) * w) / 100, (lerp(mt.y0, mt.y1, k) * h) / 100], A = at(Math.max(0, mt.k - 0.55)), B = at(mt.k), q = g.createLinearGradient(...A, ...B), k = smooth(mt.k, 0, 0.12) * (1 - smooth(mt.k, 0.68, 1));
      q.addColorStop(0, '#9fd0ff00'); q.addColorStop(1, '#ffffff'); g.globalAlpha = k; g.strokeStyle = q; g.lineWidth = 2; g.beginPath(); g.moveTo(...A); g.lineTo(...B); g.stroke(); g.globalAlpha = 1; glow(...B, 9, '#dff0ff', k);
    }
    g.fillStyle = '#6d8fc9'; g.fillRect(0, hz, w, h); const sn = g.createLinearGradient(0, hz, 0, h); sn.addColorStop(0, '#24477f'); sn.addColorStop(1, '#8fb0e4'); g.fillStyle = sn; g.fillRect(0, hz, w, h);
    const r = rng(12); for (let i = 0; i < 46; i++) { const x = (r() - 0.5) * 90, z = -18 - r() * 40, s = 5 + r() * 5; if (Math.abs(x) < 3) continue; poly([P(x - s * 0.28, 0, z), P(x, s, z), P(x + s * 0.28, 0, z)], '#0d2a4d'); }

    const pos = S < 0 ? starIdle(now) : this.reduced ? (S < st.lift ? this.from : [0, STAR_TOP, 0]) : starPath(S, this.from, tm), sp = P(...pos), unit = Math.abs(P(0, 1, 0)[1] - P(0, 0, 0)[1]);
    const behind = S > st.lift && S < st.arrive - 100 && pos[2] < 0;
    const drawStar = () => { const cr = S < 0 ? 0 : Math.exp(-Math.pow((S - st.crown) / 350, 2)), R = unit * lerp(0.5, 0.75, smooth(S, st.lift, st.arrive)); glow(...sp, R * (3 + cr * 5), '#2dff4e', 0.9); g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5, q = i % 2 ? R * 0.42 : R; g.lineTo(sp[0] + Math.sin(a) * q, sp[1] - Math.cos(a) * q); } g.closePath(); g.fillStyle = '#6cf57a'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#1f9a3a'; g.stroke(); this.star = { x: sp[0], y: sp[1], r: R }; };
    this.fireworks(v, glow);
    if (behind) drawStar();
    poly([P(-0.35, 0, 0), P(-0.35, 1.6, 0), P(0.35, 1.6, 0), P(0.35, 0, 0)], '#3d2413');
    const lit = S < 0 ? 0 : prog(S, st.lift, st.arrive);
    for (let k = 0; k < 9; k++) { const u = k / 9, y = TREE.baseY + u * TREE.height, R = treeRadius(u) * 1.08; const p = []; for (let i = 0; i <= 12; i++) p.push(P(lerp(-R, R, i / 12), y - (i % 2 ? 0 : 0.28), 0.1)); p.push(P(0, Math.min(STAR_TOP - 0.3, y + TREE.height * 0.24), 0)); poly(p, `rgb(${12 + lit * 14},${54 + k * 5 + lit * 14},${36 + k * 2})`); }
    for (const b of this.bulbs) { if (Math.cos(b.a) < -0.1) continue; const R = treeRadius(b.p), q = P(Math.sin(b.a) * R, TREE.baseY + 0.2 + b.p * TREE.height, Math.cos(b.a) * R), on = S < 0 ? 0 : smooth(S - lerp(st.lift, st.arrive, b.p), 0, 120); g.beginPath(); g.arc(...q, unit * 0.055, 0, 7); g.fillStyle = on ? b.c : '#2b3b33'; g.fill(); if (on) glow(...q, unit * 0.32, b.c, 0.7); }

    // 箱はサンタが落とすまで置かれていない
    const at = GIFTS.map((_, i) => (S < 0 ? null : giftAt(i, S, tm, this.ext, this.reduced))), G0 = at[0] || { x: BOX.x, y: 0, z: BOX.z, scale: 1 }, q0 = G0.scale;
    const B = (x, y, z = 0.57) => { const c = Math.cos(BOX.ry), s = Math.sin(BOX.ry); return P(G0.x + (x * c + z * s) * q0, G0.y + y * q0, G0.z + (z * c - x * s) * q0); };
    const rect = (x0, y0, x1, y1, c, z) => poly([B(x0, y0, z), B(x1, y0, z), B(x1, y1, z), B(x0, y1, z)], c);
    for (const [i, x0, w0, h0, c, e] of [[1, 2.95, 0.72, 0.66, '#e4e9f3', '#b01024'], [2, 3.6, 0.92, 1.85, '#1d3690', '#dfe6f2'], [3, 4.75, 1.2, 1, '#b01c2a', '#f0b445']]) { const o = at[i]; if (!o) continue; const z = o.k === 1 ? 3.8 : o.z, x = x0 + o.x - GIFTS[i].x, W = w0 * o.scale, y = o.y, Hh = y + h0 * o.scale, n = 0.07 * o.scale; poly([P(x - W / 2, y, z), P(x + W / 2, y, z), P(x + W / 2, Hh, z), P(x - W / 2, Hh, z)], c); poly([P(x - n, y, z), P(x + n, y, z), P(x + n, Hh, z), P(x - n, Hh, z)], e); }
    const open = G < 0 ? 0 : smooth(G, 40, 350), leak = v.state === 'WAIT_GIFT' ? 0.5 + 0.5 * Math.sin(now * 0.0035) : 0, mouth = B(0, 0.85, 0);
    if (G >= 0 && G < gt.frameSet) { const k = open * (1 - smooth(G, gt.beamOff, gt.frameSet)), q = g.createLinearGradient(0, mouth[1], 0, mouth[1] - h * 0.6); q.addColorStop(0, `rgba(255,214,130,${0.8 * k})`); q.addColorStop(1, 'rgba(255,190,80,0)'); g.globalCompositeOperation = 'lighter'; poly([B(-0.6, 0.8), B(0.6, 0.8), [mouth[0] + h * 0.16, mouth[1] - h * 0.6], [mouth[0] - h * 0.16, mouth[1] - h * 0.6]], q); g.globalCompositeOperation = 'source-over'; }
    if (at[0]) {
    poly([B(-0.75, 0), B(-0.75, 0.8), B(-0.75, 0.8, -0.57), B(-0.75, 0, -0.57)], '#084d28'); rect(-0.75, 0, 0.75, 0.8, '#0b6a37'); rect(-0.1, 0, 0.1, 0.8, '#f0b445');
    const T = this.tagArt; if (T) { const a = B(-T.w / 2, 0.36 + T.h / 2), b = B(T.w / 2, 0.36 - T.h / 2); g.drawImage(T.canvas, a[0], a[1], b[0] - a[0], b[1] - a[1]); }
    glow(...mouth, unit * (1 + open * 2), '#ffc060', leak * 0.5 + open * 0.8);
    const fly = G < 0 ? 0 : clamp(G / 1200); if (fly < 1) { const o = B(0, 0.8), dx = -fly * w * 0.3, dy = -fly * h * 0.4 - leak * unit * 0.08; g.save(); g.globalAlpha = 1 - fly; g.translate(o[0] + dx, o[1] + dy); g.rotate(-fly * 5); const W = B(0.8, 0.8)[0] - B(-0.8, 0.8)[0], q = unit * 0.27; g.fillStyle = '#0e7a40'; g.fillRect(-W / 2, -q, W, q); g.fillStyle = '#f0b445'; g.fillRect(-W * 0.07, -q, W * 0.14, q); g.strokeStyle = '#f0b445'; g.lineWidth = unit * 0.09; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * unit * 0.24, -q - unit * 0.14, unit * 0.24, unit * 0.13, s * -0.4, 0, 7); g.stroke(); } g.restore(); }
    }
    this.drawSleigh(S, P, glow);
    const a = B(-0.85, 1.6), b = B(0.85, 0); this.gift = { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, w: b[0] - a[0], h: b[1] - a[1] };
    if (!behind) drawStar();
    if (v.state === 'WAIT_STAR') { const k = (now % 2300) / 2300; g.globalAlpha = 1 - k; g.strokeStyle = '#8dff95'; g.lineWidth = 2; g.beginPath(); g.arc(sp[0], sp[1], unit * (0.6 + k), 0, 7); g.stroke(); g.globalAlpha = 1; }
    this.mouth = { x: mouth[0], y: mouth[1] };
    g.fillStyle = '#fff'; for (const [x, y, s] of this.flakes) { g.globalAlpha = 0.35 + s * 0.5; g.beginPath(); g.arc(((x + now * 0.000012 * (0.5 + s) + Math.sin(now * 0.0006 + s * 30) * 0.01) % 1) * w, ((y + now * 0.00005 * (0.5 + s)) % 1) * h, 0.8 + s * s * 2.4, 0, 7); g.fill(); } g.globalAlpha = 1;
  }
  drawSleigh(S, P, glow) {
    const c = S < 0 || this.reduced ? null : sleigh(S, this.tm, this.ext); if (!c) return;
    const { g } = this, k = 1.15, o = P(c.x, c.y, c.z), u = Math.abs(P(c.x, c.y + 1, c.z)[1] - o[1]) * k;
    g.save(); g.translate(...o); g.rotate(-c.pitch * 0.55); g.scale(u, -u); g.lineCap = g.lineJoin = 'round';
    const line = (p, col, w) => { g.beginPath(); p.forEach((q) => g.lineTo(...q)); g.strokeStyle = col; g.lineWidth = w; g.stroke(); }, oval = (x, y, a, b, col, r = 0) => { g.beginPath(); g.ellipse(x, y, a, b, r, 0, 7); g.fillStyle = col; g.fill(); };
    line([[0.7, 0.95], [1.7, 0.75], [2.8, 0.75], [4.6, 0.75]], '#6b4226', 0.03);
    for (const [i, x] of [2.75, 4.45].entries()) {
      const w = S * 0.0115 + i * 1.6, y = 0.07 * Math.sin(w);
      for (const [lx, ph] of [[0.36, 0], [0.3, 0.5], [-0.36, 2.9], [-0.42, 3.4]]) { const q = 0.12 + 0.75 * Math.sin(w + ph), kx = x + lx + Math.sin(q) * 0.36, ky = y + 0.5 - Math.cos(q) * 0.36; line([[x + lx, y + 0.5], [kx, ky], [kx - 0.16, ky - 0.24]], '#7d4e2c', 0.09); }
      oval(x, y + 0.65, 0.52, 0.28, '#9a643a'); line([[x + 0.36, y + 0.72], [x + 0.62, y + 1.12]], '#9a643a', 0.24); oval(x + 0.76, y + 1.2, 0.22, 0.14, '#9a643a', -0.25);
      line([[x + 0.6, y + 1.3], [x + 0.5, y + 1.6], [x + 0.62, y + 1.95]], '#e0c294', 0.05); line([[x + 0.5, y + 1.6], [x + 0.72, y + 1.72]], '#e0c294', 0.04); oval(x + 0.98, y + 1.15, 0.07, 0.07, i ? '#ff3a28' : '#231a18');
    }
    oval(-0.78, 1.2, 0.42, 0.46, '#96633a');
    oval(0.12, 1.0, 0.38, 0.45, '#c8182e'); line([[0.12, 1.2], [0.34, 1.62 + 0.12 * Math.sin(S * 0.009)]], '#c8182e', 0.2); oval(0.15, 1.56, 0.23, 0.23, '#f0b894'); oval(0.22, 1.42, 0.2, 0.2, '#f6f7ff');
    g.beginPath(); g.moveTo(-0.1, 1.7); g.lineTo(0.36, 1.7); g.lineTo(-0.1, 2.16); g.fillStyle = '#c8182e'; g.fill(); line([[-0.1, 1.7], [0.36, 1.7]], '#f6f7ff', 0.11); oval(-0.1, 2.16, 0.08, 0.08, '#f6f7ff');
    g.beginPath(); g.moveTo(-1.25, 1.0); g.quadraticCurveTo(-1.32, 0.2, -0.75, 0.12); g.lineTo(0.75, 0.12); g.quadraticCurveTo(1.3, 0.2, 1.28, 0.78); g.quadraticCurveTo(1.05, 0.95, 0.92, 0.66); g.quadraticCurveTo(0.5, 0.42, -0.1, 0.5); g.quadraticCurveTo(-0.7, 0.6, -0.9, 1.05); g.closePath(); g.fillStyle = '#c3142a'; g.fill(); g.strokeStyle = '#f0b445'; g.lineWidth = 0.07; g.stroke();
    line([[-1.35, -0.22], [1.2, -0.22], [1.6, 0.02], [1.56, 0.32]], '#f0b445', 0.07); line([[-0.7, -0.2], [-0.66, 0.14]], '#f0b445', 0.06); line([[0.65, -0.2], [0.62, 0.14]], '#f0b445', 0.06);
    g.restore(); glow(o[0] + 5.43 * u, o[1] - 1.15 * u, u * 0.5, '#ff4030', 0.8);
  }
  fireworks(v, glow) {
    const { G } = v, gt = this.tm.giftTap; if (G < 0) return; this.nextFw ??= gt.firstLaunch;
    if (G >= this.nextFw) { const l = this.n = (this.n || 0) + 1; this.fw.push({ at: G, x: (l % 2 ? 0.1 + Math.random() * 0.14 : 0.76 + Math.random() * 0.14) * this.w, y: (0.38 + Math.random() * 0.14) * this.h, c: ['#ffcf70', '#ff6a5a', '#7dffa0', '#86d4ff', '#ff94c8', '#ffffff'][l % 6] }); this.nextFw = this.reduced ? Infinity : G + 1200 + Math.random() * 1000; }
    const fly = gt.firstBurst - gt.firstLaunch, { g } = this; this.fw = this.fw.filter((f) => G - f.at < fly + 1800); g.globalCompositeOperation = 'lighter';
    for (const f of this.fw) { const t = (G - f.at) / fly; g.fillStyle = f.c; if (t < 1) { g.fillRect(f.x - 1, lerp(this.h * 0.75, f.y, 1 - (1 - t) ** 2), 2.5, 14); continue; } if (!f.b) { f.b = 1; this.onBurst(); } const a = (G - f.at - fly) / 1000, R = this.h * 0.11 * (1 - Math.exp(-2.7 * a)); g.globalAlpha = clamp(1 - a / 1.8); for (let i = 0; i < 80; i++) { const q = i * 2.39996, r = R * Math.sqrt((i + 1) / 80); g.fillRect(f.x + Math.cos(q) * r, f.y + Math.sin(q) * r + a * a * 14, 2.2, 2.2); } g.globalAlpha = 1; }
    g.globalCompositeOperation = 'source-over';
  }
}
