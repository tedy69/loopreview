import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const filename = process.argv[2];
assert.ok(filename, 'Pass an npm tarball to inspect.');
assert.ok(statSync(filename).size < 1_000_000, 'Compressed tarball exceeds its size budget.');
const bytes = readFileSync(filename);
const tar = gunzipSync(bytes, { maxOutputLength: 2_000_000 });
const files = new Map();
const allowed =
  /^(?:package\/(?:package\.json|npm-shrinkwrap\.json|README\.md|LICENSE|SECURITY\.md|CHANGELOG\.md)|package\/docs\/(?:architecture|openloops-integration|release)\.md|package\/dist\/[a-z-]+\.(?:js|d\.ts))$/;
for (let offset = 0; offset < tar.length; ) {
  const header = tar.subarray(offset, offset + 512);
  assert.equal(header.length, 512);
  if (header.every((byte) => byte === 0)) break;
  const field = (start, length) =>
    header
      .subarray(start, start + length)
      .toString('utf8')
      .split('\0')[0]
      .trim();
  const path = field(0, 100);
  const mode = Number.parseInt(field(100, 8), 8);
  const size = Number.parseInt(field(124, 12), 8);
  assert.ok(
    allowed.test(path) && !files.has(path),
    `Unexpected or duplicate packed member: ${path}`,
  );
  assert.ok(
    [0, 48].includes(header[156]) && size >= 0 && offset + 512 + size <= tar.length,
    'Unsafe archive member.',
  );
  files.set(path, { mode, content: tar.subarray(offset + 512, offset + 512 + size) });
  offset += 512 + Math.ceil(size / 512) * 512;
}

const text = (path) => files.get(`package/${path}`)?.content.toString('utf8');
const pkg = JSON.parse(text('package.json'));
const lock = JSON.parse(text('npm-shrinkwrap.json'));
assert.equal(pkg.name, '@tedy69/loopreview');
assert.equal(pkg.type, 'module');
assert.equal(pkg.dependencies.openloops, '0.27.0');
assert.equal(pkg.dependencies.nanosaas, '0.15.0');
assert.ok(
  !Object.keys(pkg.scripts ?? {}).some((name) =>
    /^(?:preinstall|install|postinstall|prepare|prepack)$/.test(name),
  ),
);
assert.ok(files.has(`package/${pkg.exports['.'].types.slice(2)}`));
assert.ok(files.has(`package/${pkg.exports['.'].import.slice(2)}`));
assert.ok(text(pkg.bin.loopreview).startsWith('#!/usr/bin/env node\n'));
assert.ok(files.get(`package/${pkg.bin.loopreview}`).mode & 0o100);
assert.equal(lock.packages['node_modules/openloops'].version, '0.27.0');
assert.equal(lock.packages['node_modules/nanosaas'].version, '0.15.0');
assert.equal(lock.packages['node_modules/@earendil-works/pi-ai'].version, '1.7.0');
assert.equal(lock.packages['node_modules/@modelcontextprotocol/sdk'].version, '1.32.2');
assert.ok(!Object.values(lock.packages).some((dependency) => dependency.dev));
console.log(
  JSON.stringify({
    name: pkg.name,
    version: pkg.version,
    files: files.size,
    compressedBytes: bytes.length,
    unpackedBytes: [...files.values()].reduce((sum, file) => sum + file.content.length, 0),
    sha512: createHash('sha512').update(bytes).digest('hex'),
  }),
);
