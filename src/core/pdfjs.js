// pdf.js: đọc file, giải mã ảnh… chạy trong một Web Worker riêng để giao diện không bị đơ.
// Mã worker được nhúng sẵn (chuỗi) và chạy từ một Blob URL, nên bản 1 file mở bằng file:// vẫn dùng được.
// Môi trường không cho tạo Worker từ blob (vài iframe sandbox / trình xem file): tự quay về chạy
// trên luồng chính như trước — chậm hơn với file nặng nhưng vẫn đúng.
import * as pdfjsLib from 'pdfjs-dist';
import workerCode from 'pdfjs-dist/build/pdf.worker.min.js?raw';

// Bộ trình xem của pdf.js (pdfjs-dist/web/pdf_viewer.js, dùng trong ui/viewer.js) đọc thư viện qua biến toàn cục này.
// File này được nạp trước mọi phần khác (xem main.js) nên biến có sẵn khi trình xem được nạp.
globalThis.pdfjsLib = pdfjsLib;

let mode = 'pending';
// Một PDFWorker dùng chung, truyền tường minh vào mọi getDocument: khi đó doc.destroy() / loadingTask.destroy()
// KHÔNG huỷ worker. (Để pdf.js tự lấy từ workerPort thì huỷ 1 tài liệu — vd. đóng trình xem — sẽ huỷ luôn worker
// dùng chung, và mọi lần mở tài liệu sau đó lỗi "PDFWorker.fromPort - the worker is being destroyed".)
let sharedWorker = null;
/** 'worker' | 'main' — để test / chẩn đoán */
export const pdfjsMode = () => mode;

function probe(url) { // thử tạo một worker nhỏ từ blob: có chạy và trả lời được không
  return new Promise(resolve => {
    let w;
    try {
      w = new Worker(URL.createObjectURL(new Blob(['onmessage=e=>postMessage(e.data)'], { type: 'text/javascript' })));
    } catch { resolve(false); return; }
    const done = ok => { clearTimeout(timer); w.terminate(); resolve(ok); };
    const timer = setTimeout(() => done(false), 2000);
    w.onmessage = () => done(true);
    w.onerror = () => done(false);
    w.postMessage(1);
  }).then(ok => {
    if (!ok) return false;
    try { pdfjsLib.GlobalWorkerOptions.workerPort = new Worker(url); return true; } catch { return false; }
  });
}

// Khởi động worker khi trình duyệt rảnh (sau lần vẽ đầu), hoặc ngay khi cần mở tài liệu: tạo Blob ~1 MB mã worker
// không còn nằm trong tác vụ khởi động app.
let readyP = null;
const ready = () => (readyP ??= (async () => {
  const url = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
  pdfjsLib.GlobalWorkerOptions.workerSrc = url;
  if (typeof Worker !== 'undefined' && !globalThis.__PDFJS_NO_WORKER__ && await probe(url)) {
    sharedWorker = pdfjsLib.PDFWorker.fromPort({ port: pdfjsLib.GlobalWorkerOptions.workerPort });
    mode = 'worker'; document.documentElement.dataset.pdfjs = mode; return;
  }
  // dự phòng: chạy mã worker ngay trên luồng chính (pdf.js dùng "fake worker" qua globalThis.pdfjsWorker)
  (0, eval)(workerCode);
  mode = 'main'; document.documentElement.dataset.pdfjs = mode;
})());
if (typeof window !== 'undefined') (window.requestIdleCallback || (f => setTimeout(f, 50)))(ready, { timeout: 300 });

/** Mở tài liệu PDF (chờ worker sẵn sàng). params như pdfjsLib.getDocument */
export async function openPdf(params) {
  await ready();
  return pdfjsLib.getDocument({ isEvalSupported: false, ...(sharedWorker ? { worker: sharedWorker } : {}), ...params }).promise;
}

export { pdfjsLib };
