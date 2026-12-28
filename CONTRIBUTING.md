# Contributing to Acessivo Audit

Thank you for helping. Headings are nested strictly so this file can be read by heading with a screen reader.

## Before you start

- For a bug, open an issue with the bug report template.
- For a larger change, open an issue first so we can agree on the approach.
- Read [RESPONSIBLE_USE.md](RESPONSIBLE_USE.md), the [privacy policy](PRIVACY.md) and the [code of conduct](CODE_OF_CONDUCT.md).

## Setting up

You need Node.js 24 or later (the version in `.nvmrc` is the one used for development) and npm.

```sh
npm install
```

`npm install` also sets up a Git hook that checks each commit message (see "Commit messages").

Commands:

- `npm run dev` and `npm run dev:firefox`: build on every change and open a browser with the extension loaded.
- `npm run build`: build for Chrome and Edge (`.output/chrome-mv3`) and for Firefox (`.output/firefox-mv3`); `npm run build:chrome` and `npm run build:firefox` build one.
- `npm run typecheck`: type check everything, tests included.
- `npm run lint`: ESLint, with no warnings allowed; `npm run lint:firefox` checks the Firefox build with Mozilla's add-on linter.
- `npm run format`: format with Prettier; `npm run format:check` only checks.
- `npm test`: unit tests; `npm run test:watch` reruns them on changes.
- `npm run test:e2e`: end-to-end tests, after `npm run build` and `npm run build:e2e`. The end-to-end build (`.output/chrome-mv3-e2e`) differs from the release build only in having access to the fixture site's host from installation, since tests cannot answer the browser's access prompt. They load the built extension in Chromium (install it once with `npx playwright install chromium`) and in Firefox. The Firefox test is skipped when Firefox is not found; set `FIREFOX` to its path if it is installed somewhere else.
- `npm run fixtures`: serve the fixture site (`fixtures/site/`) on http://127.0.0.1:4174/. Sign in as `auditor` with the password `correct horse battery staple`. The known issues on each page are listed in `fixtures/known-issues.json`, and the end-to-end tests check them.

Continuous integration runs the type check, lint, format check and an audit of the runtime dependencies once, then builds both browsers' packages and runs the unit and end-to-end tests on Linux and Windows. It also checks commit messages and the pull request title and description, and runs CodeQL.

## Accessibility

The extension must be accessible itself:

- Its side panel, dialogs and reports conform to WCAG 2.2 AA, work with a keyboard and a screen reader, and are checked with axe-core in the end-to-end tests and by hand with NVDA and VoiceOver.
- Native HTML elements first (buttons, details, fieldsets, dialogs), ARIA only where they are not enough.
- Anything drawn on the audited page is hidden from assistive technologies and never moves focus unless asked.
- Documentation: headings nested strictly, no tables or diagrams where a list will do.

## Privacy and permissions

- The extension sends nothing anywhere. A change that makes a network request from the extension will not be accepted.
- Add a permission only in the change that uses it, and explain why in the pull request. Host access is requested at run time, for the origins of an audit only.
- No remote code: everything is bundled at build time.

## Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).

- The first line is `type(scope): summary`, at most 100 characters, in the imperative mood and lower case, with no full stop. The scope is optional.
- Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`, plus `a11y` for accessibility fixes.
- A breaking change adds `!` after the type or scope, and a `BREAKING CHANGE:` paragraph in the body.
- Pull request titles follow the same format, because pull requests are squash merged and the title becomes the commit message.

Commits, pull requests, changelog entries and other messages or assets must not mention AI tools, including `Co-Authored-By` trailers or "generated with" footers.

## Pull requests

- Branch from `main`; `main` accepts changes only through pull requests with passing checks.
- Add an entry to `CHANGELOG.md` under "Unreleased".
- Fill in the pull request template.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
