// SPDX-License-Identifier: Apache-2.0
//
// Keeps the optional GitHub token: in the session storage of the tab or, only if the user
// chooses so, in the local storage of the browser. It never goes into both.

const KEY = 'foss-maintainer.token';

const read = (storage) => {
  try {
    return storage.getItem(KEY);
  } catch {
    return null; // Storage is blocked.
  }
};

/** The token of this tab wins over the one remembered by the browser. */
export const readToken = (session, local) => read(session) ?? read(local);

export const isRemembered = (session, local) => read(session) === null && read(local) !== null;

/** Replaces any stored token. If remembering fails, the token is kept for the tab only. */
export function saveToken(session, local, token, remember) {
  removeToken(session, local);
  if (remember) {
    try {
      local.setItem(KEY, token);
      return;
    } catch {
      // Storage is full or blocked.
    }
  }
  session.setItem(KEY, token);
}

export function removeToken(session, local) {
  session.removeItem(KEY);
  local.removeItem(KEY);
}
