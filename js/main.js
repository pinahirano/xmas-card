// 全体の進行。時計を1つだけ持ち、状態と経過ミリ秒からすべての見た目を決める。
import { loadConfig, fill } from './config.js';
import { cardId, fetchCard, readCard } from './share.js';
import { CardAudio } from './audio.js';
import { Editor, errorText, guardIme } from './editor.js';
import { layoutText, layoutMessage } from './lettering.js';
import { Drones } from './drones.js';
import { clamp, smooth, reducedVeil } from './shots.js';

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const ui = Object.fromEntries(['app', 'stage', 'drones', 'intro', 'introName', 'introLine', 'starHit', 'giftHit', 'starHint', 'giftHint', 'giftPointer', 'giftRings', 'title', 'message', 'signature', 'signatureText', 'audioBtn', 'langBtn', 'langMenu', 'previewBack', 'panel', 'createPrompt', 'newSender', 'createBtn', 'newSenderErr', 'veil', 'loading', 'toast'].map((id) => [id, $(id)]));

const config = await loadConfig();
const tm = config.timingMs;
const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
const reduced = reducedQuery.matches;

for (const [k, v] of Object.entries({ gold: config.style.gold, text: config.style.text, panel: config.style.panel, button: config.style.button, display: config.style.displayFont, led: config.style.ledFont, body: config.style.bodyFont })) document.documentElement.style.setProperty('--' + k, v);

let locale = config.locale, card = config.card, received = null, preview = false, draft = null;
const copy = () => config.copy[locale];

/* ---------- 時計と状態 ---------- */
const clock = { now: 0, t0: -1, s0: -1, g0: -1, tapT: 0, waitAt: 0 };
let state = 'LOAD', fired = new Set(), stage = null, manual = false, last = 0, usedKeyboard = false, geo = null, shots = [], lapWait = 0;
// 作成パネルは、ドローンが最後の場面（名前）を見せ終えてから出す。lapWait はそのために延ばす時間。
const panelAt = () => tm.giftTap.panel + lapWait, readyAt = () => tm.giftTap.panelReady + lapWait;
const cues = [
  ['S', () => 0, () => audio.cue('starTap')],
  ['S', () => tm.starTap.lift, () => audio.cue('lights')],
  ['S', () => tm.starTap.crown, () => audio.cue('starCrown')],
  ['S', () => tm.starTap.santa, () => audio.cue('starGlow')],     // 頂上の星の強い光が収まり、サンタが現れるところ
  ['G', () => 0, () => audio.cue('giftTap')],
  ['G', () => tm.giftTap.signature, () => { audio.cue('signature'); ui.signatureText.hidden = false; }],
  ['G', () => tm.giftTap.greeting, () => { document.body.dataset.greet = ''; }],
  ['G', panelAt, () => { if (showPanel()) { ui.panel.hidden = false; ui.panel.inert = true; } }],
  ['G', readyAt, () => { ui.panel.inert = false; }],
];
const audio = new CardAudio(config.audio, { onChange: paintAudio, onUnavailable: () => toast(copy().audioUnavailable) });
const drones = new Drones(ui.drones, { reduced });
const showPanel = () => config.sharing.enabled;

function view() {
  const at = (z) => (z < 0 ? -1 : clock.now - z);
  return { now: clock.now, T: clock.t0 < 0 ? 0 : clock.now - clock.t0, S: at(clock.s0), G: at(clock.g0), tapT: clock.tapT, waitAt: clock.waitAt, state, reduced };
}
function stateAt({ T, S, G }) {
  if (clock.t0 < 0) return 'LOAD';
  if (S < 0) return T < tm.scene.intro ? 'INTRO' : 'WAIT_STAR';
  if (G < 0) return S < tm.starTap.arrive ? 'STAR_FLIGHT' : S < tm.starTap.pushToGift ? 'CROWN' : S < tm.starTap.giftReady ? 'GIFT_FOCUS' : 'WAIT_GIFT';
  return G < tm.giftTap.signature ? 'OPEN' : G < readyAt() ? 'GREETING' : 'FINAL';
}
function setState(next) {
  if (next === state) return;
  const prev = state; state = next; document.body.dataset.state = next;
  if (next === 'WAIT_STAR' || next === 'WAIT_GIFT') clock.waitAt = clock.now;
  const star = next === 'WAIT_STAR', gift = next === 'WAIT_GIFT';
  if (!star) closeLang();
  ui.starHit.hidden = !star; ui.giftHit.hidden = !gift; ui.giftPointer.hidden = !gift;
  hint(ui.starHint, star, prev === 'WAIT_STAR'); hint(ui.giftHint, gift, prev === 'WAIT_GIFT');
  if (gift && usedKeyboard && !ui.app.inert) ui.giftHit.focus({ preventScroll: true });
}
function hint(el, on, leaving) {
  clearTimeout(el.timer); el.classList.toggle('out', !on);
  if (on) el.hidden = false; else if (leaving) el.timer = setTimeout(() => { el.hidden = true; }, 600); else el.hidden = true;
}

