import { fileURLToPath } from 'node:url';

import { defineConfig } from 'wxt';

import { CAPTURE_COMMAND, CAPTURE_SHORTCUT } from './src/tools/capture.ts';

// One code base for Chrome, Edge and Firefox, all on Manifest V3
// (EXTENSION.md section 9). Permissions are added only when a feature uses
// them, so the store listings show the shortest possible warning.
export default defineConfig({
  srcDir: 'src',
  outDir: '.output',
  imports: false,
  manifestVersion: 3,
  hooks: {
    // axe-core is injected into the audited page as a file, as Manifest V3
    // allows no code from strings. It is the version the scanner pins
    // (EXTENSION.md section 6), copied unmodified with its licence notice.
    'build:publicAssets': (_wxt, files) => {
      files.push({
        absoluteSrc: fileURLToPath(import.meta.resolve('axe-core/axe.min.js')),
        relativeDest: 'axe.min.js',
      });
    },
    'prepare:publicPaths': (_wxt, paths) => {
      paths.push('axe.min.js');
    },
  },
  manifest: ({ browser, mode }) => ({
    name: 'Acessivo Audit',
    description:
      'Guides a manual accessibility audit in your own browser, including pages behind a sign-in, and writes the report.',
    homepage_url: 'https://acessivo.com',
    action: { default_title: 'Open Acessivo Audit' },
    // Screenshots are taken with this shortcut or the page's context menu,
    // as both grant activeTab, which captureVisibleTab needs (EXTENSION.md
    // milestone 1 notes).
    commands: {
      [CAPTURE_COMMAND]: {
        suggested_key: { default: CAPTURE_SHORTCUT },
        description: 'Take a screenshot of the page for the audit',
      },
    },
    // Host access is asked for at run time, per audit, for its sites only.
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    // The end-to-end test build only (npm run build:e2e): browsers cannot
    // be made to accept the access prompt in tests, so the fixture site's
    // host is granted at install instead.
    ...(mode === 'e2e' ? { host_permissions: ['http://127.0.0.1/*'] } : {}),
    ...(browser === 'firefox'
      ? {
          permissions: ['unlimitedStorage', 'activeTab', 'scripting', 'contextMenus'],
          browser_specific_settings: {
            gecko: {
              id: 'audit@acessivo.com',
              // The oldest release, on desktop and Android, that knows the
              // data collection declaration. Current ESR releases are newer.
              strict_min_version: '142.0',
              data_collection_permissions: { required: ['none'] },
            },
          },
        }
      : {
          permissions: ['sidePanel', 'unlimitedStorage', 'activeTab', 'scripting', 'contextMenus'],
        }),
  }),
});
