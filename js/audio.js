// BGM と効果音。映像の時計には一切影響を与えない。
import { isLocalPath } from './config.js';

export class CardAudio {
  constructor(settings, { onChange, onUnavailable }) {
    this.s = settings;
    this.onChange = onChange;
    this.onUnavailable = onUnavailable;
    this.ctx = null;
    this.muted = false;
    this.hidden = false;
    this.bytes = new Map();     // src -> Promise<ArrayBuffer>
    this.buffers = new Map();   // src -> Promise<AudioBuffer>
    this.session = 0;
    this.live = new Set();
    this.musicWanted = false;
    this.musicStarted = false;
    this.lastFirework = -Infinity;
    this.failed = false;
  }

  /** カードを開くたびに呼ぶ。前の曲と予約済みの音はここで破棄する。 */
  open(musicId) {
    this.stop();
    this.musicWanted = this.musicStarted = this.failed = false;
    this.lastFirework = -Infinity;
    const s = this.s;
    const t = s.enabled ? s.tracks.find((x) => x.id === musicId) : null;
    this.track = t && t.id !== 'silent' && isLocalPath(t.src) ? t : null;
    this.effects = s.enabled ? Object.fromEntries(Object.entries(s.effects).filter(([, v]) => v && isLocalPath(v.src))) : {};
    this.available = !!(this.track || Object.keys(this.effects).length);
    // 取得だけ先に始める（再生はしない。演出も待たせない）
    if (this.track) this.fetch(this.track.src).catch(() => {});
    for (const fx of Object.values(this.effects)) this.fetch(fx.src).catch(() => {});
    if (this.ctx) this.applyRun();
    this.onChange();
  }

