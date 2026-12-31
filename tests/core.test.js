'use strict';
const test = require('node:test');
const assert = require('node:assert');
const core = require('../src/core.js');
const SAMPLE = [
  '# my config',
  'Include ~/.ssh/config.d/*',
  '',
  'Host web prod-web',
  '    HostName example.com',
  '    User deploy',
  '    Port 2222',
  '    Port 22',
  '',
  'Host *',
  '    ServerAliveInterval 60',
  '',
  'Match user deploy',
  '    ForwardAgent no',
  '',
].join('\n');
test('parse and serialize round-trips comments, Include and Match', () => {
  const doc = core.parseConfig(SAMPLE);
  assert.strictEqual(core.serialize(doc), SAMPLE);
  const s = core.summarize(doc);
  assert.strictEqual(s.hosts, 2);
  assert.strictEqual(s.wildcard, 1);
  assert.strictEqual(s.matchBlocks, 1);
  assert.strictEqual(s.includes, 1);
});
test('listHosts and first-value-wins like ssh', () => {
  const doc = core.parseConfig(SAMPLE);
  const hosts = core.listHosts(doc);
  assert.strictEqual(hosts[0].name, 'web');
  assert.strictEqual(hosts[0].port, '2222');
  assert.deepStrictEqual(core.duplicateKeys(core.findHost(doc, 'web')), ['Port']);
});
test('equals syntax and case-insensitive keys', () => {
  const doc = core.parseConfig('Host a\n    hostname=Example.COM\n    USER = bob\n');
  assert.strictEqual(core.getOption(core.findHost(doc, 'a'), 'HostName'), 'Example.COM');
  assert.strictEqual(core.getOption(core.findHost(doc, 'a'), 'User'), 'bob');
});
test('setOption edits first, removes duplicates, empty removes', () => {
  const doc = core.parseConfig(SAMPLE);
  assert.ok(core.setOption(doc, 'web', 'Port', '2200').ok);
  const text = core.serialize(doc);
  assert.strictEqual((text.match(/Port /g) || []).length, 1);
  assert.ok(text.includes('Port 2200'));
  assert.ok(text.includes('Match user deploy'));
  assert.ok(core.setOption(doc, 'web', 'User', '').ok);
  assert.strictEqual(core.getOption(core.findHost(doc, 'web'), 'User'), null);
});
test('validation: alias, port, password ban, injection', () => {
  assert.ok(core.validateAlias('-oProxyCommand=evil'));
  assert.ok(core.validateAlias('a b'));
  assert.strictEqual(core.validateAlias('web-1.example'), null);
  assert.ok(core.validateOption('Port', '99999'));
  assert.ok(core.validateOption('Password', 'hunter2'));
  assert.ok(core.validateOption('HostName', 'a.com\nProxyCommand evil'));
  const doc = core.parseConfig(SAMPLE);
  assert.ok(core.setOption(doc, 'web', 'HostName', 'x\nProxyCommand evil').error);
});
test('add, rename, duplicate, delete hosts', () => {
  const doc = core.parseConfig(SAMPLE);
  assert.ok(core.addHost(doc, 'db').ok);
  assert.ok(core.addHost(doc, 'db').error);
  assert.ok(core.setOption(doc, 'db', 'HostName', 'db.internal').ok);
  assert.ok(core.renameHost(doc, 'db', 'database').ok);
  assert.ok(core.renameHost(doc, 'database', 'web').error);
  assert.ok(core.duplicateHost(doc, 'database', 'database-2').ok);
  assert.strictEqual(core.getOption(core.findHost(doc, 'database-2'), 'HostName'), 'db.internal');
  assert.ok(core.deleteHost(doc, 'database-2').ok);
  assert.ok(core.deleteHost(doc, 'nope').error);
});
test('ssh command quoting and effective parse', () => {
  assert.strictEqual(core.buildSshCommand({ name: 'web' }).command, 'ssh web');
  assert.ok(core.buildSshCommand({ name: 'a; rm -rf /' }).error);
  const eff = core.parseEffective('hostname example.com\nuser deploy\nport 2222\n' +
    'identityfile ~/.ssh/id_ed25519\nunknownkey x\n');
  assert.deepStrictEqual(eff, { hostname: 'example.com', user: 'deploy', port: '2222',
    identityfile: '~/.ssh/id_ed25519' });
});
