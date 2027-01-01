// SPDX-License-Identifier: Apache-2.0
import { Dialog } from '../vendor/bootstrap/bootstrap.bundle.min.js';
import { isFresh, readCache, writeCache } from './cache.js';
import { parseConfig } from './config.js';
import { loadBuilds, loadPullRequests } from './github.js';
import { formatDateTime } from './format.js';
import { showHelp } from './help.js';
import { matches } from './search.js';
import { COLUMNS, DEFAULT_SORT, comparePullRequests, groupByRepo, nextSort } from './sort.js';
import { isRemembered, readToken, removeToken, saveToken } from './token.js';

const COLLAPSED_KEY = 'foss-maintainer.collapsed';
const TAB_KEY = 'foss-maintainer.tab';
const HELP_TAB = 'help';
const BUILD = {
  success: ['theme-success', 'Build passed'],
  failure: ['theme-danger', 'Build failed'],
  pending: ['theme-warning', 'Build running'],
  none: ['theme-secondary', 'No build'],
  unknown: ['theme-secondary', 'Build state unknown'],
};
const REVIEW = {
  approved: ['theme-success', '✓ Approved'],
  changes: ['theme-danger', '✗ Changes requested'],
  none: ['theme-secondary', 'Not approved'],
};

const $ = (id) => document.getElementById(id);
const getToken = () => readToken(sessionStorage, localStorage);

/** Creates an element. Children are added as text or nodes, never parsed as HTML. */
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

const badge = ([theme, label]) => el('span', { class: `badge badge-subtle ${theme}` }, label);
const refreshIcon = () => el('span', { class: 'icon icon-refresh', 'aria-hidden': 'true' });
const spinner = (label) => el('span', { class: 'spinner-border', role: 'status', 'aria-label': label });
const alertBox = (theme, message) => el('div', { class: `alert ${theme} mb-3`, role: 'alert' }, el('p', {}, message));

/** The icon for the build, linked to the checks page of the PR. The label is its tooltip. */
function buildIcon({ build, url, number }) {
  if (build === 'loading') return spinner('Loading build');
  const [theme, label] = BUILD[build];
  return el('a', {
    class: `icon build-icon build-${build} ${theme}`, href: `${url}/checks`, target: '_blank', rel: 'noopener',
    title: `${label} – open checks`, 'aria-label': `${label}, open checks of #${number}`,
  });
}

/** The author with a symbol for robot or human; humans are linked to their GitHub profile. */
function authorLine({ author, authorUrl, robot }) {
  const icon = el('span', { class: `icon icon-author icon-${robot ? 'robot' : 'person'}`, 'aria-hidden': 'true' });
  const name = authorUrl ? el('a', { href: authorUrl, target: '_blank', rel: 'noopener' }, author) : author;
  return el('div', { class: 'pr-meta' }, icon, ' ', name);
}

const buildCells = new WeakMap(); // pull request -> table cell of its build

