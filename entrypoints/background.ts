import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { isFollowUpDue } from '@/lib/jobs';
import { getJobs } from '@/lib/storage';

export default defineBackground(() => {
  const openDashboard = (hash = '') =>
    browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') + hash });

  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') openDashboard('#profile');
  });

  browser.runtime.onMessage.addListener((msg: unknown) => {
    const m = msg as { type?: string; hash?: string } | undefined;
    if (m?.type === 'open-dashboard') openDashboard(m.hash ?? '');
  });

  // Badge on the toolbar icon = follow-ups due today or earlier.
  async function updateBadge() {
    const jobs = Object.values(await getJobs());
    const due = jobs.filter((j) => isFollowUpDue(j)).length;
    await browser.action.setBadgeBackgroundColor({ color: '#B9770E' });
    await browser.action.setBadgeText({ text: due ? String(due) : '' });
  }

  browser.alarms.create('follow-ups', { periodInMinutes: 60 });
  browser.alarms.onAlarm.addListener((a) => {
    if (a.name === 'follow-ups') updateBadge();
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'jobs' in changes) updateBadge();
  });
  updateBadge();
});
