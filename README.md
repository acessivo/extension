# Acessivo Audit

A browser extension for Chrome, Edge and Firefox that guides a manual accessibility audit in your own browser and writes a manual audit report. It works in two ways:

- Complement a scan: open the output folder of an [Acessivo Scanner](https://github.com/acessivo/scanner) scan and work through its automated results and manual audit guidelines, page by page and criterion by criterion.
- Start from the browser: on pages a scanner cannot reach, such as pages behind a sign-in, a paywall or a multi-step form, run the same automated checks in the page you are looking at, in your own signed-in session, and continue into the manual audit from there.

Everything stays on your computer: no account, no server, no telemetry. See the [privacy policy](PRIVACY.md).

Status: early development, not yet published in the browser stores. This version keeps audits in your browser, started from the browser or from a scan's output folder: their pages, automated checks, checklist, findings with screenshots and reviews, with export and import as zip files. An exported audit is an `audit.json` in Acessivo Scanner's audit file format, so `npx @acessivo/scanner report audit.json` writes its manual audit report once the zip file is unzipped; reports from the extension itself follow (see the [changelog](CHANGELOG.md)).

## Try it from source

You need Node.js 24 or later and npm.

```sh
npm install
npm run build
```

Then load the built extension:

- Chrome or Edge: open the extensions page (`chrome://extensions` or `edge://extensions`), turn on developer mode, choose "Load unpacked" and select `.output/chrome-mv3`.
- Firefox: open `about:debugging#/runtime/this-firefox`, choose "Load Temporary Add-on" and select `.output/firefox-mv3/manifest.json`.

The toolbar button opens the audit interface: the side panel in Chrome and Edge, the sidebar in Firefox.

To complement a scan, choose "Start from a scan" and pick the scan's output folder (the one with `results.json`), or a zip file of it. The scan's sample becomes the audit's pages, with its results and screenshots on each. For a page the scanner could not reach, or reached at another address, open the page you actually audit (signed in, for example) and choose "Use the address of the page in the current tab" on that page's screen: results from the browser are then matched with the scan's.

To take a screenshot for a finding, press Alt+Shift+S on the page, or right-click the page and choose "Take a screenshot for the audit". You can change the shortcut in the browser's extension shortcuts settings. Screenshots wait in the side panel until you attach them to a finding; every screenshot, including image files you attach or paste, goes through a step where you black out personal data before it is kept.

## Permissions

The extension asks for no access to any site when it is installed. It asks for access to the sites of an audit only, when you start that audit, and you can remove it from the audit at any time.

- Side panel (Chrome and Edge): the audit interface.
- Unlimited storage: audits and their screenshots are kept in the browser on your computer, and can grow beyond the usual storage limit.
- Active tab: to suggest the site in front of you when you start an audit, and to take a screenshot of the tab when you press the screenshot shortcut or choose "Take a screenshot for the audit" from the page's context menu. Only those two actions of yours allow a screenshot, and only of the tab you are on.
- Context menus: the "Take a screenshot for the audit" item in the page's context menu.
- Scripting: to run the automated checks (axe-core) and read the page inventory in a page of an audit's sites, when you ask for it. They run apart from the page's own scripts and only read the page.

## Responsible use

Audit only sites you are allowed to test, preferably with test accounts the site owner gives you. Read [RESPONSIBLE_USE.md](RESPONSIBLE_USE.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: see [SECURITY.md](SECURITY.md).

## About

Acessivo Audit is made by [Acessivo](https://acessivo.com), which offers accessibility audits. It is independent of the Acessivo website and works without it.

## License

[MIT](LICENSE).