function tapStar() {
  if (state !== 'WAIT_STAR') return;                 // 判定したその場で状態を変え、2回目以降を受け付けない
  clock.tapT = clock.now - clock.t0; stage.starTapped(view()); clock.s0 = clock.now;
  audio.unlock(); setState('STAR_FLIGHT'); runCues();
}
function tapGift() {
  if (state !== 'WAIT_GIFT') return;
  clock.g0 = clock.now; audio.unlock(); setState('OPEN'); runCues();
}
for (const el of [ui.starHit, ui.starHint]) el.addEventListener('click', tapStar);
for (const el of [ui.giftHit, ui.giftHint]) el.addEventListener('click', tapGift);
addEventListener('keydown', () => { usedKeyboard = true; }, true);
addEventListener('pointerdown', (e) => { usedKeyboard = false; if (!e.target.closest?.('#lang')) closeLang(); }, true);

function runCues() {
  const v = view();
  cues.forEach(([axis, at, run], i) => { if (!fired.has(i) && v[axis] >= at()) { fired.add(i); run(); } });
}

/* ---------- カードを開く ---------- */
function open(next, { asPreview = false, final = false } = {}) {
  card = next; preview = asPreview;
  Object.assign(clock, { t0: clock.now, s0: -1, g0: -1, tapT: 0 });
  fired = new Set(); state = ''; delete document.body.dataset.greet;
  ui.panel.hidden = true; ui.signatureText.hidden = true; ui.previewBack.hidden = !preview; ui.newSenderErr.textContent = '';
  stage.reset(); audio.open(card.musicId); applyText(); layout();
  if (final) {
    // 編集画面から元のカードの完成画面へ戻る。途中の合図と音は繰り返さない。
    clock.now += 9e4; stage.starTapped(view()); clock.s0 = clock.now - 6e4; clock.g0 = clock.now - readyAt() - 3e3;
    const cue = audio.cue; audio.cue = () => {}; runCues(); audio.cue = cue;
    if (audio.ctx) audio.startMusic();
  }
  setState(stateAt(view())); paint();
}

/* ---------- 文字 ---------- */
const names = () => ({ sender: card.sender, recipient: card.recipient });
/** 受取人が空欄のときは、代わりの言葉を出す */
const toName = (key) => { const c = copy(); return card.recipient ? fill(c[key], names()) : c[key + 'Empty']; };
function applyText() {
  const c = copy(), v = names(), set = (el, t) => { el.textContent = t; };
  document.documentElement.lang = locale; document.title = fill(c.pageTitle, v);
  set(ui.introLine, fill(c.introLine, v)); set(ui.starHint, c.starHint); set(ui.giftHint, c.giftHint); set(ui.giftPointer, c.giftPointer);
  ui.starHit.setAttribute('aria-label', c.starAction); ui.giftHit.setAttribute('aria-label', c.giftAction);
  set(ui.message, card.message); set(ui.title, card.title); set(ui.signatureText, fill(c.signature, v));
  set(ui.createPrompt, c.createPrompt); set(ui.createBtn, c.createButton); set(ui.previewBack, c.back);
  ui.newSender.placeholder = c.senderPlaceholder; ui.newSender.setAttribute('aria-label', c.senderLabel);
  const many = Object.keys(config.copy).length > 1; ui.langBtn.disabled = !many;
  if (many) { ui.langBtn.setAttribute('aria-label', c.language); ui.langBtn.removeAttribute('aria-hidden'); } else ui.langBtn.setAttribute('aria-hidden', 'true');
  ui.langMenu.replaceChildren(...Object.entries(config.copy).map(([id, d]) => {
    const li = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.textContent = d.localeName; b.lang = id; b.setAttribute('aria-current', String(id === locale));
    b.addEventListener('click', () => { locale = id; closeLang(); applyText(); layout(); ui.langBtn.focus(); }); li.append(b); return li;
  }));
  stage.setTag(fill(c.giftLabel, v), toName('giftName'), config.style); paintAudio();
}
function closeLang() { ui.langMenu.hidden = true; ui.langBtn.setAttribute('aria-expanded', 'false'); }
ui.langBtn.addEventListener('click', () => { const o = ui.langMenu.hidden; ui.langMenu.hidden = !o; ui.langBtn.setAttribute('aria-expanded', String(o)); });

