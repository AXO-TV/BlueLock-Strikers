const { app, BrowserWindow, ipcMain, shell, safeStorage } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Microsoft } = require('minecraft-java-core');
const { autoUpdater } = require('electron-updater');
const local = require('../launcher.config.json');
const { Store } = require('./lib/store');
const { Remote } = require('./lib/remote');
const { sync } = require('./lib/sync');
const { ping } = require('./lib/status');
const { launchGame, gameDir } = require('./lib/game');
const { Pages } = require('./lib/pages');
const { Presence } = require('./lib/presence');
const { LANGUAGES, UserError } = require('./lib/i18n');

const root = path.join(app.getPath('appData'), '.bluelock-strikers');
const logFile = path.join(root, 'launcher.log');
// On laisse toujours 2 Go au système.
const maxRam = Math.max(2, Math.min(16, Math.floor(os.totalmem() / 1024 ** 3) - 2));
const store = new Store(path.join(root, 'launcher'), { safeStorage, maxRam });
const siteUrl = (!app.isPackaged && process.env.BLS_SITE) || local.siteUrl;
const remote = new Remote(siteUrl, path.join(root, 'launcher'));
const microsoft = new Microsoft(local.microsoftClientId || undefined);
const presence = new Presence();
const openedAt = Date.now();

let win;
let pages;
let config = null;
let busy = false;
let running = false;

const send = (event, data) => { if (win && !win.isDestroyed()) win.webContents.send(event, data); };
const state = (phase, more = {}) => send('state', { phase, ...more });
const fail = (e, withLog = true) => {
  log(`[erreur] ${e.stack ?? e}`);
  state('error', { key: e.key ?? 'err.other', detail: e.key ? e.detail : e.message, log: withLog });
};
const tr = (key) => LANGUAGES[store.getSettings().language].strings[key];
const setPresence = (key, since) => presence.set(tr(key), tr('rpc.join'), config?.discordUrl, since);

function log(line) {
  try { fs.appendFileSync(logFile, line.endsWith('\n') ? line : `${line}\n`); } catch { /* disque plein ou protégé */ }
}
const publicAccount = (a) => a && {
  name: a.name,
  skin: (a.profile?.skins?.find((s) => s.state === 'ACTIVE') ?? a.profile?.skins?.[0])?.base64 ?? null,
  slim: (a.profile?.skins?.find((s) => s.state === 'ACTIVE') ?? a.profile?.skins?.[0])?.variant === 'SLIM',
};

function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 680, minWidth: 980, minHeight: 620,
    frame: false, show: false, backgroundColor: '#050914',
    title: 'Blue Lock : STRIKERS',
    icon: path.join(__dirname, '../build/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  pages = new Pages(win, siteUrl, (status) => send('page', status));
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'ui/index.html'));
}

async function refreshStatus() {
  if (!config?.host) return;
  try { send('status', { up: true, ...(await ping(config.host, config.port)) }); } catch { send('status', { up: false }); }
}

const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

function checkForUpdate() {
  if (!app.isPackaged || !config.updatesUrl) return;
  // macOS n'installe tout seul que les applications signées avec un compte Apple payant :
  // sur Mac, on prévient le joueur et on ouvre la page de téléchargement.
  if (process.platform === 'darwin') {
    remote.macVersion(config.updatesUrl).then((version) => {
      if (version && newer(version, app.getVersion())) send('update', { version, manual: true });
    }).catch((e) => log(`[mise à jour] ${e.message}`));
    return;
  }
  autoUpdater.setFeedURL({ provider: 'generic', url: config.updatesUrl });
  autoUpdater.checkForUpdates().catch(() => { /* déjà noté par l'événement error */ });
}

function loginError(e) {
  const code = String(e?.error ?? e?.message ?? e);
  log(`[connexion] ${code}`);
  if (/ENTITLEMENTS|NO_MINECRAFT_ACCOUNT|NOT_FOUND/i.test(code)) return new UserError('err.noGame');
  if (/fetch failed|network|ENOTFOUND/i.test(code)) return new UserError('err.network');
  return new UserError('err.login', code.slice(0, 80));
}

// Renouvelle la session. Renvoie null s'il faut se reconnecter.
async function freshAccount() {
  const account = store.getAccount();
  if (!account) return null;
  let next = await microsoft.refresh(account);
  if (next.error && next.errorType !== 'network') {
    next = await microsoft.refresh({ ...account, meta: { ...account.meta, access_token_expires_in: 0 } });
  }
  if (next.error) {
    if (next.errorType === 'oauth2') { store.clearAccount(); send('account', null); return null; }
    throw loginError(next);
  }
  store.saveAccount(next);
  send('account', publicAccount(next));
  return next;
}

