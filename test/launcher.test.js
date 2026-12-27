const { test, before, after } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { sync } = require('../src/lib/sync');
const { ping } = require('../src/lib/status');
const { Remote } = require('../src/lib/remote');
const { Store } = require('../src/lib/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bls-'));
const site = { 'mods/Mod A+1.jar': 'version 1', 'config/a.toml': 'x=1', 'options.txt': 'lang:fr' };
let server, base, flaky = 0;
const manifest = () => ({ files: Object.entries(site).map(([p, c]) => ({ path: p, size: Buffer.byteLength(c), sha1: crypto.createHash('sha1').update(c).digest('hex'), url: `${base}/files/${encodeURIComponent(p)}` })) });

before(async () => {
  server = http.createServer((q, r) => {
    const url = decodeURIComponent(q.url);
    if (url === '/api/strikers-launcher/files') return r.end(JSON.stringify(manifest()));
    if (url === '/api/strikers-launcher/config') return r.end('\uFEFF{"address":"play.x"}');
    if (flaky-- > 0) { r.statusCode = 503; return r.end('non'); }
    const c = site[url.replace('/files/', '')];
    if (c === undefined) { r.statusCode = 404; return r.end(); }
    r.end(c);
  }).listen(0);
  await new Promise((ok) => server.once('listening', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

test('synchronisation : installe, met à jour, supprime les mods en trop, garde les options', async () => {
  const dir = tmp();
  const remote = new Remote(base, tmp());
  flaky = 1; // un échec passager doit être réessayé
  assert.equal((await sync(await remote.files(), dir)).downloaded, 3);
  assert.equal(fs.readFileSync(path.join(dir, 'mods/Mod A+1.jar'), 'utf8'), 'version 1');
  fs.writeFileSync(path.join(dir, 'mods/xray.jar'), 'triche');
  fs.writeFileSync(path.join(dir, 'options.txt'), 'lang:en');
  site['mods/Mod A+1.jar'] = 'version 2';
  assert.deepEqual(await sync(await remote.files(), dir), { downloaded: 1, removed: 1 });
  assert.equal(fs.readFileSync(path.join(dir, 'mods/Mod A+1.jar'), 'utf8'), 'version 2');
  assert.equal(fs.readFileSync(path.join(dir, 'options.txt'), 'utf8'), 'lang:en');
  assert.equal((await sync(await remote.files(), dir)).downloaded, 0);
});

test('synchronisation : refuse une liste vide et les chemins dangereux', async () => {
  const dir = tmp();
  await assert.rejects(sync([], dir), { key: 'err.noMods' });
  for (const p of ['../evil.jar', '/etc/x', 'C:/x', 'mods\\..\\x']) {
    await assert.rejects(sync([{ path: 'mods/a.jar' }, { path: p }].reverse(), dir), { key: 'err.file' });
  }
});

test('site hors ligne : reprend la dernière configuration connue', async () => {
  const cache = tmp();
  assert.equal((await new Remote(base, cache).config()).port, 25565);
  const off = await new Remote('http://127.0.0.1:1', cache).config();
  assert.equal(off.offline, true);
  assert.equal(off.host, 'play.x');
});

test('statut du serveur, même si la réponse arrive en morceaux', async () => {
  const v = (n) => { const o = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return Buffer.from(o); };
  const json = Buffer.from(JSON.stringify({ favicon: 'x'.repeat(30000), players: { online: 12, max: 60 } }));
  const body = Buffer.concat([v(0), v(json.length), json]);
  const full = Buffer.concat([v(body.length), body]);
  const mc = net.createServer((s) => { s.on('error', () => {}); s.once('data', () => { s.write(full.subarray(0, 9000)); setTimeout(() => s.write(full.subarray(9000)), 60); }); }).listen(0);
  await new Promise((ok) => mc.once('listening', ok));
  assert.deepEqual(await ping('127.0.0.1', mc.address().port), { online: 12, max: 60 });
  mc.close();
  await assert.rejects(ping('127.0.0.1', 1));
});

test('réglages bornés, compte jamais écrit en clair', () => {
  const dir = tmp();
  const s = new Store(dir, { maxRam: 8, safeStorage: { isEncryptionAvailable: () => false } });
  assert.equal(s.saveSettings({ ram: 99 }).ram, 8);
  s.saveAccount({ name: 'a', access_token: 'secret' });
  assert.equal(fs.existsSync(s.accountFile), false);
  assert.equal(s.getAccount().name, 'a');
});

test('langues : anglais par défaut, mêmes textes et variables partout', () => {
  const { LANGUAGES } = require('../src/lib/i18n');
  const vars = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const { strings } of Object.values(LANGUAGES)) {
    assert.deepEqual(Object.keys(strings), Object.keys(LANGUAGES.en.strings));
    for (const [k, v] of Object.entries(strings)) assert.equal(vars(v), vars(LANGUAGES.en.strings[k]), k);
  }
  const s = new Store(tmp(), { maxRam: 8, safeStorage: {} });
  assert.equal(s.getSettings().language, 'en');
  assert.equal(s.saveSettings({ language: 'de' }).language, 'de');
  assert.equal(s.saveSettings({ language: 'xx' }).language, 'en');
});
