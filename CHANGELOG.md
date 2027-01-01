<!-- SPDX-License-Identifier: Apache-2.0 -->
# Changelog

Notable changes to this project, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
There are no versioned releases: every push to `main` that passes the tests is published, so entries are grouped by month.

## 2027-01

### Added

- The GitHub token can optionally be remembered by the browser instead of only by the tab.
- Reloading the page keeps the selected tab instead of returning to the first one.

### Changed

- The token dialog links to a form on GitHub with name, description and an expiry of 90 days already filled in.

### Fixed

- The token dialog scrolls in low windows, so that its buttons stay inside the dialog.

## 2026-12

### Added

- Dashboard of the open pull requests of configurable GitHub repositories and profiles, one tab per group in
  `config.toml`, with build and review state. Runs on GitHub Pages without a backend.
- Links to the pull requests, to their checks (build badge) and to the pull request list of each repository.
- Authors link to their GitHub profile and have a person as symbol; Dependabot and Renovate have a robot instead.
- Optional GitHub token, kept in the browser tab, to load all builds despite the rate limit.
- Collapsible repositories; the browser remembers which ones are collapsed.
- Search in each tab by repository, number, title and author of the pull requests, with a button to clear it.
- The summary of a tab shows icons for green and red builds; clicking one shows only pull requests with such builds.
- Sortable columns (pull request, last update, build, review) for each repository.
- Dates in ISO format with time, for example `2026-12-31 23:31`.
- Refresh icon next to the name of each repository, which loads only that repository again.
- Loaded data is kept in the browser for 5 minutes and shown if GitHub cannot be reached.
- Repositories without open pull requests are greyed out, marked with a tick and cannot be unfolded.
- Icons from Bootstrap Icons for the build state instead of text; the tooltip names the state.
- Switch between light, dark and automatic colours, remembered by the browser.
- Help tab, set apart on the right with its own icon, that shows the README and, from there, this changelog.
- All public repositories of configured profiles and organisations are listed, not only those with open pull requests.
- Logo in the header, icons for browsers, iOS, Android, macOS and Windows, and a preview image for GitHub and the README.
- "Fork me on GitHub" ribbon in the colours of the logo.
- Docker Compose setup for local development on port 8888.
- Unit tests, run by GitHub Actions.
- Weekly Dependabot updates for GitHub Actions, the Docker image, Bootstrap, Bootstrap Icons, marked and smol-toml, with a check that `vendor/`
  matches `package.json`.
- Pushes to `main` are only published if all tests pass.
- Badges for tests with deployment and for the license in the README.
- `AGENTS.md` with instructions for coding agents, and this changelog.
