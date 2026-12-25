// 空間の寸法、星の軌道、カメラの構図計算。描画ライブラリには依存しない。
export const TREE = { baseY: 0.95, height: 9.4, radius: 3.45, clearance: 0.6, turns: 3.25 };
export const STAR_TOP = TREE.baseY + TREE.height + 0.5;
export const STAR_REST = [-0.8, 1.05, 4.75];
export const BOX = { x: 1.4, y: 0, z: 4.2, w: 1.5, h: 1.05, d: 1.15, ry: -0.24 };
/** 箱の置き場所。0 は緑色の箱。サンタが左から順に落としていく。 */
export const GIFTS = [{ x: BOX.x, z: BOX.z, ry: BOX.ry }, { x: 2.95, z: 4.35, ry: 0.3 }, { x: 3.6, z: 3.15, ry: -0.2 }, { x: 4.75, z: 3.95, ry: 0.24 }];
export const SLEIGH_Z = 4.7, FALL = 820;
export const FOV = 36;
const TAN = Math.tan((FOV * Math.PI) / 360);

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const prog = (t, a, b) => clamp((t - a) / (b - a));
export const smooth = (t, a = 0, b = 1) => { const k = prog(t, a, b); return k * k * (3 - 2 * k); };
export const smoother = (t, a = 0, b = 1) => { const k = prog(t, a, b); return k * k * k * (k * (k * 6 - 15) + 10); };
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const treeRadius = (u) => TREE.radius * Math.pow(Math.max(0, 1 - u), 0.85);

/** 星の軌道。u=0 が下端、1 が頂点。手前は +Z。 */
export function orbit(u) {
  const r = (TREE.radius + TREE.clearance) * Math.pow(Math.max(0, 1 - u), 0.85);
  const a = 2 * Math.PI * TREE.turns * u;
  return [r * Math.sin(a), TREE.baseY + u * TREE.height + lerp(0.15, 0.5, u), r * Math.cos(a)];
}

export const starIdle = (now) => [STAR_REST[0], STAR_REST[1] + 0.13 * Math.sin(now * 0.0019), STAR_REST[2]];

/** 星の操作から s ミリ秒後の位置。from は押した瞬間の位置。 */
export function starPath(s, from, tm) {
  const { lift, arrive } = tm.starTap;
  const u = prog(s, lift, arrive);
  if (s <= lift) return [from[0], from[1] + 0.18 * smooth(s, 0, lift), from[2]];
  const o = orbit(u);
  const k = smooth(s, lift, lift + (arrive - lift) * 0.2);
  // 初動は外へふくらませ、緑色の箱の右側を回って木の裏へ入る
  const bell = Math.sin(Math.PI * prog(s, lift, lift + (arrive - lift) * 0.27));
  const r = Math.hypot(o[0], o[2]) || 1;
  return [
    lerp(from[0], o[0], k) + (o[0] / r) * bell * 1.7,
    lerp(from[1] + 0.18, o[1], k) + bell * 0.75,
    lerp(from[2], o[2], k) + (o[2] / r) * bell * 1.7,
  ];
}

/* ---------- サンタ ----------
   画面外から近づき、箱の上をゆっくり進みながら落とし、速度を上げて画面外へ去る。
   ext = [入る側の x, 去る側の x]（画面の外）。 */
