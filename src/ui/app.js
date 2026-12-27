/* global skinview3d */
const $ = (id) => document.getElementById(id);
const api = window.launcher;
let strings = {};
let settings = {};
let account = null;
let maintenance = null;
let online = false;
let news = [];
let status = { key: 'status.search' };
let state = { phase: 'idle' };
let card = null;
let update = null;
let repairNote = 'set.repairNote';
let viewer = null;

const t = (key, vars = {}) => (strings[key] ?? '').replace(/\{(\w+)\}/g, (_m, name) => vars[name] ?? '');

// Le pentagone à cinq pièces du logo.
$('emblem').innerHTML = [0, 1, 2, 3, 4].map((i) => `<path transform="rotate(${i * 72})" d="M-46 -72L0 -98L46 -72L30 -45L-30 -45Z"/>`).join('');

function render() {
  document.documentElement.lang = settings.language ?? 'en';
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  document.querySelectorAll('[data-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.label)); el.title = t(el.dataset.label); });
  document.querySelectorAll('#links button').forEach((el) => { el.textContent = t(`nav.${el.dataset.key}`); });
  $('lang').innerHTML = `${window.FLAGS[settings.language] ?? ''}<span>${(settings.language ?? '').toUpperCase()}</span>`;
  document.querySelectorAll('#lang-menu button').forEach((el) => el.setAttribute('aria-checked', el.dataset.code === settings.language));
  $('repair-note').textContent = t(repairNote);
  $('ram-out').textContent = t('set.gb', { n: $('ram').value });
  renderPlay();
  renderStatus();
  renderNews();
  renderNotices();
}

function renderPlay() {
  const { phase } = state;
  const waiting = phase !== 'idle';
  const blocked = Boolean(account && maintenance);
  const text = phase === 'login' ? 'play.waiting' : phase === 'running' ? 'play.running' : phase === 'working' ? 'play.preparing'
    : !account ? 'play.login' : blocked ? 'play.maintenance' : 'play.play';
  $('play').disabled = waiting || blocked;
  $('play').classList.toggle('small', text !== 'play.play');
  $('play-text').textContent = t(text);
  $('nobody').hidden = Boolean(account);
  $('who').hidden = !account;
  $('name').textContent = account?.name ?? '';
  $('logout').hidden = waiting;

  const known = typeof state.progress === 'number';
  const p = phase === 'running' ? 1 : phase === 'working' && known ? Math.min(1, Math.max(0, state.progress)) : 0;
  $('run').classList.toggle('unknown', phase === 'working' && !known);
  $('run').setAttribute('aria-valuenow', Math.round(p * 100));
  $('run').setAttribute('aria-label', t('play.preparing'));
  $('progress').style.width = `${p * 100}%`;
  $('label').textContent = phase === 'working' ? t(state.key) : phase === 'running' ? t('running')
    : blocked ? maintenance.message || t('maintenance') : t(account ? 'ready' : 'ready.login');
  const speed = state.speed > 1e4 ? `, ${(state.speed / 1e6).toLocaleString(settings.language, { maximumFractionDigits: 1 })} ${t('speed')}` : '';
  $('detail').textContent = phase === 'working' && known ? `${Math.floor(p * 100)} %${speed}` : '';
}

function renderStatus() {
  $('status').textContent = t(status.key, status);
  $('fill').style.width = `${status.max ? Math.min(100, (status.online / status.max) * 100) : 0}%`;
}

function renderNews() {
  const box = $('news');
  box.replaceChildren();
  if (!news.length) {
    const p = document.createElement('p');
    p.textContent = t(online ? 'news.empty' : 'news.offline');
    box.append(p);
  }
  for (const n of news) {
    const item = document.createElement('article');
    const title = document.createElement('h3');
    title.textContent = n.title;
    item.append(title);
    const date = new Date(n.date);
    if (n.date && !Number.isNaN(+date)) {
      const time = document.createElement('time');
      time.textContent = date.toLocaleDateString(settings.language, { day: 'numeric', month: 'long', year: 'numeric' });
      item.append(time);
    }
    if (n.body) { const p = document.createElement('p'); p.textContent = n.body; item.append(p); }
    if (n.url) {
      const b = document.createElement('button');
      b.textContent = t('news.read');
      b.onclick = () => api.openLink(n.url);
      item.append(b);
    }
    box.append(item);
  }
}

function renderNotices() {
  $('card').hidden = !card;
  if (card) {
    $('card-text').textContent = card.message || t(card.key, { detail: card.detail });
    $('card-log').hidden = !card.log;
  }
  $('update').hidden = !update;
  if (update) {
    $('update-text').textContent = t(update.manual ? 'update.available' : 'update.ready', update);
    $('update-go').textContent = t(update.manual ? 'update.download' : 'update.restart');
  }
}

function showSkin() {
  $('skin').hidden = !account;
  if (!account) return;
  try {
    if (!viewer) {
      viewer = new skinview3d.SkinViewer({ canvas: $('skin'), width: 300, height: 380 });
      viewer.controls.enableZoom = false;
      viewer.controls.enablePan = false;
      viewer.zoom = 0.88;
      viewer.playerObject.rotation.y = 0.4;
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) viewer.animation = new skinview3d.IdleAnimation();
    }
    if (account.skin) viewer.loadSkin(account.skin, { model: account.slim ? 'slim' : 'default' });
  } catch { $('skin').hidden = true; }
}

