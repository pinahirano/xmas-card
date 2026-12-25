// 共有リンク:  #card= ＋ カードの内容を短く詰めた文字列。内容はリンク自体に入っており、サーバーには保存しない。
import { CARD_KEYS, TEXT_KEYS, checkText, normalizeText } from './config.js';

const MAX_LENGTH = 8000;
const sameKeys = (o, keys) => {
  const k = Object.keys(o);
  return k.length === keys.length && keys.every((x) => Object.hasOwn(o, x));
};

/* ---------- 短い形式 ----------
   '2' ＋ 本体 ＋ 確かめ用の2文字。
   よく使う文面は番号だけにし、それ以外は文字の種類に合わせて詰める（英数字8、かな10、漢字18、その他24ビット）。
   【重要】PRESET は末尾に足すだけにする。並べ替えや削除をすると、送付済みのリンクの内容が変わってしまう。 */
const PRESET = {
  locale: ['ja'],
  title: ['Merry Christmas'],
  message: ['今年もお世話になりました', 'いつも光と幸せに包まれますように！'],
  musicId: ['jingle-bells-musicbox', 'silent'],
};
const ORDER = ['locale', 'recipient', 'sender', 'title', 'message', 'musicId'];
const A64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** 途中で切れたり書き換わったりしたリンクを見分ける。末尾が記号だとリンクから外すアプリがあるので、英数字だけを使う。 */
function check(s) {
  let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0; return A64[h % 62] + A64[Math.floor(h / 62) % 62];
}
export function encodeCard(card, locale) {
  let bits = ''; const put = (v, n) => { bits += v.toString(2).padStart(n, '0'); };
  const text = (t) => {
    for (const ch of t) {
      let c = ch.codePointAt(0); if (c >= 0xd800 && c < 0xe000) c = 0xfffd;
      if (c < 0x80) put(c, 8); else if (c >= 0x3000 && c < 0x3100) { put(2, 2); put(c - 0x3000, 8); } else if (c >= 0x4e00 && c < 0xce00) { put(6, 3); put(c - 0x4e00, 15); } else { put(7, 3); put(c, 21); }
    }
    put(0, 8);
  };
  const all = { ...card, locale };
  for (const k of ORDER) {
    if (PRESET[k]) { const n = PRESET[k].indexOf(all[k]); if (n >= 0 && n < 16) { put(0, 1); put(n, 4); continue; } put(1, 1); }
    text(all[k]);
  }
  bits = bits.padEnd(Math.ceil(bits.length / 6) * 6, '0');
  let s = '2'; for (let i = 0; i < bits.length; i += 6) s += A64[parseInt(bits.slice(i, i + 6), 2)];
  return s + check(s);
}
function decodeShort(s) {
  const body = s.slice(0, -2); if (s.length < 5 || check(body) !== s.slice(-2)) throw 0;
  let bits = '', at = 0; for (const ch of body.slice(1)) bits += A64.indexOf(ch).toString(2).padStart(6, '0');
  const get = (n) => { if (at + n > bits.length) throw 0; const v = parseInt(bits.slice(at, at + n), 2); at += n; return v; };
  const text = () => {
    let t = '';
    for (;;) { let c; if (!get(1)) { c = get(7); if (!c) return t; } else if (!get(1)) c = 0x3000 + get(8); else if (!get(1)) c = 0x4e00 + get(15); else c = get(21); t += String.fromCodePoint(c); }
  };
  const o = {};
  for (const k of ORDER) { if (PRESET[k] && !get(1)) { const n = get(4); if (n >= PRESET[k].length) throw 0; o[k] = PRESET[k][n]; } else o[k] = text(); }
  if (bits.length - at >= 6 || /1/.test(bits.slice(at))) throw 0;
  const { locale, ...card } = o; return { version: 1, locale, card };
}
/** 以前の長い形式（UTF-8 JSON の Base64URL）。送付済みのリンクを開くために残す。 */
function decodeLong(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
}

export function cardUrl(card, locale) {
  const u = new URL(location.href);
  u.search = '?2';      // リンク形式の版。端末に残った前の版ではなく、最新のページを読み込ませる。形式を変えたら数字を上げる
  u.hash = 'card=' + encodeCard(card, locale);
  return u.href;
}

