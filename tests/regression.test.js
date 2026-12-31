'use strict';
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const core = require('../src/core.js');
const root = path.join(__dirname, '..'); const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
test('delete removes only first duplicate Host block', () => {
  const doc = core.parseConfig('Host web\n    HostName a\nHost web\n    HostName b\n');
  assert.ok(core.deleteHost(doc, 'web').ok);
  assert.match(core.serialize(doc), /HostName b/);
  assert.ok(!/HostName a/.test(core.serialize(doc)));
});
test('new host inserted before Host * defaults and Match', () => {
  const doc = core.parseConfig('Host *\n    User def\nMatch user x\n    ForwardAgent no\n');
  core.addHost(doc, 'new'); core.setOption(doc, 'new', 'User', 'alice');
  const s = core.serialize(doc);
  assert.ok(s.indexOf('Host new') < s.indexOf('Host *'), s);
});
test('password line variants, option allowlist, value validation', () => {
  assert.ok(core.hasPasswordLine('Host x\n    Password=secret\n'));
  assert.ok(core.hasPasswordLine('  password secret'));
  assert.ok(core.hasPasswordLine('    PasswordAuthentication yes'));
  assert.ok(!core.hasPasswordLine('    PasswordAuthentication no'));
  const doc = core.parseConfig('Host web\n    HostName a\n');
  assert.ok(core.setOption(doc, 'web', 'ProxyCommand', 'evil').error);
  assert.ok(core.validateOption('StrictHostKeyChecking', 'maybe'));
  assert.ok(core.validateOption('HostName', '-oProxyCommand=evil'));
  assert.ok(core.validateOption('ProxyJump', 'a b'));
  assert.strictEqual(core.summarize(core.parseConfig('Match exec "true"\n    User x\n')).matchExec, 1);
});
test('packaging/license/nav/no unused file IPC', () => {
  assert.strictEqual(JSON.parse(read('package.json')).build.afterPack, 'scripts/after-pack.js');
  assert.ok(!/Pro license/.test(read('LICENSE')));
  assert.match(read('main.js'), /url !== INDEX_URL/);
  assert.ok(!/app:save-text|app:open-text/.test(read('main.js')));
});
test('mixed-case keys and values survive a plain form save (B1)', () => {
  // Simulate the renderer plain-Save path: fill every form field from
  // getOption + canonicalFormValue, then applyEditor's setOption per field.
  const FIELDS = ['HostName', 'User', 'Port', 'IdentityFile', 'ProxyJump',
    'ForwardAgent', 'ServerAliveInterval', 'ConnectTimeout',
    'StrictHostKeyChecking', 'IdentitiesOnly'];
  const cases = [
    // Reviewer's exact examples: non-listed key casing, lowercase values.
    'Host web\n    hostname example.com\n    stricthostkeychecking no\n    Forwardagent yes\n    identitiesonly yes\n',
    // Value casing a <select> would silently clear to '' before the fix.
    'Host web\n    HostName example.com\n    StrictHostKeyChecking NO\n    ForwardAgent YES\n    IdentitiesOnly Yes\n',
    // Valid values that had no <option> at all before the fix.
    'Host web\n    HostName example.com\n    stricthostkeychecking=ask\n    ForwardAgent Confirm\n    IDENTITIESONLY\task\n',
    'Host web\n    HostName example.com\n    StrictHostKeyChecking off\n    IdentitiesOnly confirm\n',
    'Host web\n    HostName example.com\n    StrictHostKeyChecking Accept-New\n',
    // ForwardAgent agent-socket path form.
    'Host web\n    HostName example.com\n    forwardagent ~/.ssh/agent.sock\n',
  ];
  for (const text of cases) {
    const doc = core.parseConfig(text);
    const section = core.findHost(doc, 'web');
    for (const k of FIELDS) {
      const v = core.canonicalFormValue(k, core.getOption(section, k) || '');
      assert.strictEqual(core.validateOption(k, v), null, k + '=' + v);
      assert.ok(core.setOption(doc, 'web', k, v).ok, k);
    }
    const out = core.serialize(doc);
    for (const k of ['StrictHostKeyChecking', 'ForwardAgent', 'IdentitiesOnly']) {
      const before = core.getOption(core.findHost(core.parseConfig(text), 'web'), k);
      if (before == null) continue;
      const after = core.getOption(core.findHost(doc, 'web'), k);
      assert.ok(after != null, k + ' silently deleted from: ' + text + ' -> ' + out);
      assert.strictEqual(after.toLowerCase(), before.toLowerCase(), k);
      assert.match(out, new RegExp('^    ' + k + ' ', 'm'), k + ' canonical line');
    }
  }
  // Canonicalisation itself: known enum values fold, others pass through.
  assert.strictEqual(core.canonicalFormValue('ForwardAgent', 'YES'), 'yes');
  assert.strictEqual(core.canonicalFormValue('stricthostkeychecking', 'Accept-New'), 'accept-new');
  assert.strictEqual(core.canonicalFormValue('ForwardAgent', '~/.ssh/agent.sock'), '~/.ssh/agent.sock');
  assert.strictEqual(core.canonicalFormValue('HostName', 'Example.COM'), 'Example.COM');
  assert.strictEqual(core.canonicalFormValue('IdentitiesOnly', ''), '');
});
test('every enumerated value has a select option; no number inputs to drop values', () => {
  const html = read('src/index.html');
  const renderer = read('src/renderer.js');
  for (const [key, values] of [['ForwardAgent', core.ENUM_VALUES.forwardagent],
    ['StrictHostKeyChecking', core.ENUM_VALUES.stricthostkeychecking],
    ['IdentitiesOnly', core.ENUM_VALUES.identitiesonly]]) {
    const m = html.match(new RegExp('<select id="f' + key + '">([\\s\\S]*?)</select>'));
    assert.ok(m, key + ' select exists');
    for (const v of values) assert.ok(m[1].includes('<option>' + v + '</option>'),
      key + ' option ' + v);
  }
  // Unlisted values are preserved as a dynamic "(current)" option, and
  // numeric fields are text inputs so an unrepresentable existing value is
  // shown and validated instead of silently cleared to '' and deleted.
  assert.match(renderer, /canonicalFormValue/);
  assert.match(renderer, /data-preserved|dataset\.preserved/);
  assert.ok(!/type="number"/.test(html));
});
test('password-auth guard is case-insensitive in raw text (N10)', () => {
  for (const t of [
    '    PasswordAuthentication yes',
    '    passwordauthentication=YES',
    '    PASSWORDAUTHENTICATION\tYes',
    '    KbdInteractiveAuthentication yes',
    '    challengeresponseauthentication = yes',
    '    PreferredAuthentications PASSWORD,publickey',
    '    preferredauthentications publickey,keyboard-interactive',
    '    AuthenticationMethods password',
    '    PASSWORD secret',
    '    PaSsWoRd=secret',
    '    password',
  ]) assert.ok(core.hasPasswordLine('Host web\n' + t + '\n'), t);
  for (const t of [
    '    PasswordAuthentication no',
    '    passwordauthentication=NO',
    '    PreferredAuthentications publickey',
    '    # PasswordAuthentication yes',
    '    PubkeyAuthentication yes',
  ]) assert.ok(!core.hasPasswordLine('Host web\n' + t + '\n'), t);
  // Both entry points use the same guard: raw Apply and main-process save.
  assert.match(read('src/renderer.js'), /hasPasswordLine\(text\)/);
  assert.match(read('main.js'), /hasPasswordLine\(p\.text\)/);
});
