// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { MAX_AGE_MS, isFresh, readCache, writeCache } from '../js/cache.js';
import { parseConfig, parseTarget } from '../js/config.js';
import { author, buildFromChecks, buildFromRollup, buildQueries, reviewFromGraphql } from '../js/github.js';
import { formatDateTime } from '../js/format.js';
import { localMarkdown } from '../js/help.js';
import { matches } from '../js/search.js';
import { DEFAULT_SORT, comparePullRequests, groupByRepo, nextSort } from '../js/sort.js';
import { isRemembered, readToken, removeToken, saveToken } from '../js/token.js';

const NO_STATUS = { state: 'pending', total_count: 0 };
const run = (conclusion, status = 'completed') => ({ status, conclusion });

test('shipped config.toml is valid', async () => {
  const groups = parseConfig(await readFile(new URL('../config.toml', import.meta.url), 'utf8'));
  assert.ok(groups.length > 0);
});

test('config accepts a list or a single URL and keeps the order', () => {
  const groups = parseConfig(`[servers]
[servers.b]
name = "B"
servers = ["https://github.com/apache/creadur-rat"]
[servers.a]
servers = "https://github.com/ottlinger/"`);
  assert.deepEqual(groups, [
    { id: 'b', name: 'B', targets: [{ owner: 'apache', repo: 'creadur-rat' }] },
    { id: 'a', name: 'a', targets: [{ owner: 'ottlinger', repo: null }] },
  ]);
});

test('config errors are reported', () => {
  assert.throws(() => parseConfig('[servers.a]\nservers = https://github.com/x'), /Invalid TOML/);
  assert.throws(() => parseConfig('title = "x"'), /No \[servers/);
  assert.throws(() => parseConfig('[servers.a]\nname = "x"'), /at least one URL/);
});

test('only GitHub owner and repository URLs are accepted', () => {
  assert.deepEqual(parseTarget('https://github.com/a/b.git'), { owner: 'a', repo: 'b' });
  assert.deepEqual(parseTarget('https://github.com/voteeasy/'), { owner: 'voteeasy', repo: null });
  for (const bad of ['a/b', 'https://gitlab.com/a/b', 'https://github.com/', 'https://github.com/a/b/pulls', 'https://github.com/a%20b']) {
    assert.throws(() => parseTarget(bad), undefined, bad);
  }
});

test('queries stay within five operators', () => {
  const queries = buildQueries(Array.from({ length: 7 }, (_, i) => ({ owner: 'o', repo: `r${i}` })));
  assert.equal(queries.length, 2);
  assert.equal(queries[0].match(/ OR /g).length, 5);
  assert.match(queries[1], /\(repo:o\/r6\)$/);
});

test('build state', () => {
  assert.equal(buildFromChecks([], NO_STATUS), 'none');
  assert.equal(buildFromChecks([run('success'), run('skipped')], NO_STATUS), 'success');
  assert.equal(buildFromChecks([run('success'), run(null, 'queued')], NO_STATUS), 'pending');
  assert.equal(buildFromChecks([run('cancelled'), run(null, 'queued')], NO_STATUS), 'failure');
  assert.equal(buildFromChecks([run('success')], { state: 'error', total_count: 1 }), 'failure');
  assert.equal(buildFromRollup(undefined), 'none');
  assert.equal(buildFromRollup('ERROR'), 'failure');
  assert.equal(buildFromRollup('EXPECTED'), 'pending');
});

test('review state', () => {
  assert.equal(reviewFromGraphql('REVIEW_REQUIRED', [{ state: 'APPROVED' }]), 'none');
  assert.equal(reviewFromGraphql(null, [{ state: 'APPROVED' }]), 'approved');
  assert.equal(reviewFromGraphql(null, [{ state: 'APPROVED' }, { state: 'CHANGES_REQUESTED' }]), 'changes');
});

test('search needs all words, in any order and case', () => {
  const text = 'apache/creadur-rat #859 RAT-163: Add Gradle plugin';
  for (const query of ['', 'creadur-rat', '#859', 'gradle RAT-163', '  Plugin  ']) assert.ok(matches(query, text), query);
  assert.ok(!matches('gradle whisker', text));
});

test('dates are ISO formatted in local time', () => {
  assert.equal(formatDateTime(new Date(2026, 11, 31, 23, 31)), '2026-12-31 23:31');
  assert.equal(formatDateTime(new Date(2026, 0, 2, 3, 4)), '2026-01-02 03:04');
});

test('sorting by column and direction, ties by last update', () => {
  const prs = [
    { number: 9, updated: '2026-01-01T00:00:00Z', build: 'success', review: 'none' },
    { number: 10, updated: '2026-01-03T00:00:00Z', build: 'failure', review: 'none' },
    { number: 2, updated: '2026-01-02T00:00:00Z', build: 'success', review: 'approved' },
  ];
  const sorted = (order) => prs.toSorted((a, b) => comparePullRequests(order, a, b)).map(({ number }) => number);
  assert.deepEqual(sorted(DEFAULT_SORT), [10, 2, 9]);
  assert.deepEqual(sorted({ column: 'number', descending: false }), [2, 9, 10]);
  assert.deepEqual(sorted({ column: 'build', descending: false }), [10, 2, 9]);
  assert.deepEqual(sorted({ column: 'build', descending: true }), [2, 9, 10]);
  assert.deepEqual(sorted({ column: 'review', descending: false }), [2, 10, 9]);
});

test('clicking a column sorts by it, clicking again reverses', () => {
  const first = nextSort(DEFAULT_SORT, 'build');
  assert.deepEqual(first, { column: 'build', descending: false });
  assert.deepEqual(nextSort(first, 'build'), { column: 'build', descending: true });
  assert.deepEqual(nextSort(first, 'number'), { column: 'number', descending: true });
});

test('cache returns what was stored unless the configuration changed', () => {
  const items = new Map();
  const storage = { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) };
  const group = { id: 'a', targets: [{ owner: 'o', repo: null }] };
  assert.equal(readCache(storage, group), null);
  const repos = [{ repo: 'o/r', loaded: 1, prs: [{ number: 1, build: 'success' }, { number: 2, build: 'unknown' }] }];
  writeCache(storage, group, { loaded: 1, warnings: [], repos });
  const { repos: [{ prs }], loaded } = readCache(storage, group);
  assert.equal(loaded, 1);
  assert.deepEqual(prs.map(({ build }) => build), ['success', 'loading']);
  assert.equal(repos[0].prs[1].build, 'unknown');
  assert.equal(readCache(storage, { ...group, targets: [{ owner: 'other', repo: null }] }), null);
});

