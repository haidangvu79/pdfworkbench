import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/**', 'dist-pwa/**', 'dist-ocr/**', 'node_modules/**', 'test-results/**', 'playwright-report/**', '.claude/worktrees/**'] },
  js.configs.recommended,
  {
    files: ['src/**/*.js', 'pwa/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022, sourceType: 'module',
      globals: { ...globals.browser, __PWA__: 'readonly', __INLINE_OCR__: 'readonly', __VERSION__: 'readonly' },
    },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }] },
  },
  { files: ['pwa/sw.js'], languageOptions: { sourceType: 'script', globals: { ...globals.serviceworker } } },
  { files: ['*.config.js', 'tests/**/*.js', 'scripts/**/*.{js,mjs}'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