/* ---------- 配置 ---------- */
const probe = document.createElement('div');
probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
document.body.append(probe);

function layout() {
  const W = ui.app.clientWidth, H = ui.app.clientHeight, cs = getComputedStyle(probe), safeT = parseFloat(cs.paddingTop) || 0, safeX = Math.max(parseFloat(cs.paddingLeft) || 0, parseFloat(cs.paddingRight) || 0);
  const { ledFont: lf, ledTitle, ledMessage, ledName } = config.style, LW = 500, v = names(), c = copy(), px = (n) => n + 'px';
  const wide = W - 2 * (safeX + 18), clear = W - 2 * (safeX + 62);            // clear: 右上のボタンを避けた幅

  // 到着画面
  drones.resize(W, H, devicePixelRatio || 1);
  const led = (el, key, L, cy, color) => el.classList.toggle('plain', !drones.setText(key, L, lf, LW, W / 2, cy, color));
  const name = layoutText(toName('introName'), { family: lf, weight: LW, size: 0.12 * H, maxW: W < 600 ? wide : Math.min(clear, W * 0.86) });
  const top = Math.max(0.11 * H, safeT + (W < 600 ? 58 : 8) + name.height / 2);
  ui.introName.textContent = name.lines.join('\n'); Object.assign(ui.introName.style, { fontSize: px(name.size), top: px(top) }); led(ui.introName, 'intro', name, top, ledName);
  const line = clamp(0.034 * H, 16, 32); ui.introLine.style.fontSize = px(line);
  ui.introLine.style.top = px(Math.max(0.2 * H, top + name.height / 2 + H * 0.012 + ui.introLine.offsetHeight / 2));

  // 完成画面。ドローンが同じ場所で、見出し → 受取人の名前 → メッセージ → 贈り主の名前 の順に描く（受取人が空欄なら飛ばす）。残りに木を収める。
  const narrow = W < H, big = Math.min(wide, W * (narrow ? 0.9 : 0.7)), y0 = Math.max(0.045 * H, safeT + (W < 600 && (audio.available || preview) ? 58 : 10)), room = H * (narrow ? 0.34 : 0.31), hold = tm.droneShow.hold;
  const title = layoutText(card.title, { family: lf, weight: LW, size: clamp((narrow ? 0.12 : 0.15) * H, 34, 170), maxW: big, minScale: 0.7, leading: 1.2 });
  const nameOf = (t) => layoutText(t, { family: lf, weight: LW, size: clamp((narrow ? 0.14 : 0.2) * H, 36, 200), maxW: big, leading: 1.12 });
  const pages = layoutMessage(card.message, { family: lf, weight: LW, maxW: big, maxH: room, max: clamp((narrow ? 0.085 : 0.12) * H, 30, 120), min: Math.min(clamp(W * 0.075, 23, 32), 0.07 * H) });
  shots = [{ key: 'title', L: title, color: ledTitle, hold }, ...(card.recipient ? [{ key: 'recipient', L: nameOf(toName('introName')), color: ledName, hold }] : []), ...pages.map((L, i) => ({ key: 'message' + i, L, color: ledMessage, hold: Math.max(hold, 1500 + 110 * L.lines.join('').length) })), { key: 'name', L: nameOf(fill(c.signature, v)), color: ledName, hold }];
  const ledH = Math.max(...shots.map((f) => f.L.height)), ledW = Math.max(...shots.map((f) => f.L.width)), sy = Math.max(y0 + ledH / 2, (y0 + 0.36 * H) / 2);
  for (const f of shots) f.plain = !drones.setText(f.key, f.L, lf, LW, W / 2, sy, f.color);
  // 出し始めた後は、画面の向きなどで場面の数が変わっても時刻を動かさない
  if (view().G < panelAt()) lapWait = Math.max(0, tm.giftTap.signature + shots.reduce((s, f) => s + f.hold, 0) + tm.droneShow.morph * (shots.length - 1) - tm.giftTap.panel);
  drones.arrange(shots); ui.signature.style.top = px(sy);

  const wasHidden = ui.panel.hidden; ui.panel.hidden = false; const panelH = showPanel() ? ui.panel.offsetHeight : 0; ui.panel.hidden = wasHidden;
  const pct = (n) => (n / H) * 100, sigBottom = pct(sy + ledH / 2), textHalf = ledW / 2, sigLeft = 50 - (ledW / 2 / W) * 100;
  const rootY = panelH ? Math.min(85, 100 - pct(panelH) + 2) : 88, starY = Math.min(Math.max(41, sigBottom + 5.5), rootY - 16);
  geo = { W, H, panelH };
  const moonR = narrow ? 0 : 5.6 * (H / W) + 6.2;
  stage.resize(W, H, devicePixelRatio || 1, { starY, rootY, sigBottom, sigLeft, moonX: narrow ? 17 : clamp(Math.min(33, 50 - (textHalf / W) * 100 - moonR), 5.5, 33), moonY: narrow ? sigBottom + 7 : 19 });
}
let pending = 0;
const relayout = () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(() => { if (stage && geo && (ui.app.clientWidth !== geo.W || ui.app.clientHeight !== geo.H)) { layout(); paint(); } }); };
addEventListener('resize', relayout); addEventListener('orientationchange', relayout);
visualViewport?.addEventListener('resize', keyboard); visualViewport?.addEventListener('scroll', keyboard);
function keyboard() {
  const vv = visualViewport, kb = Math.max(0, innerHeight - vv.height - vv.offsetTop), zoomed = vv.scale > 1.05;
  document.documentElement.style.setProperty('--kb', zoomed || kb < 60 ? '0px' : kb + 'px');
  document.documentElement.style.setProperty('--vvh', zoomed || kb < 60 ? '100%' : vv.height + 'px');
  if (!zoomed) scrollTo(0, 0);
}

