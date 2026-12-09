// Nạp một thư viện dạng <script> (UMD, gán biến toàn cục) khi cần lần đầu.
// Dùng cho bản PWA: thư viện nặng chỉ phục vụ OCR (Tesseract.js, fontkit) nằm trong thư mục ocr/
// thay vì trong index.html, nên không phải đọc / chạy chúng mỗi lần mở app.
const loaded = new Map();
export function loadScript(url, globalName) {
  if (!loaded.has(url)) loaded.set(url, new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url; s.async = true;
    s.onload = () => (globalThis[globalName] ? resolve(globalThis[globalName]) : reject(new Error(globalName + ' missing')));
    s.onerror = () => { loaded.delete(url); s.remove(); reject(new Error('Cannot load ' + url)); };
    document.head.appendChild(s);
  }));
  return loaded.get(url);
}
