import './style.css';
import './fonts.css'; // phông giao diện kiểu iPhone (xem fonts.css)
import './core/lazyfonts.js'; // font viết tay + font thay thế khi sửa chữ: nạp khi cần (xem lazyfonts.js)
import './core/pdfjs.js';

// iPhone / iPad / Mac: phông San Francisco có sẵn; máy khác: Inter (nhúng sẵn)
if (/Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent)) document.documentElement.classList.add('apple');
import { LANGS, getLang, setLang, onLangChange, applyStatic, t } from './core/i18n.js';
import { mountDesk, addFiles } from './ui/desk.js';
import { mountToolbar } from './ui/toolbar.js';
import { mountPanel } from './ui/panel.js';
import { mountMobile } from './ui/mobile.js';
import { mountSaver } from './ui/save.js';
import { setProgressHandler } from './core/output.js';
import { setPasswordProvider } from './core/pdfjs.js';
import { progress } from './ui/feedback.js';
import { askPassword } from './ui/password.js';

setProgressHandler(progress); // việc dài nhiều trang: hiện "trang i/n" trên màn chờ
setPasswordProvider(askPassword); // hỏi mật khẩu khi mở PDF bị khoá (không lưu lại)
import { toast } from './ui/feedback.js';
import { setupPwa } from './core/pwa.js';
import { emit, store } from './core/store.js';
import { mountHistory } from './ui/history.js';
import { mountAutoFile } from './ui/autofile.js';
import { mountGuide } from './ui/guide.js';
import './ui/about.js'; // ghi lại lỗi gần nhất (cho Báo lỗi)

// Chọn ngôn ngữ (nhớ trong cài đặt; mặc định tiếng Anh)
const sel = document.getElementById('lang');
sel.innerHTML = LANGS.map(([code, name]) => `<option value="${code}">${name}</option>`).join('');
sel.value = getLang();
sel.addEventListener('change', () => setLang(sel.value));
const applyChrome = () => { applyStatic(); document.title = t('app.pre') + ' ' + t('app.word'); };
onLangChange(applyChrome);
applyChrome();

mountDesk();
mountToolbar();
mountPanel();
mountMobile();
mountSaver();
setupPwa({ onSharedFiles: addFiles, toast });
emit();
mountAutoFile(); // tự lưu ra file (Chrome / Edge máy tính)
mountHistory(); // lịch sử phiên
mountGuide(); // hướng dẫn: tour lần đầu, file mẫu + thư viện chữ ký đã nhớ (chạy nền)

// chẩn đoán (test, bảng điều khiển trình duyệt): số file / ảnh chữ đang giữ trong bộ nhớ
window.__pdfwStats = () => ({ sources: store.sources.size, sigs: store.signatures.size });
window.__pdfwStore = () => ({ pages: JSON.parse(JSON.stringify(store.pages)) }); // (cho test)
