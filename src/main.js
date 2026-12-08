import './style.css';
import './fonts.css'; // phông giao diện kiểu iPhone (xem fonts.css)
import './pdf-fonts.css'; // font gần giống font thương mại, dùng khi sửa chữ trong PDF (xem core/fontmatch.js)
import '@fontsource/dancing-script/400.css'; // chữ viết tay cho "Lu et approuvé", "Fait à…"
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
import { progress } from './ui/feedback.js';

setProgressHandler(progress); // việc dài nhiều trang: hiện "trang i/n" trên màn chờ
import { toast } from './ui/feedback.js';
import { setupPwa } from './core/pwa.js';
import { emit } from './core/store.js';
import { mountHistory } from './ui/history.js';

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
mountHistory(); // lịch sử phiên + thư viện chữ ký đã nhớ (chạy nền)
