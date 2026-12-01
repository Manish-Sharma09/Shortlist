import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Shortlist: Job Hunt Copilot',
    description:
      'Save jobs from LinkedIn and Naukri, see how well your resume matches, and spot ghost jobs. Free, and your data stays in your browser.',
    permissions: ['storage', 'unlimitedStorage', 'alarms'],
    action: { default_title: 'Shortlist' },
  },
});
