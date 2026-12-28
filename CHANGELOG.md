# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Added

- The extension for Chrome, Edge and Firefox on Manifest V3, built with WXT: the toolbar button opens the side panel in Chrome and Edge and the sidebar in Firefox. It asks for no access to any site. The Firefox build declares that it collects no data.
- A fixture site with a sign-in form and signed-in pages with known accessibility issues (`npm run fixtures`).
- End-to-end tests that load the built extension in Chromium through Playwright and in Firefox through web-ext.
- Audits: start an audit from the side panel with its site name, base URLs, profiles or WCAG version and level, auditor, date, test environment, scope and whether it includes personal data; list, open, edit and delete audits. Audits are kept in the extension's IndexedDB on your computer.
- Pages: add the page in front of you to an audit, with how you reached it and whether it needs a sign-in, a paywall subscription or earlier steps. Pages may share a URL, for steps of a process. Each page in the sample gets its reasons in WCAG-EM terms; a page taken out of the sample keeps its results, and only a page with nothing recorded on it can be deleted.
- Automated checks in the page: on request, axe-core runs in the page in front of you, in your own session, with the scanner's rules for the audit's WCAG version and level, and its results go through the scanner's mapping, redaction and model. Each run records its state (`in-browser`, or `in-browser-` and the words you give for what you set up), window size, zoom, colour scheme, whether it ran signed in, the engine and rules, frames it could not reach, and the page inventory. Running the same set-up again replaces it. Results from all runs of a page are merged and fingerprinted as the scanner does, and shown as failures, items to review and best practices.
- Checklist: on each page, every success criterion in scope, grouped by principle and guideline, with what automation found (never shown as a pass) and the auditor's result (pass, fail, not applicable or not tested) and notes.
- Findings: record a failure with its criteria, pages (more than one for a problem on several pages), severity, elements, description, who is affected, what it was found with, steps to reproduce, recommendation and a screen reader transcript. Saving a finding records its criteria as failing on its pages, unless a result was already recorded. All findings are listed on the audit screen.
- Element picker: pick elements on the page with the mouse, or with the keyboard by picking the element that has focus on the page, by CSS selector, and by moving to its parent, first child or siblings. Each picked element records its selector, XPath, a simplified name and role, and a snippet. An outline drawn on the page, hidden from assistive technologies, shows the element; "Show on the page" outlines any automated result's element.
- Snippet redaction: on top of the scanner's redaction, the values of every form field are removed from snippets of picked elements and of automated results, since signed-in pages show personal data in them.
- Review of automated results: confirm a failure as a finding pre-filled from it, reject it as a false positive with a reason, or decide an item to review passes or fails. Decisions are kept and can be undone.
- Export and import: save a whole audit, with its evidence, as one zip file (`audit.json`, `evidence.json`, `evidence/` and a `README.txt` with the personal data notice), and import it in another browser. An audit imported where it already exists is kept as a copy. Files that are not exported audits, or come from a newer version, are refused with a message. Exports use the browser's own download, so no downloads permission is needed.
- Access to an audit's sites is asked for when it starts, and can be granted or removed from the audit. The manifest lists every site as optional, so nothing is granted at install.
- Built with `@acessivo/scanner` 1.0.0, whose data, profiles and results model the audits use, and axe-core 4.14.1, the version the scanner pins.
