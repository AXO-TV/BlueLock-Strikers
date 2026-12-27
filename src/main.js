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
const { Presence } = require('./lib/presence');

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
let config = null;
let busy = false;
let running = false;

const send = (event, data) => { if (win && !win.isDestroyed()) win.webContents.send(event, data); };
const state = (phase, more = {}) => send('state', { phase, ...more });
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
    frame: false, show: false, backgroundColor: '#1546E0',
    title: 'Blue Lock : STRIKERS',
    icon: path.join(__dirname, '../build/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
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
  if (!app.isPackaged) return;
  // macOS n'installe tout seul que les applications signées avec un compte Apple payant :
  // sur Mac, on prévient le joueur et on ouvre la page de téléchargement.
  if (process.platform === 'darwin') {
    if (config.macVersion && newer(config.macVersion, app.getVersion())) send('update', { version: config.macVersion, manual: true });
    return;
  }
  if (!config.updatesUrl) return;
  autoUpdater.setFeedURL({ provider: 'generic', url: config.updatesUrl });
  autoUpdater.checkForUpdates().catch(() => { /* déjà noté par l'événement error */ });
}

function loginError(e) {
  const code = String(e?.error ?? e?.message ?? e);
  log(`[connexion] ${code}`);
  if (/ENTITLEMENTS|NO_MINECRAFT_ACCOUNT|NOT_FOUND/i.test(code)) return "Ce compte Microsoft ne possède pas Minecraft Java. Connecte-toi avec le compte qui a acheté le jeu.";
  if (/fetch failed|network|ENOTFOUND/i.test(code)) return 'Connexion à Microsoft impossible. Vérifie ta connexion internet puis réessaie.';
  return `Microsoft a refusé la connexion (${code.slice(0, 80)}). Réessaie, ou vérifie que ton compte Xbox est bien créé.`;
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
    throw new Error(loginError(next));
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
    state('working', { label: 'Connexion au compte', progress: null });
    const account = await freshAccount();
    if (!account) { busy = false; return state('error', { message: 'Ta session a expiré. Reconnecte-toi avec Microsoft.' }); }

    config = await remote.config();
    if (config.maintenance) { busy = false; return state('error', { message: config.maintenanceMessage }); }

    state('working', { label: 'Vérification des mods', progress: null });
    const result = await sync(await remote.files(), gameDir(root), (n, total) => {
      state('working', { label: 'Mise à jour des mods', progress: total ? n / total : 0 });
    });
    log(`[mods] ${result.downloaded} téléchargé(s), ${result.removed} supprimé(s)`);

    // Premières options du joueur : jeu en français, sans l'écran d'accessibilité.
    const options = path.join(gameDir(root), 'options.txt');
    if (!fs.existsSync(options)) {
      fs.writeFileSync(options, 'version:3955\nlang:fr_fr\nonboardAccessibility:false\nskipMultiplayerWarning:true\n');
    }

    const settings = store.getSettings();
    await launchGame({ root, account, settings, config }, {
      log,
      step: (label, progress, speed) => state('working', { label, progress, speed }),
      started: () => {
        running = true;
        state('running');
        presence.set('Sur le terrain', config.discordUrl, Date.now());
        if (!settings.keepOpen) win.hide();
      },
      closed: (code, wasStarted) => {
        busy = running = false;
        presence.set('Dans les vestiaires', config.discordUrl, openedAt);
        win.show();
        if (code === 0 || (wasStarted && code === null)) state('idle');
        else state('error', { message: `Minecraft s'est fermé à cause d'une erreur (code ${code}). Le journal contient les détails.`, log: true });
        refreshStatus();
      },
      error: (e) => {
        busy = false;
        log(`[erreur] ${e.message}`);
        state('error', { message: `Le jeu n'a pas pu être préparé : ${e.message}`, log: true });
      },
    });
  } catch (e) {
    busy = false;
    log(`[erreur] ${e.stack ?? e}`);
    state('error', { message: e.message === 'fetch failed' ? 'Le site du serveur ne répond pas. Réessaie dans quelques minutes.' : e.message, log: true });
  }
}

ipcMain.handle('init', async () => {
  const out = { version: app.getVersion(), maxRam, account: publicAccount(store.getAccount()), news: [], online: false };
  try {
    config = await remote.config();
    out.online = !config.offline;
    out.discord = Boolean(config.discordUrl);
    out.maintenance = config.maintenance ? config.maintenanceMessage : null;
    out.hasServer = Boolean(config.host);
    if (!store.hasSettings()) store.saveSettings({ ram: config.ram });
    out.news = await remote.news().catch((e) => { log(`[actualités] ${e.message}`); return []; });
    checkForUpdate();
    presence.start(config.discordAppId);
    presence.set('Dans les vestiaires', config.discordUrl, openedAt);
    refreshStatus();
  } catch (e) { log(`[site] ${e.message}`); }
  out.settings = store.getSettings();
  return out;
});
ipcMain.handle('login', async () => {
  try {
    const account = await microsoft.getAuth();
    if (!account) return { cancelled: true };
    if (account.error) return { error: loginError(account) };
    store.saveAccount(account);
    return { account: publicAccount(account) };
  } catch (e) { return { error: loginError(e) }; }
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
ipcMain.handle('link', (_e, url) => {
  const target = url === 'discord' ? config?.discordUrl : url;
  if (/^https?:\/\//i.test(target ?? '')) shell.openExternal(target);
});
ipcMain.handle('folder', () => { fs.mkdirSync(gameDir(root), { recursive: true }); return shell.openPath(gameDir(root)); });
ipcMain.handle('log', () => shell.openPath(logFile));
ipcMain.handle('update', () => {
  if (process.platform === 'darwin') { if (config?.downloadPage) shell.openExternal(config.downloadPage); } else if (!busy) autoUpdater.quitAndInstall();
});
ipcMain.handle('minimize', () => win.minimize());
ipcMain.handle('close', () => (running ? win.hide() : app.quit()));

process.on('uncaughtException', (e) => {
  log(`[exception] ${e.stack ?? e}`);
  if (busy) { busy = running = false; win?.show(); state('error', { message: `Erreur inattendue : ${e.message}`, log: true }); }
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
      autoUpdater.on('error', (e) => log(`[mise à jour] ${e.message}`));
      autoUpdater.on('update-downloaded', (info) => send('update', { version: info.version }));
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => presence.stop());
}
