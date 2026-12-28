import { openAuditDb } from '../../storage/db.ts';
import { startApp } from '../../ui/app.ts';
import { found, h, replace } from '../../ui/dom.ts';
import { render } from '../../ui/views.ts';

const main = found(document.getElementById('main'), 'main');
const status = found(document.getElementById('status'), 'status');

try {
  const db = await openAuditDb();
  const app = startApp({ db, main, status, render });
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
