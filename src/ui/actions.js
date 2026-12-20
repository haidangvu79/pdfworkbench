// Thao tác trên trang (thanh công cụ + phím tắt). Thêm thao tác mới = thêm một mục.
// label / title là KHOÁ dịch trong core/i18n.js.
import { store, commit, update, undo, redo, canUndo, canRedo, hasPages, hasSelection, newPageId, resetHistory, getSetting } from '../core/store.js';
import { blankSourceId } from '../core/importers.js';
import { rotatePage } from '../core/overlays.js';
import { releaseUnused } from '../core/release.js';
import { aspectOf } from '../core/thumbs.js';
import { toast } from './feedback.js';
import { t } from '../core/i18n.js';
import { saveAllPdf } from './save-all.js';
import { openScanner } from './scanner.js';
import { openHistory, startNewSession } from './history.js';
import { saveSession } from '../core/history.js';
import { toggleAutoFile } from './autofile.js';
import { openHelp } from './guide.js';
import { openAbout, openReport } from './about.js';
import { openPageEditor } from './page-editor.js';
import { openViewer } from './viewer.js';
import { openForm, currentXfaSource } from './xfa-form.js';

export const viewSelected = () => openViewer({ page: (store.pages.findIndex(p => store.sel.has(p.id)) + 1) || 1 });
const rotate = d => commit(s => s.pages.forEach(p => { if (s.sel.has(p.id)) rotatePage(p, d, aspectOf(p.src, p.idx)); }));
const lastSelectedIndex = () => store.pages.reduce((m, p, i) => store.sel.has(p.id) ? i : m, store.pages.length - 1);

export const actions = [
  { id: 'scan', svg: 'camera', menu: true, label: 'act.scan', title: 'act.scan.t', enabled: () => true, run: openScanner },
  { id: 'autofile', svg: 'save', menu: true, label: 'act.autofile', title: 'act.autofile.t', enabled: () => true, run: toggleAutoFile },
  { id: 'history', svg: 'history', menu: true, label: 'act.history', title: 'act.history.t', enabled: () => true, run: openHistory },
  { id: 'guide', svg: 'help', menu: true, label: 'act.guide', title: 'act.guide.t', keys: ['f1'], enabled: () => true, run: openHelp },
  { id: 'report', svg: 'bug', menu: true, label: 'act.report', title: 'act.report.t', enabled: () => true, run: openReport },
  { id: 'about', svg: 'info', menu: true, label: 'act.about', title: 'act.about.t', enabled: () => true, run: openAbout },
  { id: 'undo', svg: 'undo', label: 'act.undo', keys: ['ctrl+z'], enabled: canUndo, run: undo },
  { id: 'redo', svg: 'redo', label: 'act.redo', keys: ['ctrl+y', 'ctrl+shift+z'], enabled: canRedo, run: redo, sepAfter: true },
  { id: 'all', svg: 'selectAll', label: 'act.all', title: 'act.all.t', keys: ['ctrl+a'], enabled: hasPages,
    run: () => update(s => s.pages.forEach(p => s.sel.add(p.id))) },
  { id: 'rotl', svg: 'rotl', label: 'act.rotl', keys: ['shift+r'], enabled: hasSelection, run: () => rotate(-90) },
  { id: 'rotr', svg: 'rotr', label: 'act.rotr', keys: ['r'], enabled: hasSelection, run: () => rotate(90) },
  { id: 'edit', svg: 'edit', label: 'act.edit', title: 'act.edit.t', keys: ['e'], enabled: hasSelection, run: () => openPageEditor(store.pages.find(p => store.sel.has(p.id)).id) },
  { id: 'form', svg: 'form', hideWhenOff: true, label: 'act.form', title: 'act.form.t', enabled: () => !!currentXfaSource(), run: () => openForm() },
  { id: 'dup', svg: 'dup', label: 'act.dup', title: 'act.dup.t', keys: ['ctrl+d'], enabled: hasSelection,
    run: () => commit(s => {
      const copies = s.pages.filter(p => s.sel.has(p.id)).map(p => ({ ...p, id: newPageId(), ov: p.ov?.map(o => ({ ...o })) }));
      s.pages.splice(lastSelectedIndex() + 1, 0, ...copies);
      s.sel = new Set(copies.map(p => p.id));
    }) },
  { id: 'del', svg: 'trash', sepAfter: true, label: 'act.del', title: 'act.del.t', keys: ['delete', 'backspace'], enabled: hasSelection,
    run: () => commit(s => { s.pages = s.pages.filter(p => !s.sel.has(p.id)); }) },
  { id: 'blank', svg: 'blank', menu: true, label: 'act.blank', title: 'act.blank.t', enabled: () => true,
    run: () => {
      const np = { id: newPageId(), src: blankSourceId(), idx: 0, rot: 0 };
      commit(s => { s.pages.splice(lastSelectedIndex() + 1, 0, np); s.sel = new Set([np.id]); });
    } },
  { id: 'rev', svg: 'reverse', menu: true, label: 'act.rev', title: 'act.rev.t', enabled: hasPages, run: () => commit(s => s.pages.reverse()) },
  // Phiên mới: lưu phiên hiện tại vào Lịch sử rồi dọn bàn. Lịch sử tắt -> chỉ xoá bàn (Ctrl+Z lấy lại được).
  // chuyển sang trình xem: nút nằm ở công tắc Xem | Chỉnh sửa (toolbar.js); ở đây chỉ để giữ phím tắt
  { id: 'view', svg: 'view', label: 'act.view', title: 'act.view.t', keys: ['ctrl+o'], noButton: true, enabled: hasPages, run: viewSelected },
  { id: 'clear', svg: 'newSession', label: 'act.new', title: 'act.new.t', end: true, wideLabel: true, sepAfter: true, enabled: hasPages,
    run: async () => {
      const kept = getSetting('hist.on', true) && await saveSession().then(() => true, () => false);
      commit(s => { s.pages = []; s.sel.clear(); });
      startNewSession();
      if (kept) { resetHistory(); releaseUnused(); update(() => {}); toast(t('act.newDone'), 6000); } else toast(t('act.cleared'));
    } },
  { id: 'save', svg: 'save', wideLabel: 'always', label: 'act.save', title: 'act.save.t', keys: ['ctrl+s'], end: true, primary: true, enabled: hasPages, run: saveAllPdf },
];

/** Chuỗi phím dạng "ctrl+shift+z" từ sự kiện bàn phím. */
export function keyCombo(e) {
  return [(e.ctrlKey || e.metaKey) && 'ctrl', e.shiftKey && 'shift', e.altKey && 'alt', e.key.toLowerCase()].filter(Boolean).join('+');
}
