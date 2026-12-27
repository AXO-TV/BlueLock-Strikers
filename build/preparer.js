// Lancé par GitHub avant la construction : adresse du site + numéro de version toujours plus grand.
const fs = require('fs');
const path = require('path');

let url;
try {
  const raw = (process.env.SITE || '').trim();
  url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  if (!url.hostname.includes('.')) throw new Error();
} catch {
  console.error("::error::L'adresse du site n'est pas valable. Exemple : https://ton-site.fr");
  process.exit(1);
}
const edit = (name, change) => {
  const file = path.join(__dirname, '..', name);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  change(data);
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
};
const siteUrl = (url.origin + url.pathname).replace(/\/+$/, '');
const next = (v) => v.replace(/\d+$/, (n) => Number(n) + Number(process.env.NUMERO || 1) - 1);
edit('launcher.config.json', (c) => { c.siteUrl = siteUrl; });
edit('package.json', (p) => { p.version = next(p.version); console.log(`Launcher ${p.version} pour ${siteUrl}`); });
