// "API" mà mọi tool dùng. Tool chỉ nên đi qua ctx, không import thẳng UI,
// để thay giao diện sau này không phải sửa từng tool.
import { store, selected, commit, update, subscribe } from '../core/store.js';
import { buildPdf, pageToCanvas, baseName, outName, saveOutputs, download, layoutOptions } from '../core/output.js';
import { canvasToBytes, pad, stripExt, esc } from '../core/util.js';
import { toast, run } from './feedback.js';

export const ctx = {
  store, selected, commit, update, subscribe,
  buildPdf, pageToCanvas, layoutOptions,
  baseName, outName, saveOutputs, download,
  canvasToBytes, pad, stripExt, esc,
  toast, run,
  /** Trang theo phạm vi 'sel' | 'all' */
  pagesIn: scope => scope === 'all' ? store.pages : selected(),
  /** Số thứ tự hiện tại (1-based) của một trang */
  pageNo: p => store.pages.indexOf(p) + 1,
};
