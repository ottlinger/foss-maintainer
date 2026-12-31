// SPDX-License-Identifier: Apache-2.0
import { Dialog } from '../vendor/bootstrap/bootstrap.bundle.min.js';
import { parseConfig } from './config.js';
import { loadBuilds, loadPullRequests } from './github.js';

const TOKEN_KEY = 'foss-maintainer.token';
const BUILD = {
  success: ['theme-success', '✓ Green'],
  failure: ['theme-danger', '✗ Red'],
  pending: ['theme-warning', '● Running'],
  none: ['theme-secondary', 'No build'],
  unknown: ['theme-secondary', '? Unknown'],
};
const REVIEW = {
  approved: ['theme-success', '✓ Approved'],
  changes: ['theme-danger', '✗ Changes requested'],
  none: ['theme-secondary', 'Not approved'],
};

const $ = (id) => document.getElementById(id);
const getToken = () => sessionStorage.getItem(TOKEN_KEY);

/** Creates an element. Children are added as text or nodes, never parsed as HTML. */
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

const badge = ([theme, label]) => el('span', { class: `badge badge-subtle ${theme}` }, label);
const spinner = (label) => el('span', { class: 'spinner-border', role: 'status', 'aria-label': label });
const alertBox = (theme, message) => el('div', { class: `alert ${theme} mb-3`, role: 'alert' }, el('p', {}, message));

/** The build badge, linked to the checks page of the PR. */
function buildBadge({ build, url, number }) {
  if (build === 'loading') return spinner('Loading build');
  const [theme, label] = BUILD[build];
  return el('a', {
    class: `badge badge-subtle ${theme}`, href: `${url}/checks`, target: '_blank', rel: 'noopener',
    title: 'Open checks', 'aria-label': `${label}, open checks of #${number}`,
  }, label);
}

function row(pr, cells) {
  const build = el('td', { class: 'pr-state', 'data-cell': 'Build' }, buildBadge(pr));
  cells.set(pr, build);
  const title = el('td', {},
    el('a', { href: pr.url, target: '_blank', rel: 'noopener' }, `#${pr.number} ${pr.title}`),
    ...(pr.draft ? [' ', badge(['theme-secondary', 'Draft'])] : []),
    el('div', { class: 'pr-meta' }, `${pr.author} · updated ${new Date(pr.updated).toLocaleDateString()}`));
  return el('tr', {}, title, build, el('td', { class: 'pr-state', 'data-cell': 'Review' }, badge(REVIEW[pr.review])));
}

function repoSection(repo, prs, cells) {
  const heading = el('h2', { class: 'repo-heading' },
    el('a', { href: `https://github.com/${repo}/pulls`, target: '_blank', rel: 'noopener' }, repo),
    ' ', badge(['theme-secondary', String(prs.length)]));
  if (prs.length === 0) return el('section', {}, heading, el('p', { class: 'pr-meta' }, 'No open pull requests found.'));
  const head = el('thead', {}, el('tr', {},
    ...['Pull request', 'Build', 'Review'].map((label) => el('th', { scope: 'col' }, label))));
  return el('section', {}, heading,
    el('div', { class: 'table-card table-responsive' },
      el('table', { class: 'table table-hover sm:table-stacked' }, head, el('tbody', {}, ...prs.map((pr) => row(pr, cells))))));
}

/** Configured repositories first (also without PRs), then those found through profiles. */
function groupByRepo(targets, prs) {
  const groups = new Map();
  for (const { owner, repo } of targets) {
    if (repo) groups.set(`${owner}/${repo}`.toLowerCase(), { repo: `${owner}/${repo}`, prs: [] });
  }
  for (const pr of [...prs].sort((a, b) => a.repo.localeCompare(b.repo) || b.updated.localeCompare(a.updated))) {
    const key = pr.repo.toLowerCase();
    if (!groups.has(key)) groups.set(key, { repo: pr.repo, prs: [] });
    groups.get(key).prs.push(pr);
  }
  return [...groups.values()];
}

