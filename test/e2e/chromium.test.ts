import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { strToU8, zipSync } from 'fflate';
import { chromium } from 'playwright';
import type { BrowserContext, Page, Worker } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FIXTURE_PASSWORD, FIXTURE_USER, startFixtureServer } from '../../fixtures/server.ts';
import type { FixtureServer } from '../../fixtures/server.ts';
import { axeFailures, extensionDir, knownPages, readManifest, root } from './helpers.ts';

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

/** Opens the side panel page in a tab, as the tests cannot open the side panel itself. */
async function openPanel(): Promise<Page> {
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  return panel;
}

/** Starts an audit of the fixture site from the side panel. */
async function startAudit(panel: Page, name: string): Promise<void> {
  await panel.getByRole('button', { name: 'New audit' }).click();
  await panel.getByLabel('Site name').fill(name);
  await panel.getByLabel('Base URLs (required)').fill(server.url);
  await panel.getByRole('button', { name: 'Start audit' }).click();
  await expect.poll(() => panel.getByRole('heading', { level: 1 }).textContent()).toBe(name);
}

/**
 * Makes a site's tab the one the auditor used last, then brings the side
 * panel's tab back to the front: background tabs are slowed down.
 */
async function useTab(site: Page, panel: Page): Promise<void> {
  await site.bringToFront();
  await panel.bringToFront();
}

