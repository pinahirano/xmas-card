// WebGL による風景、星、箱、粒子の描画。見た目は毎フレーム、時計の値から計算する。
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { TREE, STAR_TOP, STAR_REST, BOX, FOV, clamp, lerp, prog, smooth, smoother, rng, treeRadius, orbit, starIdle, starPath, basis, unproject, solveShots, cameraPose, meteor, GIFTS, SLEIGH_Z, FALL, project, sleigh, giftAt, dropAt } from './shots.js';
import { buildSanta } from './santa.js';
import { drawTag } from './lettering.js';

const V3 = THREE.Vector3;
const TIERS = [
  { dpr: 2, bloom: true, snow: 1, fw: 3 },
  { dpr: 1.75, bloom: false, snow: 1, fw: 3 },
  { dpr: 1.35, bloom: false, snow: 0.55, fw: 2 },
  { dpr: 1, bloom: false, snow: 0.35, fw: 1 },
];
const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const NOISE = `
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return noise(p)*.55+noise(p*2.1+7.)*.3+noise(p*4.3+3.)*.15;}
`;
const MOON = new URL('../assets/moon.jpg', import.meta.url).href;
const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

function groundY(x, z) {
  const r = Math.hypot(x, z);
  const far = smooth(r, 9, 40);
  return (Math.sin(x * 0.13 + 1.2) * Math.cos(z * 0.11 + 0.5) * 1.5 + Math.sin(x * 0.05 - z * 0.07) * 1.7) * far * (z > 0 ? 0.35 : 1)
    + 0.05 * Math.sin(x * 0.9 + z * 0.4) * Math.sin(z * 0.8);
}
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const glowTexture = () => canvasTexture(256, 256, (g) => {
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [o, a] of [[0, 1], [0.08, 0.62], [0.2, 0.27], [0.4, 0.09], [0.7, 0.02], [1, 0]]) r.addColorStop(o, `rgba(255,255,255,${a})`);
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
});
const flareTexture = () => canvasTexture(512, 512, (g, w) => {
  const img = g.createImageData(w, w), d = img.data;
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const X = Math.abs(x - 255.5) / 255.5, Y = Math.abs(y - 255.5) / 255.5;
    const f = Math.exp(-X * 110) * Math.pow(1 - Y, 3) + Math.exp(-Y * 110) * Math.pow(1 - X, 3);
    const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.min(255, f * 235);
  }
  g.putImageData(img, 0, 0);
});
function merge(list) {
  const pos = [], nor = [];
  for (const g0 of list) { const g = g0.index ? g0.toNonIndexed() : g0; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

export class Stage3D {
  constructor(canvas, config, { reduced, tier = 0 }) {
    this.tm = config.timingMs; this.style = config.style; this.reduced = reduced; this.tier = tier;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x0b1f45, 0.0085);
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.3, 700);
    this.px = { value: 1 };            // 1ワールド単位が距離1で何画素になるか
    this.clock = { value: 0 };
    this.mouth = { x: 0, y: 0 }; this.star = { x: 0, y: 0, r: 0 }; this.gift = { x: 0, y: 0, w: 0, h: 0 };
    this.fws = []; this.onBurst = () => {};
    this.ground = { uRing: { value: new THREE.Vector2(0, 0) }, uStarP: { value: new THREE.Vector4() }, uBoxP: { value: new THREE.Vector4(BOX.x, BOX.z, 0, 0) }, uTree: { value: 0 }, uFw: { value: new THREE.Color(0, 0, 0) } };
    this.build();
  }

  build() {
    this.glow = glowTexture(); this.flare = flareTexture();
    this.buildEnvironment(); this.buildSky(); this.buildLand(); this.buildTree(); this.buildStar(); this.buildGifts(); this.buildSleigh(); this.buildParticles(); this.buildFireworks();
  }

  sprite(tex, color, k = 1, opt = {}) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(color).multiplyScalar(k), fog: false, ...additive, ...opt }));
    this.scene.add(s); return s;
  }

  buildEnvironment() {
    // 飾りと金属の映り込み用の小さな夜景
    const s = new THREE.Scene(); s.background = new THREE.Color(0x07122c);
    const add = (c, k, x, y, z, r) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) })); m.position.set(x, y, z); s.add(m); };
    add(0xcfe2ff, 9, -5, 7, -6, 1.6); add(0xffc070, 7, 4, 1, 6, 1.1); add(0xffd9a0, 6, -5, 0.5, 5, 0.8); add(0x59ffc8, 1.6, 6, 6, -7, 3); add(0x86a8e8, 1.1, 0, -9, 0, 6); add(0xffe6c0, 5, 0.5, 6, 7, 0.7);
    const p = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = p.fromScene(s, 0.02).texture; this.scene.environmentIntensity = 0.55; p.dispose();
  }

  buildSky() {
    const { scene } = this;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(560, 40, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uT: this.clock },
      vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 d;uniform float uT;${NOISE}
      void main(){vec3 n=normalize(d);float h=max(n.y,0.);
       vec3 c=mix(vec3(.018,.075,.21),vec3(.004,.016,.062),smoothstep(0.,.3,h));c=mix(c,vec3(.0015,.004,.018),smoothstep(.22,.75,h));
       vec2 q=vec2(atan(n.x,-n.z)*70.,n.y*78.);vec2 i=floor(q),f=fract(q)-.5;float r=hash(i);
       vec2 o=vec2(hash(i+3.),hash(i+9.))-.5;float s=step(.86,r)*smoothstep(.095*(.5+hash(i+5.)),0.,length(f-o*.7));
       c+=s*vec3(.75,.86,1.)*(.35+.9*hash(i+1.7))*smoothstep(.02,.16,h);
       gl_FragColor=vec4(c,1.);${OUT}}`,
    }));
    sky.renderOrder = -10; scene.add(sky); this.sky = sky;

    // オーロラ: 細い縦の光を幕状に束ねた3枚の帯
    this.auroraDim = { value: 1 };
    this.auroras = [[190, 27, 46, 0.3, 1.0, [0.1, 0.85, 0.1]], [215, 42, 52, 2.1, 0.62, [0.05, 0.7, 0.14]], [240, 25, 38, 4.4, 0.5, [0.16, 0.78, 0.06]]].map(([R, y, h, seed, k, col], n) => {
      const g = new THREE.PlaneGeometry(1, 1, 220, 1);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        ...additive, side: THREE.DoubleSide, fog: false,
        uniforms: { uT: this.clock, uDim: this.auroraDim, uC: { value: new V3(...col) }, uK: { value: k }, uS: { value: seed }, uR: { value: R }, uY: { value: y }, uH: { value: h } },
        vertexShader: `uniform float uT,uS,uR,uY,uH;varying vec2 v;varying float a;void main(){
          v=vec2(position.x+.5,position.y+.5);a=(v.x-.5)*2.7;float t=uT*.00006;
          float b=a+.10*sin(a*5.+t*9.+uS)+.05*sin(a*11.-t*13.+uS*2.);float r=uR+20.*sin(a*4.+uS+t*7.);
          float y=uY+7.*sin(a*3.1+uS+t*8.)+3.*sin(a*8.-t*17.+uS)+v.y*uH*(.75+.35*sin(a*2.3+uS*3.+t*5.));
          gl_Position=projectionMatrix*modelViewMatrix*vec4(sin(b)*r,y,-cos(b)*r,1.);}`,
        fragmentShader: `uniform float uT,uDim,uK,uS;uniform vec3 uC;varying vec2 v;varying float a;${NOISE}
          void main(){float t=uT*.0001;
          float ray=.35+.65*noise(vec2(a*46.+uS*9.+sin(t*3.)*.8,t*3.))+.55*pow(noise(vec2(a*150.+uS,t*5.)),2.);
          float mass=smoothstep(.28,.75,noise(vec2(a*2.6+uS*5.-t*1.6,t*.7+uS)));
          float up=smoothstep(0.,.07,v.y)*pow(clamp(1.-v.y,0.,1.),1.9);
          float edge=smoothstep(0.,.03,v.y)*exp(-v.y*13.)*.75;
          vec3 c=mix(uC,vec3(.03,.4,.1),smoothstep(.25,1.,v.y));
          float k=(up+edge)*ray*mass*uK*uDim*smoothstep(0.,.08,v.x)*smoothstep(1.,.92,v.x);
          gl_FragColor=vec4(c*k*.5,1.);${OUT}}`,
      }));
      m.frustumCulled = false; m.renderOrder = -9 + n * 0.1; scene.add(m); return m;
    });

    // 流れ星: 頭が明るく尾へ細く消える帯。稜線や木の奥を通る
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3)); mg.setAttribute('uv', new THREE.Float32BufferAttribute([0, -1, 0, 1, 1, -1, 1, 1], 2)); mg.setIndex([0, 1, 2, 2, 1, 3]);
    this.meteor = new THREE.Mesh(mg, new THREE.ShaderMaterial({
      ...additive, side: THREE.DoubleSide, fog: false, uniforms: { uA: { value: 0 }, uL: { value: 1 } },
      vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 v;uniform float uA,uL;void main(){float d=(1.-v.x)*uL-1.,y=v.y,t=clamp(1.-d/max(uL-1.,1.),0.,1.);
        float w=.05+.13*t,tail=exp(-y*y/(w*w))*pow(t,1.6)*step(0.,d),head=exp(-(d*d+y*y)*38.)*2.6+exp(-(d*d+y*y)*7.)*.45*max(0.,1.-abs(d));
        gl_FragColor=vec4((vec3(.66,.86,1.)*tail*1.9+vec3(1.,1.,.96)*head)*uA*(1.-smoothstep(.8,1.,abs(y))),1.);${OUT}}`,
    }));
    this.meteor.frustumCulled = false; this.meteor.renderOrder = -8.7; this.meteor.visible = false; this.meteorId = -1; scene.add(this.meteor);

    // 月: 写真から切り出した円盤（assets/moon.jpg）
    const moonTex = { value: new THREE.Texture() };
    this.moon = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, uniforms: { uDim: { value: 1 }, uMap: moonTex },
      vertexShader: 'varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 v;uniform float uDim;uniform sampler2D uMap;void main(){vec3 c=texture2D(uMap,v*.5+.5).rgb;gl_FragColor=vec4(c*vec3(1.02,1.05,1.1),smoothstep(1.,.965,length(v))*uDim);${OUT}}`,
    }));
    this.moon.visible = false;
    this.moonReady = new THREE.TextureLoader().loadAsync(MOON).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; moonTex.value = t; this.moon.visible = true; }, () => { /* 読めないときは月の光だけにする */ });
    this.moon.renderOrder = -8; scene.add(this.moon);
    this.moonGlow = this.sprite(this.glow, 0x7fb0ff, 0.62); this.moonGlow.renderOrder = -8.5;

    // 稜線
    const rnd = rng(5);
    [[230, 0x0a1d42, 25, 9], [165, 0x081a3a, 14, 5]].forEach(([R, col, H, base], n) => {
      const N = 260, pos = [], idx = []; const ph = [rnd() * 9, rnd() * 9, rnd() * 9];
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2;
        const h = base + H * (0.5 + 0.28 * Math.sin(a * 5 + ph[0]) + 0.16 * Math.sin(a * 13 + ph[1]) + 0.08 * Math.sin(a * 37 + ph[2]) + 0.03 * Math.sin(a * 91));
        pos.push(Math.sin(a) * R, -25, Math.cos(a) * R, Math.sin(a) * R, h, Math.cos(a) * R);
        if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, fog: false }));
      m.renderOrder = -7 + n; scene.add(m);
    });
  }

  buildLand() {
    const { scene, ground } = this;
    scene.add(new THREE.HemisphereLight(0x6f9be8, 0x24406f, 0.75));
    this.moonLight = new THREE.DirectionalLight(0xa9c8ff, 2.1);
    this.moonLight.castShadow = true;
    const sc = this.moonLight.shadow; sc.mapSize.set(2048, 2048); sc.bias = -0.0006; sc.normalBias = 0.05; sc.radius = 5;
    Object.assign(sc.camera, { left: -17, right: 17, top: 15, bottom: -13, near: 1, far: 90 });
    scene.add(this.moonLight, this.moonLight.target);
    const fill = new THREE.DirectionalLight(0x8fb2ff, 0.55); fill.position.set(6, 9, 20); scene.add(fill);

    const g = new THREE.PlaneGeometry(420, 420, 210, 210); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    // 中心ほど細かい格子にする
    for (let i = 0; i < p.count; i++) {
      const f = (v) => Math.sign(v) * 210 * Math.pow(Math.abs(v) / 210, 1.7);
      const x = f(p.getX(i)), z = f(p.getZ(i)); p.setXYZ(i, x, groundY(x, z), z);
    }
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xa9c4ee, roughness: 0.88, metalness: 0, envMapIntensity: 0.25 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, ground, { uT: this.clock });
      s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = `varying vec3 vW;uniform vec2 uRing;uniform vec4 uStarP,uBoxP;uniform float uTree,uT;uniform vec3 uFw;${NOISE}\n` + s.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=.86+.24*fbm(vW.xz*.7);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {float e=.06;float n0=fbm(vW.xz*2.4);vec3 b=vec3(fbm(vW.xz*2.4+vec2(e,0.))-n0,0.,fbm(vW.xz*2.4+vec2(0.,e))-n0);
          normal=normalize(normal-(viewMatrix*vec4(b*2.2,0.)).xyz*exp(-length(vViewPosition)*.03));}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {vec2 w=vW.xz;float R=length(w);float n=.7+.6*fbm(w*1.6);
          float dr=(R-uRing.x)/(.35+uRing.x*.045);totalEmissiveRadiance+=vec3(1.,.66,.22)*uRing.y*n*(exp(-dr*dr)*1.5+.28*exp(-max(-dr,0.)*.28)*step(dr,0.));
          totalEmissiveRadiance+=vec3(.2,1.,.3)*uStarP.z*n*exp(-dot(w-uStarP.xy,w-uStarP.xy)/1.5);
          totalEmissiveRadiance+=vec3(1.,.66,.26)*uBoxP.z*n/(1.+.55*pow(length(w-uBoxP.xy)+.001,2.2));
          totalEmissiveRadiance+=vec3(1.,.55,.2)*uTree*n*.17*exp(-R*R/62.);
          totalEmissiveRadiance+=uFw*n*.12;
          vec2 gq=vW.xz*9.;float gl=step(.985,hash(floor(gq)))*smoothstep(.3,0.,length(fract(gq)-.5));
          totalEmissiveRadiance+=vec3(.7,.85,1.)*gl*(.5+.5*sin(uT*.002+hash(floor(gq)+2.)*40.))*.7*exp(-length(vViewPosition)*.07);}`);
    };
    const land = new THREE.Mesh(g, mat); land.receiveShadow = true; scene.add(land);

    // 遠近と高さの異なる針葉樹
    const rnd = rng(21), cones = [];
    for (let k = 0; k < 10; k++) {
      const u = k / 10, c = new THREE.ConeGeometry(0.98 * (1 - u * 0.9), 0.78 - u * 0.3, 15, 1, true).toNonIndexed(), q = c.attributes.position;
      const jag = Array.from({ length: 16 }, () => 0.74 + rnd() * 0.42);
      for (let i = 0; i < q.count; i++) {
        const y = q.getY(i); if (y > 0) continue;
        const a = Math.round(((Math.atan2(q.getX(i), q.getZ(i)) + Math.PI) / (2 * Math.PI)) * 15) % 15;
        q.setXYZ(i, q.getX(i) * jag[a], y - (jag[a] - 0.9) * 0.55, q.getZ(i) * jag[a]);
      }
      c.translate(0, 0.5 + u * 3.2, 0); c.computeVertexNormals(); cones.push(c);
    }
    const spots = [];
    for (let i = 0; i < 1500 && spots.length < 330; i++) {
      const a = rnd() * Math.PI * 2, r = 14 + Math.pow(rnd(), 0.75) * 80, x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (z > -2 && Math.abs(x) < 13 + Math.max(0, z) * 0.25) continue;
      if (Math.hypot(x, z + 4) < 14) continue;
      if (spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < 1.6)) continue;
      spots.push([x, z]);
    }
    const fm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, side: THREE.DoubleSide, envMapIntensity: 0.2 });
    fm.onBeforeCompile = (s) => {
      s.uniforms.uFw = ground.uFw;
      s.vertexShader = 'varying float vH;varying float vN;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvH=position.y;vN=fract(sin(dot(position.xz,vec2(12.9,78.2)))*43758.5);');
      s.fragmentShader = 'varying float vH;varying float vN;uniform vec3 uFw;\n' + s.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.58,.85),smoothstep(.45,.95,vN)*.42);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=uFw*.02;');
    };
    const forest = new THREE.InstancedMesh(merge(cones), fm, spots.length), m4 = new THREE.Matrix4(), col = new THREE.Color();
    spots.forEach(([x, z], i) => {
      const s = 1.5 + rnd() * 1.7, w = s * (0.85 + rnd() * 0.35);
      m4.compose(new V3(x, groundY(x, z) - 0.25, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 6.3, 0)), new V3(w, s, w));
      forest.setMatrixAt(i, m4); forest.setColorAt(i, col.setRGB(0.02 + rnd() * 0.015, 0.07 + rnd() * 0.04, 0.1 + rnd() * 0.04));
    });
    scene.add(forest);
  }

  buildTree() {
    const { scene } = this, rnd = rng(9);
    // 針葉の小枝。長さ1、+X 方向。
    const pos = [], nor = [], N = 30;
    for (let i = 0; i < N; i++) {
      const s = (i + 0.5) / N, a = i * 2.39996, ry = Math.sin(a) * 0.75, rz = Math.cos(a), len = 0.34 * (1 - 0.45 * s) + 0.05;
      const tip = new V3(s + len * 0.75, ry * len, rz * len), b = new V3(s, 0, 0);
      const side = new V3().crossVectors(tip.clone().sub(b), new V3(0, 1, 0.3)).normalize().multiplyScalar(0.026);
      const n = new V3(0.25, ry + 0.55, rz).normalize();
      for (const q of [b.clone().add(side), b.clone().sub(side), tip]) { pos.push(q.x, q.y, q.z); nor.push(n.x, n.y, n.z); }
    }
    const sprig = new THREE.BufferGeometry();
    sprig.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sprig.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const list = [], Y = new V3(0, 1, 0), X = new V3(1, 0, 0);
    const put = (p, dir, len, shade) => list.push({ m: new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(X, dir.clone().normalize()), new V3(len, len, len)), shade });
    const tiers = 25;
    for (let k = 0; k < tiers; k++) {
      const u = Math.pow(k / tiers, 0.93), R = treeRadius(u) * 1.04, yk = TREE.baseY + 0.42 + u * TREE.height, n = Math.round(lerp(25, 6, u)), off = rnd() * 6;
      for (let j = 0; j < n; j++) {
        const y0 = yk + (k ? (rnd() - 0.5) * 0.42 * (1 - 0.6 * u) : rnd() * 0.15), a = off + ((j + rnd() * 0.5) / n) * Math.PI * 2, L = R * (0.86 + rnd() * 0.2), out = new V3(Math.sin(a), 0, Math.cos(a)), across = new V3(out.z, 0, -out.x);
        const drop = lerp(0.3, -0.25, u) * L + rnd() * 0.12, at = (s) => out.clone().multiplyScalar(L * s).add(new V3(0, y0 + 0.16 * L - drop * s - 0.16 * L * (1 - Math.pow(1 - s, 2)) + 0.13 * L * s * s * s, 0));
        const steps = Math.max(3, Math.round(L * 3.4));
        for (let i = 0; i <= steps; i++) {
          const s = lerp(0.3, 0.9, i / steps), p = at(s), d = at(s + 0.05).sub(p), shade = lerp(0.35, 1.15, Math.pow(s, 1.5)) * (0.8 + rnd() * 0.4), len = lerp(0.5, 0.72, rnd()) * lerp(1, 0.62, u);
          put(p, d, len, shade);
          if (i < steps) for (const q of [-1, 1]) put(p, d.clone().normalize().add(across.clone().multiplyScalar(q * (0.75 + rnd() * 0.4))).add(Y.clone().multiplyScalar(rnd() * 0.25 - 0.15)), len * lerp(1.15, 0.8, s), shade * 0.95);
        }
      }
    }
    for (let i = 0; i < 26; i++) { const a = i * 2.4, u = 0.93 + (i / 26) * 0.07; put(new V3(0, TREE.baseY + 0.3 + u * TREE.height, 0), new V3(Math.sin(a) * 0.6, 0.9, Math.cos(a) * 0.6), 0.42, 1); }
    this.treeLit = { value: 0 };
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide, envMapIntensity: 0.5 });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uLit = this.treeLit; s.uniforms.uFw = this.ground.uFw;
      s.vertexShader = 'varying vec3 vW;varying float vTip;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(instanceMatrix*vec4(position,1.)).xyz;vTip=length(position.yz)*3.;');
      s.fragmentShader = `varying vec3 vW;varying float vTip;uniform float uLit;uniform vec3 uFw;${NOISE}\n` + s.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\nfloat fr=smoothstep(.52,.8,noise(vW.xz*2.6+vW.y*1.7))*smoothstep(.2,.9,vTip);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.5,.68,.8),fr*.32);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {float l=smoothstep(uLit+.25,uLit-.5,vW.y);float q=noise(vec2(atan(vW.x,vW.z)*7.,vW.y*2.6));
          totalEmissiveRadiance+=diffuseColor.rgb*(vec3(1.,.62,.24)*l*(.25+2.6*q*q)+uFw*.12);}`);
    };
    const tree = new THREE.InstancedMesh(sprig, mat, list.length), c = new THREE.Color();
    list.forEach(({ m, shade }, i) => { tree.setMatrixAt(i, m); const h = rnd(); tree.setColorAt(i, c.setRGB((0.026 + h * 0.022) * shade, (0.135 + h * 0.05) * shade, (0.06 + h * 0.022) * shade)); });
    tree.castShadow = true; tree.receiveShadow = true; tree.frustumCulled = false; scene.add(tree);
    const core = new THREE.Mesh(new THREE.ConeGeometry(TREE.radius * 0.62, TREE.height * 0.94, 20), new THREE.MeshStandardMaterial({ color: 0x04170c, roughness: 1, envMapIntensity: 0 }));
    core.position.y = TREE.baseY + 0.55 + TREE.height * 0.47; core.castShadow = true; scene.add(core);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.48, 2.4, 14), new THREE.MeshStandardMaterial({ color: 0x3d2413, roughness: 1 }));
    trunk.position.y = 0.9; trunk.castShadow = true; scene.add(trunk);

    // 鏡面の飾り
    const balls = [], cols = [0xc01022, 0xe0a030, 0xc9d3e2, 0x15308c, 0x6a2a9c];
    for (let i = 0; i < 1200 && balls.length < 118; i++) {
      const u = Math.pow(rnd(), 1.35) * 0.86, a = rnd() * Math.PI * 2, r = treeRadius(u) * (0.93 + rnd() * 0.07) + 0.03, p = new V3(Math.sin(a) * r, TREE.baseY + 0.25 + u * TREE.height, Math.cos(a) * r), s = lerp(0.215, 0.11, u) * (0.85 + rnd() * 0.35);
      if (balls.some((b) => b.p.distanceTo(p) < b.s + s + 0.34)) continue;
      balls.push({ p, s, c: cols[balls.length % cols.length] });
    }
    const bm = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshStandardMaterial({ metalness: 0.92, roughness: 0.16, envMapIntensity: 2.3 }), balls.length);
    const cap = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.28, 0.26, 10), new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.3, envMapIntensity: 2 }), balls.length), m = new THREE.Matrix4();
    balls.forEach((b, i) => { m.makeScale(b.s, b.s, b.s).setPosition(b.p); bm.setMatrixAt(i, m); bm.setColorAt(i, c.set(b.c)); m.makeScale(b.s, b.s, b.s).setPosition(b.p.x, b.p.y + b.s * 1.05, b.p.z); cap.setMatrixAt(i, m); });
    scene.add(bm, cap);

    // 電球列。p は下から上への軌道上の位置で、星と同じ螺旋を3本に分けて巻く。
    const P = [], bp = [], bc = [], bs = [], warm = [[1, 0.72, 0.3], [1, 0.8, 0.45], [1, 0.66, 0.24]], vivid = [[1, 0.2, 0.14], [0.25, 0.62, 1], [0.35, 1, 0.5], [1, 0.36, 0.75]];
    for (let q = 0; q < 3; q++) for (let i = 0; i < 230; i++) {
      const p = 1 - Math.pow(1 - (i + 0.5) / 230, 0.62), a = 2 * Math.PI * (TREE.turns * p + q / 3), r = treeRadius(p) * 1.0 + 0.07, sag = 0.07 * Math.sin(i * 0.9);
      bp.push(Math.sin(a) * r, TREE.baseY + 0.22 + p * TREE.height * 0.985 + sag, Math.cos(a) * r); P.push(p);
      bc.push(...(i % 4 === 2 ? vivid[(i >> 2) % 4] : warm[i % 3])); bs.push(rnd());
    }
    const g = new THREE.BufferGeometry();
    for (const [k, v, n] of [['position', bp, 3], ['aP', P, 1], ['aC', bc, 3], ['aS', bs, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
    this.bulbS = { value: -1 };
    const bulbs = new THREE.Points(g, new THREE.ShaderMaterial({
      ...additive, fog: false, uniforms: { uS: this.bulbS, uPx: this.px, uT: this.clock, uA: { value: this.tm.starTap.lift }, uB: { value: this.tm.starTap.arrive } },
      vertexShader: `attribute float aP,aS;attribute vec3 aC;uniform float uS,uPx,uT,uA,uB;varying vec3 c;varying float on;
        void main(){float t=uS-mix(uA,uB,aP);on=uS<0.?0.:smoothstep(0.,120.,t);float pop=on*exp(-max(t,0.)/260.);
        float tw=.86+.14*sin(uT*.0021*(.6+aS)+aS*40.);c=aC*on*(1.5*tw+2.2*pop);
        vec4 m=modelViewMatrix*vec4(position,1.);m.z+=.1;gl_Position=projectionMatrix*m;
        gl_PointSize=max(uPx*.5*(1.+.5*pop)/-m.z,on>0.?5.:0.);if(on<=0.)gl_Position=vec4(9.,9.,9.,1.);}`,
      fragmentShader: `varying vec3 c;varying float on;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;
        float k=exp(-r*r*95.)*2.2+exp(-r*7.)*.42*(1.-r);gl_FragColor=vec4(c*k+vec3(1.,.9,.7)*on*exp(-r*r*170.)*1.3,1.);${OUT}}`,
    }));
    bulbs.frustumCulled = false; bulbs.renderOrder = 2; scene.add(bulbs);
    // 消えている間も見える小さな電球本体
    const shell = new THREE.InstancedMesh(new THREE.SphereGeometry(0.032, 6, 5), new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.1, envMapIntensity: 0.8 }), P.length);
    for (let i = 0; i < P.length; i++) { m.makeTranslation(bp[i * 3], bp[i * 3 + 1], bp[i * 3 + 2]); shell.setMatrixAt(i, m); shell.setColorAt(i, c.setRGB(bc[i * 3] * 0.12, bc[i * 3 + 1] * 0.12, bc[i * 3 + 2] * 0.12)); }
    scene.add(shell);
    this.treeLight = new THREE.PointLight(0xffb45e, 0, 26, 1.6); this.treeLight.position.set(0, 4.2, 6.4); scene.add(this.treeLight);
  }

  buildStar() {
    // 厚み・面取り・中央の稜線を持つ五芒星
    const pos = [], col = [], ring = (R, r, z) => Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5, q = i % 2 ? r : R; return new V3(Math.sin(a) * q, Math.cos(a) * q, z); });
    const core = [0.06, 0.72, 0.08], mid = [0.02, 0.68, 0.03], rim = [0.006, 0.42, 0.01];
    const tri = (a, b, c, ca, cb, cc) => { for (const [p, k] of [[a, ca], [b, cb], [c, cc]]) { pos.push(p.x, p.y, p.z); col.push(...k); } };
    for (const s of [1, -1]) {
      const inner = ring(0.86, 0.36, 0.1 * s), outer = ring(1, 0.42, 0.035 * s), o = new V3(0, 0, 0.3 * s);
      for (let i = 0; i < 10; i++) {
        const j = (i + 1) % 10, f = s > 0 ? tri : (a, b, c, x, y, z) => tri(a, c, b, x, z, y);
        f(o, inner[j], inner[i], core, i % 2 ? mid : core, i % 2 ? core : mid);
        f(inner[i], inner[j], outer[j], mid, mid, rim); f(inner[i], outer[j], outer[i], mid, rim, rim);
      }
    }
    const f = ring(1, 0.42, 0.035), b = ring(1, 0.42, -0.035);
    for (let i = 0; i < 10; i++) { const j = (i + 1) % 10; tri(f[i], f[j], b[j], rim, rim, rim); tri(f[i], b[j], b[i], rim, rim, rim); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.95, roughness: 0.34, emissive: 0xffffff, emissiveIntensity: 0.6, envMapIntensity: 1.2, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance*=vColor;'); };
    this.starMesh = new THREE.Mesh(g, mat); this.scene.add(this.starMesh);
    this.starGlow = this.sprite(this.glow, 0x2dff4e, 1); this.starFlare = this.sprite(this.flare, 0x8dff95, 1.6);
    this.starLight = new THREE.PointLight(0x4dff66, 12, 14, 1.7); this.scene.add(this.starLight);
    this.ringMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      ...additive, fog: false, uniforms: { uR: { value: 0 }, uA: { value: 0 } },
      vertexShader: 'varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 v;uniform float uR,uA;void main(){float d=abs(length(v)-uR);gl_FragColor=vec4(vec3(.55,1.,.6)*uA*(smoothstep(.022,.006,d)+.25*exp(-d*26.)),1.);${OUT}}`,
    }));
    this.scene.add(this.ringMesh);
  }

  ribbon(points, widths) {
    const pos = [], idx = [];
    points.forEach((p, i) => { pos.push(p.x, p.y, p.z - widths[i] / 2, p.x, p.y, p.z + widths[i] / 2); if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  bow(mat, k) {
    const G = new THREE.Group();
    for (const s of [-1, 1]) {
      const p = [], w = []; for (let i = 0; i <= 28; i++) { const f = i / 28, r = 0.5 * Math.pow(Math.sin(Math.PI * f), 0.8), b = lerp(-0.12, 1.12, f); p.push(new V3(s * r * Math.cos(b), r * Math.sin(b), 0)); w.push(0.13 + 0.14 * Math.sin(Math.PI * f)); }
      G.add(new THREE.Mesh(this.ribbon(p, w), mat));
      const q = [], v = []; for (let i = 0; i <= 14; i++) { const f = i / 14; q.push(new V3(s * f * 0.52, 0.05 + 0.06 * Math.sin(f * 7), f * 0.26)); v.push(0.13 + f * 0.05); }
      G.add(new THREE.Mesh(this.ribbon(q, v), mat));
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 10), mat); knot.scale.set(1.1, 0.95, 1.25); knot.position.y = 0.06; G.add(knot);
    G.scale.setScalar(k); return G;
  }

  buildGifts() {
    const { scene } = this;
    const gold = new THREE.MeshStandardMaterial({ color: 0xf5bb4c, metalness: 0.75, roughness: 0.32, envMapIntensity: 2.4, emissive: 0x5a3606, emissiveIntensity: 0.7, side: THREE.DoubleSide });
    const silver = new THREE.MeshStandardMaterial({ color: 0xdfe6f2, metalness: 0.8, roughness: 0.3, envMapIntensity: 1.7, side: THREE.DoubleSide });
    const red = new THREE.MeshStandardMaterial({ color: 0xb01024, metalness: 0.35, roughness: 0.4, envMapIntensity: 1.2, side: THREE.DoubleSide });
    const box = (w, h, d, m, y, parent) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.y = y; b.castShadow = b.receiveShadow = true; parent.add(b); return b; };
    const plain = (x, z, ry, w, h, d, color, band, k) => {
      const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, envMapIntensity: 0.8 }); g.position.set(x, groundY(x, z) - 0.02, z); g.rotation.y = ry;
      const lid = Math.min(0.24, h * 0.24);
      box(w, h - lid, d, m, (h - lid) / 2, g); box(w * 1.06, lid, d * 1.06, m, h - lid / 2, g);
      box(w * 0.15, h + 0.012, d * 1.075, band, h / 2 + 0.004, g); box(w * 1.075, h + 0.01, d * 0.15, band, h / 2 + 0.003, g);
      const b = this.bow(band, k); b.position.y = h + 0.01; g.add(b); scene.add(g); this.boxes.push(g);
    };
    this.boxes = [];
    plain(2.95, 4.35, 0.3, 0.72, 0.66, 0.72, 0xe9edf5, red, 0.62);
    plain(3.6, 3.15, -0.2, 0.92, 1.85, 0.92, 0x152a78, silver, 0.85);
    plain(4.75, 3.95, 0.24, 1.2, 1.0, 1.1, 0xae1322, gold, 0.95);

    // 緑色の箱。本体とふたを別々に動かす。
    const paper = canvasTexture(512, 512, (g, w) => {
      g.fillStyle = '#0b6a37'; g.fillRect(0, 0, w, w); const r = rng(4);
      for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
        const cx = (x + (y % 2) * 0.5 + 0.25) * 102.4, cy = (y + 0.5) * 102.4, s = 21 + r() * 6, a0 = r() * 0.6;
        g.beginPath(); for (let i = 0; i < 10; i++) { const a = a0 + (i * Math.PI) / 5, q = i % 2 ? s * 0.42 : s; g.lineTo(cx + Math.sin(a) * q, cy - Math.cos(a) * q); } g.closePath(); g.fillStyle = '#f3c14e'; g.fill();
      }
    });
    const side = (u, v) => { const t = paper.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(u, v); t.needsUpdate = true; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.42, envMapIntensity: 0.9 }); };
    const G = new THREE.Group(); G.position.set(BOX.x, 0.02, BOX.z); G.rotation.y = BOX.ry; scene.add(G); this.giftGroup = G; this.boxes.unshift(G);
    this.boxes.forEach((b) => { b.userData.y = b.position.y; b.rotation.order = 'YXZ'; });
    const lidH = 0.25, bodyH = BOX.h - lidH, { w, d } = BOX;
    this.innerMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const sm = [side(0.75, 0.55), side(0.75, 0.55), this.innerMat, side(1, 1), side(1, 0.55), side(1, 0.55)];
    box(w, bodyH, d, sm, bodyH / 2, G);
    // 口の縁
    for (const [ww, dd, x, z] of [[w, 0.05, 0, d / 2 - 0.025], [w, 0.05, 0, -d / 2 + 0.025], [0.05, d, w / 2 - 0.025, 0], [0.05, d, -w / 2 + 0.025, 0]]) { const r = box(ww, 0.05, dd, side(1, 0.1), bodyH + 0.012, G); r.position.x = x; r.position.z = z; r.castShadow = false; }
    const strip = (ww, hh, dd, x, y, z, p) => { const b = box(ww, hh, dd, gold, y, p); b.position.x = x; b.position.z = z; b.castShadow = false; };
    strip(0.2, bodyH, 0.02, 0, bodyH / 2, d / 2 + 0.008, G); strip(0.2, bodyH, 0.02, 0, bodyH / 2, -d / 2 - 0.008, G);
    strip(0.02, bodyH, 0.2, w / 2 + 0.008, bodyH / 2, 0, G); strip(0.02, bodyH, 0.2, -w / 2 - 0.008, bodyH / 2, 0, G);
    const pivot = new THREE.Group(); G.add(pivot); this.lid = pivot; this.lidRest = new V3(0, bodyH + 0.02, 0);
    const lm = side(1, 0.2), top = side(1, 0.78); box(w * 1.06, lidH, d * 1.07, [lm, lm, top, (this.underMat = new THREE.MeshBasicMaterial({ color: 0x000000 })), lm, lm], lidH / 2, pivot);
    strip(0.2, lidH + 0.016, d * 1.07 + 0.03, 0, lidH / 2 + 0.004, 0, pivot); strip(w * 1.06 + 0.03, lidH + 0.014, 0.2, 0, lidH / 2 + 0.003, 0, pivot);
    const b = this.bow(gold, 1.12); b.position.y = lidH + 0.01; pivot.add(b);
    this.tag = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.8, envMapIntensity: 0.4, emissive: 0xffffff, emissiveIntensity: 0.22 }));
    this.tag.position.set(0.02, bodyH * 0.47, d / 2 + 0.045); this.tag.rotation.z = 0.035; this.tag.renderOrder = 1; G.add(this.tag);

    this.boxLight = new THREE.PointLight(0xffc068, 0, 20, 1.5); this.boxLight.position.set(BOX.x, 1.5, BOX.z + 0.2); scene.add(this.boxLight);
    this.boxGlow = this.sprite(this.glow, 0xffbe5c, 1); this.boxGlow.position.set(BOX.x, bodyH + 0.12, BOX.z);
    // 上に広がる半透明の光柱
    const bg = new THREE.PlaneGeometry(1, 1); bg.translate(0, 0.5, 0);
    this.beam = new THREE.Mesh(bg, new THREE.ShaderMaterial({
      ...additive, fog: false, side: THREE.DoubleSide, uniforms: { uT: this.clock, uK: { value: 0 }, uRise: { value: 0 } },
      vertexShader: 'varying vec2 v;void main(){v=vec2(position.x*2.,position.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 v;uniform float uT,uK,uRise;${NOISE}void main(){float w=mix(.13,.9,pow(max(v.y,0.),.85));float x=v.x/w;
        float s=.62+.38*noise(vec2(x*7.+3.,uT*.0011))+.3*noise(vec2(x*19.,uT*.002));
        float k=exp(-x*x*2.4)*smoothstep(1.,.75,abs(v.x))*(exp(-v.y*3.4)*1.5+.24*(1.-v.y))*smoothstep(uRise,uRise-.3,v.y)*smoothstep(1.,.7,v.y);
        gl_FragColor=vec4(mix(vec3(1.,.63,.22),vec3(1.,.9,.66),exp(-x*x*5.)*exp(-v.y*2.))*k*s*uK,1.);${OUT}}`,
    }));
    this.beam.scale.set(8.5, 15, 1); this.beam.position.set(BOX.x, bodyH, BOX.z); scene.add(this.beam);
  }

  buildSleigh() {
    this.santa = buildSanta(merge, this.glow); this.santa.root.scale.setScalar(1.15); this.santa.root.visible = false; this.scene.add(this.santa.root);
    const rnd = rng(58), n = (k, f) => Float32Array.from({ length: k }, f);
    const dot = `varying vec4 c;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;gl_FragColor=vec4(c.rgb*c.a*(exp(-r*r*9.)*1.3+.22*(1.-r)),1.);${OUT}}`;
    // ソリの後ろに残る金色の光
    const TN = 700; this.sledN = TN; this.sledS = { value: -1 };
    this.sled = this.points({ position: [new Float32Array(TN * 3), 3], aV: [n(TN * 3, () => rnd() - 0.5), 3], aE: [new Float32Array(TN), 1], aS: [n(TN, rnd), 1] }, { uS: this.sledS }, `
      attribute vec3 aV;attribute float aE,aS;uniform float uS,uPx;varying vec4 c;
      void main(){float a=(uS-aE)*.001,L=.7+aS*1.3;float k=a<0.?0.:max(0.,1.-a/L);vec3 p=position+aV*(.35+a*.8)+vec3(0.,-.35*a*a,0.);
      vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=k>0.?projectionMatrix*m:vec4(9.,9.,9.,1.);
      gl_PointSize=max(uPx*mix(.06,.17,aS*aS)*(.4+.6*k)/-m.z,1.5);c=vec4(mix(vec3(1.,.55,.15),vec3(1.,.9,.6),k),k*k*(1.+.8*sin(a*28.*(.5+aS)+aS*60.)));}`, dot);
    this.sled.renderOrder = 3; this.sled.visible = false;
    // 着地で舞う雪
    const PN = 46, o = [], v = [], id = []; GIFTS.forEach((g, i) => { for (let k = 0; k < PN; k++) { const a = rnd() * 6.283, r = 0.45 + rnd() * 0.35; o.push(g.x + Math.cos(a) * r, 0.08, g.z + Math.sin(a) * r); v.push(Math.cos(a) * (0.6 + rnd() * 1.5), 0.8 + rnd() * 1.7, Math.sin(a) * (0.6 + rnd() * 1.5)); id.push(i); } });
    this.puffA = { value: new THREE.Vector4(-1, -1, -1, -1) };
    this.puff = this.points({ position: [o, 3], aV: [v, 3], aI: [id, 1] }, { uA: this.puffA }, `
      attribute vec3 aV;attribute float aI;uniform vec4 uA;uniform float uPx;varying float a;
      void main(){float t=(aI<.5?uA.x:aI<1.5?uA.y:aI<2.5?uA.z:uA.w)*.001;float k=t<0.?0.:max(0.,1.-t/.85);vec3 p=position+aV*t*.8+vec3(0.,-2.1*t*t,0.);
      vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=k>0.?projectionMatrix*m:vec4(9.,9.,9.,1.);gl_PointSize=max(uPx*(.13+.3*t)/-m.z,1.5);a=k*.6;}`,
      `varying float a;void main(){float r=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(.9,.95,1.,a*smoothstep(1.,.1,r));${OUT}}`, { blending: THREE.NormalBlending });
    this.puff.renderOrder = 5; this.puff.visible = false;
  }

  /** サンタの通過と、箱の落下。箱は着地するまで置かれていない。 */
  updateSanta(v) {
    const { S, now } = v, { tm, ext, reduced } = this, st = tm.starTap, c = S < 0 || reduced ? null : sleigh(S, tm, ext), r = this.santa.root;
    r.visible = !!c; if (c) { r.position.set(c.x, c.y, c.z); r.rotation.z = c.pitch * 0.55; this.santa.animate(S); }
    this.sled.visible = !reduced && S >= st.santa && S < st.santaGone + 2200; this.sledS.value = S;
    const ages = [0, 0, 0, 0]; let key = '';
    this.boxes.forEach((b, i) => {
      const g = S < 0 ? null : giftAt(i, S, tm, ext, reduced); b.visible = !!g; ages[i] = g && !reduced ? g.age : -1; key += g?.k === 1 ? (g.age > 430 ? 2 : 1) : 0; if (!g) return;
      const q = g.squash; b.position.set(g.x, g.y + b.userData.y, g.z); b.rotation.set(g.spin * 0.5, GIFTS[i].ry + g.spin, g.spin * 0.7); b.scale.set(g.scale * (1 + q * 0.5), g.scale * (1 - q), g.scale * (1 + q * 0.5)); b.updateMatrixWorld();
    });
    this.puffA.value.set(...ages); this.puff.visible = !reduced && ages.some((a) => a >= 0 && a < 900);
    if (key !== this.shadowKey) { this.shadowKey = key; this.renderer.shadowMap.needsUpdate = true; }
  }

  points(attrs, uniforms, vertexShader, fragmentShader, opt = {}) {
    const g = new THREE.BufferGeometry();
    for (const [k, [arr, n]] of Object.entries(attrs)) g.setAttribute(k, new THREE.BufferAttribute(arr instanceof Float32Array ? arr : new Float32Array(arr), n));
    if (!g.attributes.position) g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(Object.values(attrs)[0][0].length / Object.values(attrs)[0][1] * 3), 3));
    const p = new THREE.Points(g, new THREE.ShaderMaterial({ ...additive, fog: false, uniforms: { uPx: this.px, uT: this.clock, ...uniforms }, vertexShader, fragmentShader: fragmentShader + '', ...opt }));
    p.frustumCulled = false; this.scene.add(p); return p;
  }

  buildParticles() {
    const rnd = rng(77), many = (n, f) => Float32Array.from({ length: n }, f);
    const dot = `varying vec4 c;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;gl_FragColor=vec4(c.rgb*c.a*(exp(-r*r*9.)*1.3+.22*(1.-r)),1.);${OUT}}`;
    // 雪。視点の前方の箱の中を循環する。
    const SN = 1150;
    this.snowC = { value: new V3() };
    this.snow = this.points({ aB: [many(SN * 3, rnd), 3], aS: [many(SN * 2, rnd), 2] }, { uC: this.snowC }, `
      attribute vec3 aB;attribute vec2 aS;uniform vec3 uC;uniform float uT,uPx;varying float a;varying float soft;
      void main(){float t=uT*.001;vec3 B=vec3(54.,25.,54.);vec3 p=aB*B;p.y-=t*(.75+aS.x*1.05);
      p.x+=sin(t*.23)*1.7+t*.32*(.4+aS.y)+sin(t*(.5+aS.x*.7)+aS.y*40.)*.5;p.z+=cos(t*(.4+aS.y*.6)+aS.x*40.)*.45;
      p=mod(p-uC+B*.5,B)+uC-B*.5;vec4 m=modelViewMatrix*vec4(p,1.);float z=-m.z;gl_Position=projectionMatrix*m;
      float s=uPx*mix(.05,.12,aS.x*aS.x)/max(z,.1);gl_PointSize=clamp(s,2.2,uPx*.018);soft=smoothstep(8.,2.,z);
      a=smoothstep(1.2,3.,z)*smoothstep(48.,24.,z)*mix(.85,.32,soft)*clamp(s/2.2,.35,1.);}`,
      `varying float a;varying float soft;void main(){float r=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(.88,.94,1.,a*smoothstep(1.,mix(.35,0.,soft),r));${OUT}}`, { blending: THREE.NormalBlending });
    this.snow.renderOrder = 6; this.snowMax = SN;

    // 星の軌跡
    const TN = 1500; this.trailN = TN; this.uS = { value: -1 };
    this.trail = this.points({ position: [new Float32Array(TN * 3), 3], aV: [many(TN * 3, () => rnd() - 0.5), 3], aE: [new Float32Array(TN), 1], aS: [many(TN, rnd), 1] }, { uS: this.uS }, `
      attribute vec3 aV;attribute float aE,aS;uniform float uS,uPx;varying vec4 c;
      void main(){float a=(uS-aE)*.001,L=.75+aS*1.25;float k=a<0.||uS<0.?0.:1.-a/L;vec3 p=position+aV*(.10+a*.75)+vec3(0.,-.28*a*a,0.);
      vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=k>0.?projectionMatrix*m:vec4(9.,9.,9.,1.);
      gl_PointSize=max(uPx*mix(.07,.19,aS*aS)*(.4+.6*k)/-m.z,1.5);c=vec4(mix(vec3(.1,1.,.2),vec3(.6,1.,.65),k),k*k*(1.1+.9*sin(a*30.*(.5+aS)+aS*60.)));}`, dot);
    this.trail.renderOrder = 3;

    // 頂上で広がる光の粉
    const DN = 260;
    this.dust = this.points({ aV: [many(DN * 3, () => rnd() * 2 - 1), 3], aS: [many(DN, rnd), 1] }, { uA: { value: -1 } }, `
      attribute vec3 aV;attribute float aS;uniform float uA,uPx;varying vec4 c;
      void main(){float a=uA*.001,L=1.2+aS*1.4,k=a<0.?0.:max(0.,1.-a/L);vec3 p=vec3(0.,${STAR_TOP.toFixed(2)},0.)+normalize(aV)*(1.-exp(-a*2.6))*(1.+aS*2.6)+vec3(0.,-.75*a*a,0.);
      vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=k>0.?projectionMatrix*m:vec4(9.,9.,9.,1.);gl_PointSize=max(uPx*.15*(.5+aS)/-m.z,1.5);c=vec4(.35,1.,.4,k*(1.1+.8*sin(a*22.+aS*50.)));}`, dot);

    // 箱から立ち上る粒
    const RN = 420;
    this.rise = this.points({ aS: [many(RN * 4, rnd), 4] }, { uG: { value: -1 }, uO: { value: new V3(BOX.x, BOX.h * 0.75, BOX.z) }, uLess: { value: 0 } }, `
      attribute vec4 aS;uniform float uG,uPx,uLess;uniform vec3 uO;varying vec4 c;
      void main(){float g=uG*.001,L=2.2+aS.x*2.4,t=g-.1-aS.y*L;float a=mod(t,L);float k=(uG<0.||t<0.||aS.w<uLess)?0.:sin(3.1416*min(a/L*1.02,1.));
      float an=aS.z*6.2832+a*.7;vec3 p=uO+vec3(cos(an),0.,sin(an))*(.15+a*.34*aS.w)*(1.+.3*a)+vec3(0.,a*(1.5+aS.x*1.5),0.);
      vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=k>0.?projectionMatrix*m:vec4(9.,9.,9.,1.);gl_PointSize=max(uPx*mix(.05,.15,aS.w*aS.w)/-m.z,1.5);
      c=vec4(1.,.72,.3,k*(.9+.6*sin(a*14.+aS.z*50.)));}`, dot);

  }

  buildFireworks() {
    const rnd = rng(31), N = 140, K = 9, TR = 46, dir = [], aux = [];
    for (let i = 0; i < N; i++) {
      const y = 1 - (2 * (i + 0.5)) / N, a = i * 2.39996, r = Math.sqrt(1 - y * y), s = 0.86 + rnd() * 0.18, q = rnd();
      for (let k = 0; k < K; k++) { dir.push(Math.cos(a) * r * s, y * s, Math.sin(a) * r * s); aux.push(k * 0.03, q, 0); }
    }
    for (let i = 0; i < TR; i++) { dir.push(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5); aux.push(i / TR, rnd(), 1); }
    for (let i = 0; i < 6; i++) {
      const u = { uA: { value: -1 }, uB: { value: 900 }, uF: { value: new V3() }, uO: { value: new V3() }, uC1: { value: new V3() }, uC2: { value: new V3() }, uR: { value: 7 } };
      const p = this.points({ aD: [dir, 3], aX: [aux, 3] }, u, `
        attribute vec3 aD,aX;uniform float uA,uB,uR,uPx;uniform vec3 uF,uO,uC1,uC2;varying vec4 c;
        void main(){vec3 p;float k=0.,s=.3;vec3 col;
        if(aX.z>.5){float t=(uA-aX.x*420.)/uB;float on=step(0.,t)*step(t,1.)*step(0.,uA);float e=1.-pow(max(1.-clamp(t,0.,1.),0.0001),1.9);
          p=mix(uF,uO,e)+aD*aX.x*.9;k=on*(1.-aX.x)*.9*(1.-smoothstep(uB,uB+300.,uA));col=vec3(1.,.72,.32);s=.42*(1.-aX.x*.6);}
        else{float t=(uA-uB)*.001-aX.x;float L=1.75+aX.y*.6;k=t<0.?0.:pow(max(0.0001,1.-t/L),1.35)*(1.-aX.x*3.9);
          p=uO+aD*uR*(1.-exp(-2.7*max(t,0.)))+vec3(0.,-1.05*t*t,0.);col=mix(vec3(1.),mix(uC1,uC2,step(.62,aX.y)),smoothstep(0.,.22,t));
          k*=mix(1.,.55+.75*fract(sin(floor(uA*.03)+aX.y*91.)*43758.5),smoothstep(.7,1.4,t));s=.36*(1.-aX.x*2.2);}
        vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=k>0.?projectionMatrix*m:vec4(9.,9.,9.,1.);gl_PointSize=max(uPx*s/-m.z,1.5);c=vec4(col,k*1.3);}`, dot2());
      p.renderOrder = -5; p.visible = false;
      const flash = this.sprite(this.glow, 0xffffff, 1); flash.visible = false; flash.renderOrder = -5;
      this.fws.push({ p, u, flash, at: -1, open: 0, burst: false, col: new THREE.Color() });
    }
    function dot2() { return `varying vec4 c;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;gl_FragColor=vec4(c.rgb*c.a*(exp(-r*r*7.)*1.4+.12*(1.-r)),1.);${OUT}}`; }
    this.fwColors = [[1, 0.72, 0.3], [1, 0.95, 0.85], [1, 0.16, 0.13], [0.22, 1, 0.42], [0.25, 0.8, 1], [1, 0.42, 0.72]].map((c) => new V3(...c));
  }

  /* ---------- 画面サイズと構図 ---------- */
  resize(w, h, dpr, final) {
    this.w = w; this.h = h; this.deviceDpr = dpr; this.final = final;
    const aspect = w / h;
    this.camera.aspect = aspect; this.camera.updateProjectionMatrix();
    this.shots = solveShots(aspect, final);
    // サンタが現れる位置と去る位置を、画面のすぐ外に決める
    const edge = (goal, a, b) => { for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (project(this.shots.C, aspect, [m, 6.5, SLEIGH_Z])[0] < goal) a = m; else b = m; } return a; };
    this.ext = [edge(0, -60, 0) - 7.2, edge(100, 0, 60) + 3.2];
    { const { santa, santaGone } = this.tm.starTap, p = this.sled.geometry.attributes.position, e = this.sled.geometry.attributes.aE;
      for (let i = 0; i < this.sledN; i++) { const t = lerp(santa, santaGone - 1, i / this.sledN), c = sleigh(t, this.tm, this.ext); p.setXYZ(i, c.x - 1.5, c.y + 0.1, c.z); e.setX(i, t); } p.needsUpdate = e.needsUpdate = true; }
    const F = this.shots.F;
    const moonAt = unproject(F, aspect, final.moonX, final.moonY, 430);
    this.moon.position.set(...moonAt); this.moon.lookAt(...basis(F).pos);
    const r = 430 * Math.tan((FOV * Math.PI) / 360) * 2 * 0.056 * clamp(aspect / 0.9, 0.72, 1);
    this.moon.scale.setScalar(r); this.moonGlow.position.set(...moonAt); this.moonGlow.scale.setScalar(r * 9);
    this.moonLight.position.set(...moonAt).normalize().multiplyScalar(38); this.moonLight.position.y = clamp(this.moonLight.position.y, 17, 26); this.moonLight.target.position.set(0, 3, 1);
    this.renderer.shadowMap.needsUpdate = true;
    this.applyTier();
  }

  applyTier() {
    const q = TIERS[this.tier], dpr = Math.min(this.deviceDpr, q.dpr, 2), { w, h } = this;
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false);
    this.px.value = (h * dpr) / (2 * Math.tan((FOV * Math.PI) / 360));
    this.snow.geometry.setDrawRange(0, Math.round(this.snowMax * q.snow));
    if (q.bloom) {
      if (!this.composer) {
        const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
        this.composer = new EffectComposer(this.renderer, rt);
        this.composer.addPass(new RenderPass(this.scene, this.camera));
        // 計算できなかった画素が発光処理で画面全体へ広がるのを防ぐ
        this.composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
          fragmentShader: 'uniform sampler2D tDiffuse;varying vec2 v;void main(){vec4 c=texture2D(tDiffuse,v);bool ok=c.r>=0.&&c.r<1e4&&c.g>=0.&&c.g<1e4&&c.b>=0.&&c.b<1e4;gl_FragColor=ok?vec4(min(c.rgb,vec3(24.)),1.):vec4(0.,0.,0.,1.);}' }));
        this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.55, 0.92));
        this.composer.addPass(new OutputPass());
      }
      this.composer.setPixelRatio(dpr); this.composer.setSize(w, h);
    } else if (this.composer) { this.composer.passes.forEach((p) => p.dispose?.()); this.composer.dispose(); this.composer = null; }
  }
  lower() { if (this.tier < TIERS.length - 1) { this.tier++; this.applyTier(); return true; } return false; }

  raise() { if (this.tier > 0) { this.tier--; this.applyTier(); return true; } return false; }

  setTag(label, name, style) {
    const t = drawTag(label, name, style, BOX.w * 0.9);
    const tex = new THREE.CanvasTexture(t.canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const m = this.tag.material; m.map?.dispose(); m.map = m.emissiveMap = tex; m.needsUpdate = true;
    this.tag.scale.set(t.w, t.h, 1);
  }

  async prepare() {
    const within = (job, ms) => Promise.race([job, new Promise((r) => setTimeout(r, ms))]);
    await within(this.moonReady, 2500);
    // 画像処理が混み合うと完了の知らせが届かないことがある。待ち続けず先へ進み、残りは初回描画時に用意する
    try { await within(this.renderer.compileAsync(this.scene, this.camera), 3000); } catch { /* 初回描画時に用意される */ }
  }

  /** カードを最初から開く */
  reset() {
    this.starFrom = null; this.nextFw = null; this.fwCount = 0;
    for (const f of this.fws) { f.at = -1; f.p.visible = f.flash.visible = false; f.u.uA.value = -1; }
  }

  starTapped(v) {
    this.starFrom = starIdle(v.now); this.spinFrom = this.idleSpin(v.now);
    const { lift, crown } = this.tm.starTap, p = this.trail.geometry.attributes.position, e = this.trail.geometry.attributes.aE;
    for (let i = 0; i < this.trailN; i++) { const t = this.reduced ? -1e6 : lerp(lift * 0.7, crown, i / this.trailN); const q = starPath(t, this.starFrom, this.tm); p.setXYZ(i, ...q); e.setX(i, t); }
    p.needsUpdate = e.needsUpdate = true;
  }
  idleSpin(now) { return this.reduced ? 0 : 0.85 * Math.sin(now * 0.0009); }

  /* ---------- 毎フレーム ---------- */
  render(v) {
    const { tm, camera } = this, st = tm.starTap, gt = tm.giftTap, { S, G, now } = v;
    this.clock.value = now;
    const pose = cameraPose(this.shots, v, tm), b = basis(pose);
    camera.position.set(...b.pos); camera.lookAt(b.pos[0] + b.f[0], b.pos[1] + b.f[1], b.pos[2] + b.f[2]); camera.updateMatrixWorld();
    this.snowC.value.set(b.pos[0] + b.f[0] * 21, Math.max(b.pos[1] + 4, 9), b.pos[2] + b.f[2] * 21);

    this.updateSanta(v); this.updateStar(v, pose); this.updateGift(v, pose); this.updateFireworks(v);
    this.updateMeteor(now, pose, b);

    const lit = S < 0 ? 0 : prog(S, st.lift, st.arrive);
    this.bulbS.value = S < 0 ? -1 : Math.min(S, 1e5);
    this.treeLit.value = S < 0 ? -2 : lerp(TREE.baseY - 0.6, STAR_TOP + 1.5, lit);
    this.treeLight.intensity = 34 * lit; this.ground.uTree.value = lit;
    const rt = S < 0 ? -1 : S - st.crown + 60;
    this.ground.uRing.value.set(rt < 0 ? 0 : 1 + 24 * (1 - Math.pow(1 - prog(rt, 0, 1050), 1.7)), rt < 0 ? 0 : 1.25 * (1 - smooth(rt, 350, 1050)) * (this.reduced ? 0.35 : 1));
    // 縦画面では到着文の後ろに月が来るため、文字が読めるよう弱める
    const dim = this.w < this.h ? (S < 0 ? lerp(1, 0.22, smooth(v.T, 700, tm.scene.intro)) : lerp(0.22, 1, smooth(S, 200, 1200))) : 1;
    this.moon.material.uniforms.uDim.value = dim; this.moonGlow.material.opacity = dim;
    this.auroraDim.value = lerp(1, 0.5, G < 0 ? 0 : smooth(G, gt.beamOff, gt.greeting + 600)) * (this.composer ? 1 : 0.5);

    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, camera);
  }

  updateStar(v, pose) {
    const { S, now, T } = v, { tm, starMesh: m } = this, st = tm.starTap;
    let p, spin, big = 0.52, flash = 0, crown = 0, fade = 1;
    if (S < 0) { p = starIdle(this.reduced ? 0 : now); spin = this.idleSpin(now); fade = smooth(T, 0, 500); }
    else {
      p = starPath(S, this.starFrom, tm);
      const k = smoother(S, 0, st.crown);
      spin = lerp(this.spinFrom, pose.az + Math.PI * 8, k);
      if (S >= st.crown) spin = pose.az;
      big = lerp(0.52, 0.8, smooth(S, st.lift, st.arrive));
      flash = Math.exp(-Math.pow((S - 130) / 130, 2)) * 1.3;
      crown = S < st.crown - 100 ? 0 : smooth(S, st.crown - 100, st.crown + 130) * (1 - 0.78 * smooth(S, st.crown + 200, st.crown + 1100));
      if (this.reduced) { p = S < st.lift ? this.starFrom : [0, STAR_TOP, 0]; spin = pose.az; flash = 0; crown *= 0.4; fade = S < st.lift ? 1 - smooth(S, 100, st.lift - 60) : smooth(S, st.arrive - 500, st.arrive); }
    }
    m.position.set(...p); m.rotation.set(0, spin, 0); m.scale.setScalar(big * Math.max(fade, 0.001) * (1 + 0.18 * crown + 0.12 * flash));
    m.material.emissiveIntensity = 0.62 + 0.5 * crown + 0.7 * flash;
    const breathe = 1 + 0.07 * Math.sin(now * 0.0023), g = this.starGlow;
    const toCam = new V3().copy(this.camera.position).sub(m.position).normalize().multiplyScalar(0.35);
    g.position.copy(m.position).add(toCam); g.scale.setScalar(big * (6.4 + 9 * crown + 5 * flash) * breathe); g.material.opacity = fade * (0.62 + 0.38 * Math.min(1, crown + flash));
    const f = this.starFlare; f.position.copy(m.position).add(toCam.multiplyScalar(1.6)); f.scale.setScalar(big * (6 + 14 * crown)); f.material.opacity = clamp(crown * 0.95 + flash * 0.5); f.visible = f.material.opacity > 0.01;
    this.starLight.position.set(p[0], p[1] + 0.1, p[2] + (S < 0 ? 0.5 : 0)); this.starLight.intensity = fade * (S < 0 ? 5 : lerp(5, 12, smooth(S, 0, st.arrive)) + 34 * crown + 8 * flash);
    const low = clamp(1.6 - p[1] * 0.42); this.ground.uStarP.value.set(p[0], p[2], fade * low * 0.5 * breathe, 0);
    const r = this.ringMesh; r.visible = v.state === 'WAIT_STAR';
    if (r.visible) { const k = this.reduced ? 0.6 : ((now - v.waitAt) % 2300) / 2300; r.position.copy(m.position); r.quaternion.copy(this.camera.quaternion); r.scale.setScalar(1.5); r.material.uniforms.uR.value = lerp(0.34, 0.95, 1 - Math.pow(1 - k, 2)); r.material.uniforms.uA.value = 0.95 * smooth(k, 0, 0.12) * (1 - smooth(k, 0.3, 1)); }
    this.uS.value = S < 0 ? -1 : Math.min(S, 1e5); this.trail.visible = S >= 0 && S < st.crown + 2500 && !this.reduced;
    const d = S < 0 ? -1 : S - st.crown + 80; this.dust.visible = d > 0 && d < 3200 && !this.reduced; this.dust.material.uniforms.uA.value = d;
    const s = this.toScreen(m.position), e = this.pxAt(m.position) * big; this.star = { x: s.x, y: s.y, r: e };
  }

  updateGift(v, pose) {
    const { G, S, now } = v, { tm, lid } = this, gt = tm.giftTap, O = this.lidRest;
    let leak = 0; lid.visible = true;
    if (G < 0) {
      const c = v.state === 'WAIT_GIFT' && !this.reduced ? ((now - v.waitAt) % 1800) / 1800 : 1;
      leak = Math.sin(Math.PI * smooth(c, 0.12, 0.72)); if (v.state === 'WAIT_GIFT' && this.reduced) leak = 0.7;
      const a = 0.17 * leak, W = BOX.w * 0.53;                       // 右の縁を支点に、左側を持ち上げる
      lid.position.set(O.x + W * (1 - Math.cos(a)), O.y + W * Math.sin(a), O.z); lid.rotation.set(0.05 * leak, 0, -a); lid.scale.setScalar(1);
      this.lidFrom = { a, leak };
    } else {
      const t = G / 1000, L = this.reduced ? 0.5 : 1.55, k = clamp(t / L);
      if (this.reduced) { lid.position.set(O.x, O.y + k * 1.2, O.z); lid.rotation.set(0, 0, 0); lid.scale.setScalar(Math.max(0.001, 1 - k)); }
      else {
        // 左上へ飛び、回りながら木の左手前の雪に落ちる
        const e = 1 - Math.pow(1 - k, 1.6);
        lid.position.set(lerp(O.x, -4.7, e), O.y + 11.2 * t * Math.exp(-t * 0.35) * (1 - k) + (k >= 1 ? 0 : 0) - (O.y - 0.08) * k * k * k, lerp(O.z, 1.5, e));
        const q = 1 - Math.pow(1 - k, 1.3); lid.rotation.set(-0.16 * k - 5.2 * q * (1 - q), 0.9 * q, lerp(-this.lidFrom.a, Math.PI * 2 + 0.13, q)); lid.scale.setScalar(1);
      }
      if (k >= 1 && this.reduced) lid.visible = false;
    }
    const open = G < 0 ? 0 : smooth(G, 40, 350), settle = G < 0 ? 0 : smooth(G, gt.beamOff - 500, gt.frameSet);
    const inner = leak * 1.5 + open * lerp(3.4, 1.9, settle); this.innerMat.color.setRGB(inner, inner * 0.72, inner * 0.3);
    const under = G < 0 ? leak * 1.2 : 0.02 + 1.1 * (1 - smooth(G, 80, 520)); this.underMat.color.setRGB(under, under * 0.66, under * 0.24);
    const gl = this.boxGlow, soft = this.reduced ? 0.45 : 1;
    gl.material.opacity = clamp(leak * 0.38 + open * lerp(0.7, 0.55, settle) * soft); gl.scale.setScalar(lerp(2.6, lerp(5.2, 4.2, settle), open)); gl.visible = gl.material.opacity > 0.01;
    this.boxLight.intensity = leak * 6 + open * lerp(30, 16, settle) * soft;
    this.ground.uBoxP.value.z = leak * 0.12 + open * lerp(0.46, 0.34, settle) * soft;
    const be = this.beam, k = G < 0 ? 0 : smooth(G, 90, 420) * (1 - smooth(G, gt.beamOff, gt.frameSet)) * (this.reduced ? 0.4 : 1);
    be.visible = k > 0.001; be.rotation.y = pose.az + pose.yaw; be.material.uniforms.uK.value = 1.1 * k; be.material.uniforms.uRise.value = 1.35 * smooth(G, 60, 850);
    const ri = this.rise.material.uniforms; this.rise.visible = G >= 0; ri.uG.value = G; ri.uLess.value = G < 0 ? 0 : 0.62 * smooth(G, gt.beamOff, gt.greeting + 1500);

    // 操作領域: 箱、ふた、リボンの外接範囲
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const q = new V3();
    for (const x of [-0.8, 0.8]) for (const y of [0, 1.65]) for (const z of [-0.6, 0.62]) { this.giftGroup.localToWorld(q.set(x, y, z)); const s = this.toScreen(q); x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); }
    this.gift = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
    this.mouth = this.toScreen(gl.position);
  }

  updateMeteor(now, pose, b) {
    const m = this.reduced ? null : meteor(now), o = this.meteor; o.visible = !!m; if (!m) return;
    const D = 420, aspect = this.w / this.h;
    // 流れ始めの視点で通り道を空に固定し、その後カメラが動いても空に残す
    if (this.meteorId !== m.id) { this.meteorId = m.id; this.meteorPath = [new V3(...unproject(pose, aspect, m.x0, m.y0, D)), new V3(...unproject(pose, aspect, m.x1, m.y1, D))]; }
    const [A, B] = this.meteorPath, e = 1 - Math.pow(1 - m.k, 1.35), head = A.clone().lerp(B, e), tail = A.clone().lerp(B, Math.max(0, e - 0.62 * smooth(m.k, 0, 0.5)));
    const side = B.clone().sub(A).cross(new V3(...b.f)).normalize().multiplyScalar(D * 0.009), q = o.geometry.attributes.position;
    [[tail, -1], [tail, 1], [head, -1], [head, 1]].forEach(([p, s], i) => q.setXYZ(i, p.x + side.x * s, p.y + side.y * s, p.z + side.z * s)); q.needsUpdate = true;
    o.material.uniforms.uL.value = Math.max(2, head.distanceTo(tail) / (D * 0.009));
    o.material.uniforms.uA.value = smooth(m.k, 0, 0.12) * (1 - smooth(m.k, 0.68, 1));
  }

  updateFireworks(v) {
    const { G } = v, gt = this.tm.giftTap, fly = gt.firstBurst - gt.firstLaunch, flash = this.ground.uFw.value.setRGB(0, 0, 0);
    if (G >= 0) {
      this.nextFw ??= gt.firstLaunch;
      if (this.reduced && this.fwCount) this.nextFw = Infinity;
      if (G >= this.nextFw) {
        const cap = this.reduced ? 1 : TIERS[this.tier].fw, busy = this.fws.filter((f) => f.at >= 0).length, f = this.fws.find((x) => x.at < 0);
        if (f && busy < cap + 1) this.launch(f, this.nextFw, fly);
        this.nextFw = Math.max(this.nextFw, G - 400) + 1000 + Math.random() * 1000;
      }
    }
    for (const f of this.fws) {
      if (f.at < 0) continue;
      const a = G - f.at, t = a - f.u.uB.value;
      if (G < 0 || t > 2700) { f.at = -1; f.p.visible = f.flash.visible = false; continue; }
      f.u.uA.value = a;
      if (t >= 0) {
        if (!f.burst) { f.burst = true; if (t < 400) this.onBurst(); }
        const k = Math.exp(-t / 170); f.flash.visible = k > 0.02; f.flash.material.opacity = k * (this.reduced ? 0.15 : 0.85); f.flash.scale.setScalar(f.u.uR.value * 2.6);
        flash.add(f.col.clone().multiplyScalar(Math.exp(-t / 520) * (this.reduced ? 0.2 : 0.8)));
      }
    }
  }
  launch(f, at, fly) {
    const n = this.fwCount++, fn = this.final, left = n % 2 === 0, narrow = this.w < this.h;
    // 署名と挨拶の範囲を避け、左右の空へ打ち上げる
    const span = narrow ? [8, 27] : [7, Math.max(12, Math.min(27, fn.sigLeft - 8))];
    let x = n === 0 ? lerp(span[0], span[1], 0.55) : lerp(span[0], span[1], Math.random()); if (!left) x = 100 - x;
    const y = narrow || fn.sigLeft < 26 ? lerp(fn.sigBottom, fn.sigBottom + 9, Math.random()) + (narrow ? 6 : 15) : lerp(17, 42, n === 0 ? 0.35 : Math.random());
    const F = this.shots.F, asp = this.w / this.h, D = F.d + 30, o = unproject(F, asp, x, y, D), from = unproject(F, asp, lerp(x, 50, 0.12), 74, D);
    f.u.uO.value.set(...o); f.u.uF.value.set(...from); f.at = at; f.burst = false; f.u.uB.value = fly;
    f.u.uR.value = D * 0.65 * (narrow ? 0.075 : 0.115) * (0.85 + Math.random() * 0.35);
    const c = this.fwColors, i = n === 0 ? 0 : Math.floor(Math.random() * 6), j = (i + 1 + Math.floor(Math.random() * 4)) % 6;
    f.u.uC1.value.copy(c[i]); f.u.uC2.value.copy(c[j]); f.col.setRGB(c[i].x, c[i].y, c[i].z);
    f.p.visible = true; f.flash.visible = false; f.flash.position.set(...o); f.flash.material.color.copy(f.col).lerp(new THREE.Color(1, 1, 1), 0.5);
  }

  toScreen(p) { const q = new V3().copy(p).project(this.camera); return { x: ((q.x + 1) / 2) * this.w, y: ((1 - q.y) / 2) * this.h }; }
  pxAt(p) { const f = new V3(); this.camera.getWorldDirection(f); const z = Math.max(0.1, new V3().copy(p).sub(this.camera.position).dot(f)); return this.h / (2 * Math.tan((FOV * Math.PI) / 360) * z); }
}
