// Tout ce que le launcher lit sur le site, fourni par le plugin Azuriom « strikers-launcher ».
const path = require('path');
const { readJson, writeJson } = require('./store');
const { UserError } = require('./i18n');

const LINKS = ['site', 'shop', 'vote', 'changelog', 'wiki'];

const text = (v, max = 400) => (typeof v === 'string' ? v.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const httpUrl = (v) => (typeof v === 'string' && /^https?:\/\//i.test(v) ? v : '');

class Remote {
  constructor(siteUrl, cacheDir) {
    this.api = `${siteUrl.replace(/\/+$/, '')}/api/strikers-launcher`;
    this.cacheDir = cacheDir;
  }

  async json(url) {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`${url} a répondu ${res.status}`);
    return JSON.parse((await res.text()).replace(/^\uFEFF/, ''));
  }

  // Si le site ne répond pas, on reprend la dernière version connue.
  async cached(name, url) {
    const file = path.join(this.cacheDir, `${name}.json`);
    try {
      const data = await this.json(url);
      writeJson(file, data);
      return { data, offline: false };
    } catch (error) {
      const data = readJson(file, null);
      if (data) return { data, offline: true };
      throw new UserError('err.site', error.message);
    }
  }

  async config() {
    const { data, offline } = await this.cached('config', `${this.api}/config`);
    // Les joueurs utilisent une adresse sans port ; "adresse:port" reste accepté.
    const [host, port] = text(data.address).split(':');
    return {
      offline,
      host,
      port: Number(port) || 25565,
      minecraft: text(data.minecraft) || '1.21.1',
      neoforge: text(data.neoforge) || 'latest',
      ram: Number(data.ram) || 4,
      discordUrl: httpUrl(data.discord?.url),
      discordAppId: text(data.discord?.app),
      maintenance: data.maintenance?.active === true,
      maintenanceMessage: text(data.maintenance?.message),
      updatesUrl: httpUrl(data.updates),
      background: httpUrl(data.background),
      links: LINKS.map((key) => ({ key, url: httpUrl(data.links?.[key]) })).filter((l) => l.url),
      downloadPage: httpUrl(data.page),
    };
  }

  async news() {
    const { data } = await this.cached('actualites', `${this.api}/news`);
    return (Array.isArray(data) ? data : []).slice(0, 8).map((n) => ({
      title: text(n.title, 120),
      body: text(n.description, 280),
      date: text(n.date, 40),
      url: httpUrl(n.url),
    })).filter((n) => n.title);
  }

  // Version annoncée par GitHub pour macOS, où la mise à jour ne peut pas être automatique.
  async macVersion(updatesUrl) {
    const res = await fetch(`${updatesUrl}/latest-mac.yml`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    return res.ok ? (await res.text()).match(/^version:\s*([\d.]+)/m)?.[1] ?? '' : '';
  }

  async files() {
    const { data } = await this.cached('fichiers', `${this.api}/files`);
    if (!Array.isArray(data.files)) throw new UserError('err.site', 'files');
    return data.files;
  }
}

module.exports = { Remote };
