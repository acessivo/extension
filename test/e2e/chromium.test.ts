import { chromium } from 'playwright';
import type { BrowserContext, Worker } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FIXTURE_PASSWORD, FIXTURE_USER, startFixtureServer } from '../../fixtures/server.ts';
import type { FixtureServer } from '../../fixtures/server.ts';
import { axeFailures, extensionDir, knownPages, readManifest } from './helpers.ts';

// Loads the end-to-end build of the Chrome extension (npm run build:e2e)
// into Chromium, the way a user loads an unpacked extension, and audits the
// fixture site in the same browser. That build differs from the release
// build only in having access to the fixture site's host from the start, as
// tests cannot answer the browser's access prompt; the release build's
// manifest is checked on its own.

let server: FixtureServer;
let context: BrowserContext;
let worker: Worker;
let extensionId: string;

beforeAll(async () => {
  server = await startFixtureServer();
  const dir = extensionDir('chrome-e2e');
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
  it('asks for no host access at install, only optional access asked at run time', () => {
    const manifest = readManifest('chrome');
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(['sidePanel', 'unlimitedStorage', 'activeTab']);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toEqual(['http://*/*', 'https://*/*']);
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
    await expect(page.locator('#version').textContent()).resolves.toMatch(
      /^Version: \d.*, with Acessivo Scanner 1\./,
    );
    await expect(page.getByText('No audits yet.').count()).resolves.toBe(1);
    expect(await axeFailures(page)).toEqual([]);
    await page.close();
  });
});

describe('audits', () => {
  it('starts an audit, keeps it, and deletes it', async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await page.getByRole('button', { name: 'New audit' }).click();
    const heading = page.getByRole('heading', { level: 1 });
    await expect.poll(() => heading.textContent()).toBe('New audit');
    // Focus moves to the new screen's heading.
    await expect.poll(() => heading.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await axeFailures(page)).toEqual([]);

    // A missing base URL is an error, shown in a summary that takes focus.
    await page.getByLabel('Base URLs (required)').fill('');
    await page.getByRole('button', { name: 'Start audit' }).click();
    const summary = page.locator('.error-summary');
    await expect.poll(() => summary.evaluate((el) => el === document.activeElement)).toBe(true);
    await expect
      .poll(() => page.getByRole('link', { name: /Enter at least one base URL/ }).count())
      .toBe(1);
    await expect
      .poll(() => page.getByLabel('Base URLs (required)').getAttribute('aria-invalid'))
      .toBe('true');
    expect(await axeFailures(page)).toEqual([]);

    await page.getByLabel('Site name').fill('Fixture shop');
    await page.getByLabel('Base URLs (required)').fill(server.url);
    // The scanner's default profile is chosen to start with.
    await page.getByLabel('WCAG 2.2 AA', { exact: true }).uncheck();
    await page.getByLabel('EU public sector').check();
    await page.getByLabel('Auditor').fill('Test Auditor');
    await page.getByRole('button', { name: 'Start audit' }).click();

    await expect.poll(() => heading.textContent()).toBe('Fixture shop');
    await expect.poll(() => page.getByRole('status').textContent()).toBe('Audit started.');
    await expect.poll(() => page.getByText('http://127.0.0.1/*: access granted').count()).toBe(1);
    await expect
      .poll(() => page.getByText('Audited against: EU public sector (WCAG 2.1 AA)').count())
      .toBe(1);
    await expect.poll(() => page.getByText('Includes personal data: yes').count()).toBe(1);
    expect(await axeFailures(page)).toEqual([]);

    // Edited in place.
    await page.getByRole('button', { name: 'Edit details' }).click();
    await page.getByLabel('Auditor').fill('Another Auditor');
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect.poll(() => page.getByText('Auditor: Another Auditor').count()).toBe(1);

    // Kept after the side panel is closed and opened again.
    await page.reload();
    await page.getByRole('button', { name: 'Fixture shop' }).click();
    await expect.poll(() => heading.textContent()).toBe('Fixture shop');

    await page.getByRole('button', { name: 'Delete audit' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete Fixture shop?' });
    expect(await axeFailures(page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Delete audit' }).click();
    await expect.poll(() => heading.textContent()).toBe('Acessivo Audit');
    await expect.poll(() => page.getByText('No audits yet.').count()).toBe(1);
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
