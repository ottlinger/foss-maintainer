<!-- SPDX-License-Identifier: Apache-2.0 -->
# Instructions for coding agents

Static web app for GitHub Pages: plain HTML, CSS and JavaScript modules, no build step, no backend.
See [README.md](README.md) for configuration, deployment and local start.

## Credentials

- **No credentials are needed** to develop, test or run this project. Do not ask for any.
- **Never commit credentials**: no tokens, passwords or keys, neither in code, `config.toml`, tests nor
  workflows. Everything in this repository is published.
- The optional GitHub token is entered by the user in the browser and stays in its session storage or,
  only if the user ticks *Remember in this browser*, in its local storage. Keep that option off by default.
  Do not store, log or send it anywhere other than `api.github.com`.

## Tests

- Run `node --test` after every change and before every commit. All tests must pass.
- The tests need neither network access nor installed packages. Keep it that way.
- Add or adapt tests in `test/` when changing the logic in any other
  file in `js/` than `js/app.js` and `js/theme.js`.

## Changelog

- Update [CHANGELOG.md](CHANGELOG.md) in the same commit as every notable change, without being asked. Notable is what
  users or maintainers notice: features, fixes, configuration, deployment, library updates. Skip pure refactoring and typos.
- Group entries by month: add them under the current month (`## YYYY-MM`, newest month first), never under single days.
  Create the heading with the first notable change of a month; months without one are left out.
- Each month has at most one of each of these headings, in this order: `### Added`, `### Changed`, `### Fixed`,
  `### Removed`, `### Security`. Create missing headings, leave out empty ones and add new entries at the end of their list.
- Write one short English sentence about the effect of the change, not about the code.
- If a change only refines something that already has an entry in the current month, update that entry instead of adding
  another one. Do not rewrite entries of earlier months.

## Code

- `js/config.js` parses `config.toml`, `js/github.js` talks to the GitHub API, `js/search.js` matches
  search terms, `js/sort.js` orders pull requests, `js/format.js` formats dates, `js/cache.js` keeps loaded data in
  the browser, `js/token.js` keeps the GitHub token, `js/theme.js` switches the colours, `js/help.js` shows the README, `js/app.js` renders the page.
- Show dates as `2026-12-31 23:31`: use `formatDateTime()`, not the locale functions of the browser.
- `media/logo.svg` and its simpler version for small sizes, `media/favicon.svg`, are the sources of the images in
  `media/`. Render the others again when changing them.
- Do not edit files in `vendor/`; they are copies of released libraries. To update them change the version in
  `package.json`, then run `npm install --ignore-scripts && npm run vendor`.
- Insert data from GitHub as text (see `el()` in `js/app.js`), never as HTML. Only the Markdown files of
  this project are rendered as HTML, in `js/help.js`.
- Markdown files that the README links to and new top-level files that the page needs must be added to
  `docker-compose.yml` and to the `site` job in `.github/workflows/test.yml`.
- Do not use the `status:` qualifier of the GitHub search; it does not match the actual build state.
