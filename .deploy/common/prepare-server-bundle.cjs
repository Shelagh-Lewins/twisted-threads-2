const fs = require('node:fs');
const path = require('node:path');
const { argv } = require('node:process');
const assert = require('node:assert/strict');

const serverDir = argv[2];
const manifestPath = path.join(serverDir, 'package.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const shrinkwrapPath = require.resolve('./server-npm-shrinkwrap.json');
const shrinkwrap = require(shrinkwrapPath);

// Review these pins and regenerate the server shrinkwrap when Meteor changes
// the generated manifest or supplies its own fixes.
const updates = {
  'node-gyp': ['10.2.0', '13.2.0'],
  semver: ['7.6.3', '7.8.6'],
  underscore: ['1.13.7', '1.13.9'],
};
for (const [name, [original, patched]] of Object.entries(updates)) {
  assert.equal(manifest.dependencies[name], original, `Review the generated ${name} pin`);
  manifest.dependencies[name] = patched;
}
assert.equal(manifest.dependencies['@mapbox/node-pre-gyp'], '2.0.3',
  'Review the generated @mapbox/node-pre-gyp pin');
manifest.overrides = {
  'node-gyp': { tar: '8.2.3' },
  '@mapbox/node-pre-gyp': { tar: '8.2.3' },
};

const lockedRoot = shrinkwrap.packages[''];
assert.deepEqual(manifest.dependencies, lockedRoot.dependencies, 'Review server dependencies');
assert.deepEqual(manifest.devDependencies, lockedRoot.devDependencies, 'Review server dev dependencies');

// Meteor may emit read-only files. Replace them inside the build directory.
fs.writeFileSync(`${manifestPath}.new`, `${JSON.stringify(manifest, null, 2)}\n`);
fs.renameSync(`${manifestPath}.new`, manifestPath);
const bundledShrinkwrap = path.join(serverDir, 'npm-shrinkwrap.json');
fs.copyFileSync(shrinkwrapPath, `${bundledShrinkwrap}.new`);
fs.renameSync(`${bundledShrinkwrap}.new`, bundledShrinkwrap);