const ZONE = [-0.3, 4.1];
const zone = (tm) => { const { santa, santaGone } = tm.starTap, L = santaGone - santa; return [santa + L * 0.32, santa + L * 0.68]; };
export function sleigh(s, tm, ext) {
  const { santa, santaGone } = tm.starTap; if (s < santa || s >= santaGone) return null;
  const at = (t) => {
    const [a, b] = zone(tm), v = (ZONE[1] - ZONE[0]) / (b - a);
    if (t < a) { const q = a - t, L = a - santa; return [ZONE[0] - v * q - (ZONE[0] - ext[0] - v * L) * (q / L) ** 2, 5.2 + 2.2 * (q / L) ** 2]; }
    if (t > b) { const q = t - b, L = santaGone - b; return [ZONE[1] + v * q + (ext[1] - ZONE[1] - v * L) * (q / L) ** 2, 5.2 + 4 * (q / L) ** 2]; }
    return [ZONE[0] + v * (t - a), 5.2];
  };
  const p = at(s), q = at(s + 20);
  return { x: p[0], y: p[1] + 0.1 * Math.sin((s - santa) * 0.0042), z: SLEIGH_Z, pitch: Math.atan2(q[1] - p[1], q[0] - p[0]) };
}
/** 箱 i を手放す時刻 */
export function dropAt(i, tm) { const [a, b] = zone(tm); return lerp(a, b, clamp((GIFTS[i].x - 1.25 - ZONE[0]) / (ZONE[1] - ZONE[0]))); }
/** 箱 i の様子。null は見えない、k は落下の進み（0: ソリの上、1: 着地後）。age は着地からの時間。 */
export function giftAt(i, s, tm, ext, reduced) {
  const g = GIFTS[i];
  if (reduced) return s < tm.starTap.santa ? null : { x: g.x, y: 0, z: g.z, k: 1, scale: 1, spin: 0, squash: 0, age: 1e6 };
  if (s < tm.starTap.santa) return null;
  const t0 = dropAt(i, tm), slot = [[-0.35, 0.95, 0.16], [-0.3, 0.95, -0.18], [-1.0, 1.0, -0.16], [-1.0, 1.05, 0.18]][i];
  const on = (t) => { const c = sleigh(t, tm, ext); return [c.x + slot[0] * 1.15, c.y + slot[1] * 1.15, c.z + slot[2] * 1.15]; };
  if (s < t0) { const [x, y, z] = on(s); return { x, y, z, k: 0, scale: 0.36, spin: 0, squash: 0, age: -1 }; }
  const o = on(t0), k = clamp((s - t0) / FALL), age = s - t0 - FALL;
  if (k < 1) return { x: lerp(o[0], g.x, 1 - (1 - k) ** 1.3), y: o[1] + 1.1 * k - (o[1] + 1.1) * k * k, z: lerp(o[2], g.z, smooth(k)), k, scale: lerp(0.36, 1, smooth(k, 0, 0.75)), spin: (1 - k) ** 1.4 * (i % 2 ? -2.4 : 2.4), squash: 0, age };
  const b = clamp(age / 260), c = clamp((age - 260) / 160);
  return { x: g.x, y: b < 1 ? 0.95 * b * (1 - b) : 0.22 * c * (1 - c), z: g.z, k: 1, scale: 1, spin: 0, squash: 0.16 * Math.exp(-age / 70) * Math.cos(age / 45), age };
}

/* ---------- カメラ ----------
   姿勢は { az: 木の周りの方位, d: 木からの距離, h: 高さ, yaw, pitch }。
   ロールを持たないので、どの場面でも水平が保たれる。 */
