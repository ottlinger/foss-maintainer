// SPDX-License-Identifier: Apache-2.0
//
// Two ways to read the same data:
//  - with a token:    GraphQL, everything in one or few requests
//  - without a token: REST search for PRs and reviews (10 requests/minute), then
//                     two requests per PR for its build (60 requests/hour)
//
// The search qualifier "status:" is deliberately not used: it disagrees with the
// check results that GitHub shows on the PR itself.

import { formatDateTime } from './format.js';

const API = 'https://api.github.com';
const MAX_OPERATORS = 5; // GitHub rejects searches with more AND/OR/NOT operators
const CACHE_MS = 10 * 60 * 1000;
const WORKERS = 4;
const MAX_LISTED = 100; // repositories listed per owner, a single page of the API

export class RateLimitError extends Error {}

/** Search queries covering all targets, split to respect the operator limit. */
export function buildQueries(targets) {
  const terms = [...new Set(targets.map(({ owner, repo }) => (repo ? `repo:${owner}/${repo}` : `user:${owner}`)))];
  const queries = [];
  for (let i = 0; i < terms.length; i += MAX_OPERATORS + 1) {
    queries.push(`is:pr is:open is:public (${terms.slice(i, i + MAX_OPERATORS + 1).join(' OR ')})`);
  }
  return queries;
}

/** Combines check runs and legacy commit statuses the way GitHub's own rollup does. */
export function buildFromChecks(checkRuns, combinedStatus) {
  const states = checkRuns.map(({ status, conclusion }) => {
    if (status !== 'completed' || conclusion === 'stale') return 'pending';
    return ['success', 'neutral', 'skipped'].includes(conclusion) ? 'success' : 'failure';
  });
  // Without any status GitHub still reports "pending", hence the total_count check.
  if (combinedStatus.total_count > 0) {
    const { state } = combinedStatus;
    states.push(state === 'error' ? 'failure' : state);
  }
  return ['failure', 'pending', 'success'].find((state) => states.includes(state)) ?? 'none';
}

export function buildFromRollup(state) {
  if (!state) return 'none';
  return { SUCCESS: 'success', FAILURE: 'failure', ERROR: 'failure' }[state] ?? 'pending';
}

export function reviewFromGraphql(decision, reviews) {
  // reviewDecision is only set for repositories that require reviews.
  const states = decision ? [decision] : reviews.map(({ state }) => state);
  if (states.includes('CHANGES_REQUESTED')) return 'changes';
  return states.includes('APPROVED') ? 'approved' : 'none';
}

/**
 * Author fields of a PR. Dependabot and Renovate are robots without a profile link; REST calls
 * them "dependabot[bot]", GraphQL "dependabot". Deleted accounts have no login.
 */
export function author(login = 'ghost', url = null) {
  const robot = /^(dependabot|renovate)(-preview|-bot)?(\[bot\])?$/i.test(login);
  return { author: robot ? login.replace('[bot]', '') : login, authorUrl: robot ? null : url, robot };
}

async function request(path, { token, body } = {}) {
  const headers = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(API + path, {
    headers,
    method: body ? 'POST' : 'GET',
    body: body && JSON.stringify(body),
    cache: 'no-store',
  });
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;

  const { headers: h, status } = response;
  if (status === 429 || (status === 403 && (h.get('x-ratelimit-remaining') === '0' || h.has('retry-after')))) {
    const reset = h.has('retry-after')
      ? Date.now() + h.get('retry-after') * 1000
      : h.get('x-ratelimit-reset') * 1000;
    const when = reset ? ` Try again after ${formatDateTime(reset)}.` : '';
    throw new RateLimitError(`GitHub rate limit reached.${when}`);
  }
  if (status === 401) throw new Error('GitHub rejected the token. It may be expired or mistyped.');
  throw new Error(`GitHub answered ${status}: ${data.message ?? 'unknown error'}`);
}

async function graphql(token, query, variables) {
  const { data, errors = [] } = await request('/graphql', { token, body: { query, variables } });
  if (errors.some(({ type }) => type === 'RATE_LIMITED')) throw new RateLimitError('GitHub rate limit reached.');
  if (!data) throw new Error(errors[0]?.message ?? 'GitHub returned no data.');
  return { data, errors };
}

const SEARCH = `query($q: String!, $after: String) {
  search(type: ISSUE_ADVANCED, query: $q, first: 50, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest {
      number title url isDraft updatedAt author { login url }
      repository { nameWithOwner }
      reviewDecision
      latestOpinionatedReviews(first: 50) { nodes { state } }
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
    } }
  }
}`;

const moreRepos = (owner) => `${owner} has many public repositories. Besides those with open pull requests only `
  + `the ${MAX_LISTED} most recently changed ones are listed.`;

