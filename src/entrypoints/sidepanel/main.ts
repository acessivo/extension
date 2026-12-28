import { browser } from 'wxt/browser';

import { openAuditDb } from '../../storage/db.ts';
import { isCaptureMessage } from '../../tools/capture.ts';
import { startApp } from '../../ui/app.ts';
import { found, h, replace } from '../../ui/dom.ts';
import { render } from '../../ui/views.ts';

const main = found(document.getElementById('main'), 'main');
const status = found(document.getElementById('status'), 'status');

try {
  const db = await openAuditDb();
  const app = startApp({ db, main, status, render });
  // Screenshots taken from the page with the shortcut or the context menu.
  browser.runtime.onMessage.addListener((message: unknown) => {
    if (!isCaptureMessage(message)) return;
    if (app.onCapture) app.onCapture(message);
    else
      app.announce(
        message.type === 'capture-failed'
          ? message.message
          : 'Screenshot taken. To attach it, open a finding: it is waiting under Screenshots.',
      );
  });
  await app.show({ name: 'list' });
} catch (error: unknown) {
  console.error(error);
  replace(
    main,
    h('h1', {}, 'Acessivo Audit could not start'),
    h(
      'p',
      {},
      `Your audits could not be opened: ${error instanceof Error ? error.message : String(error)}`,
    ),
  );
}