/** リンクの後ろに付いた句点・空白・追跡用の文字（&fbclid=… など）を除いて読む。
    戻り値: null（カード指定なし） / { error:true } / { card, locale } */
export function readCard(hash, config) {
  if (!hash.startsWith('#card=')) return hash.length > 1 ? { error: true } : null;      // 番号が途中で切れたリンクなど
  let raw = hash.slice(6); try { raw = decodeURIComponent(raw); } catch { /* そのまま読む */ }
  if (!raw.trim()) return null;
  const head = (t) => t.match(/^[A-Za-z0-9_-]*/)[0], a = head(raw.trimStart()), b = head(raw.replace(/\s+/g, ''));
  const r = parseCard(a, config);
  return r.error && b !== a ? parseCard(b, config) : r;      // 途中で改行されたリンクは、つなげて読み直す
}
function parseCard(s, config) {
  try {
    if (!s || s.length > MAX_LENGTH) throw 0;
    return checkCard(s[0] === '2' ? decodeShort(s) : decodeLong(s), config);
  } catch {
    return { error: true };
  }
}
/** 中身がカードとして正しいかを確かめる。リンクから読んだものにも、保存先から届いたものにも使う。 */
function checkCard(d, config) {
  try {
    if (!d || typeof d !== 'object' || !sameKeys(d, ['version', 'locale', 'card']) || d.version !== 1) throw 0;
    if (typeof d.locale !== 'string' || !Object.hasOwn(config.copy, d.locale)) throw 0;
    // 以前のカードに入っている「結びの言葉」は使わずに読み飛ばす
    if (d.card && typeof d.card === 'object' && typeof d.card.signOff === 'string') delete d.card.signOff;
    // 受取人の欄ができる前のカードは、受取人なしとして開く
    if (d.card && typeof d.card === 'object' && !Object.hasOwn(d.card, 'recipient')) d.card.recipient = '';
    if (!d.card || typeof d.card !== 'object' || !sameKeys(d.card, CARD_KEYS)) throw 0;
    const card = {};
    for (const k of CARD_KEYS) if (typeof d.card[k] !== 'string') throw 0;
    for (const k of TEXT_KEYS) {
      card[k] = normalizeText(d.card[k]);
      if (checkText(k, card[k], config.limits)) throw 0;
    }
    // 未知の曲IDだけが問題なら、文面は残して無音にする
    card.musicId = config.audio.tracks.some((t) => t.id === d.card.musicId) ? d.card.musicId : 'silent';
    return { card, locale: d.locale };
  } catch {
    return { error: true };
  }
}

/* ---------- 番号だけのリンク（#k7Qm2XpA） ----------
   内容は保存先（config.log.url）にあり、リンクには8文字の番号だけが入る。 */
const ID = /^[A-Za-z0-9]{8}$/;
export function cardId(hash) {
  let raw = hash.slice(1); try { raw = decodeURIComponent(raw); } catch { /* そのまま読む */ }
  return raw.trimStart().match(/^([A-Za-z0-9]{8})(?![A-Za-z0-9_=-])/)?.[1] ?? null;
}
async function call(url, options, ms) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
  try {
    const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: stop.signal, ...options });
    const d = res.ok ? await res.json() : null; if (d?.ok !== true) throw new Error('保存先から正しい返事がありません');
    return d;
  } finally { clearTimeout(timer); }
}
/** 保存できたときだけリンクを返す。できなければ例外。 */
export async function saveCard(card, locale, music, config) {
  const { recipient, sender, title, message, musicId } = card;
  const d = await call(config.log.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ card: { recipient, sender, title, message, musicId }, locale, music }) }, 20000);
  if (!ID.test(d.id)) throw new Error('番号が正しくありません');
  const u = new URL(location.href); u.search = ''; u.hash = d.id; return u.href;
}
/** 戻り値: { card, locale } / { error:true }（番号がない・停止中） / { offline:true }（通信できない） */
export async function fetchCard(id, config) {
  if (!config.log.url) return { error: true };
  for (let i = 0; i < 2; i++) {
    try {
      const d = await call(`${config.log.url}?id=${id}`, {}, 12000);
      return d.found ? checkCard({ version: 1, locale: d.locale, card: d.card }, config) : { error: true };
    } catch { /* もう一度だけ試す */ }
  }
  return { offline: true };
}
