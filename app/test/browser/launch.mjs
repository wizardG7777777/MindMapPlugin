import { chromium, firefox } from 'playwright-core';

export const useFirefox = process.argv.includes('--firefox');
export function launchBrowser() {
  if (useFirefox) return firefox.launch();
  return chromium.launch({channel: process.argv.includes('--edge') ? 'msedge' : 'chrome'});
}