async function signIn(page: Page): Promise<void> {
  await page.goto(`${server.url}/sign-in`);
  await page.getByLabel('User name').fill(FIXTURE_USER);
  await page.getByLabel('Password').fill(FIXTURE_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(`${server.url}/account`);
}

describe('the Chrome build', () => {
  it('asks for no host access at install, only optional access asked at run time', () => {
    const manifest = readManifest('chrome');
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual([
      'sidePanel',
      'unlimitedStorage',
      'activeTab',
      'scripting',
      'contextMenus',
    ]);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toEqual(['http://*/*', 'https://*/*']);
    expect(manifest.side_panel).toEqual({ default_path: 'sidepanel.html' });
  });

  it('bundles the axe-core version the scanner pins, unmodified', () => {
    const bundled = readFileSync(
      new URL('axe.min.js', pathToFileURL(extensionDir('chrome'))),
      'utf8',
    );
    const original = readFileSync(new URL('node_modules/axe-core/axe.min.js', root), 'utf8');
    expect(bundled).toBe(original);
    expect(bundled).toMatch(/^\/\*! axe v4\.14\.1/);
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
    await signIn(page);
    for (const known of knownPages.filter((p) => p.signedIn)) {
      await page.goto(`${server.url}${known.path}`);
      expect(new URL(page.url()).pathname, known.path).toBe(known.path);
      expect(await axeFailures(page), known.path).toEqual(known.failures);
    }
    await page.close();
  });
});

describe('pages and the sample', () => {
  it('adds pages from tabs, signed in or not, and keeps the sample', async () => {
    const site = await context.newPage();
    await site.goto(`${server.url}/`);
    const panel = await openPanel();
    await startAudit(panel, 'Pages test');
    await expect.poll(() => panel.getByText('No pages yet.').count()).toBe(1);

    // The public home page.
    await useTab(site, panel);
    await panel.getByRole('button', { name: 'Add this page' }).click();
    await expect.poll(() => panel.getByRole('status').textContent()).toBe('Added Fixture Shop.');
    await expect
      .poll(() =>
        panel
          .getByRole('heading', { level: 2, name: 'Pages' })
          .evaluate((el) => el === document.activeElement),
      )
      .toBe(true);

    // A page behind the sign-in, reached in the auditor's own session.
    await signIn(site);
    await site.goto(`${server.url}/account/orders`);
    await useTab(site, panel);
    await panel.getByLabel('How you reached it (optional)').fill('signed in as the fixture user');
    await panel.getByLabel('Needs a sign-in').check();
    await panel.getByRole('button', { name: 'Add this page' }).click();
    await expect
      .poll(() =>
        panel.getByRole('heading', { level: 3, name: 'Your orders - Fixture Shop' }).count(),
      )
      .toBe(1);
    await expect.poll(() => panel.getByText('Needs: Needs a sign-in').count()).toBe(1);
    await expect
      .poll(() => panel.getByText('Reached by: signed in as the fixture user').count())
      .toBe(1);
    expect(await axeFailures(panel)).toEqual([]);

    // Reasons for the sample, and a page taken out of it.
    await panel.getByRole('button', { name: 'Edit page Fixture Shop' }).click();
    await expect
      .poll(() => panel.getByRole('heading', { level: 3, name: 'Edit Fixture Shop' }).count())
      .toBe(1);
    expect(await axeFailures(panel)).toEqual([]);
    await panel.getByLabel('Common page').check();
    await panel.getByLabel('Essential functionality').check();
    await panel.getByRole('button', { name: 'Save page' }).click();
    await expect
      .poll(() => panel.getByText('Why: Common page, Essential functionality').count())
      .toBe(1);

    await panel.getByRole('button', { name: 'Edit page Your orders - Fixture Shop' }).click();
    await panel.getByLabel('In the sample').uncheck();
    await panel.getByRole('button', { name: 'Save page' }).click();
    await expect.poll(() => panel.getByText('In the sample: no, results kept').count()).toBe(1);

    // A page with nothing recorded on it can be deleted.
    await panel.getByRole('button', { name: 'Edit page Fixture Shop' }).click();
    await panel.getByRole('button', { name: 'Delete page' }).click();
    await panel.getByRole('dialog').getByRole('button', { name: 'Delete page' }).click();
    await expect.poll(() => panel.getByRole('status').textContent()).toBe('Deleted Fixture Shop.');
    await expect.poll(() => panel.locator('.pages > li').count()).toBe(1);

    await panel.close();
    await site.close();
  });
});

describe('automated checks in the page', () => {
  it('finds the known issues on public and signed-in pages, as the scanner would', async () => {
    const site = await context.newPage();
    await site.goto(`${server.url}/`);
    const panel = await openPanel();
    await startAudit(panel, 'Checks test');
    const heading = panel.getByRole('heading', { level: 1 });

    for (const known of knownPages.filter((p) => p.failures.length > 0)) {
      if (known.signedIn) await signIn(site);
      await site.goto(`${server.url}${known.path}`);
      await useTab(site, panel);
      if (known.signedIn) await panel.getByLabel('Needs a sign-in').check();
      await panel.getByRole('button', { name: 'Add this page' }).click();
      const title = await site.title();
      await panel.getByRole('button', { name: `Evaluate ${title}` }).click();
      await expect.poll(() => heading.textContent()).toBe(title);

      await panel.getByRole('button', { name: 'Run automated checks on this page' }).click();
      await expect
        .poll(() => panel.getByRole('status').textContent())
        .toMatch(
          new RegExp(
            `^Checks done: ${String(known.failures.length)} failures? and \\d+ items? to review\\.$`,
          ),
        );
      const results = panel.getByRole('heading', { level: 2, name: 'Automated results' });
      await expect.poll(() => results.evaluate((el) => el === document.activeElement)).toBe(true);
      const failures = panel.locator('section', { has: results }).locator('ul.issues').first();
      const rules = await failures
        .locator(':scope > li')
        .evaluateAll((items) => items.map((li) => li.querySelector('a')?.textContent ?? ''));
      expect(rules.sort(), known.path).toEqual(known.failures);
      await expect
        .poll(() =>
          panel
            .getByText(`Signed in: ${known.signedIn ? 'yes, in your own session' : 'no'}`)
            .count(),
        )
        .toBe(1);
      await expect.poll(() => panel.getByText('Zoom: 100%').count()).toBe(1);
      expect(await axeFailures(panel), known.path).toEqual([]);

      // A second set-up of the same page is kept as its own run.
      await panel.getByLabel('What you set up (optional)').fill('Menu expanded');
      await panel.getByRole('button', { name: 'Run automated checks on this page' }).click();
      await expect
        .poll(() =>
          panel.getByRole('heading', { level: 3, name: 'In the browser, Menu expanded' }).count(),
        )
        .toBe(1);
      await expect
        .poll(() => panel.getByText('Found in: the page as it loaded, menu expanded').count())
        .toBeGreaterThan(0);

      await panel.getByRole('button', { name: 'Back to the audit' }).click();
      await expect.poll(() => heading.textContent()).toBe('Checks test');
    }
    await panel.close();
    await site.close();
  });

  it('refuses to run when the tab shows another page', async () => {
    const site = await context.newPage();
    await site.goto(`${server.url}/`);
    const panel = await openPanel();
    await startAudit(panel, 'Wrong tab test');
    await useTab(site, panel);
    await panel.getByRole('button', { name: 'Add this page' }).click();
    await panel.getByRole('button', { name: 'Evaluate Fixture Shop' }).click();
    await site.goto(`${server.url}/sign-in`);
    await useTab(site, panel);
    await panel.getByRole('button', { name: 'Run automated checks on this page' }).click();
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toMatch(/^The tab in front of you shows .*\/sign-in\. Open .* first/);
    await expect.poll(() => panel.getByText('No checks run on this page yet.').count()).toBe(1);
    await panel.close();
    await site.close();
  });
});

describe('the checklist', () => {
  it('shows what automation found per criterion and records the auditor’s results', async () => {
    const site = await context.newPage();
    await site.goto(`${server.url}/`);
    const panel = await openPanel();
    await startAudit(panel, 'Checklist test');
    await useTab(site, panel);
    await panel.getByRole('button', { name: 'Add this page' }).click();
    await panel.getByRole('button', { name: 'Evaluate Fixture Shop' }).click();
    await expect
      .poll(() =>
        panel.getByText(/^Record a result for every criterion.*Recorded: 0 of 55\.$/).count(),
      )
      .toBe(1);
    // Before any run, nothing is tested by automation.
    const summary = panel.locator('#criterion-1-1-1');
    await expect
      .poll(() => summary.textContent())
      .toBe(
        '1.1.1 Non-text Content (A). Automated: not tested by automation. Your result: not tested.',
      );

    await panel.getByRole('button', { name: 'Run automated checks on this page' }).click();
    await expect
      .poll(() => summary.textContent())
      .toBe('1.1.1 Non-text Content (A). Automated: 1 failure. Your result: not tested.');
    await expect
      .poll(() => panel.locator('#criterion-4-1-2').textContent())
      .toContain('Automated: no failures found, which is not a pass.');

    await summary.click();
    const item = panel.locator('li', { has: summary });
    await expect.poll(() => item.getByText(/Review them before you record a pass/).count()).toBe(1);
    expect(await axeFailures(panel)).toEqual([]);
    await item.getByLabel('Fail').check();
    await item.getByLabel('Notes').fill('The logo has no text alternative.');
    await item.getByRole('button', { name: 'Save result for 1.1.1' }).click();
    await expect.poll(() => panel.getByRole('status').textContent()).toBe('1.1.1: Fail saved.');
    await expect.poll(() => summary.evaluate((el) => el === document.activeElement)).toBe(true);
    await expect.poll(() => summary.textContent()).toContain('Your result: fail.');
    await expect
      .poll(() => panel.getByLabel('Notes').first().inputValue())
      .toBe('The logo has no text alternative.');
    await expect.poll(() => panel.getByText(/Recorded: 1 of 55\.$/).count()).toBe(1);

    const name = panel.locator('#criterion-4-1-2');
    await name.click();
    const nameItem = panel.locator('li', { has: name });
    await nameItem.getByLabel('Pass').check();
    await nameItem.getByRole('button', { name: 'Save result for 4.1.2' }).click();
    await expect.poll(() => panel.getByText(/Recorded: 2 of 55\.$/).count()).toBe(1);
    await expect.poll(() => panel.getByText('Pass: 1', { exact: true }).count()).toBe(1);
    await panel.close();
    await site.close();
  });
});

describe('findings and reviews', () => {
  it('confirms and rejects automated results, and records findings with picked elements', async () => {
    const site = await context.newPage();
    await signIn(site);
    const panel = await openPanel();
    await startAudit(panel, 'Findings test');
    await useTab(site, panel);
    await panel.getByLabel('Needs a sign-in').check();
    await panel.getByRole('button', { name: 'Add this page' }).click();
    await panel.getByRole('button', { name: 'Evaluate Your account - Fixture Shop' }).click();
    await panel.getByRole('button', { name: 'Run automated checks on this page' }).click();
    await expect.poll(() => panel.getByText(/^Reviewed: 0 of \d+\./).count()).toBe(1);
    const heading = panel.getByRole('heading', { level: 1 });

    // The label failure, confirmed as a finding pre-filled from the result.
    await panel.getByRole('button', { name: 'Confirm as a finding label' }).click();
    await expect.poll(() => heading.textContent()).toBe('New finding');
    await expect
      .poll(() => panel.getByLabel('Title (required)').inputValue())
      .toBe('Form elements must have labels');
    await expect
      .poll(() => panel.getByLabel('Success criteria (required)').inputValue())
      .toBe('4.1.2');
    // The e-mail address in the field's value is not kept.
    await expect
      .poll(() => panel.locator('.elements pre').first().textContent())
      .toContain('value="[redacted]"');
    expect(await panel.locator('.elements').textContent()).not.toContain('ana@example.com');
    expect(await axeFailures(panel)).toEqual([]);
    await panel
      .getByLabel('Who is affected and how')
      .fill('Screen reader users do not know what to type.');
    await panel.getByRole('button', { name: 'Save finding' }).click();
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toBe('Finding saved. Recorded as fail on this page: 4.1.2.');
    await expect
      .poll(() =>
        panel
          .getByText('Your review: confirmed as the finding "Form elements must have labels".')
          .count(),
      )
      .toBe(1);
    await expect
      .poll(() => panel.locator('#criterion-4-1-2').textContent())
      .toContain('Your result: fail.');

    // The contrast failure, rejected with a reason.
    await panel.getByRole('button', { name: 'Reject color-contrast' }).click();
    await panel.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect
      .poll(() => panel.getByRole('link', { name: 'Say why it is a false positive.' }).count())
      .toBe(1);
    await panel
      .getByLabel('Why it is a false positive (required)')
      .fill('Checked by hand: 4.6 to 1.');
    await panel.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect
      .poll(() =>
        panel
          .getByText('Your review: rejected as a false positive: Checked by hand: 4.6 to 1..')
          .count(),
      )
      .toBe(1);
    await expect.poll(() => panel.getByText(/^Reviewed: 2 of \d+\./).count()).toBe(1);

    // A finding of the auditor's own, with elements picked by mouse and keyboard.
    await panel.getByRole('button', { name: 'Record a finding', exact: true }).click();
    await expect.poll(() => heading.textContent()).toBe('New finding');
    await panel.getByLabel('Title (required)').fill('The address is not marked up as an address');
    await panel.getByLabel('Success criteria (required)').fill('1.3.1, 9.9.9');

    await panel.getByRole('button', { name: 'Pick with the mouse' }).click();
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toMatch(/^Click the element on the page/);
    await site.getByText('1 Test Street').click();
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toBe('Added: generic, dd:nth-of-type(2).');
    // The click did not reach the page.
    expect(new URL(site.url()).pathname).toBe('/account');

    await panel.getByRole('button', { name: 'Parent' }).click();
    await expect.poll(() => panel.getByRole('status').textContent()).toBe('Now: generic, dl.');

    await site.getByRole('link', { name: 'Your orders' }).focus();
    await panel.getByRole('button', { name: 'Pick the focused element' }).click();
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toBe('Added: link, "Your orders", li:nth-of-type(2) > a.');
    await panel.getByRole('button', { name: 'Remove element 2' }).click();
    await expect.poll(() => panel.locator('.elements > li').count()).toBe(1);
    // The overlay on the page is hidden from assistive technologies.
    await expect
      .poll(() => site.locator('acessivo-audit-overlay').getAttribute('aria-hidden'))
      .toBe('true');

    await panel.getByRole('button', { name: 'Save finding' }).click();
    await expect
      .poll(() =>
        panel.getByRole('link', { name: 'Not a success criterion in scope: 9.9.9.' }).count(),
      )
      .toBe(1);
    await panel.getByLabel('Success criteria (required)').fill('1.3.1');
    await panel.getByRole('button', { name: 'Save finding' }).click();
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toBe('Finding saved. Recorded as fail on this page: 1.3.1.');
    await expect.poll(() => panel.locator('.findings > li').count()).toBe(2);

    await panel.getByRole('button', { name: 'Back to the audit' }).click();
    await expect
      .poll(() => panel.getByRole('region', { name: 'Findings' }).locator('.findings > li').count())
      .toBe(2);
    expect(await axeFailures(panel)).toEqual([]);
    await panel.close();
    await site.close();
  });
});

describe('screenshots', () => {
  it('offers a keyboard shortcut for screenshots, which grants activeTab', () => {
    const manifest = readManifest('chrome') as { commands?: Record<string, unknown> };
    expect(manifest.commands).toEqual({
      'take-screenshot': {
        suggested_key: { default: 'Alt+Shift+S' },
        description: 'Take a screenshot of the page for the audit',
      },
    });
  });

  it('attaches screenshots to a finding through the redaction step', async () => {
    const site = await context.newPage();
    await site.goto(`${server.url}/`);
    const file = join(mkdtempSync(join(tmpdir(), 'acessivo-audit-')), 'home.png');
    await site.screenshot({ path: file });
    const panel = await openPanel();
    await startAudit(panel, 'Screenshots test');
    await useTab(site, panel);
    await panel.getByRole('button', { name: 'Add this page' }).click();
    await panel.getByRole('button', { name: /^Evaluate / }).click();
    await panel.getByRole('button', { name: 'Record a finding', exact: true }).click();
    const heading = panel.getByRole('heading', { level: 1 });
    await expect.poll(() => heading.textContent()).toBe('New finding');
    await panel.getByLabel('Title (required)').fill('The banner image has no text alternative');
    await panel.getByLabel('Success criteria (required)').fill('1.1.1');
    expect(await panel.getByText('No screenshots on this finding yet.').count()).toBe(1);
    await expect.poll(() => panel.getByText(/press Alt\+Shift\+S, or right-click/).count()).toBe(1);

    // An image file goes through the redaction step first.
    await panel.getByLabel('Image files').setInputFiles(file);
    const dialog = panel.getByRole('dialog', { name: 'Black out personal data' });
    await expect.poll(() => dialog.count()).toBe(1);
    expect(await axeFailures(panel)).toEqual([]);
    await dialog.getByRole('button', { name: 'Add a box' }).click();
    await expect
      .poll(() => dialog.getByRole('status').textContent())
      .toBe('Added. Box 1: 38% from the left, 45% from the top, 25% wide, 10% tall.');
    // The screenshot has focus: arrows move the box, Shift and arrows resize it.
    await panel.keyboard.press('ArrowRight');
    await panel.keyboard.press('Shift+ArrowDown');
    await expect
      .poll(() => dialog.getByRole('status').textContent())
      .toBe('Box 1: 40% from the left, 45% from the top, 25% wide, 12% tall');
    // A description is required.
    await dialog.getByRole('button', { name: 'Save screenshot' }).click();
    await expect
      .poll(() => dialog.getByText('Error: describe what the screenshot shows.').isVisible())
      .toBe(true);
    await dialog
      .getByLabel('What the screenshot shows (required)')
      .fill('The home page, with the banner image.');
    await dialog.getByRole('button', { name: 'Save screenshot' }).click();
    await expect.poll(() => dialog.count()).toBe(0);
    await expect
      .poll(() => panel.getByRole('img', { name: 'The home page, with the banner image.' }).count())
      .toBe(1);
    // The box is burnt into the saved image: its middle is black.
    const middle = await panel
      .getByRole('img', { name: 'The home page, with the banner image.' })
      .evaluate(async (img: HTMLImageElement) => {
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0);
        const x = Math.round(img.naturalWidth * 0.52);
        const y = Math.round(img.naturalHeight * 0.5);
        return [...(ctx?.getImageData(x, y, 1, 1).data ?? [])];
      });
    expect(middle).toEqual([0, 0, 0, 255]);

    // A screenshot taken from the page with the shortcut or the context
    // menu waits until it is attached. Tests cannot press the browser's
    // shortcuts, so one is stored the way the background stores it.
    const png = readFileSync(file).toString('base64');
    await worker.evaluate(
      async ({ png, url }) => {
        const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const open = indexedDB.open('acessivo-audit');
          open.onsuccess = () => {
            resolve(open.result);
          };
          open.onerror = () => {
            reject(new Error('Could not open the database.'));
          };
        });
        await new Promise<void>((resolve) => {
          const tx = db.transaction('captures', 'readwrite');
          tx.objectStore('captures').put({
            id: 'capture-1',
            type: 'image/png',
            data: new Blob([bytes], { type: 'image/png' }),
            url,
            title: 'Fixture Shop',
            takenAt: new Date().toISOString(),
          });
          tx.oncomplete = () => {
            resolve();
          };
        });
        db.close();
        const { runtime } = (
          globalThis as unknown as {
            chrome: { runtime: { sendMessage(message: unknown): Promise<unknown> } };
          }
        ).chrome;
        await runtime.sendMessage({ type: 'capture-added', id: 'capture-1' });
      },
      { png, url: `${server.url}/` },
    );
    await expect
      .poll(() => panel.getByRole('status').first().textContent())
      .toBe('Screenshot taken. It is waiting under Screenshots in this finding.');
    await panel.getByRole('button', { name: 'Black out and attach waiting screenshot 1' }).click();
    await dialog
      .getByLabel('What the screenshot shows (required)')
      .fill('The home page again, nothing to hide.');
    await dialog.getByRole('button', { name: 'Save screenshot' }).click();
    await expect.poll(() => panel.locator('.screenshots img[alt^="The home"]').count()).toBe(2);
    expect(await panel.getByText('No screenshots waiting.').count()).toBe(1);
    expect(await axeFailures(panel)).toEqual([]);

    await panel.getByRole('button', { name: 'Save finding' }).click();
    await expect
      .poll(() => panel.getByRole('status').first().textContent())
      .toBe('Finding saved. Recorded as fail on this page: 1.1.1.');

    // Kept with the finding, and removed with it.
    await panel
      .getByRole('button', { name: /The banner image has no text alternative/ })
      .first()
      .click();
    await expect
      .poll(() => panel.getByRole('img', { name: 'The home page again, nothing to hide.' }).count())
      .toBe(1);
    await panel.getByRole('button', { name: 'Remove screenshot 1' }).click();
    await panel.getByRole('button', { name: 'Save finding' }).click();
    await expect.poll(() => panel.getByRole('status').first().textContent()).toBe('Finding saved.');
    await panel
      .getByRole('button', { name: /The banner image has no text alternative/ })
      .first()
      .click();
    await expect.poll(() => panel.locator('.screenshots img').count()).toBe(1);
    await panel.close();
    await site.close();
  });
});