function summary(prs) {
  const count = (key, value) => prs.filter((pr) => pr[key] === value).length;
  return `${prs.length} open · ${count('build', 'success')} green · ${count('build', 'failure')} red · `
    + `${count('review', 'approved')} approved`;
}

async function loadGroup(group) {
  const run = Symbol(group.id);
  group.run = run; // a newer run makes this one stale
  const isStale = () => group.run !== run;
  group.pane.replaceChildren(el('p', {}, spinner('Loading'), ' Loading pull requests…'));
  group.counter.textContent = '…';
  try {
    const { prs, warnings } = await loadPullRequests(group.targets, getToken());
    if (isStale()) return;

    const cells = new Map();
    const notices = el('div', {}, ...warnings.map((text) => alertBox('theme-warning', text)));
    const info = el('p', { class: 'pr-meta' }, summary(prs));
    const repos = groupByRepo(group.targets, prs);
    group.counter.textContent = prs.length;
    group.pane.replaceChildren(notices, info,
      ...repos.map(({ repo, prs: list }) => repoSection(repo, list, cells)),
      ...(repos.length === 0 ? [el('p', {}, 'No open pull requests found.')] : []));

    const error = await loadBuilds(prs, (pr) => {
      if (isStale()) return;
      cells.get(pr).replaceChildren(buildBadge(pr));
      info.textContent = summary(prs);
    }, isStale);
    if (error && !isStale()) {
      notices.append(alertBox('theme-warning',
        `Some builds could not be loaded and are shown as "Unknown". ${error.message} `
        + 'With a GitHub token all builds are available.'));
    }
  } catch (error) {
    if (isStale()) return;
    group.counter.textContent = '!';
    group.pane.replaceChildren(alertBox('theme-danger', error.message));
  }
}

function createTabs(groups) {
  groups.forEach((group, i) => {
    const active = i === 0 ? ' active' : '';
    group.counter = el('span', { class: 'badge badge-subtle theme-secondary' }, '–');
    group.tab = el('button', {
      class: `nav-link${active}`, id: `tab-${i}`, type: 'button', role: 'tab', 'data-bs-toggle': 'tab',
      'data-bs-target': `#pane-${i}`, 'aria-controls': `pane-${i}`, 'aria-selected': String(i === 0),
    }, group.name, ' ', group.counter);
    group.pane = el('div', {
      class: `tab-pane${active}`, id: `pane-${i}`, role: 'tabpanel', 'aria-labelledby': `tab-${i}`, tabindex: '0',
    });
    // Tabs load when first opened to go easy on the rate limit.
    group.tab.addEventListener('shown.bs.tab', () => group.run || loadGroup(group));
    $('tabs').append(el('li', { class: 'nav-item', role: 'presentation' }, group.tab));
    $('panes').append(group.pane);
  });
}

function reload(groups) {
  for (const group of groups) {
    group.run = null;
    group.counter.textContent = '–';
    group.pane.replaceChildren();
    if (group.tab.classList.contains('active')) loadGroup(group);
  }
}

function setUpToken(groups) {
  const showState = () => {
    $('token-button').textContent = getToken() ? 'Token: active' : 'Token: none';
    $('token-remove').disabled = !getToken();
  };
  const apply = (token) => {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
    $('token-input').value = '';
    showState();
    Dialog.getOrCreateInstance($('token-dialog')).hide();
    reload(groups);
  };
  $('token-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const token = $('token-input').value.trim();
    if (token) apply(token);
  });
  $('token-remove').addEventListener('click', () => apply(null));
  showState();
}

try {
  const response = await fetch('config.toml', { cache: 'no-cache' });
  if (!response.ok) throw new Error(`HTTP status ${response.status}`);
  const groups = parseConfig(await response.text());
  createTabs(groups);
  setUpToken(groups);
  $('refresh').addEventListener('click', () => reload(groups));
  $('refresh').disabled = false;
  $('token-button').disabled = false;
  reload(groups);
} catch (error) {
  $('panes').replaceChildren(alertBox('theme-danger config-error', `config.toml could not be loaded: ${error.message}`));
}
