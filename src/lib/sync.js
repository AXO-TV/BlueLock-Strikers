// Met le dossier du jeu au même état que le dossier files/ du site.
//  - mods/            : copie exacte (un mod absent du site est supprimé)
//  - options.txt, servers.dat : installés une seule fois, ensuite ils sont au joueur
//  - le reste         : remplacé dès que la version du site change
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const ONCE = new Set(['options.txt', 'servers.dat']);
const PARALLEL = 4;

function sha1(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    fs.createReadStream(file).on('error', reject).on('data', (d) => hash.update(d)).on('end', () => resolve(hash.digest('hex')));
  });
}

// Refuse tout chemin qui sortirait du dossier du jeu.
function safeTarget(root, rel) {
  const target = path.resolve(root, rel);
  if (typeof rel !== 'string' || !rel || /[\\:\0]/.test(rel) || !target.startsWith(path.resolve(root) + path.sep)) {
    throw new Error(`Chemin refusé : ${rel}`);
  }
  return target;
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });
}

async function download(file, target, onBytes) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.part`;
  for (let attempt = 1; ; attempt++) {
    let got = 0;
    try {
      // La connexion est abandonnée après 30 s sans rien recevoir.
      const abort = new AbortController();
      let timer = setTimeout(() => abort.abort(), 30000);
      const hash = crypto.createHash('sha1');
      try {
        const res = await fetch(file.url, { signal: abort.signal, cache: 'no-store' });
        if (!res.ok || !res.body) throw new Error(`réponse ${res.status}`);
        const meter = new Transform({
          transform(chunk, _enc, done) {
            clearTimeout(timer);
            timer = setTimeout(() => abort.abort(), 30000);
            hash.update(chunk);
            got += chunk.length;
            onBytes(chunk.length);
            done(null, chunk);
          },
        });
        await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(tmp));
      } finally { clearTimeout(timer); }
      if (hash.digest('hex') !== file.sha1) throw new Error('fichier reçu incomplet ou modifié');
      fs.renameSync(tmp, target);
      return;
    } catch (error) {
      onBytes(-got);
      fs.rmSync(tmp, { force: true });
      if (attempt === 3) throw new Error(`${file.path} : ${error.message}`);
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
}

async function sync(files, root, onProgress = () => {}) {
  if (!files.some((f) => /^mods\/.+\.jar$/i.test(f.path))) {
    throw new Error("Aucun mod n'a encore été envoyé sur le site.");
  }
  const wanted = new Set();
  const todo = [];
  for (const file of files) {
    const target = safeTarget(root, file.path);
    wanted.add(target);
    if (fs.existsSync(target)) {
      if (ONCE.has(file.path)) continue;
      if (fs.statSync(target).size === file.size && (await sha1(target)) === file.sha1) continue;
    }
    todo.push({ file, target });
  }

  const total = todo.reduce((n, t) => n + (t.file.size || 0), 0);
  let done = 0;
  const queue = [...todo];
  const worker = async () => {
    for (let job; (job = queue.shift());) {
      await download(job.file, job.target, (n) => { done += n; onProgress(done, total); });
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));

  // Suppression seulement une fois tout téléchargé, pour ne jamais laisser une installation à moitié vide.
  const removed = walk(path.join(root, 'mods')).filter((f) => !wanted.has(f));
  for (const f of removed) fs.rmSync(f, { force: true });
  return { downloaded: todo.length, removed: removed.length };
}

module.exports = { sync };
