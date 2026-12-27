# Acessivo Audit

A browser extension for Chrome, Edge and Firefox that guides a manual accessibility audit in your own browser and writes a manual audit report. It works in two ways:

- Complement a scan: open the output folder of an [Acessivo Scanner](https://github.com/acessivo/scanner) scan and work through its automated results and manual audit guidelines, page by page and criterion by criterion.
- Start from the browser: on pages a scanner cannot reach, such as pages behind a sign-in, a paywall or a multi-step form, run the same automated checks in the page you are looking at, in your own signed-in session, and continue into the manual audit from there.

Everything stays on your computer: no account, no server, no telemetry. See the [privacy policy](PRIVACY.md).

Status: early development, not yet published in the browser stores. This version sets up the extension and its tests; auditing features follow (see the [changelog](CHANGELOG.md)).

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

## Permissions

The extension asks for no access to any site when it is installed. When auditing features arrive, it will ask for access to the sites in an audit's scope only, when you start that audit, and you can remove it at any time.

## Responsible use

Audit only sites you are allowed to test, preferably with test accounts the site owner gives you. Read [RESPONSIBLE_USE.md](RESPONSIBLE_USE.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: see [SECURITY.md](SECURITY.md).

## About

Acessivo Audit is made by [Acessivo](https://acessivo.com), which offers accessibility audits. It is independent of the Acessivo website and works without it.

## License

[MIT](LICENSE).
