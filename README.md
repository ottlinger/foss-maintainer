# foss-maintainer

[![Test and deploy](https://github.com/ottlinger/foss-maintainer/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/ottlinger/foss-maintainer/actions/workflows/test.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](https://github.com/ottlinger/foss-maintainer/blob/main/LICENSE)

![FOSS Maintainer: all open pull requests of your GitHub repositories at a glance](media/social-preview.png)

Helper for FOSS maintainers developed with Agentic help. Thanks to Claude Code!

A static page that lists the open pull requests of configurable GitHub repositories and profiles,
grouped by repository, with their build (green/red/running) and review (approved/changes requested) state.
Repositories can be collapsed, which the browser remembers. The search in each tab filters by repository, number,
title and author of the pull requests; Enter jumps to the first match, another Enter opens it.
The green and the red icon above the repositories show only pull requests with such builds, a second click shows all again.
Click a column header to sort the pull requests of that repository, click again to reverse the order.
Repositories without open pull requests are greyed out.
The buttons at the top switch between light, dark and automatic colours; the browser remembers the choice.

Loaded data is kept in the browser for 5 minutes, so opening the page again does not cost requests. *Refresh all* at the top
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

[servers.voteeasy]
name = "VoteEasy"
servers = "https://github.com/voteeasy/"
```

`servers` takes one URL or a list, in which the kinds can be mixed:

| URL | Shows |
|---|---|
| `https://github.com/<owner>/<repo>` | this repository |
| `https://github.com/<user>` | all public repositories of this profile |
| `https://github.com/<organisation>` | all public repositories of this organisation |

Repositories of a profile or an organisation are sorted by name, those with open pull requests first. Those without are
greyed out and only listed if they are not archived; of very large owners only the 100 most recently changed ones.

Each `<id>` may be used only once, and URLs must be quoted. Otherwise the file is not valid TOML.

## Deployment to GitHub Pages

This app can be deployed to GitHub Pages in case you want to have it running with your local configuration.
In the repository settings under *Pages* choose *GitHub Actions* as source. Every push to `main` is then published,
but only if the tests pass. Otherwise the last working version stays online.

## Rate limits and token

Without a token GitHub allows 60 requests per hour and IP address. Pull requests and reviews are always shown,
but reading a build takes two requests, so only about 30 builds per hour can be loaded, newest first.
The others are shown with a question mark. Finished builds are cached for 10 minutes, also
by *Refresh all*. The arrow next to a repository and a new push to a pull request always load them again.

With a token (button at the top right) everything is loaded in a few requests. A fine-grained token with access to
public repositories and no further permissions is meant to suffice. It is only sent to
`api.github.com` and kept in the session storage of the browser tab, so it is gone when the tab is closed.

The app cannot use your GitHub login itself: browsers do not share it with other sites, and a login through GitHub (OAuth)
would need a backend. Instead the token dialog links to a
[form on GitHub with name, description and an expiry of 90 days filled in](https://github.com/settings/personal-access-tokens/new?name=FOSS+Maintainer&expires_in=90&description=FOSSMaintainer:+read+public+repositories).
If you are logged in there, check the values, generate the token and paste it into the dialog. All values can be
changed, and any other suitable token works as well. The link uses the
[URL parameters documented by GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).

Tick *Remember in this browser* to keep the token in the local storage until you remove it with *Remove token*.
It is stored unencrypted there: everyone who uses the same browser profile can read it, and so can all pages of the same
origin, on GitHub Pages every project below `https://<user>.github.io`. Use a token without further permissions and
with an expiry date, and do not choose this option on shared computers.

Never put a token into `config.toml`: that file is public.

## Development

```sh
docker compose up -d   # then open http://localhost:8888
node --test            # unit tests
```

Without Docker any static web server works, for example `python3 -m http.server 8888`.
After editing `config.toml` reload the page; if the change does not show up, run `docker compose restart`.

GitHub Actions runs the unit tests on every pull request and on pushes to `main`, which it also publishes.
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