/**
 * The fixture scan (fixtures/scan), copied with its addresses moved to the
 * port the fixture site runs on in this test.
 */
function fixtureScan(): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'acessivo-audit-')), 'fixture-scan');
  cpSync(new URL('fixtures/scan/', root), dir, { recursive: true });
  const results = join(dir, 'results.json');
  writeFileSync(
    results,
    readFileSync(results, 'utf8').replaceAll('http://127.0.0.1:4174', server.url),
  );
  return dir;
}

describe('starting from a scan', () => {
  it('opens a scan output folder, and links a scanned page to the signed-in page', async () => {
    const dir = fixtureScan();
    const panel = await openPanel();
    await panel.getByLabel('Scan output folder').setInputFiles(dir);
    await panel.getByRole('button', { name: 'Start audit from scan' }).click();
    const heading = panel.getByRole('heading', { level: 1 });
    await expect.poll(() => heading.textContent()).toBe(new URL(server.url).host);
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toMatch(/^Started .* from the scan, with 3 pages\./);
    await expect
      .poll(() => panel.getByRole('region', { name: 'Scan' }).textContent())
      .toContain('Tool: @acessivo/scanner 1.0.0');
    expect(await axeFailures(panel)).toEqual([]);

    // The scan's failure on the home page, with its screenshot.
    await panel.getByRole('button', { name: 'Evaluate Fixture Shop' }).click();
    await expect.poll(() => heading.textContent()).toBe('Fixture Shop');
    await expect
      .poll(() => panel.getByRole('region', { name: 'In the scan' }).textContent())
      .toContain('Chosen because: start page; home page');
    await panel.getByText('1 element').click();
    const shot = panel.getByRole('img', { name: 'The element in the scan: img' });
    await expect
      .poll(() => shot.evaluate((img: HTMLImageElement) => img.naturalWidth > 0))
      .toBe(true);
    await expect
      .poll(() => panel.locator('#criterion-1-1-1').textContent())
      .toContain('Automated: 1 failure.');
    expect(await axeFailures(panel)).toEqual([]);

    // The checklist guides the manual check: the scan's result, the
    // procedure and the page's images, each shown on the live page.
    const home = await context.newPage();
    await home.goto(`${server.url}/`);
    await useTab(home, panel);
    await panel.locator('#criterion-1-1-1').click();
    const item = panel.locator('.checklist > li', { has: panel.locator('#criterion-1-1-1') });
    await expect.poll(() => item.getByRole('heading', { name: 'How to check' }).count()).toBe(1);
    expect(await item.textContent()).toContain('Failure: Images must have alternative text.');
    expect(await item.textContent()).toContain('Passes when: Every meaningful image');
    expect(await item.textContent()).toContain('Look closer: no text alternative.');
    await item.getByRole('button', { name: /^Show on the page img with no alt/ }).click();
    await expect.poll(() => panel.getByRole('status').textContent()).toBe('Outlined on the page.');
    await item.getByRole('button', { name: 'Go to the result to review it image-alt' }).click();
    await expect
      .poll(() => panel.evaluate(() => document.activeElement?.textContent))
      .toBe('Images must have alternative text');
    expect(await axeFailures(panel)).toEqual([]);
    await home.close();

    // The scanner was sent to the sign-in form from the account page: the
    // auditor signs in and audits the account page as that scanned page.
    const site = await context.newPage();
    await signIn(site);
    await useTab(site, panel);
    await panel.getByRole('button', { name: 'Back to the audit' }).click();
    await panel.getByRole('button', { name: 'Evaluate Sign in - Fixture Shop' }).nth(1).click();
    await panel
      .getByRole('button', { name: 'Use the address of the page in the current tab' })
      .click();
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toBe(`Now audited at ${server.url}/account.`);
    // Before the checks, the scan's site-wide item only; after, the
    // account page's three failures too.
    await expect.poll(() => panel.getByText(/^Reviewed: 0 of 1\./).count()).toBe(1);
    await panel.getByRole('button', { name: 'Run automated checks on this page' }).click();
    await expect.poll(() => panel.getByText(/^Reviewed: 0 of 4\./).count()).toBe(1);
    // The scan's site-wide item and the browser's failures, side by side.
    const results = panel.getByRole('region', { name: 'Automated results' });
    expect(await results.textContent()).toContain('Found in: the scan (desktop)');
    expect(await results.textContent()).toContain('Found in: the page as it loaded');
    expect(await results.textContent()).toContain(
      'Also found on: Sign in - Fixture Shop. A finding confirmed from it starts on those pages too.',
    );

    // Confirming the site-wide item records it on both linked sign-in pages.
    await panel
      .getByRole('button', { name: 'Fails: record a finding page-title-duplicate' })
      .click();
    await expect.poll(() => heading.textContent()).toBe('New finding');
    const pages = panel.getByRole('group', { name: 'Pages' });
    await expect.poll(() => pages.getByRole('checkbox', { checked: true }).count()).toBe(2);
    await panel.getByRole('button', { name: 'Save finding' }).click();
    await expect.poll(() => panel.getByRole('status').textContent()).toMatch(/^Finding saved\./);
    await panel.getByRole('button', { name: 'Back to the audit' }).click();
    await panel.getByRole('button', { name: 'Evaluate Sign in - Fixture Shop' }).first().click();
    await expect
      .poll(() =>
        panel
          .getByText(
            'Your review: confirmed as the finding "Check that pages with different content have different titles".',
          )
          .count(),
      )
      .toBe(1);
    // Reviewed: the link cannot change any more.
    await expect.poll(() => panel.getByLabel('Scanned page').isDisabled()).toBe(true);
    expect(await axeFailures(panel)).toEqual([]);
    await site.close();
    await panel.close();
  });

  it('opens a zip file of the folder, and refuses what is not a scan', async () => {
    const dir = fixtureScan();
    const zip = join(dirname(dir), 'scan.zip');
    writeFileSync(
      zip,
      zipSync({
        'fixture-scan/results.json': readFileSync(join(dir, 'results.json')),
        'fixture-scan/evidence/page-01-desktop.png': readFileSync(
          join(dir, 'evidence/page-01-desktop.png'),
        ),
      }),
    );
    const panel = await openPanel();
    await panel.getByLabel('Or a zip file of the folder').setInputFiles(zip);
    await panel.getByRole('button', { name: 'Start audit from scan' }).click();
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toMatch(/with 3 pages\. \d+ screenshots the results name were not in it\./);

    await panel.getByRole('button', { name: 'All audits' }).click();
    const other = join(dirname(dir), 'other.zip');
    writeFileSync(other, zipSync({ 'notes/readme.txt': strToU8('hello') }));
    await panel.getByLabel('Or a zip file of the folder').setInputFiles(other);
    await panel.getByRole('button', { name: 'Start audit from scan' }).click();
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toMatch(/^The scan could not be opened\. There is no results\.json in it\./);
    await panel.close();
  });
});

