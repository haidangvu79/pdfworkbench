import { dict } from '../src/core/i18n-dict.js';

const base = 'en';
const baseKeys = new Set(Object.keys(dict[base] ?? {}));
if (!baseKeys.size) {
  console.error(`[check-i18n] Missing or empty base locale "${base}".`);
  process.exit(1);
}

let failed = false;
for (const lang of Object.keys(dict)) {
  if (lang === base) continue;
  const keys = new Set(Object.keys(dict[lang]));
  const missing = [...baseKeys].filter(k => !keys.has(k));
  const extra = [...keys].filter(k => !baseKeys.has(k));
  if (missing.length) {
    failed = true;
    console.error(`[check-i18n] "${lang}" is missing ${missing.length} key(s): ${missing.join(', ')}`);
  }
  if (extra.length) {
    failed = true;
    console.error(`[check-i18n] "${lang}" has ${extra.length} extra key(s): ${extra.join(', ')}`);
  }
}

if (failed) process.exit(1);
console.log(`[check-i18n] OK (${Object.keys(dict).join(', ')}: ${baseKeys.size} keys each)`);