/* ---------- 描画 ---------- */
const move = (el, x, y) => { el.style.transform = `translate(${x}px,${y}px)`; };
function paint() {
  const v = view(); stage.render(v); drones.render(v, tm, stage.mouth);
  const { T, S, G } = v, { W, H, panelH } = geo;
  ui.veil.style.opacity = Math.max(clock.t0 < 0 ? 1 : 1 - smooth(T, 0, 600), reducedVeil(v, tm));
  if (state === 'WAIT_STAR') {
    const { x, y, r } = stage.star, d = Math.max(60, r * 2.5); Object.assign(ui.starHit.style, { width: d + 'px', height: d + 'px' }); move(ui.starHit, x - d / 2, y - d / 2);
    ui.starHint.style.fontSize = clamp(0.026 * H, 17, 25) + 'px'; const w = ui.starHint.offsetWidth; move(ui.starHint, clamp(x - w / 2, 6, W - w - 6), Math.min(y + Math.max(r * 1.15, 0.05 * H), H - 50));
  }
  if (state === 'WAIT_GIFT') {
    const b = stage.gift, w = Math.max(48, b.w * 1.04), h = Math.max(48, b.h), bottom = b.y + b.h / 2; Object.assign(ui.giftHit.style, { width: w + 'px', height: h + 'px' }); move(ui.giftHit, b.x - w / 2, b.y - h / 2);
    ui.giftHint.style.fontSize = clamp(0.026 * H, 17, 25) + 'px'; const hw = ui.giftHint.offsetWidth; move(ui.giftHint, clamp(b.x - hw / 2, 6, W - hw - 6), Math.min(bottom + H * 0.012, H - 50));
    const f = clamp(0.045 * H, 26, 44), bob = reduced ? 0 : 5 * Math.sin(v.now * 0.005); ui.giftPointer.style.fontSize = f + 'px'; move(ui.giftPointer, b.x + b.w * 0.27, bottom - f * 1.1 + bob);
    ui.giftRings.style.setProperty('--r', clamp(b.w * 0.8, 90, 150) + 'px'); move(ui.giftRings, b.x + b.w * 0.27 + f * 0.5, bottom - f * 1.1);
  }
  const g = tm.giftTap; 
  // ドローンで描けない環境では、その場面の文字をふつうに出す
  const now = G < 0 ? null : drones.showing(G, tm), f = now && shots[now.i]; ui.signature.classList.toggle('plain', !!f?.plain);
  if (f?.plain) { ui.signature.textContent = f.L.lines.join('\n'); ui.signature.style.fontSize = f.L.size + 'px'; }
  ui.signature.style.opacity = f?.plain ? now.a * smooth(G, g.signature - 420, g.signature - 20) : 0;
  if (!ui.panel.hidden) { const k = reduced ? 1 : smooth(G, panelAt(), readyAt()); ui.panel.style.transform = k >= 1 ? 'none' : `translateY(${(1 - k) * (panelH + 4)}px)`; ui.panel.style.opacity = reduced ? smooth(G, panelAt(), readyAt()) : 1; }
}
function step(dt) {
  clock.now += dt;
  const next = stateAt(view()); setState(next); runCues(); paint();
}
const slow = { t: [], sum: 0, good: 0, raised: 0 };
function tune(dt) {
  slow.t.push(dt); slow.sum += dt;
  if (slow.t.length < 60 && !(slow.sum > 1500 && slow.t.length >= 5)) return;
  const m = slow.t.sort((a, b) => a - b)[slow.t.length >> 1]; slow.t = []; slow.sum = 0;
  if (m > 27) { slow.good = 0; stage.lower(); return; }
  // 一時的な遅さだった場合は、十分に余裕が続いてから元の画質へ戻す（行き来を繰り返さないよう3段まで）
  slow.good = m < 18 ? slow.good + 1 : 0;
  if (slow.good >= 4 && slow.raised < 3 && stage.raise()) { slow.good = 0; slow.raised++; }
}
function frame(ts) {
  requestAnimationFrame(frame);
  if (manual || !stage || clock.t0 < 0) { last = ts; return; }
  const dt = ts - last; last = ts;
  if (dt <= 0) return;
  step(Math.min(dt, 250));                              // 遅い端末でも場面を飛ばさない
  // 描画が間に合わない端末では、背景の装飾から段階的に軽くする
  if (!query.has('quality')) tune(dt);
}
document.addEventListener('visibilitychange', () => { audio.setHidden(document.hidden); last = performance.now(); slow.t = []; slow.sum = 0; });

