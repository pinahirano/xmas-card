// 受け手が次の贈り主になるための編集・共有画面。元のカードは書き換えない。
import { TEXT_KEYS, checkText, fill, graphemes, normalizeText } from './config.js';
import { cardUrl, saveCard } from './share.js';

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
    this.saved = new Map();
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
    t('edHeading', c.editorHeading); t('edPreview', c.preview); t('edShare', c.share); t('edCopy', c.copyLink); t('edBack', c.back); t('edLogNotice', c.logNotice); $('edLogNotice').hidden = !this.config.log.url;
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
  /** すぐ渡せるリンク。保存先を使う設定で、まだ保存していない内容なら null。 */
  ready(card) { return this.config.log.url ? this.saved.get(JSON.stringify([card, this.locale()])) ?? null : cardUrl(card, this.locale()); }
  /** 内容を保存してリンクを受け取る。保存できなければ null（リンクは渡さない）。 */
  async link(card) {
    const now = this.ready(card); if (now) return now;
    const t = this.config.audio.tracks.find((x) => x.id === card.musicId), locale = this.locale(), key = JSON.stringify([card, locale]), buttons = [$('edShare'), $('edCopy')];
    buttons.forEach((b) => { b.disabled = true; }); $('edStatus').textContent = this.c.logging;
    try {
      const url = await saveCard(card, locale, t ? t.label[locale] ?? t.id : card.musicId, this.config);
      this.saved.set(key, url); this.clearStatus(); return url;
    } catch { $('edStatus').textContent = this.c.logFailed; return null; } finally { buttons.forEach((b) => { b.disabled = false; }); }
  }
  async copyLink() {
    const card = this.collect(); if (!card) return;
    this.clearStatus(); const wait = !this.ready(card), job = this.link(card);
    try {
      // 保存を待つ間に「押した直後」の扱いが切れる端末があるため、コピーの予約を先にしておく
      if (wait && navigator.clipboard.write && window.ClipboardItem) {
        const text = job.then((url) => { if (!url) throw 0; return new Blob([url], { type: 'text/plain' }); }); text.catch(() => {});
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]);
      } else { const url = await job; if (!url) return; await navigator.clipboard.writeText(url); }
      $('edStatus').textContent = this.c.copied;
    } catch { const url = await job; if (url) this.manual(url); }
  }
  async share() {
    const card = this.collect(); if (!card) return;
    this.clearStatus(); if (!navigator.share) return this.copyLink();
    const url = await this.link(card); if (!url) return;
    const data = { title: fill(this.c.shareTitle, { sender: card.sender }), url };
    if (navigator.canShare && !navigator.canShare(data)) return this.copyLink();
    try { await navigator.share(data); } catch (e) { if (e.name !== 'AbortError') this.manual(url); }
  }
  trap(e) {
    if (e.key === 'Escape' && !e.isComposing) { this.onClose(); return; }
    if (e.key !== 'Tab') return;
    const f = [...this.root.querySelectorAll('input,textarea,select,button')].filter((x) => x.offsetParent !== null), a = f[0], z = f.at(-1);
    if (e.shiftKey && (document.activeElement === a || document.activeElement === $('edHeading'))) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  }
}
