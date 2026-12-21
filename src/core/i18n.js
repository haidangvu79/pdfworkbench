// Đa ngôn ngữ. Thêm ngôn ngữ mới: thêm một khối vào `dict` (i18n-dict.js) và một dòng vào `LANGS`.
// Khoá thiếu ở một ngôn ngữ sẽ tự lấy bản tiếng Anh.
// Giá trị có thể là chuỗi với {tham_số} hoặc hàm (p) => chuỗi (cho số nhiều…).
import { getSetting, setSetting } from './store.js';
import { dict } from './i18n-dict.js';

export const LANGS = [['en', 'English'], ['fr', 'Français'], ['vi', 'Tiếng Việt']];

let lang = dict[getSetting('lang')] ? getSetting('lang') : 'en'; // mặc định: tiếng Anh
const listeners = new Set();

export const getLang = () => lang;
export const onLangChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };

export function setLang(l) {
  if (!dict[l] || l === lang) return;
  lang = l;
  setSetting('lang', l);
  document.documentElement.lang = l;
  listeners.forEach(fn => fn(l));
}

/** Dịch một khoá. t('split.done', { n: 3 }) */
export function t(key, params = {}) {
  const v = dict[lang][key] ?? dict.en[key];
  if (v === undefined) { console.warn('[i18n] thiếu khoá', key); return key; }
  return typeof v === 'function' ? v(params) : v.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '');
}

/** Dịch các phần tử tĩnh trong HTML: data-i18n (nội dung), data-i18n-title (title + aria-label). */
export function applyStatic(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); el.setAttribute('aria-label', el.title); });
  document.documentElement.lang = lang;
}

export const hasKey = key => key in dict.en;
