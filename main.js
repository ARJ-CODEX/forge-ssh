'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const core = require('./src/core.js');
const SMOKE = process.env.FORGE_SSH_SMOKE === '1';
const ALLOWED_EXTERNAL = new Set([
  'https://github.com/ARJ-CODEX',
  'https://arj-apps.pages.dev', 'https://arj-apps.pages.dev/',
  'https://arj-donate.pages.dev', 'https://arj-donate.pages.dev/',
]);
let win = null;
const INDEX_URL = require('url').pathToFileURL(path.join(__dirname, 'src', 'index.html')).href;
function fromMainWindow(e) { return win && !win.isDestroyed() && e.sender === win.webContents; }
function atomicWrite(file, data, mode) {
  // Follow a symlinked destination (e.g. dotfiles-managed config) instead of
  // replacing the link itself with a regular file.
  try { if (fs.lstatSync(file).isSymbolicLink()) file = fs.realpathSync(file); } catch (_) {}
  const tmp = file + '.tmp-' + crypto.randomBytes(6).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(tmp, data, mode ? { mode } : undefined);
    fs.renameSync(tmp, file);
  } catch (err) { try { fs.unlinkSync(tmp); } catch (_) {} throw err; }
  if (mode) { try { fs.chmodSync(file, mode); } catch (_) {} }
}
function safeBaseName(name) {
  const base = path.basename(String(name || 'output'));
  return base.replace(/[\\/:*?"<>|\0-\x1f]/g, '_').slice(0, 180) || 'output';
}
function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 760, minWidth: 460, minHeight: 520,
    title: 'FORGE SSH', backgroundColor: '#14100d',
    icon: path.join(__dirname, 'assets', 'icon-256.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (ALLOWED_EXTERNAL.has(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== INDEX_URL) { e.preventDefault(); if (ALLOWED_EXTERNAL.has(url)) shell.openExternal(url); }
  });
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.on('closed', () => { win = null; });
}
function registerIpc() {
  ipcMain.handle('app:open-external', (e, url) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    if (ALLOWED_EXTERNAL.has(url)) { shell.openExternal(url); return { ok: true }; }
    return { ok: false, error: 'Link not allowed.' };
  });
  ipcMain.handle('app:copy', (e, text) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    const s = String(text == null ? '' : text);
    if (s.length > 10000000) return { ok: false, error: 'Text is too large to copy.' };
    clipboard.writeText(s);
    return { ok: true };
  });

  let currentPath = null;
  function defaultConfigPath() {
    return process.env.FORGE_SSH_CONFIG ||
      path.join(require('os').homedir(), '.ssh', 'config');
  }
  function hashText(t) { return crypto.createHash('sha256').update(t).digest('hex'); }
  function readConfig(file) {
    if (!fs.existsSync(file)) return { ok: true, path: file, text: '', hash: hashText(''), exists: false };
    const st = fs.statSync(file);
    if (st.size > 5 * 1024 * 1024) return { ok: false, error: 'Config file is larger than 5 MB.' };
    const text = fs.readFileSync(file, 'utf8');
    return { ok: true, path: file, text, hash: hashText(text), exists: true };
  }
  ipcMain.handle('ssh:load', (e) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    try {
      currentPath = defaultConfigPath();
      return readConfig(currentPath);
    } catch (err) { return { ok: false, error: 'Load failed: ' + err.message }; }
  });
  ipcMain.handle('ssh:pick', async (e) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    const r = await dialog.showOpenDialog(win, {
      title: 'Open SSH config', properties: ['openFile', 'showHiddenFiles'],
    });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    try {
      currentPath = r.filePaths[0];
      return readConfig(currentPath);
    } catch (err) { return { ok: false, error: 'Load failed: ' + err.message }; }
  });
  ipcMain.handle('ssh:save', (e, payload) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    const p = payload || {};
    if (typeof p.text !== 'string' || p.text.length > 5 * 1024 * 1024)
      return { ok: false, error: 'Invalid config text.' };
    if (core.hasPasswordLine(p.text))
      return { ok: false, error: 'Refusing to save: passwords must never be stored in SSH config, and password authentication stays off. Remove that line.' };
    const file = currentPath || defaultConfigPath();
    try {
      const now = readConfig(file);
      if (now.ok && now.exists && !p.expectedHash)
        return { ok: false, error: 'Reload the config before saving.' };
      if (now.ok && p.expectedHash && now.hash !== p.expectedHash)
        return { ok: false, error: 'The file changed on disk since it was loaded. Reload before saving.' };
      let backup = null;
      if (fs.existsSync(file)) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        backup = file + '.bak-' + stamp + '-' + crypto.randomBytes(3).toString('hex');
        fs.copyFileSync(file, backup);
        try { fs.chmodSync(backup, 0o600); } catch (_) {}
      }
      atomicWrite(file, p.text, 0o600);
      return { ok: true, path: file, backup, hash: hashText(p.text) };
    } catch (err) { return { ok: false, error: 'Save failed: ' + err.message }; }
  });
  ipcMain.handle('ssh:effective', (e, alias) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    const err = core.validateAlias(alias);
    if (err) return { ok: false, error: err };
    return new Promise((resolve) => {
      execFile('ssh', ['-G', '-F', currentPath || defaultConfigPath(), String(alias).trim()],
        { timeout: 15000, maxBuffer: 4 * 1024 * 1024 }, (execErr, stdout, stderr) => {
          if (execErr && !stdout) {
            resolve({ ok: false, error: execErr.code === 'ENOENT'
              ? 'ssh client not found on this system.'
              : (String(stderr || '').trim().split('\n').pop() || execErr.message) });
            return;
          }
          resolve({ ok: true, effective: core.parseEffective(String(stdout || '')) });
        });
    });
  });

}
async function runSmoke() {
  const out = { ok: false, checks: [] };
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('load timeout')), 20000);
      win.webContents.once('did-finish-load', () => { clearTimeout(t); resolve(); });
    });
    await new Promise((r) => setTimeout(r, 700));
    out.app = await win.webContents.executeJavaScript(`(async () => {
   const wait = (ms) => new Promise((r) => setTimeout(r, ms));
   await wait(900);
   const hosts = document.querySelectorAll('#hostList .card').length;
   const info = document.querySelector('#configInfo').textContent;
   document.querySelector('#fPort').value = '2222';
   document.querySelector('#saveBtn').click();
   await wait(900);
   const dirty = document.querySelector('#dirtyLine').textContent;
   const eff = await window.appApi.sshEffective('web');
   return { ok: hosts === 2 && /Match/.test(info) && /^Saved/.test(dirty) &&
             eff.ok && eff.effective.port === '2222',
            hosts, info: info.slice(0, 160), dirty, effPort: eff.ok ? eff.effective.port : null };
 })()`);
    const drawer = await win.webContents.executeJavaScript(`(() => {
      document.querySelector('#menuBtn').click();
      const d = document.querySelector('#drawer');
      const r = d.querySelector('.arj-menu-foot').getBoundingClientRect();
      return { open: d.classList.contains('is-open'),
               footInView: r.bottom <= window.innerHeight + 1 && r.top >= 0,
               menuLinks: d.querySelectorAll('.arj-links a').length };
    })()`);
    await new Promise((r) => setTimeout(r, 350));
    out.drawer = drawer;
    await win.webContents.executeJavaScript(`document.querySelector('#drawerClose').click()`);
    if (process.env.FORGE_SSH_SHOT) {
      const image = await win.webContents.capturePage();
      fs.writeFileSync(process.env.FORGE_SSH_SHOT, image.toPNG());
    }
    for (const [w, h] of [[1120, 760], [820, 620], [520, 700], [480, 560]]) {
      win.setSize(w, h);
      await new Promise((r) => setTimeout(r, 320));
      const report = await win.webContents.executeJavaScript(`(() => {
        const de = document.documentElement;
        const footer = document.querySelector('.arj-footer');
        const main = document.querySelector('main');
        const fr = footer.getBoundingClientRect(); const mr = main.getBoundingClientRect();
        let worst = 0;
        document.querySelectorAll('.card,.panel,.toolbar,.banner').forEach((el) => {
          worst = Math.max(worst, el.scrollWidth - el.clientWidth);
        });
        return { innerW: window.innerWidth, scrollW: de.scrollWidth, clientW: de.clientWidth,
          hOverflow: de.scrollWidth > de.clientWidth + 1, cardOverflow: worst,
          footerOverlapsMain: fr.top < mr.bottom - 1,
          links: document.querySelectorAll('.arj-links a').length,
          copyText: (document.querySelector('.arj-footer .arj-copy') || {}).textContent || '',
          hasGuide: !!document.querySelector('#view-guide'),
          bridge: typeof window.appApi, core: typeof window.SshCore };
      })()`);
      out.checks.push({ size: w + 'x' + h, ...report });
    }
    out.ok = drawer.open && drawer.footInView && drawer.menuLinks === 3 &&
      (!out.app || out.app.ok !== false) &&
      out.checks.every((c) => !c.hOverflow && c.cardOverflow <= 1 && !c.footerOverlapsMain &&
        c.links === 6 && c.copyText.trim() === '© A.R.J' && c.hasGuide &&
        c.bridge === 'object' && c.core === 'object');
  } catch (err) { out.error = err.message; }
  console.log('FORGE_SSH_SMOKE ' + JSON.stringify(out));
  app.exit(out.ok ? 0 : 1);
}
const gotLock = app.requestSingleInstanceLock();
if (!gotLock && !SMOKE) { app.quit(); } else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    if (SMOKE) {
      const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'forge-ssh-smoke-'));
      app.setPath('userData', dir);
    }
    
    if (SMOKE) {
      const seed = path.join(app.getPath('userData'), 'ssh-config');
      fs.writeFileSync(seed,
        '# smoke config\nHost web\n    HostName example.com\n    User deploy\n    Port 22\n\n' +
        'Host db\n    HostName db.internal\n    ProxyJump web\n\n' +
        'Match user deploy\n    ForwardAgent no\n', { mode: 0o600 });
      process.env.FORGE_SSH_CONFIG = seed;
    }

    registerIpc();
    createWindow();
    if (SMOKE) runSmoke();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  
}
