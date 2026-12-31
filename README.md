# foss-maintainer

[![Tests](https://github.com/ottlinger/foss-maintainer/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/ottlinger/foss-maintainer/actions/workflows/test.yml)
[![GitHub Pages](https://github.com/ottlinger/foss-maintainer/actions/workflows/pages/pages-build-deployment/badge.svg?branch=main)](https://github.com/ottlinger/foss-maintainer/actions/workflows/pages/pages-build-deployment)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](https://github.com/ottlinger/foss-maintainer/blob/main/LICENSE)

Helper for FOSS maintainers developed with Agentic help. Thanks to Claude Code!

A static page that lists the open pull requests of configurable GitHub repositories and profiles,
grouped by repository, with their build (green/red/running) and review (approved/changes requested) state.
Repositories can be collapsed, which the browser remembers. The search in each tab filters by repository, number and
title of the pull requests; Enter jumps to the first match, another Enter opens it.
Click a column header to sort the pull requests of that repository, click again to reverse the order.
Repositories without open pull requests are greyed out.
The buttons at the top switch between light, dark and automatic colours; the browser remembers the choice.

Loaded data is kept in the browser for 15 minutes, so opening the page again does not cost requests. *Refresh all* at the top
loads everything again, the arrow next to a repository only that one; the time next to it tells when it was loaded.
The data is read live from the GitHub API in the browser. There is no build step and no backend.

See [CHANGELOG.md](CHANGELOG.md) for what has changed.

The current version of this app can be seen via [GitHub Pages](https://ottlinger.github.io/foss-maintainer).

## Configuration

Edit [`config.toml`](config.toml). Every `[servers.<id>]` table becomes a tab:

```toml
[servers.asf]
name = "ASF"
servers = ["https://github.com/apache/creadur-rat", "https://github.com/apache/creadur-whisker"]

[servers.profile]
name = "My GH profile"
servers = "https://github.com/ottlinger/"
```

A URL with a repository selects that repository, a URL with only an owner selects all public
repositories of that profile or organisation. For profiles only repositories with open pull requests are listed.
URLs must be quoted, otherwise the file is not valid TOML.

## Deployment to GitHub Pages

This app can be deployed to GitHub Pages in case you want to have it running with your local configuration.
In the repository settings under *Pages* choose *Deploy from a branch*, then `main` and `/ (root)`.

## Rate limits and token

Without a token GitHub allows 60 requests per hour and IP address. Pull requests and reviews are always shown,
but reading a build takes two requests, so only about 30 builds per hour can be loaded, newest first.
The others are shown with a question mark. Finished builds are cached for 10 minutes, also
when refreshing; a new push to the pull request always loads its build again.

With a token (button at the top right) everything is loaded in a few requests. A fine-grained token with access to
public repositories and no further permissions is meant to suffice. It is kept in the session storage of the
browser tab and only sent to `api.github.com`. Never put a token into `config.toml`: that file is public.

## Development

```sh
docker compose up -d   # then open http://localhost:8888
node --test            # unit tests
```

Without Docker any static web server works, for example `python3 -m http.server 8888`.
After editing `config.toml` reload the page; if the change does not show up, run `docker compose restart`.

GitHub Actions runs the unit tests on every pull request and on pushes to `main`.
Dependabot checks the GitHub Actions, the Docker image and the bundled libraries weekly.

### Updating the bundled libraries

[Bootstrap](https://getbootstrap.com) (MIT), [Bootstrap Icons](https://icons.getbootstrap.com) (MIT),
[marked](https://marked.js.org) (MIT) and [smol-toml](https://github.com/squirrelchat/smol-toml) (BSD-3-Clause)
are listed in `package.json` and copied to `vendor/`, which is what the page uses. A Dependabot pull request only changes
`package.json` and `package-lock.json`, so its `vendor` check stays red until the copies are updated on its branch:

```sh
gh pr checkout <number>
npm ci --ignore-scripts && npm run vendor
```

Look at the page, then commit `vendor/` and push.
