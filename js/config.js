// 設定ファイルの読み込み・検査と、文字の置換・検査。
import DEFAULTS from './default-config.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const START_ON = ['starTap', 'starGlow', 'giftTap', 'signature'];
const EFFECTS = ['starTap', 'lights', 'starCrown', 'giftTap', 'signature', 'firework'];
const TIMING = {
  scene: ['intro', 'closeUp'],
  starTap: ['lift', 'arrive', 'crown', 'santa', 'santaGone', 'pushToGift', 'giftReady'],
  giftTap: ['firstLaunch', 'firstBurst', 'beamOff', 'frameSet', 'signature', 'greeting', 'panel', 'panelReady'],
};
export const CARD_KEYS = ['recipient', 'sender', 'title', 'message', 'musicId'];
export const TEXT_KEYS = ['recipient', 'sender', 'title', 'message'];

/** 音源は同じサイト内の相対パスだけを許可する。 */
export function isLocalPath(src) {
  return typeof src === 'string' && src !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(src) && !/^[\\/]{2}/.test(src);
}

export function validateConfig(c) {
  const e = [];
  const need = (ok, msg) => { if (!ok) e.push(msg); return ok; };
  if (!need(isObj(c), '設定全体がオブジェクトではありません')) return e;
  need(c.version === 1, 'version は 1 にしてください');
  for (const k of ['card', 'copy', 'audio', 'timingMs', 'style', 'limits', 'sharing', 'log']) need(isObj(c[k]), `${k} がありません`);
  if (e.length) return e;

  need(isObj(c.copy[c.locale]), `locale "${c.locale}" の文言が copy にありません`);
  for (const [loc, dict] of Object.entries(c.copy)) {
    if (!need(isObj(dict), `copy.${loc} が不正です`)) continue;
    for (const k of Object.keys(DEFAULTS.copy.ja)) need(typeof dict[k] === 'string', `copy.${loc}.${k} がありません`);
  }
  for (const k of CARD_KEYS) need(typeof c.card[k] === 'string', `card.${k} は文字列にしてください`);
  for (const k of ['sender', 'title', 'message']) need(String(c.card[k] ?? '').trim() !== '', `card.${k} は必須です`);

  const a = c.audio;
  need(typeof a.enabled === 'boolean', 'audio.enabled は true / false です');
  need(typeof a.loop === 'boolean', 'audio.loop は true / false です');
  need(START_ON.includes(a.startOn), `audio.startOn は ${START_ON.join(' / ')} のいずれかです`);
  need(isNum(a.volume) && a.volume >= 0 && a.volume <= 1, 'audio.volume は 0〜1 です');
  for (const k of ['fadeInMs', 'fadeOutMs']) need(isNum(a[k]) && a[k] >= 0, `audio.${k} は 0 以上の数値です`);
  if (need(Array.isArray(a.tracks), 'audio.tracks は配列です')) {
    const ids = new Set();
    a.tracks.forEach((t, i) => {
      if (!need(isObj(t) && typeof t.id === 'string' && t.id, `audio.tracks[${i}].id がありません`)) return;
      need(!ids.has(t.id), `曲ID "${t.id}" が重複しています`); ids.add(t.id);
      need(isObj(t.label), `曲 "${t.id}" の label がありません`);
      need(t.src === null || isLocalPath(t.src), `曲 "${t.id}" の src は同じサイト内の相対パスです`);
      need(isNum(t.startSec) && t.startSec >= 0, `曲 "${t.id}" の startSec は 0 以上です`);
    });
  }
  if (need(isObj(a.effects), 'audio.effects がありません')) {
    for (const k of EFFECTS) {
      const fx = a.effects[k];
      if (fx == null) continue;
      need(isObj(fx) && isLocalPath(fx.src) && isNum(fx.volume) && fx.volume >= 0 && fx.volume <= 1, `audio.effects.${k} が不正です`);
    }
  }
  for (const [g, keys] of Object.entries(TIMING)) {
    let prev = -1;
    for (const k of keys) {
      const v = c.timingMs[g]?.[k];
      if (need(isNum(v) && v >= 0, `timingMs.${g}.${k} は 0 以上の数値です`)) {
        need(v > prev, `timingMs.${g}.${k} は前の時刻より後にしてください`);
        prev = v;
      }
    }
  }
  for (const k of ['displayFont', 'ledFont', 'ledTitle', 'ledMessage', 'ledName', 'bodyFont', 'gold', 'text', 'panel', 'button']) need(typeof c.style[k] === 'string', `style.${k} がありません`);
  for (const k of ['hold', 'morph']) need(isNum(c.timingMs.droneShow?.[k]) && c.timingMs.droneShow[k] >= 300, `timingMs.droneShow.${k} は 300 以上の数値です`);
  for (const k of ['ledTitle', 'ledMessage', 'ledName']) need(/^#[0-9a-f]{6}$/i.test(c.style[k]), `style.${k} は #RRGGBB の形で指定してください`);
  for (const k of TEXT_KEYS) {
    const l = c.limits[k];
    need(isObj(l) && Number.isInteger(l.maxChars) && l.maxChars > 0 && Number.isInteger(l.maxLines) && l.maxLines > 0, `limits.${k} が不正です`);
  }
  for (const k of ['enabled', 'allowTextEdit', 'allowMusicChoice']) need(typeof c.sharing[k] === 'boolean', `sharing.${k} は true / false です`);
  need(c.log.url === '' || /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(c.log.url), 'log.url は空か、Google Apps Script のウェブアプリの URL です');
  return e;
}

function silentDefaults() {
  const c = clone(DEFAULTS);
  c.audio.enabled = false;
  c.card.musicId = 'silent';
  return c;
}

export async function loadConfig(url = './xmas.config.json') {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const config = JSON.parse(await res.text());
    const errors = validateConfig(config);
    if (errors.length) throw new Error('\n・' + errors.join('\n・'));
    for (const k of TEXT_KEYS) config.card[k] = normalizeText(config.card[k]);
    return config;
  } catch (err) {
    console.error('xmas.config.json を使えないため、内蔵の既定値（無音）で起動します。', err.message);
    return silentDefaults();
  }
}

/* ---------- 文字 ---------- */

/** テンプレートに一度だけ値を差し込む。入力値の中の {…} は再解釈しない。 */
export function fill(template, values) {
  return String(template).replace(/\{(recipient|sender|field|max)\}/g, (m, k) => (k in values ? String(values[k]) : m));
}

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ja', { granularity: 'grapheme' }) : null;
export const graphemes = (s) => (segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : Array.from(s));

export function normalizeText(s) {
  return String(s).replace(/\r\n?|\u2028|\u2029/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim();
}

/** 戻り値: null（合格）または { code:'required'|'tooLong'|'lineLimit', max } */
export function checkText(key, value, limits) {
  const v = normalizeText(value);
  if (!v) return key === 'recipient' ? null : { code: 'required' };      // 受取人だけは空欄でもよい
  const { maxChars, maxLines } = limits[key];
  if (v.split('\n').length > maxLines) return { code: 'lineLimit', max: maxLines };
  if (graphemes(v.replace(/\n/g, '')).length > maxChars) return { code: 'tooLong', max: maxChars };
  return null;
}
