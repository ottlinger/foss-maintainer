// SPDX-License-Identifier: Apache-2.0
import { parse } from '../vendor/smol-toml/index.js';

/** Turns a GitHub URL into { owner, repo }; repo is null for a whole profile or organisation. */
export function parseTarget(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`"${value}" is not a valid URL.`);
  }
  if (url.protocol !== 'https:' || !['github.com', 'www.github.com'].includes(url.hostname)) {
    throw new Error(`"${value}" is not a https://github.com/ URL.`);
  }
  const parts = url.pathname.split('/').filter(Boolean);
  const [owner, repo = null] = parts.map((part) => part.replace(/\.git$/, ''));
  // Names end up in search queries, so only accept what GitHub itself allows.
  if (parts.length < 1 || parts.length > 2 || ![owner, repo ?? 'x'].every((p) => /^[\w.-]+$/.test(p))) {
    throw new Error(`"${value}" must look like https://github.com/<owner> or https://github.com/<owner>/<repo>.`);
  }
  return { owner, repo };
}

/** Parses the TOML text into [{ id, name, targets }], one entry per tab. */
export function parseConfig(text) {
  const { servers } = parse(text);
  const isTable = (value) => value && typeof value === 'object' && !Array.isArray(value);
  if (!isTable(servers) || Object.keys(servers).length === 0) {
    throw new Error('No [servers.<id>] table found.');
  }
  return Object.entries(servers).map(([id, group]) => {
    const urls = isTable(group) ? [group.servers ?? []].flat() : [];
    if (urls.length === 0) {
      throw new Error(`[servers.${id}] needs a "servers" entry with at least one URL.`);
    }
    return { id, name: String(group.name ?? id), targets: urls.map(parseTarget) };
  });
}
