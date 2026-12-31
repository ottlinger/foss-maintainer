// SPDX-License-Identifier: Apache-2.0
//
// Copies the browser files of the libraries from node_modules/ to vendor/.
// GitHub Pages serves the repository as it is, so these copies are committed.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';

const root = new URL('../', import.meta.url);

async function vendor(name, files) {
  const target = new URL(`vendor/${name}/`, root);
  const contents = await Promise.all(files.map((file) => readFile(new URL(`node_modules/${name}/${file}`, root), 'utf8')));
  await rm(target, { recursive: true, force: true }); // also drops files a new release no longer has
  await mkdir(target, { recursive: true });
  await Promise.all(files.map((file, i) => {
    // The source maps are not copied, so remove the references to them.
    const text = contents[i].replace(/^\/[/*]# sourceMappingURL.*\n?/gm, '');
    return writeFile(new URL(basename(file), target), text);
  }));
}

const tomlFiles = (await readdir(new URL('node_modules/smol-toml/dist/', root))).filter((file) => file.endsWith('.js'));

await vendor('bootstrap', ['LICENSE', 'dist/css/bootstrap.min.css', 'dist/js/bootstrap.bundle.min.js']);
await vendor('smol-toml', ['LICENSE', ...tomlFiles.map((file) => `dist/${file}`)]);

// Only the icons that css/app.css uses, not all 2000.
const icons = [
  'arrow-clockwise', 'check-circle-fill', 'check-lg', 'circle-half', 'clock-fill', 'dash-circle',
  'life-preserver', 'moon-stars-fill', 'person-fill',
  'question-circle-fill', 'robot', 'sun-fill', 'x-circle-fill', 'x-lg',
];
await vendor('bootstrap-icons', ['LICENSE', ...icons.map((icon) => `icons/${icon}.svg`)]);
await vendor('marked', ['LICENSE', 'lib/marked.esm.js']);