/* ---------- 音声・通知 ---------- */
function paintAudio() {
  const c = copy(); ui.audioBtn.hidden = !audio.available; ui.audioBtn.setAttribute('aria-pressed', String(audio.on)); ui.audioBtn.setAttribute('aria-label', audio.on ? c.audioOff : c.audioOn);
}
ui.audioBtn.addEventListener('click', () => audio.toggle());
// iPhone では着信や画面ロックのあとに音が止まったままになることがある。次に画面へ触れたときに再開する
for (const type of ['touchend', 'pointerup']) document.addEventListener(type, (e) => { if (!ui.audioBtn.contains(e.target)) audio.revive(); }, { capture: true, passive: true });
function toast(text) { ui.toast.textContent = text; ui.toast.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => ui.toast.classList.remove('show'), 5000); }

/* ---------- 作成と編集 ---------- */
let previewed = false;
const editor = new Editor(config, {
  copy, locale: () => locale,
  onPreview: (d) => { draft = d; previewed = true; ui.newSender.value = d.sender; editor.hide(); ui.app.inert = false; open(draft, { asPreview: true }); ui.previewBack.focus({ preventScroll: true }); usedKeyboard = false; },
  onClose: () => { editor.hide(); ui.app.inert = false; if (previewed) { previewed = false; open(received, { final: true }); } ui.newSender.focus({ preventScroll: true }); },
});
guardIme(ui.newSender);
ui.newSender.addEventListener('input', () => { ui.newSenderErr.textContent = ''; ui.newSender.removeAttribute('aria-invalid'); });
ui.panel.addEventListener('submit', (e) => {
  e.preventDefault(); if (state !== 'FINAL') return;
  const msg = errorText('sender', ui.newSender.value, config, copy()); ui.newSenderErr.textContent = msg;
  if (msg) { ui.newSender.setAttribute('aria-invalid', 'true'); ui.newSender.focus(); return; }
  // 表示中のカード（届いたカード、またはプレビュー中のカスタマイズ版）をもとに、次の1枚を作る。受取人だけは引き継がない
  previewed = false; editor.load({ ...card, recipient: '', sender: ui.newSender.value.trim() }); ui.app.inert = true; editor.show();
});
ui.previewBack.addEventListener('click', () => { audio.stop(); previewed = true; editor.load(draft); ui.app.inert = true; editor.show(); });

