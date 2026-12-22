// Run by the deploy after the last build step: writes the SHA-256 of every file
// of the release into service-worker.js, which refuses to keep anything else.
// Not for local use; the repository keeps `HASHES = null`.
//
//   node scripts/hash-release.js [folder]     default: public
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const dir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'public'));
const sw = path.join(dir, 'service-worker.js');
const source = fs.readFileSync(sw, 'utf8');

// The worker's own list, so there is no second one to forget.
const worker = { addEventListener() {}, location: { hostname: '' } };
const files = new Function('self', source + '\nreturn PRECACHE;')(worker)
  .filter((url) => url !== './').map((url) => url.split('?')[0]);
const hashes = Object.fromEntries(files.map((f) =>
  [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex')]));

const result = source.replace(/^const HASHES = .*;$/m, `const HASHES = ${JSON.stringify(hashes)};`);
if (result === source) throw new Error('no HASHES line in service-worker.js');
fs.writeFileSync(sw, result);
console.log(`hashed ${files.length} files`);
