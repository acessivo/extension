# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Added

- The extension for Chrome, Edge and Firefox on Manifest V3, built with WXT: the toolbar button opens the side panel in Chrome and Edge and the sidebar in Firefox. It asks for no access to any site. The Firefox build declares that it collects no data.
- A fixture site with a sign-in form and signed-in pages with known accessibility issues (`npm run fixtures`).
- End-to-end tests that load the built extension in Chromium through Playwright and in Firefox through web-ext.
