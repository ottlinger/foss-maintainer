// SPDX-License-Identifier: Apache-2.0
import { Dialog } from '../vendor/bootstrap/bootstrap.bundle.min.js';
import { parseConfig } from './config.js';
import { loadBuilds, loadPullRequests } from './github.js';
import { matches } from './search.js';

const TOKEN_KEY = 'foss-maintainer.token';
const COLLAPSED_KEY = 'foss-maintainer.collapsed';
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

/** Remembers collapsed repositories across refreshes and visits. */
const collapsed = {
  read() {
    try {
      return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY)));
    } catch {
      return new Set();
    }
  },
  save(key, isCollapsed) {
    const keys = this.read();
    if (isCollapsed) keys.add(key);
    else keys.delete(key);
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...keys]));
  },
};

/** Builds a collapsible repository and registers it in group.sections for the search. */
function repoSection(group, { repo, prs }, cells) {
  const key = `${group.id}/${repo}`.toLowerCase();
  const summaryRow = el('summary', { class: 'repo-summary' },
    el('h2', { class: 'repo-heading' },
      el('a', { href: `https://github.com/${repo}/pulls`, target: '_blank', rel: 'noopener' }, repo),
      ' ', badge(['theme-secondary', String(prs.length)])));
  const rows = prs.map((pr) => ({ node: row(pr, cells), text: `${repo} #${pr.number} ${pr.title}` }));
  const head = el('thead', {}, el('tr', {},
    ...['Pull request', 'Build', 'Review'].map((label) => el('th', { scope: 'col' }, label))));
  const content = prs.length === 0
    ? el('p', { class: 'pr-meta' }, 'No open pull requests found.')
    : el('div', { class: 'table-card table-responsive' },
      el('table', { class: 'table table-hover sm:table-stacked' }, head, el('tbody', {}, ...rows.map(({ node }) => node))));
  const node = el('details', { class: 'repo' }, summaryRow, content);
  summaryRow.addEventListener('click', (event) => {
    // The click toggles afterwards. During a search everything is unfolded, so do not remember that.
    if (!event.target.closest('a') && !group.search.value.trim()) collapsed.save(key, node.open);
  });
  group.sections.push({ node, key, repo, rows });
  return node;
}

/** Shows only what matches the search of the tab, unfolded; without a search shows everything. */
function applySearch(group) {
  const query = group.search.value.trim();
  const closed = collapsed.read();
  let hits = 0;
  for (const { node, key, repo, rows } of group.sections) {
    let visible = 0;
    for (const { node: tr, text } of rows) {
      tr.hidden = !matches(query, text);
      if (!tr.hidden) visible++;
    }
    node.hidden = visible === 0 && !matches(query, repo);
    node.open = query ? true : !closed.has(key);
    hits += visible;
  }
  const found = group.sections.some(({ node }) => !node.hidden);
  group.hits.textContent = !query || group.sections.length === 0 ? ''
    : found ? `Matching pull requests: ${hits}` : 'Nothing found.';
}

/** Moves the focus to the first matching pull request, or repository if it has none. */
function jumpToFirstHit(group) {
  const section = group.sections.find(({ node }) => !node.hidden);
  if (!section) return;
  const hit = section.rows.find(({ node }) => !node.hidden);
  section.node.open = true;
  const link = (hit?.node ?? section.node).querySelector('a');
  link.focus({ preventScroll: true });
  link.scrollIntoView({ block: 'center' });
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
  group.sections = [];
  group.hits.textContent = '';
  group.body.replaceChildren(el('p', {}, spinner('Loading'), ' Loading pull requests…'));
  group.counter.textContent = '…';
  try {
    const { prs, warnings } = await loadPullRequests(group.targets, getToken());
    if (isStale()) return;

    const cells = new Map();
    const notices = el('div', {}, ...warnings.map((text) => alertBox('theme-warning', text)));
    const info = el('p', { class: 'pr-meta' }, summary(prs));
    const repos = groupByRepo(group.targets, prs);
    group.counter.textContent = prs.length;
    group.body.replaceChildren(notices, info,
      ...repos.map((entry) => repoSection(group, entry, cells)),
      ...(repos.length === 0 ? [el('p', {}, 'No open pull requests found.')] : []));
    applySearch(group);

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
    group.body.replaceChildren(alertBox('theme-danger', error.message));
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
    group.sections = [];
    group.search = el('input', {
      type: 'search', class: 'form-control', autocomplete: 'off', spellcheck: 'false',
      placeholder: 'Find repository or pull request, Enter jumps to the first match',
      'aria-label': `Find repository or pull request in ${group.name}`,
    });
    group.hits = el('p', { class: 'pr-meta search-hits', role: 'status' });
    group.body = el('div');
    group.pane.append(group.search, group.hits, group.body);
    group.search.addEventListener('input', () => applySearch(group));
    group.search.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) jumpToFirstHit(group);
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
    group.sections = [];
    group.hits.textContent = '';
    group.body.replaceChildren();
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
