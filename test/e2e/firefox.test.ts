import { execFileSync } from 'node:child_process';

import webExt from 'web-ext';
import { describe, expect, it } from 'vitest';

import { extensionDir, readManifest } from './helpers.ts';

// Loads the built Firefox extension (npm run build:firefox) into Firefox as a
// temporary add-on through web-ext, as "web-ext run" does. Needs Firefox
// installed; set FIREFOX to its path if it is not found. On CI the test must
// run, so REQUIRE_FIREFOX=1 turns a missing Firefox into a failure.

const firefox = process.env.FIREFOX ?? 'firefox';

function firefoxWorks(): boolean {
  try {
    execFileSync(firefox, ['--version'], { stdio: 'ignore', timeout: 30_000 });
    return true;
  } catch {
    return false;
  }
}

const available = firefoxWorks();
if (!available && process.env.REQUIRE_FIREFOX === '1') {
  throw new Error(
    `Firefox is required but "${firefox} --version" failed. Set FIREFOX to its path.`,
  );
}

describe('the Firefox build', () => {
  it('uses the sidebar, the add-on id and declares that it collects no data', () => {
    const manifest = readManifest('firefox');
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual([
      'unlimitedStorage',
      'activeTab',
      'scripting',
      'contextMenus',
    ]);
    expect(manifest.commands).toHaveProperty('take-screenshot');
    expect(manifest.sidebar_action).toMatchObject({ default_panel: 'sidepanel.html' });
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toEqual(['http://*/*', 'https://*/*']);
    expect(manifest.browser_specific_settings).toEqual({
      gecko: {
        id: 'audit@acessivo.com',
        strict_min_version: '142.0',
        data_collection_permissions: { required: ['none'] },
      },
    });
  });

  it.skipIf(!available)('installs in Firefox as a temporary add-on', async () => {
    const runner = await webExt.cmd.run(
      {
        sourceDir: extensionDir('firefox'),
        target: ['firefox-desktop'],
        firefox,
        args: ['-headless'],
        noInput: true,
        noReload: true,
      },
      { shouldExitProgram: false },
    );
    try {
      // web-ext resolves once Firefox has accepted the add-on, and rejects if
      // it refuses the manifest or the code.
      expect(runner).toBeDefined();
    } finally {
      await runner.exit();
    }
  });
});
