// SPDX-License-Identifier: Apache-2.0
//
// Keeps the loaded pull requests of each tab in the browser. Only public data is stored.

const KEY = 'foss-maintainer.cache.v1';
export const MAX_AGE_MS = 15 * 60 * 1000;

const keyOf = ({ id }) => `${KEY}.${id}`;

/** Returns { loaded, warnings, repos } or null if nothing usable is stored. */
export function readCache(storage, group) {
  try {
    const { targets, data } = JSON.parse(storage.getItem(keyOf(group)));
    // A changed config.toml makes the stored data useless.
    return targets === JSON.stringify(group.targets) ? data : null;
  } catch {
    return null;
  }
}

export function writeCache(storage, group, { loaded, warnings, repos }) {
  // Builds that are not known yet are requested again after reading the cache.
  const stored = repos.map((entry) => ({
    ...entry,
    prs: entry.prs.map((pr) => (pr.build === 'unknown' ? { ...pr, build: 'loading' } : pr)),
  }));
  try {
    storage.setItem(keyOf(group), JSON.stringify({
      targets: JSON.stringify(group.targets),
      data: { loaded, warnings, repos: stored },
    }));
  } catch {
    // Storage is full or blocked: the app works without a cache.
  }
}

export const isFresh = (data, now = Date.now()) => now - data.loaded < MAX_AGE_MS;
