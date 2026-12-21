// Danh sách công cụ hiện trong bảng bên phải, theo đúng thứ tự này.
// Thêm tính năng mới: tạo file trong thư mục này rồi thêm vào mảng dưới.
import compress from './compress.js';
import crop from './crop.js';
import merge from './merge.js';
import split from './split.js';
import img2pdf from './img2pdf.js';
import pdf2img from './pdf2img.js';
import pdf2word from './pdf2word.js';
import sign from './sign.js';
import scan from './scan.js';
import find from './find.js';
import annotate from './annotate.js';
import redact from './redact.js';
import pagenum from './pagenum.js';
import compare from './compare.js';
import batch from './batch.js';
import protect from './protect.js';

export const tools = [
  merge,
  split,
  compress,
  protect,
  sign,
  annotate,
  redact,
  crop,
  find,
  compare,
  pagenum,
  batch,
  scan,
  img2pdf,
  pdf2img,
  pdf2word,
];
