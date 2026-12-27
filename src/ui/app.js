/* global skinview3d */
const $ = (id) => document.getElementById(id);
const api = window.launcher;
let account = null;
let settings = {};
let maintenance = null;
let phase = 'idle';
let viewer = null;

function showCard(message, withLog = false) {
  $('card-text').textContent = message;
  $('card-log').hidden = !withLog;
  $('card').hidden = false;
}

function moveBall(progress) {
  const p = Math.min(1, Math.max(0, progress || 0));
  $('ball').style.left = `calc(${p * 100}% - ${p * 32}px)`;
  $('ball').firstElementChild.style.transform = `rotate(${p * 1440}deg)`;
  $('run').setAttribute('aria-valuenow', Math.round(p * 100));
}

function render() {
  const play = $('play');
  const waiting = phase === 'working' || phase === 'running' || phase === 'login';
  play.disabled = waiting || (account && maintenance);
  play.classList.toggle('small', !account || phase === 'running' || Boolean(maintenance));
  $('play-text').textContent = !account ? (phase === 'login' ? 'Connexion en cours' : 'Se connecter avec Microsoft')
    : phase === 'running' ? 'Partie en cours' : maintenance ? 'Maintenance' : 'Jouer';
  $('name').textContent = account?.name ?? '';
  $('logout').hidden = !account || waiting;
  if (!waiting) {
    $('label').textContent = maintenance ?? (account ? 'Prêt à jouer' : 'Connecte-toi pour entrer sur le terrain');
    $('detail').textContent = '';
    $('run').classList.remove('busy-unknown');
    moveBall(0);
  }
}

function showSkin() {
  $('skin').hidden = !account;
  $('spot').hidden = !account;
  if (!account) return;
  try {
    if (!viewer) {
      viewer = new skinview3d.SkinViewer({ canvas: $('skin'), width: 300, height: 400 });
      viewer.controls.enableZoom = false;
      viewer.controls.enablePan = false;
      viewer.zoom = 0.86;
      viewer.playerObject.rotation.y = -0.45;
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) viewer.animation = new skinview3d.IdleAnimation();
    }
    if (account.skin) viewer.loadSkin(account.skin, { model: account.slim ? 'slim' : 'default' });
  } catch { $('skin').hidden = true; }
}

function setAccount(next) { account = next; showSkin(); render(); }

function showNews(list, online) {
  const box = $('news');
  box.replaceChildren();
  if (!list.length) {
    const p = document.createElement('p');
    p.textContent = online ? "Pas encore d'actualité." : 'Le site du serveur ne répond pas. Les actualités reviendront avec lui.';
    box.append(p);
  }
  for (const n of list) {
    const item = document.createElement('article');
    const title = document.createElement('h2');
    title.textContent = n.title;
    item.append(title);
    const date = new Date(n.date);
    if (n.date && !Number.isNaN(+date)) {
      const time = document.createElement('time');
      time.textContent = date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
      item.append(time);
    }
    if (n.body) { const p = document.createElement('p'); p.textContent = n.body; item.append(p); }
    if (n.url) {
      const b = document.createElement('button');
      b.className = 'text';
      b.textContent = "Lire l'article";
      b.onclick = () => api.openLink(n.url);
      item.append(b);
    }
    box.append(item);
  }
}

api.on('state', (s) => {
  phase = s.phase === 'error' ? 'idle' : s.phase;
  if (s.phase === 'error') showCard(s.message, s.log);
  if (s.phase === 'working') {
    $('card').hidden = true;
    const known = typeof s.progress === 'number';
    $('label').textContent = s.label;
    $('detail').textContent = known
      ? `${Math.min(100, Math.floor(s.progress * 100))} %${s.speed > 1e4 ? `, ${(s.speed / 1e6).toFixed(1).replace('.', ',')} Mo/s` : ''}` : '';
    $('run').classList.toggle('busy-unknown', !known);
    if (known) moveBall(s.progress);
  }
  if (s.phase === 'running') { $('label').textContent = 'Bon match !'; $('detail').textContent = ''; moveBall(1); }
  render();
});
api.on('status', (s) => {
  const el = $('status');
  if (!s.up) { el.textContent = 'Serveur hors ligne'; return; }
  const n = document.createElement('b');
  n.textContent = s.online;
  el.replaceChildren(n, ` ${s.online > 1 ? 'joueurs' : 'joueur'} en ligne sur ${s.max}`);
});
api.on('account', setAccount);
api.on('update', (u) => {
  $('update-text').textContent = `La version ${u.version} du launcher est ${u.manual ? 'disponible' : 'prête'}.`;
  $('update-go').textContent = u.manual ? 'Télécharger' : 'Redémarrer';
  $('update').hidden = false;
});

$('play').onclick = async () => {
  if (account) { phase = 'working'; render(); api.play(); return; }
  phase = 'login';
  render();
  const r = await api.login();
  phase = 'idle';
  if (r.error) showCard(r.error);
  if (r.account) { $('card').hidden = true; setAccount(r.account); }
  render();
};
$('logout').onclick = async () => { if (await api.logout()) setAccount(null); };
$('discord').onclick = () => api.openLink('discord');
$('card-close').onclick = () => { $('card').hidden = true; };
$('card-log').onclick = () => api.openLog();
$('update-go').onclick = () => api.installUpdate();
$('min').onclick = () => api.minimize();
$('close').onclick = () => api.close();
$('folder').onclick = () => api.openFolder();
$('repair').onclick = async () => {
  $('repair-note').textContent = (await api.repair())
    ? 'Installation nettoyée. Tout sera retéléchargé au prochain clic sur Jouer.' : "Ferme d'abord le jeu, puis relance la réparation.";
};

const CHECKS = ['fullscreen', 'joinServer', 'keepOpen'];
const NUMBERS = ['ram', 'width', 'height'];
$('ram').oninput = () => { $('ram-out').textContent = `${$('ram').value} Go`; };
$('open-settings').onclick = () => {
  for (const k of CHECKS) $(k).checked = settings[k];
  for (const k of NUMBERS) $(k).value = settings[k];
  $('ram').oninput();
  $('settings').returnValue = '';
  $('settings').showModal();
};
$('settings').querySelector('form').onsubmit = async () => {
  const patch = {};
  for (const k of CHECKS) patch[k] = $(k).checked;
  for (const k of NUMBERS) patch[k] = Number($(k).value);
  settings = await api.saveSettings(patch);
};

render();
showSkin();
api.init().then((d) => {
  settings = d.settings;
  maintenance = d.maintenance ?? null;
  $('ram').max = d.maxRam;
  $('version').textContent = `Launcher ${d.version}`;
  $('discord').hidden = !d.discord;
  if (!d.hasServer) $('status').textContent = d.online ? 'Adresse du serveur à venir' : 'Serveur injoignable';
  showNews(d.news, d.online);
  setAccount(d.account);
});
