// Puts a release number everywhere it has to be: package.json, the lock file,
// the service worker and the ?v= of every script and stylesheet the page loads.
//
//   npm run set-version 1.18.0
//
// The ?v= is what keeps a page from mixing files of two releases: a new
// index.html asks for new URLs, which no older cache can answer.
const fs = require('fs');
const path = require('path');

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
  console.error('usage: npm run set-version <major.minor.patch>');
  process.exit(1);
}
const root = path.join(__dirname, '..');
function edit(file, change) {
  const p = path.join(root, file);
  fs.writeFileSync(p, change(fs.readFileSync(p, 'utf8')));
}

edit('package.json', (s) => s.replace(/"version": "[^"]+"/, `"version": "${version}"`));
edit('package-lock.json', (s) => {
  const lock = JSON.parse(s);
  lock.version = lock.packages[''].version = version;
  return JSON.stringify(lock, null, 2) + '\n';
});
edit('public/service-worker.js', (s) => s.replace(/const VERSION = '[^']+'/, `const VERSION = '${version}'`));
edit('public/index.html', (s) => s.replace(
  /(<script src="|<link rel="stylesheet" href=")(?!https?:)([^"?]+)(?:\?v=[^"]*)?"/g, `$1$2?v=${version}"`));
