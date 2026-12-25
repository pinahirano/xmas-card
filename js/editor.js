// 受け手が次の贈り主になるための編集・共有画面。元のカードは書き換えない。
import { TEXT_KEYS, checkText, fill, graphemes, normalizeText } from './config.js';
import { cardUrl } from './share.js';

const $ = (id) => document.getElementById(id);
const IDS = { recipient: 'edRecipient', sender: 'edSender', title: 'edTitle', message: 'edMessage' };

/** 日本語入力の変換確定の Enter では送信しない */
export function guardIme(input) {
  let ended = 0;
  input.addEventListener('compositionend', () => { ended = performance.now(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229 || performance.now() - ended < 60)) e.preventDefault();
  });
}
export function errorText(key, value, config, copy) {
  const e = checkText(key, value, config.limits);
  return e ? fill(copy[e.code], { field: copy[key + 'Label'], max: e.max }) : '';
}

export class Editor {
  constructor(config, { copy, locale, onPreview, onClose }) {
    Object.assign(this, { config, copy, locale, onPreview, onClose });
    this.root = $('editor');
    const s = config.sharing;
    this.told = new Set();
    this.keys = TEXT_KEYS.filter((k) => k === 'recipient' || k === 'sender' || s.allowTextEdit);
    for (const k of TEXT_KEYS) {
      const el = $(IDS[k]); el.closest('.field').hidden = !this.keys.includes(k);
      el.addEventListener('input', () => { this.count(k); this.showError(k, ''); this.clearStatus(); });
      if (el.tagName === 'INPUT') guardIme(el);
    }
    $('edMusic').addEventListener('change', () => this.clearStatus());
    $('edForm').addEventListener('submit', (e) => { e.preventDefault(); const c = this.collect(); if (c) this.onPreview(c); });
    $('edBack').addEventListener('click', () => this.onClose());
    $('edShare').addEventListener('click', () => this.share());
    $('edCopy').addEventListener('click', () => this.copyLink());
    this.root.addEventListener('keydown', (e) => this.trap(e));
  }
  get c() { return this.copy(); }

  translate() {
    const c = this.c, t = (id, v) => { $(id).textContent = v; };
    t('edHeading', c.editorHeading); t('edPreview', c.preview); t('edShare', c.share); t('edCopy', c.copyLink); t('edBack', c.back); t('edNotice', c.shareNotice); t('edNotify', c.notifyNotice); $('edNotify').hidden = !this.config.notify.url;
    for (const k of TEXT_KEYS) this.root.querySelector(`label[for=${IDS[k]}]`).textContent = c[k + 'Label'];
    $('edRecipient').placeholder = c.recipientPlaceholder;
    this.root.querySelector('label[for=edMusic]').textContent = c.musicLabel;
    const { audio, sharing } = this.config, sel = $('edMusic'), now = sel.value, usable = audio.enabled && audio.tracks.some((x) => x.src);
    $('musicField').hidden = !(usable && sharing.allowMusicChoice);
    sel.replaceChildren(...audio.tracks.map((x) => new Option(x.label[this.locale()] ?? Object.values(x.label)[0] ?? x.id, x.id)));
    sel.value = now;
  }
  load(draft) {
    this.base = { ...draft }; this.translate();
    for (const k of TEXT_KEYS) { $(IDS[k]).value = draft[k]; this.count(k); this.showError(k, ''); }
    $('edMusic').value = draft.musicId; this.clearStatus();
  }
  show() { this.root.hidden = false; this.root.scrollTop = 0; $('edHeading').focus({ preventScroll: true }); }
  hide() { this.root.hidden = true; }

  count(k) {
    const { maxChars } = this.config.limits[k], el = this.root.querySelector(`#${IDS[k]}`).closest('.field').querySelector('.count');
    const n = graphemes(normalizeText($(IDS[k]).value).replace(/\n/g, '')).length; el.textContent = `${n} / ${maxChars}`; el.classList.toggle('over', n > maxChars);
  }
  showError(k, msg) { const el = $(IDS[k]), p = el.closest('.field').querySelector('.err'); p.id = IDS[k] + 'Err'; p.textContent = msg; el.setAttribute('aria-invalid', String(!!msg)); el.setAttribute('aria-describedby', p.id); }
  collect() {
    const card = { ...this.base }; let first = null;
    for (const k of this.keys) { const v = $(IDS[k]).value, msg = errorText(k, v, this.config, this.c); this.showError(k, msg); if (msg) first ??= $(IDS[k]); card[k] = normalizeText(v); }
    if (first) { first.focus(); return null; }
    if (!$('musicField').hidden) card.musicId = $('edMusic').value;
    return card;
  }
  clearStatus() { $('edStatus').textContent = ''; $('edUrl').hidden = true; }
  manual(url) { $('edStatus').textContent = this.c.manualCopy; const u = $('edUrl'); u.hidden = false; u.value = url; u.setAttribute('aria-label', this.c.copyLink); u.focus(); u.select(); }
  /** リンクができたことを運営者へ知らせる（画面の案内文 notifyNotice に書いたとおりの内容だけ）。失敗しても共有は続ける。 */
  notify(card, url) {
    const to = this.config.notify.url; if (!to || this.told.has(url)) return; this.told.add(url);
    const t = this.config.audio.tracks.find((x) => x.id === card.musicId), music = t ? t.label[this.locale()] ?? t.id : '';
    const { recipient, sender, title, message } = card;
    try { fetch(to, { method: 'POST', mode: 'no-cors', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ recipient, sender, title, message, music, url }) }).catch(() => {}); } catch { /* 知らせられなくても続ける */ }
  }
  async copyLink() {
    const card = this.collect(); if (!card) return;
    const url = cardUrl(card, this.locale()); this.clearStatus();
    this.notify(card, url);
    try { await navigator.clipboard.writeText(url); $('edStatus').textContent = this.c.copied; } catch { this.manual(url); }
  }
  async share() {
    const card = this.collect(); if (!card) return;
    const data = { title: fill(this.c.shareTitle, { sender: card.sender }), url: cardUrl(card, this.locale()) }; this.clearStatus();
    if (!navigator.share || (navigator.canShare && !navigator.canShare(data))) return this.copyLink();
    try { await navigator.share(data); this.notify(card, data.url); } catch (e) { if (e.name !== 'AbortError') { this.notify(card, data.url); this.manual(data.url); } }
  }
  trap(e) {
    if (e.key === 'Escape' && !e.isComposing) { this.onClose(); return; }
    if (e.key !== 'Tab') return;
    const f = [...this.root.querySelectorAll('input,textarea,select,button')].filter((x) => x.offsetParent !== null), a = f[0], z = f.at(-1);
    if (e.shiftKey && (document.activeElement === a || document.activeElement === $('edHeading'))) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  }
}
