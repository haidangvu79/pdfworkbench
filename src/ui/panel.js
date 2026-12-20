// Bảng công cụ bên phải, dựng tự động từ danh sách tools (src/tools/index.js).
//
// Quy ước trong view() của một tool:
//   data-opt="key"         ô nhập gắn với cài đặt riêng của tool (tự lưu, tự điền lại)
//   data-opt="@key"        cài đặt dùng chung giữa các tool (vd: @layout.size)
//   data-show="key=value"  chỉ hiện khi tuỳ chọn key đang bằng value
//   data-action="name"     nút gọi tool.actions[name](ctx, opts)
//   data-needs="pages|selection"  tự khoá nút khi chưa có trang / chưa chọn trang
//   mount(el, ctx)         (tuỳ chọn) gắn hành vi riêng sau khi dựng giao diện; trả về hàm dọn dẹp
//
// Tên/mô tả tool lấy từ khoá dịch `<id>.title`, `<id>.desc`; group là khoá dịch (vd 'group.export').
// Bố cục: lưới ô nhỏ (biểu tượng + tên) chọn tool ở trên, chỉ phần của tool đang chọn hiện bên dưới;
// mô tả nằm trong tooltip để bảng không phải cuộn.
// Đổi ngôn ngữ -> bảng được dựng lại, các ô nhập giữ nguyên giá trị đã lưu.
import { store, subscribe, getSetting, setSetting, hasPages, hasSelection } from '../core/store.js';
import { esc, fmtSize } from '../core/util.js';
import { t, onLangChange } from '../core/i18n.js';
import { tools } from '../tools/index.js';
import { ctx } from './context.js';
import { icon } from './icons.js';

const settingKey = (tool, k) => k.startsWith('@') ? k.slice(1) : `${tool.id}.${k}`;
const optionsOf = tool => Object.fromEntries(Object.entries(tool.defaults || {}).map(([k, v]) => [k.replace(/^@/, ''), getSetting(settingKey(tool, k), v)]));

let cleanups = [];

/** Mở một công cụ trong khung bên (trên điện thoại: kéo ngăn công cụ lên) */
export function showTool(id) {
  const d = document.getElementById(id); if (!d) return;
  d.open = true;
  if (matchMedia('(max-width: 820px)').matches && !document.body.classList.contains('drawer-open')) document.getElementById('fab')?.click();
  requestAnimationFrame(() => d.scrollIntoView({ block: 'start', behavior: 'smooth' }));
}

export function mountPanel() {
  render();
  onLangChange(() => { const open = document.querySelector('details.tool[open]')?.dataset.tool; render(open); });
}