function row(pr) {
  const build = el('td', { class: 'pr-state', 'data-cell': 'Build' }, buildIcon(pr));
  buildCells.set(pr, build);
  const title = el('td', {},
    el('a', { href: pr.url, target: '_blank', rel: 'noopener' }, `#${pr.number} ${pr.title}`),
    ...(pr.draft ? [' ', badge(['theme-secondary', 'Draft'])] : []),
    authorLine(pr));
  const updated = el('td', { class: 'pr-date', 'data-cell': 'Updated' },
    el('time', { datetime: pr.updated }, formatDateTime(pr.updated)));
  return el('tr', {}, title, updated, build, el('td', { class: 'pr-state', 'data-cell': 'Review' }, badge(REVIEW[pr.review])));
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

/** Remembers the selected tab across reloads of the page, separately for each browser tab. */
const selectedTab = {
  read() {
    try {
      return sessionStorage.getItem(TAB_KEY);
    } catch {
      return null; // Storage is blocked.
    }
  },
  save(key) {
    try {
      sessionStorage.setItem(TAB_KEY, key);
    } catch {
      // Storage is full or blocked: a reload starts with the first tab.
    }
  },
};

// The prefix keeps a group with the ID "help" apart from the help tab.
const tabKey = (group) => `group:${group.id}`;

/** Builds the table of a repository. Its sort order is kept in group.sorts across refreshes. */
function prTable(group, key, rows) {
  const body = el('tbody');
  const headers = Object.entries(COLUMNS).map(([column, { label }]) => {
    const arrow = el('span', { class: 'sort-arrow', 'aria-hidden': 'true' });
    const button = el('button', { type: 'button', class: 'sort-button' }, label, ' ', arrow);
    button.addEventListener('click', () => {
      group.sorts.set(key, nextSort(group.sorts.get(key) ?? DEFAULT_SORT, column));
      sort();
    });
    return { column, arrow, node: el('th', { scope: 'col' }, button) };
  });
  const sort = () => {
    const order = group.sorts.get(key) ?? DEFAULT_SORT;
    rows.sort((a, b) => comparePullRequests(order, a.pr, b.pr));
    body.append(...rows.map(({ node }) => node));
    for (const { column, arrow, node } of headers) {
      const active = column === order.column;
      arrow.textContent = active ? (order.descending ? '▼' : '▲') : '↕';
      if (active) node.setAttribute('aria-sort', order.descending ? 'descending' : 'ascending');
      else node.removeAttribute('aria-sort');
    }
  };
  sort();
  const head = el('thead', {}, el('tr', {}, ...headers.map(({ node }) => node)));
  const node = el('div', { class: 'table-card table-responsive' },
    el('table', { class: 'table table-hover sm:table-stacked pr-table' }, head, body));
  return { node, sort };
}

/** Builds the section of a repository: collapsible with pull requests, greyed out without. */
function repoSection(group, entry) {
  const { repo, prs, loaded } = entry;
  const key = `${group.id}/${repo}`.toLowerCase();
  const heading = el('h2', { class: 'repo-heading' },
    el('a', { href: `https://github.com/${repo}/pulls`, target: '_blank', rel: 'noopener' }, repo),
    ' ', badge(['theme-secondary', String(prs.length)]));
  const rows = prs.map((pr) => ({ pr, node: row(pr), text: `${repo} #${pr.number} ${pr.title} ${pr.author}` }));
  const section = { key, entry, rows, notices: el('div') };

  section.button = el('button', {
    type: 'button', class: 'btn-icon btn-sm theme-secondary', title: `Refresh ${repo}`, 'aria-label': `Refresh ${repo}`,
  }, refreshIcon());
  section.button.addEventListener('click', (event) => {
    // The button is part of the summary, but must not fold the repository.
    event.preventDefault();
    event.stopPropagation();
    if (!section.busy) refreshRepo(group, section);
  });
  const header = [heading, section.button,
    el('time', { class: 'pr-meta', title: 'Last loaded', datetime: new Date(loaded).toISOString() }, formatDateTime(loaded))];

  if (prs.length > 0) {
    const table = prTable(group, key, rows);
    const summaryRow = el('summary', { class: 'repo-summary' }, ...header);
    section.sort = table.sort;
    section.details = el('details', {}, summaryRow, table.node);
    summaryRow.addEventListener('click', (event) => {
      // The click toggles afterwards. During a search or with a filter everything is unfolded, so do not remember that.
      if (!event.target.closest('a') && !isFiltered(group)) collapsed.save(key, section.details.open);
    });
  }
  section.node = el('section', { class: `repo${prs.length === 0 ? ' repo-empty' : ''}` },
    section.details ?? el('div', { class: 'repo-summary' },
      el('span', { class: 'icon icon-done', 'aria-hidden': 'true' }), ...header, el('span', { class: 'pr-meta' }, ' · No open pull requests')),
    section.notices);
  return section;
}

const isFiltered = (group) => Boolean(group.search.value.trim() || group.buildFilter);

/** Shows only what matches the search and the build filter of the tab, unfolded; without them everything. */
function applySearch(group) {
  const query = group.search.value.trim();
  group.clear.hidden = group.search.value === '';
  const filtered = isFiltered(group);
  const closed = collapsed.read();
  let hits = 0;
  for (const { node, details, key, entry: { repo }, rows } of group.sections) {
    let visible = 0;
    for (const { node: tr, text, pr } of rows) {
      tr.hidden = !matches(query, text) || Boolean(group.buildFilter && pr.build !== group.buildFilter);
      if (!tr.hidden) visible++;
    }
    node.hidden = visible === 0 && (Boolean(group.buildFilter) || !matches(query, repo));
    if (details) details.open = filtered ? true : !closed.has(key);
    hits += visible;
  }
  const found = group.sections.some(({ node }) => !node.hidden);
  group.hits.textContent = !filtered || group.sections.length === 0 ? ''
    : found ? `Matching pull requests: ${hits}` : 'Nothing found.';
}

/** Moves the focus to the first matching pull request, or repository if it has none. */
function jumpToFirstHit(group) {
  const section = group.sections.find(({ node }) => !node.hidden);
  if (!section) return;
  const hit = section.rows.find(({ node }) => !node.hidden);
  if (section.details) section.details.open = true;
  const link = (hit?.node ?? section.node).querySelector('a');
  link.focus({ preventScroll: true });
  link.scrollIntoView({ block: 'center' });
}

/** The line above the repositories. Its build icons filter the tab, a second click shows all again. */
function createSummary(group) {
  const open = el('span');
  const approved = el('span');
  const filters = ['success', 'failure'].map((build) => {
    const [theme, label] = BUILD[build];
    const count = el('span', { 'aria-hidden': 'true' });
    const button = el('button', { type: 'button', class: 'summary-filter' },
      el('span', { class: `icon build-icon build-${build} ${theme}`, 'aria-hidden': 'true' }), count);
    button.addEventListener('click', () => {
      group.buildFilter = group.buildFilter === build ? null : build;
      updateSummary(group);
      applySearch(group);
    });
    return { build, label, count, button };
  });
  const node = el('div', { class: 'pr-meta summary' }, open, ...filters.map(({ button }) => button), approved);
  const update = (prs) => {
    open.textContent = `${prs.length} open`;
    approved.textContent = `${prs.filter(({ review }) => review === 'approved').length} approved`;
    for (const { build, label, count, button } of filters) {
      const number = prs.filter((pr) => pr.build === build).length;
      const active = group.buildFilter === build;
      const text = `${label}: ${number} – ${active ? 'show all again' : 'show only these'}`;
      count.textContent = number;
      button.title = text;
      button.setAttribute('aria-label', text);
      button.setAttribute('aria-pressed', String(active));
      button.disabled = number === 0 && !active;
    }
  };
  return { node, update };
}

const save = (group) => writeCache(localStorage, group, group.data);

function updateSummary(group) {
  const prs = group.data.repos.flatMap((entry) => entry.prs);
  group.counter.textContent = prs.length;
  group.summary.update(prs);
}

/** Shows group.data. */
function renderGroup(group) {
  const { repos, warnings } = group.data;
  group.sections = repos.map((entry) => repoSection(group, entry));
  group.notices = el('div', {}, ...warnings.map((text) => alertBox('theme-warning', text)));
  group.summary = createSummary(group);
  group.body.replaceChildren(group.notices, group.summary.node, ...group.sections.map(({ node }) => node),
    ...(repos.length === 0 ? [el('p', {}, 'No open pull requests found.')] : []));
  updateSummary(group);
  applySearch(group);
}

/** Loads the missing builds of the given sections and reports problems in notices. */
async function completeBuilds(group, sections, notices, isStale, fresh) {
  const error = await loadBuilds(sections.flatMap(({ entry }) => entry.prs), (pr) => {
    if (isStale()) return;
    buildCells.get(pr).replaceChildren(buildIcon(pr));
    updateSummary(group);
    if (group.buildFilter) applySearch(group);
  }, isStale, fresh);
  if (isStale()) return;
  // Only now, so that rows do not move around while builds are still coming in.
  sections.forEach(({ sort }) => sort?.());
  save(group);
  if (error) {
    notices.append(alertBox('theme-warning',
      `Some builds could not be loaded and are shown with a question mark. ${error.message} `
      + 'With a GitHub token all builds are available.'));
  }
}

/** Shows a tab, from the cache if that is recent enough and no refresh was asked for. */
async function loadGroup(group) {
  const run = Symbol(group.id);
  group.run = run; // a newer run makes this one stale
  const isStale = () => group.run !== run;
  const cached = readCache(localStorage, group);
  let problem = null;
  if (cached && isFresh(cached) && !group.force) {
    group.data = cached;
  } else {
    group.body.replaceChildren(el('p', {}, spinner('Loading'), ' Loading pull requests…'));
    group.counter.textContent = '…';
    try {
      const { prs, repos, warnings } = await loadPullRequests(group.targets, getToken());
      if (isStale()) return;
      const loaded = Date.now();
      const entries = groupByRepo(group.targets, prs, repos).map((entry) => ({ ...entry, loaded }));
      group.data = { loaded, warnings, repos: entries };
      group.force = false;
      save(group);
    } catch (error) {
      if (isStale()) return;
      if (!cached) {
        group.counter.textContent = '!';
        group.body.replaceChildren(alertBox('theme-danger', error.message));
        return;
      }
      group.data = cached;
      problem = `${error.message} Showing the data of ${formatDateTime(cached.loaded)}.`;
    }
  }
  renderGroup(group);
  if (problem) group.notices.append(alertBox('theme-danger', problem));
  await completeBuilds(group, group.sections, group.notices, isStale, false);
}

/** Loads a single repository again and replaces only its section. */
async function refreshRepo(group, section) {
  const { run } = group;
  const { entry } = section;
  const isStale = () => group.run !== run;
  section.busy = true;
  section.button.replaceChildren(spinner('Loading'));
  section.notices.replaceChildren();
  try {
    const [owner, repo] = entry.repo.split('/');
    const { prs, warnings } = await loadPullRequests([{ owner, repo }], getToken());
    if (isStale()) return;
    // The old pull requests are gone, so do not spend requests on their builds.
    entry.prs.forEach((pr) => { if (pr.build === 'loading') pr.build = 'unknown'; });
    const fresh = repoSection(group, { repo: entry.repo, prs, loaded: Date.now() });
    group.data.repos[group.data.repos.indexOf(entry)] = fresh.entry;
    group.sections[group.sections.indexOf(section)] = fresh;
    const hadFocus = section.node.contains(document.activeElement);
    section.node.replaceWith(fresh.node);
    if (hadFocus) fresh.button.focus({ preventScroll: true });
    fresh.notices.append(...warnings.map((text) => alertBox('theme-warning', text)));
    updateSummary(group);
    applySearch(group);
    save(group);
    await completeBuilds(group, [fresh], fresh.notices, isStale, true);
  } catch (error) {
    if (isStale()) return;
    section.busy = false;
    section.button.replaceChildren(refreshIcon());
    section.notices.replaceChildren(alertBox('theme-danger', error.message));
  }
}

function createTabs(groups) {
  const selected = selectedTab.read();
  // The remembered group may be gone from config.toml.
  const first = selected === HELP_TAB ? null : groups.find((group) => tabKey(group) === selected) ?? groups[0];
  groups.forEach((group, i) => {
    const isActive = group === first;
    const active = isActive ? ' active' : '';
    group.counter = el('span', { class: 'badge badge-subtle theme-secondary' }, '–');
    group.tab = el('button', {
      class: `nav-link${active}`, id: `tab-${i}`, type: 'button', role: 'tab', 'data-bs-toggle': 'tab',
      'data-bs-target': `#pane-${i}`, 'aria-controls': `pane-${i}`, 'aria-selected': String(isActive),
    }, group.name, ' ', group.counter);
    group.pane = el('div', {
      class: `tab-pane${active}`, id: `pane-${i}`, role: 'tabpanel', 'aria-labelledby': `tab-${i}`, tabindex: '0',
    });
    group.sections = [];
    group.sorts = new Map();
    group.buildFilter = null;
    group.search = el('input', {
      type: 'search', class: 'form-control', autocomplete: 'off', spellcheck: 'false',
      placeholder: 'Find repository, pull request or author, Enter jumps to the first match',
      'aria-label': `Find repository, pull request or author in ${group.name}`,
    });
    group.hits = el('p', { class: 'pr-meta search-hits', role: 'status' });
    group.body = el('div');
    group.clear = el('button', {
      type: 'button', class: 'search-clear', title: 'Clear search', 'aria-label': 'Clear search', hidden: '',
    }, el('span', { class: 'icon icon-clear', 'aria-hidden': 'true' }));
    group.clear.addEventListener('click', () => {
      group.search.value = '';
      applySearch(group);
      group.search.focus();
    });
    group.pane.append(el('div', { class: 'search' }, group.search, group.clear), group.hits, group.body);
    group.search.addEventListener('input', () => applySearch(group));
    group.search.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) jumpToFirstHit(group);
    });
    // Tabs load when first opened to go easy on the rate limit.
    group.tab.addEventListener('shown.bs.tab', () => {
      selectedTab.save(tabKey(group));
      if (!group.run) loadGroup(group);
    });
    $('tabs').append(el('li', { class: 'nav-item', role: 'presentation' }, group.tab));
    $('panes').append(group.pane);
  });
}

