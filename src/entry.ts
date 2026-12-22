import { initI18n, onLocaleChange, t } from './i18n';
import { initScreenGate, markGameBooted } from './screenGate';

initI18n();
const syncDocTitle = () => {
  document.title = t('app.title');
};
syncDocTitle();
onLocaleChange(syncDocTitle);

let bootStarted = false;

initScreenGate(() => {
  if (bootStarted) return;
  bootStarted = true;
  import('./main')
    .then(() => {
      markGameBooted();
    })
    .catch((err) => {
      bootStarted = false;
      console.error('Failed to boot Kitty Brawl:', err);
    });
});