export function basis(p) {
  const a = p.az + p.yaw, c = Math.cos(p.pitch), s = Math.sin(p.pitch);
  return {
    pos: [p.d * Math.sin(p.az), p.h, p.d * Math.cos(p.az)],
    f: [-Math.sin(a) * c, s, -Math.cos(a) * c],
    r: [Math.cos(a), 0, -Math.sin(a)],
    u: [Math.sin(a) * s, c, Math.cos(a) * s],
  };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function project(p, aspect, q) {
  const b = basis(p), v = [q[0] - b.pos[0], q[1] - b.pos[1], q[2] - b.pos[2]];
  const z = Math.max(0.05, dot(v, b.f));
  return [50 + (50 * dot(v, b.r)) / (z * TAN * aspect), 50 - (50 * dot(v, b.u)) / (z * TAN)];
}
/** 画面上の％座標が、カメラから dist 離れた所で指す位置 */
export function unproject(p, aspect, x, y, dist) {
  const b = basis(p), i = ((x - 50) / 50) * TAN * aspect, j = ((50 - y) / 50) * TAN;
  return [0, 1, 2].map((k) => b.pos[k] + dist * (b.f[k] + b.r[k] * i + b.u[k] * j));
}

/** 目標の画面座標に合う距離と向きを最小二乗で求める */
function solve(start, aspect, goals) {
  const p = { yaw: 0, pitch: 0, ...start };
  const keys = ['d', 'yaw', 'pitch'];
  const err = (q) => {
    const e = [];
    for (const g of goals) {
      if (g.width != null) { e.push((project(q, aspect, g.b)[0] - project(q, aspect, g.a)[0] - g.width) * 2); continue; }
      const s = project(q, aspect, g.p);
      if (g.x != null) e.push((s[0] - g.x) * aspect * (g.w ?? 1));
      if (g.y != null) e.push((s[1] - g.y) * (g.w ?? 1));
    }
    return e;
  };
  const sum = (e) => e.reduce((a, x) => a + x * x, 0);
  let mu = 1e-2, e0 = err(p), c0 = sum(e0);
  for (let n = 0; n < 80; n++) {
    const J = keys.map((k) => { const h = k === 'd' ? 1e-3 : 1e-5; const e1 = err({ ...p, [k]: p[k] + h }); return e1.map((x, i) => (x - e0[i]) / h); });
    const A = J.map((a) => J.map((b) => a.reduce((s, x, i) => s + x * b[i], 0)));
    const g = J.map((a) => a.reduce((s, x, i) => s + x * e0[i], 0));
    const M = A.map((r, i) => [...r.map((x, j) => (i === j ? x * (1 + mu) + 1e-9 : x)), -g[i]]);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (j !== i) { const f = M[j][i] / M[i][i]; for (let k = i; k < 4; k++) M[j][k] -= f * M[i][k]; }
    const q = { ...p };
    keys.forEach((k, i) => { q[k] += M[i][3] / M[i][i]; });
    q.d = clamp(q.d, 7, 90);
    const e1 = err(q), c1 = sum(e1);
    if (c1 < c0) { const done = c0 - c1 < 1e-7; Object.assign(p, q); e0 = e1; c0 = c1; mu *= 0.4; if (done) break; } else mu *= 6;
    if (mu > 1e9) break;
  }
  return p;
}

/** 画面比と、文字・パネルの配置結果から、各場面の構図を決める */
export function solveShots(aspect, final) {
  const narrow = aspect < 1;
  // 木の横幅が画面に収まるよう、縦画面では高さの目標を下げる
  const maxH = 92 * aspect / 0.76;
  const tree = (top, root, az, h, x = 50) => {
    const span = Math.min(root - top, maxH), cy = (root + top) / 2 + (root - top - span) * 0.18;
    return solve({ az, h, d: 24 }, aspect, [
      { p: [0, STAR_TOP, 0], x, y: cy - span / 2 }, { p: [0, 0, 0], x, y: cy + span / 2 },
    ]);
  };
  const boxC = [BOX.x, BOX.h * 0.55, BOX.z];
  const cs = Math.cos(BOX.ry), sn = Math.sin(BOX.ry);
  const corner = (sx, sz) => [BOX.x + (sx * BOX.w * cs + sz * BOX.d * sn) / 2, 0.5, BOX.z + (-sx * BOX.w * sn + sz * BOX.d * cs) / 2];
  const A = tree(15, 76, 0.42, 4.6);
  const B = solve({ az: 0, h: 2.7, d: 18 }, aspect, narrow
    ? [{ p: STAR_REST, x: 38, y: 71 }, { p: boxC, x: 83, y: 71 }]
    : [{ p: STAR_REST, x: 46, y: 76 }, { p: boxC, x: 62, y: 74 }]);
  const D = tree(17, 94, -0.05, 2.9);
  // サンタが通る場面。4つの箱が落ちる右手前まで見えるよう、少し引いて右へ寄せる
  const cSpan = narrow ? 0.8 * maxH : 71, C = tree(narrow ? 52 - cSpan * 0.55 : 14, narrow ? 52 + cSpan * 0.45 : 85, 0, 3.4, narrow ? 39 : 47);
  // 箱の幅は画面幅の約13％。横幅が狭い画面では、指で押しやすい大きさまで寄る。
  const boxW = narrow ? 34 : clamp(13.5 * (1.465 / aspect), 9, 17);
  const E = solve({ az: -0.46, h: 2.3, d: 17 }, aspect, [
    { p: boxC, x: narrow ? 58 : 55, y: narrow ? 58 : 63 },
    { a: corner(-1, 1), b: corner(1, -1), width: boxW },
  ]);
  const F = tree(final.starY, final.rootY, 0, 3.4);
  return { A, B, C, D, E, F };
}

export const mixPose = (a, b, k) => ({ az: lerp(a.az, b.az, k), d: lerp(a.d, b.d, k), h: lerp(a.h, b.h, k), yaw: lerp(a.yaw, b.yaw, k), pitch: lerp(a.pitch, b.pitch, k) });

/** 時計の値だけからカメラ姿勢を決める。v = { now, T, S, G, reduced } */
export function cameraPose(shots, v, tm) {
  const { A, B, C, D, E, F } = shots;
  const { closeUp } = tm.scene, st = tm.starTap, gt = tm.giftTap;
  const intro = (t) => {
    if (v.reduced) return B;
    const k = smoother(t, -400, closeUp);
    const p = mixPose(A, B, k);
    p.pitch += 0.055 * Math.sin(Math.PI * k) * (1 - k);
    return p;
  };
  let p;
  if (v.S < 0) p = intro(v.T);
  else if (v.G < 0 || v.S < st.giftReady) {
    // 寄りの途中で押されても、その速度を保ったまま減速してつなぐ
    const from = intro(v.tapT + 380 * (1 - Math.exp(-v.S / 380)));
    const k1 = v.reduced ? +(v.S > st.lift) : smoother(v.S, st.lift * 0.4, lerp(st.arrive, st.crown, 0.4));
    p = mixPose(from, D, k1);
    p = mixPose(p, C, v.reduced ? +(v.S > st.santa) : smoother(v.S, st.crown + 500, st.santa + 900));
    const k2 = v.reduced ? +(v.S > st.pushToGift) : smoother(v.S, st.pushToGift, st.giftReady);
    p = mixPose(p, E, k2);
  } else {
    p = mixPose(E, F, v.reduced ? +(v.G > gt.firstLaunch) : smoother(v.G, 100, gt.frameSet));
    if (!v.reduced) {
      const amp = smooth(v.G, gt.frameSet, gt.frameSet + 5000);
      p.az += 0.03 * amp * Math.sin((v.G - gt.frameSet) * 0.00022);
    }
  }
  return p;
}

/** 動きを抑える設定では、視点の切り替えを短い暗転で隠す（0〜1） */
export function reducedVeil(v, tm) {
  if (!v.reduced) return 0;
  const dip = (t, at) => (t < 0 ? 0 : clamp(1 - Math.abs(t - at) / 260));
  return Math.max(v.G < 0 ? Math.max(dip(v.S, tm.starTap.lift), dip(v.S, tm.starTap.santa), dip(v.S, tm.starTap.pushToGift)) : 0, dip(v.G, tm.giftTap.firstLaunch));
}

/**
 * 流れ星。約7〜11秒に1つ、時刻だけから決まる。流れていないときは null。
 * x0,y0 → x1,y1 は画面の％。k は進み具合（0〜1）。
 */
export function meteor(now) {
  const SLOT = 9000, id = Math.floor(now / SLOT), r = rng(id * 7919 + 17); r();
  const at = 2200 + r() * 2000, life = 850 + r() * 450, k = (now - id * SLOT - at) / life; if (k < 0 || k > 1) return null;
  const dir = r() < 0.5 ? -1 : 1, x0 = 50 - dir * (8 + r() * 36), y0 = 3 + r() * 12, len = 30 + r() * 16;
  return { id, k, x0, y0, x1: x0 + dir * len, y1: y0 + 9 + r() * 9 };
}
