// SPDX-License-Identifier: Apache-2.0

/** True if every word of the query occurs somewhere in the text, ignoring case. */
export function matches(query, text) {
  const haystack = text.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => haystack.includes(word));
}
