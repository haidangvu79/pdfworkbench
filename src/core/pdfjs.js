// pdf.js chạy trên luồng chính: nạp sẵn worker như module thường để pdf.js
// không phải tạo Worker từ blob: (bị chặn ở một số môi trường xem file).
import * as pdfjsLib from 'pdfjs-dist';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.js';

globalThis.pdfjsWorker = pdfjsWorker;
pdfjsLib.GlobalWorkerOptions.workerSrc = 'inline';

export { pdfjsLib };
