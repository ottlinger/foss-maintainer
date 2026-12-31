// SPDX-License-Identifier: Apache-2.0
//
// Light, dark or automatic (like the system) colours. This is a classic script in the head,
// not a module, so that the choice applies before the page is first drawn.
(() => {
  const KEY = 'foss-maintainer.theme';
  const root = document.documentElement;

  const apply = (theme) => {
    // Without the attribute Bootstrap follows the system.
    if (theme === 'light' || theme === 'dark') root.setAttribute('data-bs-theme', theme);
    else root.removeAttribute('data-bs-theme');
  };

  try {
    apply(localStorage.getItem(KEY));
  } catch {
    // Storage is blocked: stay automatic.
  }

  document.addEventListener('DOMContentLoaded', () => {
    const buttons = [...document.querySelectorAll('[data-theme]')];
    const showState = () => {
      const current = root.getAttribute('data-bs-theme') ?? 'auto';
      for (const button of buttons) {
        const active = button.dataset.theme === current;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
      }
    };
    for (const button of buttons) {
      button.addEventListener('click', () => {
        apply(button.dataset.theme);
        showState();
        try {
          localStorage.setItem(KEY, button.dataset.theme);
        } catch {
          // Storage is blocked: the choice lasts until the page is closed.
        }
      });
    }
    showState();
  });
})();
