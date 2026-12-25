// 共有リンク:  #card= ＋ UTF-8 JSON の Base64URL
import { CARD_KEYS, TEXT_KEYS, checkText, normalizeText } from './config.js';

const MAX_LENGTH = 8000;
const sameKeys = (o, keys) => {
  const k = Object.keys(o);
  return k.length === keys.length && keys.every((x) => Object.hasOwn(o, x));
};

export function encodeCard(card, locale) {
  const data = { version: 1, locale, card: Object.fromEntries(CARD_KEYS.map((k) => [k, card[k]])) };
  let bin = '';
  for (const b of new TextEncoder().encode(JSON.stringify(data))) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function cardUrl(card, locale) {
  const u = new URL(location.href);
  u.search = '';
  u.hash = 'card=' + encodeCard(card, locale);
  return u.href;
}

/** 戻り値: null（カード指定なし） / { error:true } / { card, locale } */
export function readCard(hash, config) {
  if (!hash.startsWith('#card=')) return null;
  try {
    const s = hash.slice(6);
    if (!s || s.length > MAX_LENGTH || !/^[A-Za-z0-9_-]+$/.test(s)) throw 0;
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    const json = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    const d = JSON.parse(json);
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