function setAccount(next) { account = next; showSkin(); renderPlay(); }

api.on('state', (s) => {
  if (s.phase === 'error') { card = s; state = { phase: 'idle' }; } else { state = s; if (s.phase === 'working') card = null; }
  renderPlay();
  renderNotices();
});
api.on('status', (s) => { status = s.up ? { key: 'status.players', online: s.online, max: s.max } : { key: 'status.offline' }; renderStatus(); });
api.on('account', setAccount);
api.on('update', (u) => { update = u; renderNotices(); });

$('play').onclick = async () => {
  if (account) { state = { phase: 'working', key: 'step.account' }; renderPlay(); api.play(); return; }
  state = { phase: 'login' };
  renderPlay();
  const r = await api.login();
  state = { phase: 'idle' };
  if (r.error) card = r.error;
  if (r.account) { card = null; setAccount(r.account); }
  renderPlay();
  renderNotices();
};
$('logout').onclick = async () => { if (await api.logout()) setAccount(null); };
$('card-close').onclick = () => { card = null; renderNotices(); };
$('card-log').onclick = () => api.openLog();
$('update-go').onclick = () => api.installUpdate();
$('min').onclick = () => api.minimize();
$('close').onclick = () => api.close();
$('folder').onclick = () => api.openFolder();
$('repair').onclick = async () => { repairNote = (await api.repair()) ? 'set.repairDone' : 'set.repairBusy'; $('repair-note').textContent = t(repairNote); };

const toggleLanguages = (open) => { $('lang-menu').hidden = !open; $('lang').setAttribute('aria-expanded', open); };
$('lang').onclick = (e) => { e.stopPropagation(); toggleLanguages($('lang-menu').hidden); };
document.addEventListener('click', () => toggleLanguages(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('lang-menu').hidden) { toggleLanguages(false); $('lang').focus(); } });

const CHECKS = ['fullscreen', 'joinServer', 'keepOpen'];
const NUMBERS = ['ram', 'width', 'height'];
$('ram').oninput = () => { $('ram-out').textContent = t('set.gb', { n: $('ram').value }); };
$('open-settings').onclick = () => {
  for (const k of CHECKS) $(k).checked = settings[k];
  for (const k of NUMBERS) $(k).value = settings[k];
  $('ram').oninput();
  repairNote = 'set.repairNote';
  $('repair-note').textContent = t(repairNote);
  $('settings').showModal();
};
$('settings').querySelector('form').onsubmit = async () => {
  const patch = {};
  for (const k of CHECKS) patch[k] = $(k).checked;
  for (const k of NUMBERS) patch[k] = Number($(k).value);
  settings = await api.saveSettings(patch);
};

api.init().then((d) => {
  ({ strings, settings, online, news, maintenance = null } = d);
  $('ram').max = d.maxRam;
  $('version').textContent = `Launcher ${d.version}`;
  if (!online) status = { key: 'status.site' };
  else if (!d.hasServer) status = { key: 'status.none' };
  for (const link of d.links ?? []) {
    const b = document.createElement('button');
    b.dataset.key = link.key;
    b.onclick = () => api.openLink(link.url);
    $('links').append(b);
  }
  for (const { code, name } of d.languages) {
    const b = document.createElement('button');
    b.setAttribute('role', 'menuitemradio');
    b.dataset.code = code;
    b.innerHTML = window.FLAGS[code];
    b.append(name);
    b.onclick = async () => { ({ settings, strings } = await api.setLanguage(code)); render(); };
    $('lang-menu').append(b);
  }
  if (d.background) {
    $('background').onload = () => { $('background').hidden = false; };
    $('background').src = d.background;
  }
  setAccount(d.account);
  render();
});
