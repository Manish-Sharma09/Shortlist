import { browser } from 'wxt/browser';

export function openTracker(hash = '') {
  browser.runtime.sendMessage({ type: 'open-dashboard', hash }).catch(() => {
    /* extension reloaded; page needs a refresh */
  });
}
