import { t } from '../core/i18n.js';
import { openScanner } from '../ui/scanner.js';

export default {
  id: 'scan', icon: '📷',
  group: 'group.convert',
  defaults: {},
  view: () => `
    <button class="primary" data-action="open">📷 ${t('scan.open')}</button>
    <p class="hint">${t('scan.hint')}</p>`,
  actions: { open: () => openScanner() },
};
