'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
test('index: CSP, guide view, six A.R.J links, copyright, no By A.R.J', () => {
  const html = read('src/index.html');
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /script-src 'self'/);
  assert.match(html, /id="view-guide"/);
  assert.strictEqual((html.match(/arj-links/g) || []).length, 2);
  assert.strictEqual((html.match(/https:\/\/github\.com\/ARJ-CODEX/g) || []).length, 2);
  assert.strictEqual((html.match(/arj-apps\.pages\.dev/g) || []).length, 2);
  assert.strictEqual((html.match(/arj-donate\.pages\.dev/g) || []).length, 2);
  assert.strictEqual((html.match(/© A\.R\.J/g) || []).length, 2);
  assert.ok(!/By A\.R\.J/.test(html));
  assert.ok(!/<script(?![^>]*src=)/.test(html), 'no inline scripts');
});
test('main: isolation, navigation guard, external allowlist', () => {
  const main = read('main.js');
  assert.match(main, /contextIsolation: true/);
  assert.match(main, /nodeIntegration: false/);
  assert.match(main, /sandbox: true/);
  assert.match(main, /will-navigate/);
  assert.match(main, /setWindowOpenHandler/);
});
test('package: version, linux targets, proprietary license', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.version, '1.0.0');
  assert.deepStrictEqual(pkg.build.linux.target, ['AppImage', 'deb']);
  assert.match(read('LICENSE'), /A\.R\.J Proprietary License/);
  assert.ok(fs.existsSync(path.join(root, 'GUIDE.md')));
  for (const s of [512, 256, 128, 64, 48]) {
    assert.ok(fs.statSync(path.join(root, 'assets', 'icon-' + s + '.png')).size > 500);
  }
});