function render(openOverride) {
  cleanups.forEach(fn => fn()); cleanups = [];
  const panel = document.getElementById('panel');
  const groups = [...new Set(tools.map(t => t.group))];
  const openId = openOverride || (location.hash || '').slice(1) || getSetting('ui.openTool', tools[0].id);

  panel.innerHTML = `
    <div class="panel-head"><label class="f">${esc(t('panel.outName'))}<input type="text" data-global="outName" value="${esc(getSetting('outName', ''))}" placeholder="${esc(t('out.auto'))}"></label></div>
    <div class="tiles" role="tablist">${groups.map(g => `<div class="tile-grp" aria-hidden="true">${esc(t(g))}</div>` + tools.filter(x => x.group === g).map(x => `
      <button class="tile" role="tab" data-tile="${x.id}" data-group="${esc(g)}" title="${esc(t(x.id + '.title') + ' — ' + t(x.id + '.desc'))}" aria-controls="${x.id}">
        <span class="ti" aria-hidden="true">${icon(x.id, 18) || x.icon || '•'}</span><span class="tl">${esc(t(x.id + '.title'))}</span></button>`).join('')).join('')}</div>
    ${tools.map(x => `
      <details class="tool" name="tool" data-tool="${x.id}" id="${x.id}"${x.id === openId ? ' open' : ''}>
        <summary><b>${esc(t(x.id + '.title'))}</b><span>${esc(t(x.id + '.desc'))}</span></summary>
        <div class="tool-body">${x.view(ctx)}</div>
      </details>`).join('')}
    <div class="group-title">${esc(t('panel.files'))}</div>
    <div id="files" class="files"></div>
    <p class="hint">${esc(t(matchMedia('(pointer: coarse)').matches ? 'panel.touch' : 'panel.shortcuts'))}</p>
    <p class="hint version">PDF Workbench v${__VERSION__}${__PWA__ ? ' · web' : __INLINE_OCR__ ? ' · OCR' : ''}</p>`;

  // lưới ô chọn tool: bấm = mở tool đó (bấm lại ô đang mở = đóng)
  const markTiles = () => panel.querySelectorAll('.tile').forEach(b => {
    const on = !!panel.querySelector(`details.tool[data-tool="${b.dataset.tile}"][open]`);
    b.classList.toggle('on', on); b.setAttribute('aria-selected', on);
  });
  for (const el of panel.querySelectorAll('details.tool')) {
    const tool = tools.find(x => x.id === el.dataset.tool);
    // điền giá trị đã lưu
    el.querySelectorAll('[data-opt]').forEach(inp => { inp.value = getSetting(settingKey(tool, inp.dataset.opt), tool.defaults?.[inp.dataset.opt] ?? inp.value); });
    const sync = () => el.querySelectorAll('[data-show]').forEach(x => {
      const [k, v] = x.dataset.show.split('='); x.hidden = String(optionsOf(tool)[k]) !== v;
    });
    el.addEventListener('input', e => { const k = e.target.dataset.opt; if (k) { setSetting(settingKey(tool, k), e.target.value); sync(); } });
    el.addEventListener('click', e => {
      const btn = e.target.closest('[data-action]'), name = btn?.dataset.action;
      if (name) tool.actions[name](ctx, { ...optionsOf(tool), ...btn.dataset }, el);
    });
    el.addEventListener('toggle', () => {
      markTiles();
      if (!el.open) return;
      panel.querySelectorAll('details.tool[open]').forEach(d => { if (d !== el) d.open = false; }); // trình duyệt cũ chưa hỗ trợ name=
      setSetting('ui.openTool', tool.id);
      try { history.replaceState(null, '', '#' + tool.id); } catch { /* iframe srcdoc / sandbox: bỏ qua */ }
    });
    sync();
    const off = tool.mount?.(el.querySelector('.tool-body'), ctx);
    if (typeof off === 'function') cleanups.push(off);
  }
  panel.querySelector('.tiles').addEventListener('click', e => {
    const id = e.target.closest('[data-tile]')?.dataset.tile; if (!id) return;
    const d = panel.querySelector(`details.tool[data-tool="${id}"]`);
    d.open = !d.open;
    if (d.open) d.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  markTiles();
  panel.querySelector('[data-global="outName"]').addEventListener('input', e => setSetting('outName', e.target.value));

  const refresh = () => {
    panel.querySelectorAll('[data-needs]').forEach(b => { b.disabled = b.dataset.needs === 'selection' ? !hasSelection() : !hasPages(); });
    const used = new Map(); store.pages.forEach(p => used.set(p.src, (used.get(p.src) || 0) + 1));
    const list = [...store.sources].filter(([id, s]) => used.has(id) && s.kind !== 'blank');
    document.getElementById('files').innerHTML = list.length
      ? list.map(([id, s]) => `<div><span class="dot" style="background:${s.color}"></span><span title="${esc(s.name)}">${esc(s.name)}</span><em>${used.get(id)}/${s.count}${s.bytes?.length ? ' · ' + fmtSize(s.bytes.length) : ''}</em></div>`).join('')
      : `<span class="info">${esc(t('panel.noFiles'))}</span>`;
  };
  cleanups.push(subscribe(refresh)); refresh();
}
