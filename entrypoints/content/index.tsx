import ReactDOM from 'react-dom/client';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { Panel } from './Panel';
import { LOCATION_EVENT } from './useJobPage';
import './panel.css';

export default defineContentScript({
  // Both sites are single-page apps: a user can land on the feed and click into a job
  // without a reload, so we load everywhere on the site and show the panel only on job pages.
  matches: ['*://*.linkedin.com/*', '*://*.naukri.com/*'],
  cssInjectionMode: 'ui',
  runAt: 'document_idle',

  async main(ctx) {
    ctx.addEventListener(window, 'wxt:locationchange', () => {
      window.dispatchEvent(new Event(LOCATION_EVENT));
    });

    const ui = await createShadowRootUi(ctx, {
      name: 'shortlist-panel',
      position: 'inline',
      anchor: 'body',
      append: 'last',
      isolateEvents: true,
      onMount(container) {
        const root = ReactDOM.createRoot(container);
        root.render(<Panel />);
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    ui.mount();
  },
});
