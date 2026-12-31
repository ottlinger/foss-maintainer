// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parseConfig, parseTarget } from '../js/config.js';
import { buildFromChecks, buildFromRollup, buildQueries, reviewFromGraphql } from '../js/github.js';
import { matches } from '../js/search.js';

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
