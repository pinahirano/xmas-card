// サンタクロース、トナカイ、ソリの立体。進む向きは +X、原点はソリの中心。
import * as THREE from 'three';

const V3 = THREE.Vector3;
export const DEER = [[2.75, 0.42], [2.75, -0.42], [4.45, 0.42], [4.45, -0.42]];     // 後列2頭、前列2頭

export function buildSanta(merge, glow) {
  const root = new THREE.Group();
  // 夜空でも見えるよう、どの色も少しだけ自分で光らせる
  const mat = (color, k = 0.3, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.65, envMapIntensity: 0.9, emissive: color, emissiveIntensity: k, side: THREE.DoubleSide, ...o });
  const M = {
    red: mat(0xc3142a, 0.22), white: mat(0xf4f6ff, 0.3), skin: mat(0xf0b894, 0.3), black: mat(0x1c1a22, 0.1), gold: mat(0xf0b445, 0.35, { metalness: 0.6, roughness: 0.35 }),
    sack: mat(0x8a5a30, 0.3), fur: mat(0x8d5a34, 0.34), dark: mat(0x4a2c1a, 0.3), horn: mat(0xd9b98a, 0.35), nose: mat(0xff2a1c, 1.6),
  };
  const put = (g, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => { g.scale(sx, sy, sz); g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g; };
  const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1) => put(new THREE.SphereGeometry(r, 18, 14), x, y, z, 0, 0, 0, sx, sy, sz);
  const bar = (a, b, r0, r1 = r0) => {
    const A = new V3(...a), B = new V3(...b), g = new THREE.CylinderGeometry(r1, r0, A.distanceTo(B), 10);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), B.clone().sub(A).normalize())); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); return g;
  };
  const tube = (pts, r, n = 24) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new V3(...p))), n, r, 7);
  const add = (m, list, parent = root) => { const x = new THREE.Mesh(merge(list), m); parent.add(x); return x; };

  // ソリ: 横から見た輪郭を厚みのある板にする
  const s = new THREE.Shape(); s.moveTo(-1.25, 1.0); s.quadraticCurveTo(-1.32, 0.2, -0.75, 0.12); s.lineTo(0.75, 0.12); s.quadraticCurveTo(1.3, 0.2, 1.28, 0.78); s.quadraticCurveTo(1.05, 0.95, 0.92, 0.66); s.quadraticCurveTo(0.5, 0.42, -0.1, 0.5); s.quadraticCurveTo(-0.7, 0.6, -0.9, 1.05); s.quadraticCurveTo(-1.08, 1.18, -1.25, 1.0);
  const body = new THREE.ExtrudeGeometry(s, { depth: 0.92, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2, curveSegments: 14 }); body.translate(0, 0, -0.46);
  add(M.red, [body]);
  const rim = s.getPoints(14).map((p) => [p.x, p.y, 0]), trim = [];
  for (const z of [-0.5, 0.5]) {
    trim.push(tube(rim.map(([x, y]) => [x, y, z]), 0.035, 90));
    trim.push(tube([[-1.35, -0.22, z], [0, -0.24, z], [1.2, -0.22, z], [1.62, 0.02, z], [1.6, 0.34, z], [1.42, 0.3, z]], 0.04, 40));
    for (const x of [-0.7, 0.65]) trim.push(bar([x, -0.23, z], [x * 0.95, 0.16, z * 0.9], 0.03));
  }
  add(M.gold, trim);
  add(M.sack, [ball(0.44, -0.78, 1.2, 0, 1, 1.05, 0.9), ball(0.16, -0.86, 1.72, 0, 1, 0.8, 1)]);

  // サンタ
  const X = 0.12;
  add(M.red, [ball(0.4, X, 0.98, 0, 0.95, 1.12, 0.95), put(new THREE.ConeGeometry(0.225, 0.46, 18), X - 0.07, 1.93, 0, 0, 0, 0.3), bar([X, 1.16, 0.3], [X + 0.5, 0.98, 0.3], 0.12, 0.1), bar([X, 0.72, 0.2], [X + 0.5, 0.66, 0.2], 0.15, 0.14), bar([X, 0.72, -0.2], [X + 0.5, 0.66, -0.2], 0.15, 0.14)]);
  add(M.skin, [ball(0.235, X + 0.03, 1.56, 0), ball(0.055, X + 0.27, 1.56, 0)]);
  add(M.white, [ball(0.21, X + 0.1, 1.42, 0, 0.95, 1.05, 1.05), ball(0.09, X + 0.2, 1.49, 0.07), ball(0.09, X + 0.2, 1.49, -0.07), put(new THREE.TorusGeometry(0.215, 0.06, 10, 22), X, 1.72, 0, Math.PI / 2, 0, 0.18), ball(0.085, X - 0.18, 2.14, 0), put(new THREE.TorusGeometry(0.1, 0.045, 8, 16), X + 0.47, 0.99, 0.3, 0, Math.PI / 2, 0), ball(0.05, X + 0.36, 1.1, 0), ball(0.05, X + 0.38, 0.95, 0)]);
  add(M.black, [put(new THREE.TorusGeometry(0.375, 0.045, 8, 26), X, 0.85, 0, Math.PI / 2), ball(0.03, X + 0.235, 1.63, 0.09), ball(0.03, X + 0.235, 1.63, -0.09), ball(0.1, X + 0.57, 0.96, 0.3)]);
  // 手を振る腕（手前側）
  const arm = new THREE.Group(); arm.position.set(X, 1.2, -0.3); root.add(arm);
  add(M.red, [bar([0, 0, 0], [0.12, 0.5, -0.12], 0.12, 0.1)], arm); add(M.white, [ball(0.12, 0.125, 0.52, -0.125, 1, 0.6, 1)], arm); add(M.black, [ball(0.105, 0.14, 0.64, -0.14)], arm);

  // トナカイ
  const deer = DEER.map(([x, z], i) => {
    const g = new THREE.Group(); g.position.set(x, 0.1, z); root.add(g);
    add(M.fur, [ball(0.3, 0, 0.55, 0, 1.75, 0.95, 0.8), bar([0.36, 0.62, 0], [0.62, 1.05, 0], 0.17, 0.11), ball(0.155, 0.7, 1.12, 0, 1.25, 1, 0.9), bar([0.72, 1.1, 0], [0.95, 1.02, 0], 0.11, 0.075), bar([0.6, 1.2, 0.08], [0.48, 1.3, 0.24], 0.045, 0.02), bar([0.6, 1.2, -0.08], [0.48, 1.3, -0.24], 0.045, 0.02)], g);
    add(M.white, [ball(0.09, -0.54, 0.68, 0), ball(0.17, 0.36, 0.52, 0, 0.8, 1.1, 0.95)], g);
    const horn = []; for (const k of [-1, 1]) horn.push(tube([[0.62, 1.24, 0.06 * k], [0.5, 1.45, 0.16 * k], [0.5, 1.72, 0.24 * k], [0.62, 1.88, 0.22 * k]], 0.026, 16), bar([0.5, 1.5, 0.17 * k], [0.7, 1.62, 0.2 * k], 0.022, 0.012), bar([0.49, 1.66, 0.22 * k], [0.34, 1.82, 0.3 * k], 0.022, 0.012));
    add(M.horn, horn, g);
    add(M.red, [put(new THREE.TorusGeometry(0.17, 0.035, 8, 20), 0.47, 0.8, 0, 0, Math.PI / 2, -0.55), put(new THREE.TorusGeometry(0.275, 0.03, 8, 24), -0.02, 0.55, 0, 0, Math.PI / 2, 0)], g);
    add(M.black, [ball(0.028, 0.78, 1.17, 0.115), ball(0.028, 0.78, 1.17, -0.115)], g);
    add(i === 2 ? M.nose : M.black, [ball(i === 2 ? 0.075 : 0.05, 0.99, 1.03, 0)], g);
    const legs = [[0.36, 0.13, 0], [0.36, -0.13, 0.5], [-0.36, 0.13, 2.9], [-0.36, -0.13, 3.4]].map(([lx, lz, ph]) => {
      const l = new THREE.Group(); l.position.set(lx, 0.42, lz); g.add(l); add(M.fur, [bar([0, 0, 0], [0.03, -0.34, 0], 0.075, 0.05)], l);
      const low = new THREE.Group(); low.position.set(0.03, -0.34, 0); l.add(low); add(M.fur, [bar([0, 0, 0], [0, -0.26, 0], 0.048, 0.035)], low); add(M.dark, [bar([0, -0.25, 0], [0.01, -0.35, 0], 0.045, 0.055)], low);
      return { l, low, ph, front: lx > 0 };
    });
    return { g, legs, ph: i * 0.8 };
  });
  // 手綱
  add(M.dark, [-1, 1].flatMap((k) => [tube([[X + 0.6, 0.96, 0.3 * k * (k > 0 ? 1 : 0.3)], [1.6, 0.8, 0.4 * k], [2.73, 0.94, 0.42 * k + 0.2 * k]], 0.014), tube([[2.73, 0.94, 0.62 * k], [3.6, 0.82, 0.62 * k], [4.9, 0.98, 0.6 * k]], 0.014), tube([[1.3, 0.35, 0.3 * k], [2.4, 0.55, 0.42 * k], [4.2, 0.62, 0.42 * k]], 0.02)]));
  const shine = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: new THREE.Color(0xff4030).multiplyScalar(1.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  shine.position.set(DEER[2][0] + 1.0, 1.13, DEER[2][1]); shine.scale.setScalar(1.0); root.add(shine);

  /** t: ミリ秒。空を駆ける脚と、手を振る腕を動かす */
  const animate = (t) => {
    for (const d of deer) {
      const w = t * 0.0115 + d.ph; d.g.position.y = 0.1 + 0.07 * Math.sin(w + 0.6); d.g.rotation.z = 0.05 * Math.sin(w);
      for (const { l, low, ph, front } of d.legs) { const q = Math.sin(w + ph); l.rotation.z = 0.12 + 0.75 * q; low.rotation.z = front ? -0.75 - 0.6 * Math.cos(w + ph) : -0.5 + 0.5 * Math.cos(w + ph); }
    }
    arm.rotation.x = 0.1 + 0.42 * Math.sin(t * 0.009);
    shine.material.opacity = 0.75 + 0.25 * Math.sin(t * 0.012);
  };
  return { root, animate };
}
