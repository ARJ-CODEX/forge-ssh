'use strict';
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
let toastTimer = null;
function toast(msg) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3600);
}
function confirmDialog(title, message, confirmLabel) {
  return new Promise((resolve) => {
    const back = document.createElement('div'); back.className = 'modal-back';
    back.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><h3></h3><p></p>' +
      '<div class="row"><button class="btn btn-ghost" data-a="cancel">Cancel</button>' +
      '<button class="btn" data-a="ok"></button></div></div>';
    back.querySelector('h3').textContent = title;
    back.querySelector('p').textContent = message;
    back.querySelector('[data-a="ok"]').textContent = confirmLabel || 'Confirm';
    const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', (e) => {
      if (e.target === back) done(false);
      const a = e.target.getAttribute && e.target.getAttribute('data-a');
      if (a === 'ok') done(true); if (a === 'cancel') done(false);
    });
    document.body.appendChild(back);
    back.querySelector('[data-a="cancel"]').focus();
  });
}

function promptDialog(title, label, initial) {
  return new Promise((resolve) => {
    const back = document.createElement('div'); back.className = 'modal-back';
    back.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><h3></h3>' +
      '<label><span></span><input></label>' +
      '<div class="row"><button class="btn btn-ghost" data-a="cancel">Cancel</button>' +
      '<button class="btn" data-a="ok">OK</button></div></div>';
    back.querySelector('h3').textContent = title;
    back.querySelector('label span').textContent = label;
    const input = back.querySelector('input');
    input.value = initial || '';
    const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') done(null); if (e.key === 'Enter') done(input.value); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', (e) => {
      if (e.target === back) done(null);
      const a = e.target.getAttribute && e.target.getAttribute('data-a');
      if (a === 'ok') done(input.value); if (a === 'cancel') done(null);
    });
    document.body.appendChild(back);
    input.focus(); input.select();
  });
}
function showView(name) {
  $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === 'view-' + name));
  $$('.nav-item').forEach((n) => n.classList.toggle('is-active', n.dataset.view === name));
  closeDrawer();
  $('#main').scrollTop = 0;
}
function closeDrawer() {
  $('#drawer').classList.remove('is-open'); $('#backdrop').hidden = true;
  $('#menuBtn').setAttribute('aria-expanded', 'false');
}
document.addEventListener('DOMContentLoaded', () => {
  $('#menuBtn').addEventListener('click', () => {
    const open = $('#drawer').classList.toggle('is-open');
    $('#backdrop').hidden = !open;
    $('#menuBtn').setAttribute('aria-expanded', String(open));
  });
  $('#drawerClose').addEventListener('click', closeDrawer);
  $('#backdrop').addEventListener('click', closeDrawer);
  $$('.nav-item').forEach((n) => n.addEventListener('click', () => showView(n.dataset.view)));
  $$('.arj-links a').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault(); window.appApi.openExternal(a.href);
  }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
  if (typeof initApp === 'function') initApp();
});


const Core = window.SshCore;
let doc = null;
let configPath = '';
let loadedHash = '';
let selected = null;
let dirty = false;
const FIELDS = ['HostName', 'User', 'Port', 'IdentityFile', 'ProxyJump', 'ForwardAgent',
  'ServerAliveInterval', 'ConnectTimeout', 'StrictHostKeyChecking', 'IdentitiesOnly'];
