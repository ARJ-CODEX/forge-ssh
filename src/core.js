'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SshCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const EDITABLE_KEYS = ['HostName', 'User', 'Port', 'IdentityFile', 'ProxyJump',
    'ForwardAgent', 'ServerAliveInterval', 'ConnectTimeout', 'StrictHostKeyChecking',
    'PreferredAuthentications', 'IdentitiesOnly', 'LocalForward', 'RemoteForward'];
  // SSH config keywords and these enumerated values are case-insensitive.
  // The form's <select> options are lowercase, so a value read from the file
  // must be canonicalised before it is assigned to a select: assigning a
  // non-matching value (e.g. 'YES') silently clears the select to '', and a
  // plain Save would then delete the existing line without any warning.
  const ENUM_VALUES = {
    forwardagent: ['yes', 'no', 'ask', 'confirm'],
    stricthostkeychecking: ['yes', 'no', 'ask', 'accept-new', 'off'],
    identitiesonly: ['yes', 'no', 'ask', 'confirm'],
  };
  function canonicalFormValue(key, value) {
    const v = String(value == null ? '' : value).trim();
    const allowed = ENUM_VALUES[String(key || '').toLowerCase()];
    if (allowed && allowed.includes(v.toLowerCase())) return v.toLowerCase();
    return v;
  }
  function parseLine(raw) {
    const trimmed = raw.trim();
    if (!trimmed) return { raw, kind: 'blank' };
    if (trimmed.startsWith('#')) return { raw, kind: 'comment' };
    const m = trimmed.match(/^([A-Za-z][A-Za-z0-9]*)\s*(?:=\s*|\s+)(.*)$/) ||
              trimmed.match(/^([A-Za-z][A-Za-z0-9]*)$/);
    if (!m) return { raw, kind: 'other' };
    return { raw, kind: 'option', key: m[1], value: (m[2] || '').trim() };
  }
  function parseConfig(text) {
    const src = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    const lines = src.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const sections = [{ type: 'global', name: '', patterns: [], header: null, lines: [] }];
    let current = sections[0];
    for (const raw of lines) {
      const line = parseLine(raw);
      if (line.kind === 'option' && /^host$/i.test(line.key)) {
        current = { type: 'host', name: line.value.split(/\s+/)[0] || '',
                    patterns: line.value.split(/\s+/).filter(Boolean),
                    header: raw, lines: [] };
        sections.push(current);
      } else if (line.kind === 'option' && /^match$/i.test(line.key)) {
        current = { type: 'match', name: line.value, patterns: [],
                    header: raw, lines: [] };
        sections.push(current);
      } else {
        current.lines.push(line);
      }
    }
    return { sections };
  }
  function serialize(doc) {
    const out = [];
    for (const s of doc.sections) {
      if (s.header != null) out.push(s.header);
      for (const l of s.lines) out.push(l.raw);
    }
    return out.join('\n') + '\n';
  }
  function listHosts(doc) {
    return doc.sections.filter((s) => s.type === 'host').map((s) => ({
      name: s.name, patterns: s.patterns.slice(),
      wildcard: /[*?!]/.test(s.name),
      hostname: getOption(s, 'HostName') || '',
      user: getOption(s, 'User') || '',
      port: getOption(s, 'Port') || '',
    }));
  }
  function findHost(doc, name) {
    return doc.sections.find((s) => s.type === 'host' && s.name === name) || null;
  }
  function getOption(section, key) {
    if (!section) return null;
    const line = section.lines.find((l) => l.kind === 'option' &&
      l.key.toLowerCase() === key.toLowerCase());
    return line ? line.value : null;
  }
  function duplicateKeys(section) {
    const seen = new Map(); const dups = [];
    for (const l of section.lines) {
      if (l.kind !== 'option') continue;
      const k = l.key.toLowerCase();
      if (seen.has(k) && !dups.includes(l.key)) dups.push(l.key);
      seen.set(k, true);
    }
    return dups;
  }
  function validateAlias(alias) {
    const a = String(alias || '').trim();
    if (!a) return 'Alias is required.';
    if (a.length > 64) return 'Alias is too long.';
    if (!/^[A-Za-z0-9._-]+$/.test(a)) return 'Alias may use letters, digits, dot, dash and underscore only.';
    if (/^-/.test(a)) return 'Alias must not start with a dash.';
    return null;
  }
  function validateOption(key, value) {
    const v = String(value == null ? '' : value).trim();
    if (/password/i.test(key)) return 'Passwords are never stored in SSH config.';
    if (/[\n\r\0]/.test(v)) return 'Value must be a single line.';
    if (!v) return null;
    if (/^port$/i.test(key)) {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 65535) return 'Port must be 1–65535.';
    }
    if (/^hostname$/i.test(key) && (/\s/.test(v) || v.startsWith('-')))
      return 'HostName must not contain spaces or start with a dash.';
    if (/^proxyjump$/i.test(key) && (/\s/.test(v) || v.startsWith('-')))
      return 'ProxyJump must be a single host or user@host, without spaces.';
    if (/^stricthostkeychecking$/i.test(key) &&
        !/^(yes|no|ask|accept-new|off)$/i.test(v))
      return 'Use yes, no, ask, accept-new or off.';
    if (/^user$/i.test(key) && !/^[A-Za-z0-9._-]+$/.test(v)) return 'Invalid user name.';
    if (/^forwardagent$/i.test(key) &&
        !/^(yes|no|ask|confirm)$/i.test(v) && !/^[~/][^\s]*$/.test(v))
      return 'Use yes, no, ask, confirm or an agent socket path.';
    if (/^identitiesonly$/i.test(key) &&
        !/^(yes|no|ask|confirm)$/i.test(v)) return 'Use yes, no, ask or confirm.';
    if (/^(serveraliveinterval|connecttimeout)$/i.test(key) &&
        !/^\d+$/.test(v)) return 'Must be a whole number of seconds.';
    return null;
  }
  function setOption(doc, hostName, key, value) {
    if (!EDITABLE_KEYS.some((k) => k.toLowerCase() === String(key).toLowerCase()))
      return { error: 'Option is not editable here: ' + key };
    const section = findHost(doc, hostName);
    if (!section) return { error: 'Host not found: ' + hostName };
    const err = validateOption(key, value);
    if (err) return { error: err };
    const v = String(value == null ? '' : value).trim();
    const idxs = section.lines
      .map((l, i) => (l.kind === 'option' && l.key.toLowerCase() === key.toLowerCase() ? i : -1))
      .filter((i) => i >= 0);
    if (!v) {
      section.lines = section.lines.filter((_, i) => !idxs.includes(i));
      return { ok: true, removed: idxs.length };
    }
    const rendered = '    ' + key + ' ' + v;
    if (idxs.length) {
      section.lines[idxs[0]] = parseLine(rendered);
      // ssh uses the first value; drop later duplicates so the edit is real.
      section.lines = section.lines.filter((_, i) => i === idxs[0] || !idxs.includes(i));
    } else {
      section.lines.push(parseLine(rendered));
    }
    return { ok: true };
  }
  function addHost(doc, alias) {
    const err = validateAlias(alias);
    if (err) return { error: err };
    if (findHost(doc, alias.trim())) return { error: 'A host with that alias already exists.' };
    const section = { type: 'host', name: alias.trim(), patterns: [alias.trim()],
                      header: 'Host ' + alias.trim(), lines: [] };
    // Insert before the first pattern host (Host *) or Match block: ssh uses
    // the first value obtained, so a host appended after Host * defaults
    // would silently inherit them over its own settings.
    const at = doc.sections.findIndex((s) => s.type === 'match' ||
      (s.type === 'host' && s.patterns.some((p) => /[*?]/.test(p))));
    if (at >= 0) doc.sections.splice(at, 0, section); else doc.sections.push(section);
    return { ok: true, section };
  }
  function renameHost(doc, oldName, newName) {
    const err = validateAlias(newName);
    if (err) return { error: err };
    const section = findHost(doc, oldName);
    if (!section) return { error: 'Host not found.' };
    if (newName.trim() !== oldName && findHost(doc, newName.trim()))
      return { error: 'A host with that alias already exists.' };
    section.patterns = section.patterns.map((p) => (p === oldName ? newName.trim() : p));
    section.name = newName.trim();
    section.header = 'Host ' + section.patterns.join(' ');
    return { ok: true };
  }
  function deleteHost(doc, name) {
    // Remove only the first matching block: duplicate Host blocks are legal
    // and deleting one must not silently delete the others.
    const idx = doc.sections.findIndex((s) => s.type === 'host' && s.name === name);
    if (idx < 0) return { error: 'Host not found.' };
    doc.sections.splice(idx, 1);
    return { ok: true };
  }
  function hasPasswordLine(text) {
    const t = String(text || '');
    // A stored password, in any casing and with space, tab, '=' or no value.
    if (/^\s*password(?:\s*=|\s+|$)/im.test(t)) return true;
    // Lines that switch password-style authentication on (key-based only).
    // Keywords and values are case-insensitive in ssh_config, so the guard
    // must be too: 'passwordauthentication=YES' is the same directive.
    if (/^\s*(?:passwordauthentication|kbdinteractiveauthentication|challengeresponseauthentication)\s*(?:=\s*|\s+)(?:yes|true)\b/im.test(t))
      return true;
    // PreferredAuthentications / AuthenticationMethods naming a password
    // method, in any casing, e.g. 'PreferredAuthentications PASSWORD,publickey'.
    const listRe = /^\s*(?:preferredauthentications|authenticationmethods)\s*(?:=\s*|\s+)(.+)$/gim;
    let m;
    while ((m = listRe.exec(t)) !== null) {
      const tokens = m[1].toLowerCase().split(/[\s,]+/).filter(Boolean);
      if (tokens.includes('password') || tokens.includes('keyboard-interactive'))
        return true;
    }
    return false;
  }
  function duplicateHost(doc, name, newName) {
    const src = findHost(doc, name);
    if (!src) return { error: 'Host not found.' };
    const added = addHost(doc, newName);
    if (added.error) return added;
    added.section.lines = src.lines.map((l) => ({ ...l }));
    return { ok: true };
  }
  function shellQuote(s) {
    const v = String(s);
    return /^[A-Za-z0-9_@%+=:,./-]+$/.test(v) ? v : "'" + v.replace(/'/g, "'\\''") + "'";
  }
  function buildSshCommand(host) {
    const err = validateAlias(host && host.name);
    if (err) return { error: err };
    return { ok: true, command: 'ssh ' + shellQuote(host.name.trim()) };
  }
  function parseEffective(output) {
    const wanted = ['hostname', 'user', 'port', 'identityfile', 'proxyjump',
      'forwardagent', 'stricthostkeychecking', 'connecttimeout', 'serveraliveinterval'];
    const found = {};
    for (const line of String(output || '').split('\n')) {
      const m = line.trim().match(/^([a-z]+)\s+(.*)$/);
      if (m && wanted.includes(m[1]) && !(m[1] in found)) found[m[1]] = m[2].trim();
    }
    return found;
  }
  function summarize(doc) {
    const hosts = listHosts(doc);
    return {
      hosts: hosts.length,
      wildcard: hosts.filter((h) => h.wildcard).length,
      matchBlocks: doc.sections.filter((s) => s.type === 'match').length,
      includes: doc.sections.reduce((a, s) => a + s.lines.filter(
        (l) => l.kind === 'option' && /^include$/i.test(l.key)).length, 0),
      matchExec: doc.sections.filter((s) => s.type === 'match' &&
        /^match\s+exec\b/i.test(s.header || '')).length,
    };
  }
  return { EDITABLE_KEYS, ENUM_VALUES, canonicalFormValue, parseLine, parseConfig, serialize, listHosts, findHost,
           getOption, duplicateKeys, validateAlias, validateOption, setOption,
           addHost, renameHost, deleteHost, duplicateHost, hasPasswordLine, buildSshCommand,
           shellQuote, parseEffective, summarize };
});
