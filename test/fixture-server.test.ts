import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  FIXTURE_PASSWORD,
  FIXTURE_USER,
  SESSION_COOKIE,
  startFixtureServer,
} from '../fixtures/server.ts';
import type { FixtureServer } from '../fixtures/server.ts';

let server: FixtureServer;

beforeAll(async () => {
  server = await startFixtureServer();
});

afterAll(async () => {
  await server.close();
});

async function signIn(password = FIXTURE_PASSWORD, next = '/account/orders'): Promise<Response> {
  return fetch(`${server.url}/sign-in`, {
    method: 'POST',
    body: new URLSearchParams({ username: FIXTURE_USER, password, next }),
    redirect: 'manual',
  });
}

describe('fixture site', () => {
  it('serves public pages to everyone', async () => {
    for (const path of ['/', '/sign-in']) {
      const res = await fetch(`${server.url}${path}`);
      expect(res.status, path).toBe(200);
    }
  });

  it('sends visitors who are not signed in to the sign-in page', async () => {
    const res = await fetch(`${server.url}/account/orders`, { redirect: 'manual' });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/sign-in?next=%2Faccount%2Forders');
  });

  it('refuses a wrong password', async () => {
    const res = await signIn('wrong');
    expect(res.status).toBe(401);
    expect(await res.text()).toContain('role="alert"');
  });

  it('signs in, shows signed-in pages, and signs out', async () => {
    const res = await signIn();
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/account/orders');
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    expect(cookie.startsWith(`${SESSION_COOKIE}=`)).toBe(true);

    const account = await fetch(`${server.url}/account`, { headers: { cookie } });
    expect(account.status).toBe(200);
    expect(await account.text()).toContain('<h1>Your account</h1>');

    await fetch(`${server.url}/sign-out`, {
      method: 'POST',
      headers: { cookie },
      redirect: 'manual',
    });
    const after = await fetch(`${server.url}/account`, { headers: { cookie }, redirect: 'manual' });
    expect(after.status).toBe(303);
  });

  it('only redirects to its own signed-in pages after signing in', async () => {
    const res = await signIn(FIXTURE_PASSWORD, 'https://example.com/');
    expect(res.headers.get('location')).toBe('/account');
  });
});
