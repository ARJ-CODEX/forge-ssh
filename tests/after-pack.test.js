'use strict';
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const afterPack = require('../scripts/after-pack.js').default;
const mode = (p) => fs.statSync(p).mode & 0o7777;
test('after-pack: chrome-sandbox keeps setuid 4755, dirs/exec 755, data 644', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-pack-'));
  try {
    const sub = path.join(dir, 'resources'); fs.mkdirSync(sub);
    const sandbox = path.join(dir, 'chrome-sandbox');
    const exe = path.join(dir, 'app-binary');
    const data = path.join(sub, 'data.txt');
    fs.writeFileSync(sandbox, 'x'); fs.writeFileSync(exe, 'x'); fs.writeFileSync(data, 'x');
    fs.chmodSync(dir, 0o770); fs.chmodSync(sub, 0o770);
    fs.chmodSync(sandbox, 0o755); fs.chmodSync(exe, 0o770); fs.chmodSync(data, 0o660);
    await afterPack({ appOutDir: dir });
    assert.strictEqual(mode(sandbox), 0o4755, 'chrome-sandbox setuid');
    assert.strictEqual(mode(dir), 0o755, 'root dir');
    assert.strictEqual(mode(sub), 0o755, 'subdir');
    assert.strictEqual(mode(exe), 0o755, 'executable');
    assert.strictEqual(mode(data), 0o644, 'data file');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