async function play() {
  if (busy) return;
  busy = true;
  try {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(logFile, `Launcher ${app.getVersion()} - ${new Date().toISOString()}\n`);
    state('working', { key: 'step.account', progress: null });
    const account = await freshAccount();
    if (!account) { busy = false; return fail(new UserError('err.session'), false); }

    config = await remote.config();
    if (config.maintenance) { busy = false; return state('error', { key: 'maintenance', message: config.maintenanceMessage }); }

    state('working', { key: 'step.mods', progress: null });
    const result = await sync(await remote.files(), gameDir(root), (n, total) => {
      state('working', { key: 'step.modsUpdate', progress: total ? n / total : 0 });
    });
    log(`[mods] ${result.downloaded} téléchargé(s), ${result.removed} supprimé(s)`);

    // Premières options du joueur : jeu dans la langue du launcher, sans l'écran d'accessibilité.
    const options = path.join(gameDir(root), 'options.txt');
    if (!fs.existsSync(options)) {
      fs.writeFileSync(options, `version:3955\nlang:${LANGUAGES[store.getSettings().language].minecraft}\nonboardAccessibility:false\nskipMultiplayerWarning:true\n`);
    }

    const settings = store.getSettings();
    await launchGame({ root, account, settings, config }, {
      log,
      step: (key, progress, speed) => state('working', { key, progress, speed }),
      started: () => {
        running = true;
        state('running');
        setPresence('rpc.playing', Date.now());
        if (!settings.keepOpen) win.hide();
      },
      closed: (code, wasStarted) => {
        busy = running = false;
        setPresence('rpc.idle', openedAt);
        win.show();
        if (code === 0 || (wasStarted && code === null)) state('idle');
        else fail(new UserError('err.crash', code));
        refreshStatus();
      },
      error: (e) => {
        busy = false;
        fail(new UserError('err.prepare', e.message));
      },
    });
  } catch (e) {
    busy = false;
    fail(e);
  }
}

ipcMain.handle('init', async () => {
  const settings = store.getSettings();
  const out = {
    strings: LANGUAGES[settings.language].strings,
    languages: Object.entries(LANGUAGES).map(([code, l]) => ({ code, name: l.strings['lang.name'] })),
    version: app.getVersion(), maxRam, account: publicAccount(store.getAccount()), news: [], online: false };
  try {
    config = await remote.config();
    out.online = !config.offline;
    out.links = [...config.links, ...(config.discordUrl ? [{ key: 'discord', url: config.discordUrl }] : [])];
    out.background = config.background;
    out.maintenance = config.maintenance ? { message: config.maintenanceMessage } : null;
    out.hasServer = Boolean(config.host);
    if (!store.hasSettings()) store.saveSettings({ ram: config.ram });
    out.news = await remote.news().catch((e) => { log(`[actualités] ${e.message}`); return []; });
    checkForUpdate();
    presence.start(config.discordAppId);
    setPresence('rpc.idle', openedAt);
    refreshStatus();
  } catch (e) { log(`[site] ${e.message}`); }
  out.settings = store.getSettings();
  return out;
});
const errorOut = (e) => ({ error: { key: e.key, detail: e.detail } });
ipcMain.handle('login', async () => {
  try {
    const account = await microsoft.getAuth();
    if (!account) return { cancelled: true };
    if (account.error) return errorOut(loginError(account));
    store.saveAccount(account);
    return { account: publicAccount(account) };
  } catch (e) { return errorOut(loginError(e)); }
});
ipcMain.handle('logout', () => { if (!busy) store.clearAccount(); return !busy; });
ipcMain.handle('play', () => { play(); });
ipcMain.handle('repair', () => {
  if (busy) return false;
  // Tout ce qui se retélécharge. Les options, captures et configurations du joueur restent.
  for (const dir of ['libraries', 'versions', 'runtime', 'loader', path.join('instances', 'strikers', 'mods')]) {
    fs.rmSync(path.join(root, dir), { recursive: true, force: true });
  }
  return true;
});
ipcMain.handle('settings', (_e, patch) => store.saveSettings(patch ?? {}));
ipcMain.handle('language', (_e, language) => {
  const settings = store.saveSettings({ language });
  if (config) setPresence(running ? 'rpc.playing' : 'rpc.idle', openedAt);
  return { settings, strings: LANGUAGES[settings.language].strings };
});
ipcMain.handle('link', (_e, url) => {
  if (/^https?:\/\//i.test(url ?? '')) shell.openExternal(url);
});
ipcMain.handle('page-open', (_e, url) => pages.open(url));
ipcMain.handle('page-close', () => pages.close());
ipcMain.handle('page-bounds', (_e, bounds) => pages.resize(bounds));
ipcMain.handle('page-snapshot', () => pages.snapshot());
ipcMain.handle('page-cover', (_e, covered) => pages.cover(covered));
ipcMain.handle('folder', () => { fs.mkdirSync(gameDir(root), { recursive: true }); return shell.openPath(gameDir(root)); });
ipcMain.handle('log', () => shell.openPath(logFile));
ipcMain.handle('update', () => {
  if (process.platform === 'darwin') { if (config?.downloadPage) shell.openExternal(config.downloadPage); } else if (!busy) autoUpdater.quitAndInstall();
});
ipcMain.handle('minimize', () => win.minimize());
ipcMain.handle('close', () => (running ? win.hide() : app.quit()));

process.on('uncaughtException', (e) => {
  log(`[exception] ${e.stack ?? e}`);
  if (busy) { busy = running = false; win?.show(); fail(e); }
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { win?.show(); win?.focus(); });
  app.whenReady().then(() => {
    fs.mkdirSync(root, { recursive: true });
    createWindow();
    setInterval(refreshStatus, 60000);
    if (app.isPackaged) {
      autoUpdater.logger = null;
      autoUpdater.disableDifferentialDownload = true;
      autoUpdater.on('error', (e) => log(`[mise à jour] ${e.message}`));
      autoUpdater.on('update-downloaded', (info) => send('update', { version: info.version }));
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => presence.stop());
}