async function loadWithToken(targets, token) {
  const warnings = new Set();
  const prs = [];
  const repos = [];
  for (const q of buildQueries(targets)) {
    let after = null;
    do {
      const { data, errors } = await graphql(token, SEARCH, { q, after });
      errors.forEach(({ message }) => warnings.add(message));
      for (const node of data.search.nodes) {
        if (!node?.url) continue; // not readable with this token, reported via errors
        prs.push({
          repo: node.repository.nameWithOwner,
          number: node.number,
          title: node.title,
          url: node.url,
          draft: node.isDraft,
          ...author(node.author?.login, node.author?.url),
          updated: node.updatedAt,
          review: reviewFromGraphql(node.reviewDecision, node.latestOpinionatedReviews?.nodes ?? []),
          build: buildFromRollup(node.commits.nodes[0]?.commit.statusCheckRollup?.state),
        });
      }
      const { hasNextPage, endCursor } = data.search.pageInfo;
      after = hasNextPage ? endCursor : null;
    } while (after);
  }

  // Search silently ignores unknown names, so a typo would look like "no open PRs".
  const fields = targets.map(({ owner, repo }, i) => {
    const login = JSON.stringify(owner);
    return repo
      ? `t${i}: repository(owner: ${login}, name: ${JSON.stringify(repo)}) { id }`
      : `t${i}: repositoryOwner(login: ${login}) {
          repositories(first: ${MAX_LISTED}, privacy: PUBLIC, isArchived: false, ownerAffiliations: OWNER,
            orderBy: { field: PUSHED_AT, direction: DESC }) { totalCount nodes { nameWithOwner } }
        }`;
  });
  const { data } = await graphql(token, `{ ${fields.join('\n')} }`);
  targets.forEach(({ owner, repo }, i) => {
    const found = data[`t${i}`];
    if (!found) warnings.add(`${repo ? `${owner}/${repo}` : owner} was not found or is not accessible.`);
    if (!found?.repositories) return;
    const { totalCount, nodes } = found.repositories;
    repos.push(...nodes.filter(Boolean).map(({ nameWithOwner }) => nameWithOwner));
    if (totalCount > MAX_LISTED) warnings.add(moreRepos(owner));
  });
  return { prs, repos, warnings: [...warnings] };
}

async function searchAll(q) {
  const items = [];
  for (let page = 1; page <= 10; page++) {
    const params = new URLSearchParams({ q, per_page: 100, page, advanced_search: true });
    const data = await request(`/search/issues?${params}`);
    items.push(...data.items);
    if (data.items.length === 0 || items.length >= data.total_count) break;
  }
  return items;
}

async function loadAnonymously(targets) {
  const prs = [];
  for (const q of buildQueries(targets)) {
    const items = await searchAll(q);
    if (items.length === 0) continue;
    const [approved, changes] = await Promise.all(
      ['approved', 'changes_requested'].map(async (state) =>
        new Set((await searchAll(`${q} review:${state}`)).map(({ html_url }) => html_url))),
    );
    for (const item of items) {
      const url = item.html_url;
      prs.push({
        repo: item.repository_url.split('/').slice(-2).join('/'),
        number: item.number,
        title: item.title,
        url,
        draft: Boolean(item.draft),
        ...author(item.user?.login, item.user?.html_url),
        updated: item.updated_at,
        review: changes.has(url) ? 'changes' : approved.has(url) ? 'approved' : 'none',
        build: 'loading',
      });
    }
  }

  // The pull requests are more important, so a failure here is only a warning.
  const repos = [];
  const warnings = [];
  for (const { owner } of targets.filter(({ repo }) => !repo)) {
    try {
      const list = await request(`/users/${owner}/repos?type=owner&sort=pushed&per_page=${MAX_LISTED}`);
      repos.push(...list.filter(({ archived }) => !archived).map(({ full_name }) => full_name));
      if (list.length === MAX_LISTED) warnings.push(moreRepos(owner));
    } catch (error) {
      warnings.push(`Repositories of ${owner} without open pull requests are missing. ${error.message}`);
    }
  }
  return { prs, repos, warnings };
}

/**
 * Loads all open PRs, and as repos the names of the public repositories of configured owners.
 * Without a token the build of the PRs is "loading"; see loadBuilds().
 */
export async function loadPullRequests(targets, token) {
  const { prs, repos, warnings } = await (token ? loadWithToken(targets, token) : loadAnonymously(targets));
  const unique = [...new Map(prs.map((pr) => [pr.url, pr])).values()];
  unique.sort((a, b) => b.updated.localeCompare(a.updated));
  return { prs: unique, repos, warnings };
}

async function fetchBuild({ repo, number }) {
  const commit = `/repos/${repo}/commits/${encodeURIComponent(`pull/${number}/head`)}`;
  const runs = [];
  for (let page = 1; ; page++) {
    const data = await request(`${commit}/check-runs?per_page=100&page=${page}`);
    runs.push(...data.check_runs);
    if (data.check_runs.length === 0 || runs.length >= data.total_count) break;
  }
  return buildFromChecks(runs, await request(`${commit}/status`));
}

/**
 * Fills in the builds of anonymously loaded PRs, newest first, calling onUpdate(pr)
 * for each. Builds that cannot be read become "unknown". Finished builds are
 * reused for a while unless fresh is set. Returns the first error, if any.
 */
export async function loadBuilds(prs, onUpdate, isCancelled, fresh = false) {
  const queue = prs.filter(({ build }) => build === 'loading');
  let firstError = null;
  let limited = false;
  const worker = async () => {
    for (let pr; !isCancelled() && (pr = queue.shift());) {
      if (pr.build !== 'loading') continue; // replaced by a refresh in the meantime
      const key = `build:${pr.url}@${pr.updated}`;
      const cached = JSON.parse(sessionStorage.getItem(key) ?? 'null');
      if (!fresh && cached && Date.now() - cached.time < CACHE_MS) {
        pr.build = cached.build;
      } else if (limited) {
        pr.build = 'unknown';
      } else {
        try {
          pr.build = await fetchBuild(pr);
          // Right after a push the checks may not have been created yet.
          const settled = pr.build !== 'none' || Date.now() - Date.parse(pr.updated) > CACHE_MS;
          if (pr.build !== 'pending' && settled) {
            sessionStorage.setItem(key, JSON.stringify({ build: pr.build, time: Date.now() }));
          }
        } catch (error) {
          pr.build = 'unknown';
          limited ||= error instanceof RateLimitError;
          firstError ??= error;
        }
      }
      onUpdate(pr);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  return firstError;
}