function setDirty(v) {
  dirty = v;
  $('#dirtyLine').textContent = dirty
    ? 'Unsaved changes — Save config writes a timestamped backup first.'
    : 'Saved. A backup is written before every save.';
  $('#rawText').value = doc ? Core.serialize(doc) : '';
}
function renderHosts() {
  const q = $('#search').value.trim().toLowerCase();
  const hosts = Core.listHosts(doc).filter((h) =>
    !q || (h.name + ' ' + h.hostname + ' ' + h.user).toLowerCase().includes(q));
  $('#hostList').innerHTML = hosts.length ? hosts.map((h) =>
    '<div class="card"><div class="row"><span class="grow"><strong>' + esc(h.name) +
    '</strong>' + (h.wildcard ? ' <span class="badge">pattern</span>' : '') +
    '<br><span class="muted small">' + esc(h.user ? h.user + '@' : '') +
    esc(h.hostname || '(no HostName)') + (h.port ? ':' + esc(h.port) : '') + '</span></span>' +
    '<button class="btn ' + (selected === h.name ? '' : 'btn-ghost') +
    '" data-host="' + esc(h.name) + '">Edit</button></div></div>'
  ).join('') : '<div class="card"><p class="muted">No hosts found. Add one to get started.</p></div>';
  $$('#hostList [data-host]').forEach((b) =>
    b.addEventListener('click', () => selectHost(b.dataset.host)));
}
function setFieldValue(key, value) {
  const el = $('#f' + key);
  // Canonicalise enumerated values ('YES' -> 'yes'): assigning a value with
  // no matching <option> silently clears a select to '', and the next plain
  // Save would delete the existing config line with a success toast.
  const v = Core.canonicalFormValue(key, value || '');
  if (el.tagName === 'SELECT') {
    $$('option[data-preserved]', el).forEach((o) => o.remove());
    if (v && !Array.from(el.options).some((o) => o.value === v)) {
      // A value the form does not list (e.g. a ForwardAgent socket path, or
      // an unrecognised value) is kept as its own option so it round-trips
      // unchanged instead of being silently dropped; validation on Apply
      // still reports genuinely invalid values instead of deleting them.
      const opt = document.createElement('option');
      opt.value = v; opt.textContent = v + ' (current)';
      opt.dataset.preserved = '1';
      el.appendChild(opt);
    }
  }
  el.value = v;
}
function selectHost(name) {
  selected = name;
  const section = Core.findHost(doc, name);
  $('#editorTitle').textContent = 'Host ' + name;
  $('#fAlias').value = name;
  FIELDS.forEach((k) => setFieldValue(k, Core.getOption(section, k) || ''));
  const dups = Core.duplicateKeys(section);
  $('#dupWarning').textContent = dups.length
    ? 'Duplicate option(s): ' + dups.join(', ') +
      ' — ssh uses the first value; applying changes removes later duplicates of edited keys.'
    : '';
  $('#effectiveOut').hidden = true;
  renderHosts();
}
async function load(pick) {
  if (dirty && !await confirmDialog('Discard unsaved changes?',
    'Reloading will lose edits that were not saved.', 'Discard')) return;
  const r = pick ? await window.appApi.sshPick() : await window.appApi.sshLoad();
  if (r.canceled) return;
  if (!r.ok) { toast(r.error || 'Could not load config.'); return; }
  doc = Core.parseConfig(r.text);
  configPath = r.path; loadedHash = r.hash;
  const s = Core.summarize(doc);
  $('#configInfo').textContent = configPath + ' · ' + s.hosts + ' host(s)' +
    (s.wildcard ? ', ' + s.wildcard + ' pattern(s)' : '') +
    (s.matchBlocks ? ', ' + s.matchBlocks + ' Match block(s) preserved' : '') +
    (s.includes ? ', ' + s.includes + ' Include line(s) preserved (not followed)' : '') +
    (s.matchExec ? ', WARNING: ' + s.matchExec + ' Match exec block(s) — ssh runs these commands' : '') +
    (r.exists ? '' : ' · file does not exist yet, saving will create it');
  selected = null;
  const first = Core.listHosts(doc)[0];
  setDirty(false);
  renderHosts();
  if (first) selectHost(first.name);
}
function applyEditor() {
  if (!selected) { toast('Select a host first.'); return false; }
  const alias = $('#fAlias').value.trim();
  // Validate everything before mutating, so a rejected field cannot leave a
  // half-applied rename/edit that a later save would silently write.
  const aliasErr = Core.validateAlias(alias);
  if (aliasErr) { toast(aliasErr); return false; }
  if (alias !== selected && Core.findHost(doc, alias)) {
    toast('A host with that alias already exists.'); return false;
  }
  for (const k of FIELDS) {
    const err = Core.validateOption(k, $('#f' + k).value);
    if (err) { toast(k + ': ' + err); return false; }
  }
  if (alias !== selected) {
    const r = Core.renameHost(doc, selected, alias);
    if (r.error) { toast(r.error); return false; }
    selected = alias;
  }
  for (const k of FIELDS) {
    const r = Core.setOption(doc, selected, k, $('#f' + k).value);
    if (r.error) { toast(k + ': ' + r.error); return false; }
  }
  setDirty(true); renderHosts(); selectHost(selected);
  return true;
}
async function save() {
  if (!doc) return;
  const text = Core.serialize(doc);
  const r = await window.appApi.sshSave({ text, expectedHash: loadedHash });
  if (!r.ok) { toast(r.error || 'Save failed.'); return; }
  loadedHash = r.hash;
  setDirty(false);
  toast('Saved ' + configPath + (r.backup ? ' · backup: ' + r.backup : ''));
}
function initApp() {
  $('#search').addEventListener('input', renderHosts);
  $('#reloadBtn').addEventListener('click', () => load(false));
  $('#pickBtn').addEventListener('click', () => load(true));
  $('#applyBtn').addEventListener('click', () => {
    if (applyEditor()) toast('Changes applied — remember to save.');
  });
  $('#saveBtn').addEventListener('click', async () => {
    if (doc && $('#rawText').value !== Core.serialize(doc) &&
        !await confirmDialog('Raw text not applied',
          'The raw config text differs from the document and has not been applied. ' +
          'Save the document as shown in the editor instead?', 'Save editor version')) return;
    if (selected && !applyEditor()) return;
    await save();
  });
  $('#addBtn').addEventListener('click', async () => {
    const alias = await promptDialog('Add host', 'Alias (letters, digits, dot, dash, underscore)', '');
    if (!alias) return;
    const r = Core.addHost(doc, alias.trim());
    if (r.error) { toast(r.error); return; }
    setDirty(true); selectHost(alias.trim());
    toast('Host added — fill in details, apply, then save.');
  });
  $('#duplicateBtn').addEventListener('click', async () => {
    if (!selected) { toast('Select a host first.'); return; }
    const alias = await promptDialog('Duplicate host', 'Alias for the copy', selected + '-copy');
    if (!alias) return;
    const r = Core.duplicateHost(doc, selected, alias.trim());
    if (r.error) { toast(r.error); return; }
    setDirty(true); selectHost(alias.trim());
  });
  $('#deleteBtn').addEventListener('click', async () => {
    if (!selected) { toast('Select a host first.'); return; }
    if (!await confirmDialog('Delete host?',
      'Remove Host ' + selected + ' from the config? Saving writes a backup first.', 'Delete')) return;
    const r = Core.deleteHost(doc, selected);
    if (r.error) { toast(r.error); return; }
    selected = null; setDirty(true); renderHosts();
    $('#editorTitle').textContent = 'Select a host';
  });
  $('#copyCmdBtn').addEventListener('click', async () => {
    if (!selected) { toast('Select a host first.'); return; }
    const r = Core.buildSshCommand({ name: selected });
    if (r.error) { toast(r.error); return; }
    await window.appApi.copy(r.command);
    toast('Copied: ' + r.command);
  });
  $('#effectiveBtn').addEventListener('click', async () => {
    if (!selected) { toast('Select a host first.'); return; }
    if (dirty) toast('Note: ssh -G reads the saved file, not unsaved edits.');
    if (Core.summarize(doc).matchExec &&
        !await confirmDialog('Match exec warning',
          'This config contains Match exec block(s). Running ssh -G will execute ' +
          'those commands. Continue only if you trust this config.', 'Run ssh -G')) return;
    const r = await window.appApi.sshEffective(selected);
    const out = $('#effectiveOut');
    out.hidden = false;
    out.textContent = r.ok
      ? Object.entries(r.effective).map(([k, v]) => k + ' ' + v).join('\n') ||
        'ssh -G returned no recognized settings.'
      : 'Could not run ssh -G: ' + (r.error || 'unknown error');
  });
  $('#applyRawBtn').addEventListener('click', () => {
    const text = $('#rawText').value;
    if (Core.hasPasswordLine(text)) {
      toast('Passwords must never be stored in SSH config, and password authentication stays off. Remove that line.');
      return;
    }
    doc = Core.parseConfig(text);
    const s = Core.summarize(doc);
    selected = null;
    setDirty(true); renderHosts();
    const first = Core.listHosts(doc)[0];
    if (first) selectHost(first.name);
    toast('Raw config applied: ' + s.hosts + ' host(s). Remember to save.');
  });
  load(false);
}
