// The fixture site: a small shop with a sign-in form and pages only reachable
// when signed in, each with known accessibility issues listed in
// fixtures/known-issues.json. The extension's end-to-end tests audit it the
// way an auditor would audit a site behind a sign-in (EXTENSION.md section 6).
//
// Run it with "npm run fixtures" and open http://127.0.0.1:4174/.
// Sign in as "auditor" with the password "correct horse battery staple".
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';

export const FIXTURE_USER = 'auditor';
export const FIXTURE_PASSWORD = 'correct horse battery staple';
export const SESSION_COOKIE = 'fixture_session';

const SITE = new URL('./site/', import.meta.url);

/** Public pages: path to file. */
const PUBLIC_PAGES: Record<string, string> = {
  '/': 'index.html',
  '/sign-in': 'sign-in.html',
};

/** Pages only shown when signed in: path to file. */
const SIGNED_IN_PAGES: Record<string, string> = {
  '/account': 'account.html',
  '/account/orders': 'orders.html',
};

export interface FixtureServer {
  url: string;
  close(): Promise<void>;
}

function sessionFrom(req: IncomingMessage): string | undefined {
  const cookies = req.headers.cookie?.split(';') ?? [];
  for (const cookie of cookies) {
    const [name, ...value] = cookie.trim().split('=');
    if (name === SESSION_COOKIE) return value.join('=');
  }
  return undefined;
}

async function readBody(req: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

async function sendPage(res: ServerResponse, file: string, status = 200, replace = {}) {
  let html = await readFile(new URL(file, SITE), 'utf8');
  for (const [key, value] of Object.entries<string>(replace)) html = html.replaceAll(key, value);
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(html);
}

function redirect(res: ServerResponse, location: string, headers: Record<string, string> = {}) {
  res.writeHead(303, { location, ...headers });
  res.end();
}

/** Only paths on this site, so the sign-in form cannot redirect elsewhere. */
function safeNext(value: string | null): string {
  return value && Object.hasOwn(SIGNED_IN_PAGES, value) ? value : '/account';
}

export async function startFixtureServer(port = 0): Promise<FixtureServer> {
  const sessions = new Set<string>();

  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const path = url.pathname;
      const signedIn = sessions.has(sessionFrom(req) ?? '');

      if (req.method === 'POST' && path === '/sign-in') {
        const form = await readBody(req);
        const next = safeNext(form.get('next'));
        if (form.get('username') === FIXTURE_USER && form.get('password') === FIXTURE_PASSWORD) {
          const session = randomBytes(16).toString('hex');
          sessions.add(session);
          redirect(res, next, {
            'set-cookie': `${SESSION_COOKIE}=${session}; Path=/; HttpOnly; SameSite=Lax`,
          });
        } else {
          await sendPage(res, 'sign-in.html', 401, {
            '{{error}}':
              '<p id="sign-in-error" role="alert">The user name or password is wrong.</p>',
            '{{next}}': next,
          });
        }
        return;
      }
      if (req.method === 'POST' && path === '/sign-out') {
        sessions.delete(sessionFrom(req) ?? '');
        redirect(res, '/', { 'set-cookie': `${SESSION_COOKIE}=; Path=/; Max-Age=0` });
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD, POST' });
        res.end();
        return;
      }

      if (path === '/style.css') {
        res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' });
        res.end(await readFile(new URL('style.css', SITE)));
        return;
      }
      const signedInPage = SIGNED_IN_PAGES[path];
      if (signedInPage) {
        if (signedIn) await sendPage(res, signedInPage);
        else redirect(res, `/sign-in?next=${encodeURIComponent(path)}`);
        return;
      }
      const publicPage = PUBLIC_PAGES[path];
      if (publicPage) {
        await sendPage(res, publicPage, 200, {
          '{{error}}': '',
          '{{next}}': safeNext(url.searchParams.get('next')),
        });
        return;
      }
      await sendPage(res, 'not-found.html', 404);
    })().catch((error: unknown) => {
      console.error(error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const { port: actual } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(actual)}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      }),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { url } = await startFixtureServer(Number(process.env.PORT ?? 4174));
  console.log(`Fixture site: ${url}/`);
  console.log(`Sign in as "${FIXTURE_USER}" with the password "${FIXTURE_PASSWORD}".`);
}