  fetch(src) {
    if (!this.bytes.has(src)) {
      const p = fetch(src).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); });
      p.catch(() => this.bytes.delete(src));
      this.bytes.set(src, p);
    }
    return this.bytes.get(src);
  }

  load(src) {
    if (!this.buffers.has(src)) {
      const p = this.fetch(src).then((b) => new Promise((ok, no) => {
        // 古い Safari は Promise を返さないので、コールバックで受け取る
        this.ctx.decodeAudioData(b.slice(0), ok, (e) => no(e || new Error('decode')))?.catch?.(() => {});
      }));
      p.catch((e) => { this.buffers.delete(src); console.warn('音声を読み込めません:', src, e.message); });
      this.buffers.set(src, p);
    }
    return this.buffers.get(src);
  }

  /** 星・箱・音声ボタンの操作の中で呼び、再生の許可を得る。 */
  unlock() {
    if (!this.available) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { this.fail(); return; }
      this.asMedia();
      try { this.ctx = new AC(); } catch { this.fail(); return; }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(this.ctx.destination);
      this.ctx.onstatechange = () => this.onChange();
      // すぐに使う短い効果音を先に読み込む
      for (const fx of Object.values(this.effects)) this.load(fx.src).catch(() => {});
      if (this.track) this.load(this.track.src).catch(() => {});
      // 操作の中で無音を1回鳴らし、iPhone の音声出力を開く
      const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, 22050); s.connect(this.ctx.destination); s.start();
    }
    this.applyRun();
  }

  /**
   * iPhone は Web Audio を「着信音」と同じ扱いにするため、消音モードだと鳴らない。
   * 動画や音楽と同じ扱いに切り替える。切り替え機能のない iOS では、無音の <audio> を流し続けて同じ扱いにする。
   */
  asMedia() {
    if (navigator.audioSession) { try { navigator.audioSession.type = 'playback'; return; } catch { /* 次の方法へ */ } }
    if (!/iP(hone|ad|od)/.test(navigator.userAgent) && !(/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) return;
    const n = 8000, v = new DataView(new ArrayBuffer(44 + n)), str = (at, t) => [...t].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, 'data'); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
    const el = this.silence = document.createElement('audio');
    el.loop = true; el.setAttribute('playsinline', ''); el.src = URL.createObjectURL(new Blob([v.buffer], { type: 'audio/wav' }));
  }

  /** 端末側の都合で止まった音を、画面に触れたときに再開する。 */
  revive() { if (this.ctx && !this.running && !this.hidden && !this.muted) this.applyRun(); }

  applyRun() {
    if (!this.ctx) return;
    if (this.silence) { if (this.hidden) this.silence.pause(); else this.silence.play()?.catch?.(() => {}); }
    const p = this.hidden ? this.ctx.suspend() : this.ctx.resume();
    p?.catch?.(() => {}).then?.(() => this.onChange());
  }

  get running() { return !!this.ctx && this.ctx.state === 'running'; }
  /** ボタン表示用: 音が出せる状態か */
  get on() { return !this.muted && (this.running || !this.ctx); }

  /** 開始イベント（starTap / giftTap / signature）と効果音の合図。 */
  cue(name) {
    this.effect(name);
    if (name === this.s.startOn) this.startMusic();
  }

  async startMusic() {
    if (!this.track || !this.ctx || this.musicWanted) return;
    this.musicWanted = true;
    const session = this.session;
    const { track, s } = this;
    try {
      const buf = await this.load(track.src);
      if (session !== this.session) return;
      const from = track.startSec < buf.duration ? track.startSec : 0;
      const src = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      src.buffer = buf;
      if (s.loop) { src.loop = true; src.loopStart = from; src.loopEnd = buf.duration; }
      const t = this.ctx.currentTime;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(s.volume, t + s.fadeInMs / 1000);
      src.connect(g).connect(this.master);
      src.start(0, from);
      this.musicStarted = true;
      this.keep({ src, g });
      this.onChange();
    } catch {
      if (session === this.session) this.fail();
    }
  }

  async effect(name) {
    const fx = this.effects?.[name];
    if (!fx || !this.ctx) return;
    if (name === 'firework') {
      const now = performance.now();
      if (now - this.lastFirework < 1000) return;
      this.lastFirework = now;
    }
    const session = this.session;
    const asked = performance.now();
    try {
      const buf = await this.load(fx.src);
      // 読み込みが間に合わなかった音を、場面が過ぎてから鳴らさない
      // ただし長い効果音は、遅れた分だけ先へ進めた位置から鳴らして映像に合わせる
      const late = performance.now() - asked, skip = late > 600 && buf.duration > 2.5 && late < 2500 ? late / 1000 : 0;
      if (session !== this.session || (late > 600 && !skip) || this.ctx.state !== 'running') return;
      const src = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      src.buffer = buf;
      g.gain.value = fx.volume;
      src.connect(g).connect(this.master);
      src.start(0, skip);
      this.keep({ src, g });
    } catch { /* 効果音がなくても続ける */ }
  }

  keep(node) {
    this.live.add(node);
    node.src.onended = () => { node.src.disconnect(); node.g.disconnect(); this.live.delete(node); };
  }

  stop(fadeMs = this.s.fadeOutMs) {
    this.session++;
    for (const { src, g } of this.live) {
      try {
        const t = this.ctx.currentTime;
        const v = g.gain.value;
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(v, t);
        g.gain.linearRampToValueAtTime(0, t + fadeMs / 1000);
        src.stop(t + fadeMs / 1000 + 0.02);
      } catch { /* 停止済み */ }
    }
  }

  fail() {
    if (this.failed) return;
    this.failed = true;
    this.track = null;
    this.available = Object.keys(this.effects || {}).length > 0;
    this.onUnavailable();
    this.onChange();
  }

  /** 再生・消音ボタン。再生が拒否されていたら、ここで改めて許可を得る。 */
  toggle() {
    if (this.ctx && !this.running && !this.muted) { this.unlock(); return; }
    this.muted = !this.muted;
    if (this.master) {
      this.master.gain.cancelScheduledValues(0);
      this.master.gain.value = this.muted ? 0 : 1;
    }
    if (!this.muted && this.ctx) this.unlock();
    this.onChange();
  }

  setHidden(h) { this.hidden = h; this.applyRun(); }
}