/** The last tab. It also works if config.toml is broken, as it explains the configuration. */
function createHelpTab() {
  const isActive = selectedTab.read() === HELP_TAB;
  const active = isActive ? ' active' : '';
  const tab = el('button', {
    class: `nav-link${active}`, id: 'tab-help', type: 'button', role: 'tab', 'data-bs-toggle': 'tab',
    'data-bs-target': '#pane-help', 'aria-controls': 'pane-help', 'aria-selected': String(isActive),
  }, el('span', { class: 'icon icon-help', 'aria-hidden': 'true' }), ' Help');
  const pane = el('div', {
    class: `tab-pane${active}`, id: 'pane-help', role: 'tabpanel', 'aria-labelledby': 'tab-help', tabindex: '0',
  });
  const load = async () => {
    if (pane.querySelector('.help')) return;
    pane.replaceChildren(el('p', {}, spinner('Loading')));
    try {
      await showHelp(pane);
    } catch (error) {
      pane.replaceChildren(alertBox('theme-danger', error.message));
    }
  };
  tab.addEventListener('shown.bs.tab', () => {
    selectedTab.save(HELP_TAB);
    load();
  });
  // Set apart on the right, as it is not a group of repositories.
  $('tabs').append(el('li', { class: 'nav-item ms-auto', role: 'presentation' }, tab));
  $('panes').append(pane);
  if (isActive) load();
}

/** Drops what is shown; the active tab loads now, the others when they are opened. */
function reload(groups, force) {
  for (const group of groups) {
    group.run = null;
    group.force = force;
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
    $('token-remember').checked = isRemembered(sessionStorage, localStorage);
  };
  const apply = (token) => {
    if (token) saveToken(sessionStorage, localStorage, token, $('token-remember').checked);
    else removeToken(sessionStorage, localStorage);
    $('token-input').value = '';
    showState();
    Dialog.getOrCreateInstance($('token-dialog')).hide();
    reload(groups, true);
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
  $('refresh').addEventListener('click', () => reload(groups, true));
  $('refresh').disabled = false;
  $('token-button').disabled = false;
  reload(groups, false);
} catch (error) {
  $('tabs').before(alertBox('theme-danger config-error', `config.toml could not be loaded: ${error.message}`));
}
createHelpTab();
