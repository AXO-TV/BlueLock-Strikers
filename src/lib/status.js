// Interroge le serveur Minecraft comme le fait la liste multijoueur du jeu.
const net = require('net');
const dns = require('dns/promises');

function varint(n) {
  const out = [];
  do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n);
  return Buffer.from(out);
}
function readVarint(buf, at) {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (at + i >= buf.length) return null;
    value |= (buf[at + i] & 0x7f) << (7 * i);
    if (!(buf[at + i] & 0x80)) return { value, next: at + i + 1 };
  }
  throw new Error('réponse illisible');
}
const packet = (...parts) => { const body = Buffer.concat(parts); return Buffer.concat([varint(body.length), body]); };

async function ping(host, port = 25565, timeout = 5000) {
  let target = { name: host, port };
  if (port === 25565 && !net.isIP(host)) {
    const srv = await resolveSrv(`_minecraft._tcp.${host}`);
    if (srv[0]) target = srv[0];
  }
  return new Promise((resolve, reject) => {
    const socket = net.connect(target.port, target.name);
    let buf = Buffer.alloc(0);
    const fail = (e) => { clearTimeout(timer); socket.destroy(); reject(e); };
    const timer = setTimeout(() => fail(new Error('délai dépassé')), timeout);
    socket.on('error', fail);
    socket.on('close', () => fail(new Error('connexion fermée')));
    socket.on('connect', () => {
      const name = Buffer.from(host);
      const p = Buffer.alloc(2);
      p.writeUInt16BE(port);
      socket.write(Buffer.concat([packet(varint(0), varint(767), varint(name.length), name, p, varint(1)), packet(varint(0))]));
    });
    socket.on('data', (chunk) => {
      try {
        buf = Buffer.concat([buf, chunk]);
        if (buf.length > 4e6) throw new Error('réponse trop longue');
        const len = readVarint(buf, 0);
        if (!len || buf.length < len.next + len.value) return;
        const id = readVarint(buf, len.next);
        const size = readVarint(buf, id.next);
        const json = JSON.parse(buf.toString('utf8', size.next, size.next + size.value));
        clearTimeout(timer);
        resolve({ online: json.players?.online ?? 0, max: json.players?.max ?? 0 });
        socket.destroy();
      } catch (e) { fail(e); }
    });
  });
}

// Port caché derrière l'adresse (enregistrement SRV). Certains DNS de box refusent cette
// question : on la pose alors en HTTPS à un DNS public.
async function resolveSrv(name) {
  try { return await dns.resolveSrv(name); } catch { /* deuxième essai ci-dessous */ }
  try {
    const res = await fetch(`https://dns.google/resolve?type=SRV&name=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(4000) });
    return ((await res.json()).Answer ?? []).filter((a) => a.type === 33).map((a) => {
      const [, , port, host] = a.data.split(' ');
      return { name: host.replace(/\.$/, ''), port: Number(port) };
    });
  } catch { return []; }
}

module.exports = { ping };
