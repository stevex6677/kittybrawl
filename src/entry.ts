import { initI18n, onLocaleChange, t } from './i18n';
import { initScreenGate, markGameBooted } from './screenGate';
import { setPhoneLandscape } from './ui/phoneLandscape';
import { isReplayModeUrl } from './ui/replaySource';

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
  // Replay links: already sideways while loading
  setPhoneLandscape(isReplayModeUrl(new URL(window.location.href)));
  import('./main')
    .then(() => {
      markGameBooted();
    })
    .catch((err) => {
      bootStarted = false;
      console.error('Failed to boot Kitty Brawl:', err);
    });
});
