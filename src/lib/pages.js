// Pages du site affichées dans le launcher, entre le menu et la barre Jouer.
const path = require('path');
const { WebContentsView, shell } = require('electron');

// Sites de connexion par lesquels passe Azuriom : ils doivent rester dans la même session.
const LOGIN_HOSTS = ['xbox-api.azuriom.com', 'live.com', 'microsoft.com', 'microsoftonline.com', 'xbox.com'];

function isLogin(url) {
  return url.protocol === 'https:' && LOGIN_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
}
const parse = (raw) => { try { return new URL(raw); } catch { return null; } };

class Pages {
  constructor(win, siteUrl, notify) {
    this.win = win;
    this.origin = new URL(siteUrl).origin;
    this.notify = notify;
    this.view = null;
    this.ready = false;
    this.covered = false;
    this.bounds = { x: 0, y: 0, width: 0, height: 0 };
  }

  // 'here' : dans le launcher, 'browser' : navigateur du joueur, 'no' : refusé.
  route(raw) {
    const url = parse(raw);
    if (!url || !['http:', 'https:'].includes(url.protocol)) return 'no';
    return url.origin === this.origin || isLogin(url) ? 'here' : 'browser';
  }

  outside(raw) { if (this.route(raw) === 'browser') shell.openExternal(raw); }

  create() {
    const view = new WebContentsView({
      webPreferences: {
        partition: 'persist:site', // le joueur reste connecté au site
        preload: path.join(__dirname, '../page-preload.js'),
        additionalArguments: [`--site-origin=${this.origin}`],
        contextIsolation: true, nodeIntegration: false, sandbox: true,
      },
    });
    const web = view.webContents;
    view.setBackgroundColor('#050914');
    view.setVisible(false);
    web.setUserAgent(web.getUserAgent().replace(/ (Electron|bluelock-strikers-launcher|Blue Lock Strikers)\/\S+/gi, ''));

    const guard = (event) => {
      if (!event.isMainFrame || this.route(event.url) === 'here') return;
      event.preventDefault();
      this.outside(event.url);
    };
    web.on('will-frame-navigate', guard);
    web.on('will-redirect', guard);
    web.setWindowOpenHandler(({ url }) => {
      if (this.route(url) === 'here') web.loadURL(url).catch(() => {}); else this.outside(url);
      return { action: 'deny' };
    });
    // Après un échec, Chromium charge sa propre page d'erreur : on garde la nôtre.
    let failed = false;
    web.on('did-start-navigation', (event) => { if (event.isMainFrame && !event.isSameDocument) failed = false; });
    web.on('dom-ready', () => { if (failed) return; this.ready = true; this.show(); this.notify('ready'); });
    web.on('did-fail-load', (_e, code, _text, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3 : navigation remplacée par une autre
      failed = true;
      this.ready = false;
      this.show();
      this.notify('error');
    });

    web.session.setPermissionRequestHandler((_web, permission, done) => done(permission === 'fullscreen'));
    web.session.removeAllListeners('will-download');
    web.session.on('will-download', (event, item) => { event.preventDefault(); if (parse(item.getURL())?.protocol === 'https:') shell.openExternal(item.getURL()); });
    this.win.contentView.addChildView(view);
    return view;
  }

  open(raw) {
    const url = parse(raw);
    if (url?.origin !== this.origin) return false;
    this.view ??= this.create();
    this.ready = false;
    this.covered = false;
    this.show();
    this.view.webContents.loadURL(url.href).catch(() => { /* traité par did-fail-load */ });
    return true;
  }

  show() {
    if (!this.view) return;
    this.view.setBounds(this.bounds);
    this.view.setVisible(this.ready && !this.covered);
  }

  resize(b) {
    const n = (v) => Math.max(0, Math.round(Number(v) || 0));
    this.bounds = { x: n(b?.x), y: n(b?.y), width: n(b?.width), height: n(b?.height) };
    this.show();
  }

  // La page passe toujours devant l'interface : pour ouvrir un menu ou les réglages,
  // on la remplace un instant par sa propre image.
  async snapshot() {
    if (!this.view || !this.ready) return null;
    return (await this.view.webContents.capturePage()).toDataURL();
  }
  cover(covered) { this.covered = Boolean(covered); this.show(); }

  close() {
    if (!this.view) return;
    const { view } = this;
    this.view = null;
    this.ready = false;
    this.win.contentView.removeChildView(view);
    view.webContents.close();
  }
}

module.exports = { Pages };
