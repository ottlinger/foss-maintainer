// SPDX-License-Identifier: Apache-2.0
//
// Shows the Markdown files of this project, starting with README.md. They are part of the
// site like the scripts are, so they may be rendered as HTML. Never do that with other data.

const START = 'README.md';

/** Name of a Markdown file next to index.html that the link points to, otherwise null. */
export function localMarkdown(href, base) {
  const url = new URL(href, base);
  const folder = new URL('.', base).href;
  const name = url.origin + url.pathname;
  return name.startsWith(folder) && /^[\w-]+\.md$/.test(name.slice(folder.length)) ? name.slice(folder.length) : null;
}

/** Loads a Markdown file into the pane; its links to other local Markdown files stay in the pane. */
export async function showHelp(pane, file = START) {
  const [{ marked }, response] = await Promise.all([
    import('../vendor/marked/marked.esm.js'),
    fetch(file, { cache: 'no-cache' }),
  ]);
  if (!response.ok) throw new Error(`${file} could not be loaded: HTTP status ${response.status}`);
  const article = document.createElement('article');
  article.className = 'help';
  article.innerHTML = marked.parse(await response.text());

  if (file !== START) {
    const back = document.createElement('p');
    const link = document.createElement('a');
    link.href = START;
    link.textContent = '← Back to help';
    back.append(link);
    article.prepend(back);
  }
  for (const link of article.querySelectorAll('a[href]')) {
    const target = localMarkdown(link.getAttribute('href'), document.baseURI);
    if (target) {
      link.addEventListener('click', (event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey) return; // open elsewhere as usual
        event.preventDefault();
        showHelp(pane, target).then(() => pane.focus(), () => window.open(link.href, '_blank', 'noopener'));
      });
    } else {
      link.target = '_blank';
      link.rel = 'noopener';
    }
  }
  pane.replaceChildren(article);
}
