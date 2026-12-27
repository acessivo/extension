import { chromium } from 'playwright';
import type { BrowserContext, Worker } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FIXTURE_PASSWORD, FIXTURE_USER, startFixtureServer } from '../../fixtures/server.ts';
import type { FixtureServer } from '../../fixtures/server.ts';
import { axeFailures, extensionDir, knownPages, readManifest } from './helpers.ts';

// Loads the built Chrome extension (npm run build:chrome) into Chromium, the
// way a user loads an unpacked extension, and audits the fixture site in the
// same browser.

let server: FixtureServer;
let context: BrowserContext;
let worker: Worker;
let extensionId: string;

beforeAll(async () => {
  server = await startFixtureServer();
  const dir = extensionDir('chrome');
  // Extensions load only in Chromium's new headless mode (the "chromium"
  // channel), not in the headless shell.
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
});

afterAll(async () => {
  await context.close();
  await server.close();
});

describe('the Chrome build', () => {
  it('asks only for the side panel permission and no host access', () => {
    const manifest = readManifest('chrome');
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(['sidePanel']);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.side_panel).toEqual({ default_path: 'sidepanel.html' });
  });

  it('starts its service worker', () => {
    expect(worker.url()).toBe(`chrome-extension://${extensionId}/background.js`);
  });

  it('shows the side panel page, with no axe-core failures', async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await expect(page.getByRole('heading', { level: 1 }).textContent()).resolves.toBe(
      'Acessivo Audit',
    );
    await expect(page.locator('#version').textContent()).resolves.toMatch(/^Version: \d/);
    expect(await axeFailures(page)).toEqual([]);
    await page.close();
  });
});

describe('the fixture site, audited in the same browser', () => {
  it('has the known issues on its public pages', async () => {
    const page = await context.newPage();
    for (const known of knownPages.filter((p) => !p.signedIn)) {
      await page.goto(`${server.url}${known.path}`);
      expect(await axeFailures(page), known.path).toEqual(known.failures);
    }
    await page.close();
  });

  it('keeps signed-in pages behind the sign-in form', async () => {
    const page = await context.newPage();
    await page.goto(`${server.url}/account`);
    expect(new URL(page.url()).pathname).toBe('/sign-in');
    await page.close();
  });

  it('has the known issues on its signed-in pages, once signed in', async () => {
    const page = await context.newPage();
    await page.goto(`${server.url}/sign-in`);
    await page.getByLabel('User name').fill(FIXTURE_USER);
    await page.getByLabel('Password').fill(FIXTURE_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(`${server.url}/account`);
    for (const known of knownPages.filter((p) => p.signedIn)) {
      await page.goto(`${server.url}${known.path}`);
      expect(new URL(page.url()).pathname, known.path).toBe(known.path);
      expect(await axeFailures(page), known.path).toEqual(known.failures);
    }
    await page.close();
  });
});
