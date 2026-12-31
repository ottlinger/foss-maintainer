// SPDX-License-Identifier: Apache-2.0

/** Formats a point in time as "2026-12-31 23:31" in the time zone of the browser. */
export function formatDateTime(value) {
  const date = new Date(value);
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
