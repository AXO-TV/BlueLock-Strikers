// Statut Discord. Sans applicationId, ou si Discord est fermé, il ne se passe rien.
const { Client } = require('@xhayper/discord-rpc');

class Presence {
  async start(clientId) {
    if (!/^\d{15,22}$/.test(clientId) || this.client) return;
    const client = new Client({ clientId });
    this.client = client;
    client.on('disconnected', () => { if (this.client === client) this.client = null; });
    try { await client.login(); if (this.last) this.set(...this.last); } catch { this.client = null; }
  }
  set(details, url, since) {
    this.last = [details, url, since];
    this.client?.user?.setActivity({
      details,
      state: 'Blue Lock : STRIKERS',
      startTimestamp: since,
      buttons: url ? [{ label: 'Rejoindre le Discord', url }] : undefined,
    }).catch(() => {});
  }
  stop() { this.client?.destroy().catch(() => {}); }
}

module.exports = { Presence };
