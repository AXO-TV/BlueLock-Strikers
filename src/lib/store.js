// Réglages et compte, enregistrés sur le PC du joueur.
const fs = require('fs');
const path = require('path');

const { LANGUAGES, DEFAULT_LANGUAGE } = require('./i18n');

const DEFAULTS = { ram: 4, fullscreen: false, width: 1280, height: 720, joinServer: true, keepOpen: false };

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}
const clamp = (v, min, max, def) => (Number.isFinite(+v) ? Math.min(max, Math.max(min, Math.round(+v))) : def);

class Store {
  // safeStorage : le chiffrement du système (DPAPI sous Windows, trousseau sous macOS).
  constructor(dir, { safeStorage, maxRam }) {
    this.dir = dir;
    this.safeStorage = safeStorage;
    this.maxRam = maxRam;
    this.memoryAccount = null;
  }

  get settingsFile() { return path.join(this.dir, 'reglages.json'); }
  get accountFile() { return path.join(this.dir, 'compte.bin'); }

  hasSettings() { return fs.existsSync(this.settingsFile); }
  getSettings() { return this.clean(readJson(this.settingsFile, {})); }
  saveSettings(patch) {
    const next = this.clean({ ...this.getSettings(), ...patch });
    writeJson(this.settingsFile, next);
    return next;
  }
  clean(s) {
    return {
      language: Object.hasOwn(LANGUAGES, s.language ?? '') ? s.language : DEFAULT_LANGUAGE,
      ram: clamp(s.ram ?? DEFAULTS.ram, 2, this.maxRam, DEFAULTS.ram),
      fullscreen: Boolean(s.fullscreen ?? DEFAULTS.fullscreen),
      width: clamp(s.width ?? DEFAULTS.width, 640, 7680, DEFAULTS.width),
      height: clamp(s.height ?? DEFAULTS.height, 480, 4320, DEFAULTS.height),
      joinServer: Boolean(s.joinServer ?? DEFAULTS.joinServer),
      keepOpen: Boolean(s.keepOpen ?? DEFAULTS.keepOpen),
    };
  }

  // Sans chiffrement disponible, le compte reste en mémoire : jamais de jeton en clair sur le disque.
  getAccount() {
    if (this.memoryAccount) return this.memoryAccount;
    try {
      this.memoryAccount = JSON.parse(this.safeStorage.decryptString(fs.readFileSync(this.accountFile)));
    } catch { this.memoryAccount = null; }
    return this.memoryAccount;
  }
  saveAccount(account) {
    this.memoryAccount = account;
    if (!this.safeStorage.isEncryptionAvailable()) return;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.accountFile, this.safeStorage.encryptString(JSON.stringify(account)));
  }
  clearAccount() {
    this.memoryAccount = null;
    fs.rmSync(this.accountFile, { force: true });
  }
}

module.exports = { Store, readJson, writeJson };
