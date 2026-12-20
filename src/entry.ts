import { initScreenGate, markGameBooted } from './screenGate';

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
