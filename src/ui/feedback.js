import { t } from '../core/i18n.js';

const $ = id => document.getElementById(id);

export function toast(msg, ms = 2800) {
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), ms);
}
export const progress = msg => { $('busyMsg').textContent = msg; };

/** Chạy một việc dài: hiện màn chờ, bắt lỗi, báo kết quả. fn nhận progress(msg). */
export async function run(label, fn) {
  progress(label); $('busy').classList.add('on');
  try { return await fn(progress); }
  catch (e) { console.error(e); toast(t('err.prefix') + e.message, 6000); }
  finally { $('busy').classList.remove('on'); }
}