describe('export and import', () => {
  it('exports an audit as a zip file and imports it again', async () => {
    const site = await context.newPage();
    await site.goto(`${server.url}/`);
    const panel = await openPanel();
    await startAudit(panel, 'Export test');
    await useTab(site, panel);
    await panel.getByRole('button', { name: 'Add this page' }).click();
    await expect.poll(() => panel.locator('.pages > li').count()).toBe(1);
    expect(await axeFailures(panel)).toEqual([]);

    const downloaded = panel.waitForEvent('download');
    await panel.getByRole('button', { name: 'Export as a zip file' }).click();
    const download = await downloaded;
    expect(download.suggestedFilename()).toMatch(
      /^acessivo-audit-export-test-\d{4}-\d{2}-\d{2}\.zip$/,
    );
    const file = join(mkdtempSync(join(tmpdir(), 'acessivo-audit-')), download.suggestedFilename());
    await download.saveAs(file);
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toMatch(/^Exported as acessivo-audit-export-test-/);

    // Imported into the same browser, it is kept as a copy.
    await panel.getByRole('button', { name: 'All audits' }).click();
    await panel.getByLabel('Audit file').setInputFiles(file);
    await panel.getByRole('button', { name: 'Import' }).click();
    const heading = panel.getByRole('heading', { level: 1 });
    await expect.poll(() => heading.textContent()).toBe('Export test (copy)');
    await expect.poll(() => panel.getByRole('status').textContent()).toMatch(/^Imported as a copy/);
    await expect
      .poll(() => panel.getByRole('heading', { level: 3, name: 'Fixture Shop' }).count())
      .toBe(1);

    // A file that is not an audit is refused with a message.
    await panel.getByRole('button', { name: 'All audits' }).click();
    const notAudit = join(dirname(file), 'notes.zip');
    writeFileSync(notAudit, 'not a zip');
    await panel.getByLabel('Audit file').setInputFiles(notAudit);
    await panel.getByRole('button', { name: 'Import' }).click();
    await expect
      .poll(() => panel.getByRole('status').textContent())
      .toBe('The file could not be imported. This file is not a zip file.');
    expect(await axeFailures(panel)).toEqual([]);
    await panel.close();
    await site.close();
  });
});
