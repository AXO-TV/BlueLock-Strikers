// Installe Minecraft + NeoForge + Java et lance le jeu (moteur : minecraft-java-core).
const path = require('path');
const { Launch } = require('minecraft-java-core');

const INSTANCE = 'strikers';
const gameDir = (root) => path.join(root, 'instances', INSTANCE);

// Le moteur continue après un téléchargement raté et lance un jeu incomplet :
// ici on recommence jusqu'à 3 fois, et on s'arrête s'il manque encore quelque chose.
class ReliableLaunch extends Launch {
  emit(event, ...args) {
    if (event === 'error' && this.preparing) { this.failure = args[0]; return true; }
    return super.emit(event, ...args);
  }
  async DownloadGame() {
    for (let attempt = 1; attempt <= 3; attempt++) {
      this.preparing = true;
      this.failure = null;
      let data;
      try { data = await super.DownloadGame(); } catch (e) { this.failure = e; } finally { this.preparing = false; }
      if (data && !this.failure) return data;
    }
    const f = this.failure;
    return { error: String(f?.error?.message ?? f?.error ?? f?.message ?? 'téléchargement impossible') };
  }
}

function launchGame({ root, account, settings, config }, on) {
  const game = new ReliableLaunch();
  let speed = 0;
  let started = false;
  game.on('check', (n, total) => on.step('Vérification des fichiers', n / total));
  game.on('speed', (s) => { speed = s; });
  game.on('progress', (n, total) => on.step('Téléchargement du jeu', total ? n / total : 0, speed));
  game.on('patch', () => on.step('Installation de NeoForge', null));
  game.on('extract', () => on.step('Installation de Java', null));
  game.on('data', (line) => {
    on.log(String(line));
    if (String(line).startsWith('Launching with arguments')) on.step('Ouverture de Minecraft', 1);
    else if (!started && /ImmediateWindowProvider|Setting user:|Backend library: LWJGL/.test(line)) { started = true; on.started(); }
  });
  game.on('close', (code) => on.closed(code, started));
  game.on('error', (e) => on.error(new Error(String(e?.error?.message ?? e?.error ?? e?.message ?? e))));

  const args = settings.joinServer && config.host && !config.maintenance
    ? ['--quickPlayMultiplayer', config.port === 25565 ? config.host : `${config.host}:${config.port}`] : [];

  return game.Launch({
    path: root,
    instance: INSTANCE,
    authenticator: account,
    version: config.minecraft,
    timeout: 30000,
    downloadFileMultiple: 10,
    loader: { type: 'neoforge', build: config.neoforge, enable: true },
    memory: { min: '1G', max: `${settings.ram}G` },
    screen: { width: settings.width, height: settings.height, fullscreen: settings.fullscreen },
    GAME_ARGS: args,
  });
}

module.exports = { launchGame, gameDir, ReliableLaunch };