test('cache expires and a full storage is not an error', () => {
  assert.ok(isFresh({ loaded: 1000 }, 1000 + MAX_AGE_MS - 1));
  assert.ok(!isFresh({ loaded: 1000 }, 1000 + MAX_AGE_MS));
  const full = { setItem() { throw new Error('quota'); } };
  writeCache(full, { id: 'a', targets: [] }, { loaded: 1, warnings: [], repos: [] });
});

test('help keeps only links to Markdown files of the site', () => {
  const base = 'https://example.org/app/index.html';
  assert.equal(localMarkdown('CHANGELOG.md', base), 'CHANGELOG.md');
  assert.equal(localMarkdown('./CHANGELOG.md#top', base), 'CHANGELOG.md');
  for (const href of ['config.toml', '../other.md', '/README.md', 'https://evil.example/README.md', '#x', 'a/b.md']) {
    assert.equal(localMarkdown(href, base), null, href);
  }
});

test('repositories of owners are listed after the configured ones, without pull requests last', () => {
  const targets = [{ owner: 'x', repo: 'empty' }, { owner: 'org', repo: null }];
  const prs = [{ repo: 'org/web', updated: '2026-01-01T00:00:00Z' }, { repo: 'org/web', updated: '2026-01-02T00:00:00Z' }];
  const groups = groupByRepo(targets, prs, ['org/b', 'org/Web', 'org/a']);
  assert.deepEqual(groups.map((group) => [group.repo, group.prs.length]), [['x/empty', 0], ['org/web', 2], ['org/a', 0], ['org/b', 0]]);
  assert.equal(groups[1].prs[0].updated, '2026-01-02T00:00:00Z');
});

test('Dependabot and Renovate are robots, everybody else is linked', () => {
  for (const login of ['dependabot[bot]', 'dependabot', 'renovate[bot]', 'renovate', 'renovate-bot']) {
    const result = author(login, 'https://github.com/apps/x');
    assert.ok(result.robot, login);
    assert.equal(result.authorUrl, null);
    assert.ok(!result.author.includes('['));
  }
  const url = 'https://github.com/ottlinger';
  assert.deepEqual(author('ottlinger', url), { author: 'ottlinger', authorUrl: url, robot: false });
  assert.equal(author('renovated', url).robot, false);
  assert.deepEqual(author(undefined, undefined), { author: 'ghost', authorUrl: null, robot: false });
});

const memoryStorage = () => {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: (key) => items.delete(key),
    size: () => items.size,
  };
};

test('token stays in the tab unless it is to be remembered', () => {
  const [session, local] = [memoryStorage(), memoryStorage()];
  assert.equal(readToken(session, local), null);
  assert.equal(isRemembered(session, local), false);

  saveToken(session, local, 'one', false);
  assert.equal(readToken(session, local), 'one');
  assert.equal(isRemembered(session, local), false);
  assert.equal(local.size(), 0);

  saveToken(session, local, 'two', true);
  assert.equal(readToken(memoryStorage(), local), 'two');
  assert.equal(isRemembered(session, local), true);
  assert.equal(session.size(), 0);

  saveToken(session, local, 'three', false);
  assert.equal(readToken(session, local), 'three');
  assert.equal(local.size(), 0);
});

test('removing the token clears both storages', () => {
  const [session, local] = [memoryStorage(), memoryStorage()];
  saveToken(session, local, 'one', true);
  session.setItem('foss-maintainer.token', 'two');
  removeToken(session, local);
  assert.equal(readToken(session, local), null);
  assert.equal(session.size() + local.size(), 0);
});

test('token is kept for the tab if it cannot be remembered', () => {
  const [session, local] = [memoryStorage(), memoryStorage()];
  local.setItem = () => { throw new Error('QuotaExceededError'); };
  saveToken(session, local, 'one', true);
  assert.equal(readToken(session, local), 'one');
  assert.equal(isRemembered(session, local), false);
});