/* ---------- 起動 ---------- */
let asked = 0;
/** 戻り値: 出すべき知らせの文言名（なければ空）。待つ間に別のリンクへ移ったら null。 */
async function receive() {
  const mine = ++asked, id = cardId(location.hash), r = id ? await fetchCard(id, config) : readCard(location.hash, config);
  if (mine !== asked) return null;
  if (r?.card) locale = r.locale;
  received = r?.card ?? config.card;
  return r?.offline ? 'loadFailed' : r?.error ? 'invalidLink' : '';
}
async function createStage() {
  const force2d = query.has('simple');
  if (!force2d) {
    try {
      const { Stage3D } = await import('./stage3d.js');
      return new Stage3D(ui.stage, config, { reduced, tier: clamp(parseInt(query.get('quality') ?? '0', 10) || 0, 0, 3) });
    } catch (e) { console.warn('3D描画を使えないため、簡易描画に切り替えます。', e.message); }
  }
  return simpleStage();
}
async function simpleStage() {
  const c = ui.stage.cloneNode(); ui.stage.replaceWith(c); ui.stage = c;
  const { Stage2D } = await import('./stage2d.js'); return new Stage2D(c, config, { reduced });
}
const wire = () => { stage.onBurst = () => audio.effect('firework'); };

{
  ui.loading.querySelector('b').textContent = copy().loadingLabel;
  const job = receive();          // 保存先への問い合わせは、描画の準備と並行して進める
  await new Promise((r) => setTimeout(r, 30));          // 読み込み表示を先に描かせる
  stage = await createStage(); const bad = await job; wire(); card = received;
  await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1500))]);
  ui.stage.addEventListener('webglcontextlost', async (e) => {
    e.preventDefault(); const next = await simpleStage(); stage = next; wire(); applyText(); layout(); if (clock.s0 >= 0) stage.starTapped(view());
  });
  audio.open(card.musicId); applyText(); layout(); await stage.prepare(); stage.reset(); stage.render(view());
  last = performance.now(); open(received); if (bad) toast(copy()[bad]);
  addEventListener('hashchange', async () => { const err = await receive(); if (err === null) return; editor.hide(); ui.app.inert = false; previewed = false; ui.newSender.value = ''; open(received); if (err) toast(copy()[err]); });
  reducedQuery.addEventListener?.('change', () => location.reload());
  requestAnimationFrame(frame);
}

// 確認用。?debug を付けたときだけ、時計を手動で進められる。
if (query.has('debug')) window.__xmas = { get state() { return state; }, get view() { return view(); }, get stage() { return stage; }, get shots() { return shots; }, get readyAt() { return readyAt(); }, get showing() { return drones.showing(view().G, tm); }, drones, audio, clock, config, get card() { return card; }, get received() { return received; }, hold: (on = true) => { manual = on; }, step: (ms, slice = 50) => { for (let t = ms; t > 0; t -= slice) step(Math.min(slice, t)); return state; } };
