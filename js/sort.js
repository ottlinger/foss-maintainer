// SPDX-License-Identifier: Apache-2.0

// Most urgent first when ascending.
const BUILD_ORDER = ['failure', 'pending', 'success', 'none', 'unknown', 'loading'];
const REVIEW_ORDER = ['approved', 'changes', 'none'];

const byUpdated = (a, b) => Date.parse(a.updated) - Date.parse(b.updated);

/** The sortable columns; descending is the direction of the first click. */
export const COLUMNS = {
  number: { label: 'Pull request', descending: true, compare: (a, b) => a.number - b.number },
  updated: { label: 'Updated', descending: true, compare: byUpdated },
  build: {
    label: 'Build',
    descending: false,
    compare: (a, b) => BUILD_ORDER.indexOf(a.build) - BUILD_ORDER.indexOf(b.build),
  },
  review: {
    label: 'Review',
    descending: false,
    compare: (a, b) => REVIEW_ORDER.indexOf(a.review) - REVIEW_ORDER.indexOf(b.review),
  },
};

export const DEFAULT_SORT = { column: 'updated', descending: true };

/** The sort order after a click on a column: another column, or the other direction. */
export function nextSort(current, column) {
  const descending = current.column === column ? !current.descending : COLUMNS[column].descending;
  return { column, descending };
}

/** Compares two pull requests; equal ones are ordered by their last update, newest first. */
export function comparePullRequests({ column, descending }, a, b) {
  const result = COLUMNS[column].compare(a, b);
  return (descending ? -result : result) || byUpdated(b, a);
}

/**
 * Groups pull requests into [{ repo, prs }]: first the configured repositories in their order,
 * then those of configured owners, with pull requests before without.
 */
export function groupByRepo(targets, prs, ownerRepos) {
  const groups = new Map(); // names are not case sensitive on GitHub
  const add = (repo) => {
    const key = repo.toLowerCase();
    if (!groups.has(key)) groups.set(key, { repo, prs: [] });
    return groups.get(key);
  };
  const byName = (a, b) => a.localeCompare(b);
  targets.filter(({ repo }) => repo).forEach(({ owner, repo }) => add(`${owner}/${repo}`));
  [...prs].sort((a, b) => byName(a.repo, b.repo) || byUpdated(b, a)).forEach((pr) => add(pr.repo).prs.push(pr));
  [...ownerRepos].sort(byName).forEach(add);
  return [...groups.values()];
}
