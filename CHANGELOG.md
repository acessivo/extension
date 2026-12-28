# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Added

- The extension for Chrome, Edge and Firefox on Manifest V3, built with WXT: the toolbar button opens the side panel in Chrome and Edge and the sidebar in Firefox. It asks for no access to any site. The Firefox build declares that it collects no data.
- A fixture site with a sign-in form and signed-in pages with known accessibility issues (`npm run fixtures`).
- End-to-end tests that load the built extension in Chromium through Playwright and in Firefox through web-ext.
- Audits: start an audit from the side panel with its site name, base URLs, profiles or WCAG version and level, auditor, date, test environment, scope and whether it includes personal data; list, open, edit and delete audits. Audits are kept in the extension's IndexedDB on your computer.
- Pages: add the page in front of you to an audit, with how you reached it and whether it needs a sign-in, a paywall subscription or earlier steps. Pages may share a URL, for steps of a process. Each page in the sample gets its reasons in WCAG-EM terms; a page taken out of the sample keeps its results, and only a page with nothing recorded on it can be deleted.
- Access to an audit's sites is asked for when it starts, and can be granted or removed from the audit. The manifest lists every site as optional, so nothing is granted at install.
- Built with `@acessivo/scanner` 1.0.0, whose data, profiles and results model the audits use, and axe-core 4.14.1, the version the scanner pins.
