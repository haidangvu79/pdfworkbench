/* global process, URL */
// Tạo tests/fixtures/chrome-letter.pdf bằng Chrome (font Type0 / Identity-H, như PDF "in ra PDF" thật).
// Chạy: node tests/tools/make-chrome-letter.mjs
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
const html = `<!doctype html><meta charset="utf-8"><style>
body{font:14px Arial,sans-serif;margin:40px} table{border-collapse:collapse;margin-top:16px} td{border:1px solid #333;padding:6px 10px}
.logo{position:absolute;right:40px;top:30px;width:60px;height:60px;background:linear-gradient(45deg,#c8322b,#1c3f94);border-radius:8px}
h1{font-size:20px}
</style>
<div class="logo"></div>
<h1>Attestation d'hébergement</h1>
<p>Je soussigné Jean-Pierre Nguyễn, né le 12/04/1985, demeurant 8 rue des Lilas, 92160 Antony,</p>
<p>atteste héberger à mon domicile Madame Trần Thị Mai depuis le 01/09/2026.</p>
<table><tr><td>IBAN</td><td>FR76 1234 5678 9012 3456 7890 123</td></tr><tr><td>Téléphone</td><td>06 98 76 54 32</td></tr></table>
<p>Voir <a href="https://www.service-public.fr">service-public.fr</a> pour les justificatifs.</p>
<p>Fait à Antony, le 16/12/2026.</p>`;
const b = await chromium.launch({ executablePath: process.env.PW_CHROME || undefined });
const p = await b.newPage(); await p.setContent(html);
await p.pdf({ path: fileURLToPath(new URL('../fixtures/chrome-letter.pdf', import.meta.url)), format: 'A4', printBackground: true });
await b.close();
