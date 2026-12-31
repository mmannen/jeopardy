import { createServer } from 'node:http';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { randomInt } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { Game, GameError, checkQuestions } from './lib/game.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const PORT = Number(process.env.PORT) || 3000;
const GAME_FILE = path.join(DATA, 'spel.json');
const QUESTIONS_FILE = path.join(DATA, 'fragor.json');

// ---------- Sparade filer ----------

async function readJson(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    await rename(file, `${file}.trasig`);
    console.warn(`${file} gick inte att läsa och har döpts om till ${path.basename(file)}.trasig.`);
    return null;
  }
}

// Skriver en fil i taget och alltid klart, så att ett strömavbrott inte lämnar en halv fil.
const writes = new Map();
function save(file, value) {
  const text = JSON.stringify(value, null, 2);
  const next = (writes.get(file) ?? Promise.resolve())
    .then(() => writeFile(`${file}.tmp`, text))
    .then(() => rename(`${file}.tmp`, file))
    .catch(error => console.error(`Kunde inte spara ${file}: ${error.message}`));
  writes.set(file, next);
  return next;
}

await mkdir(DATA, { recursive: true });
const saved = await readJson(GAME_FILE);
// Har ingen ändrat eller importerat frågor på den här datorn används de som följer med spelet.
const questions = await readJson(QUESTIONS_FILE)
  ?? JSON.parse(await readFile(path.join(ROOT, 'fragor.json'), 'utf8'));

const game = new Game({ questions: checkQuestions(questions), saved: saved?.game });
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const adminCode = (process.env.ADMIN_KOD || saved?.adminCode
  || Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).toUpperCase();
const saveGame = () => save(GAME_FILE, { adminCode, game });
await saveGame();

// ---------- Adresser ----------

function lanAddress() {
  const found = Object.entries(networkInterfaces())
    .filter(([name]) => !/^(docker|br-|veth|vEthernet|utun|tun|tap|vmnet|vboxnet)/i.test(name))
    .flatMap(([, list]) => list)
    .filter(item => item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.'))
    .map(item => item.address);
  return found.find(a => a.startsWith('192.168.')) ?? found[0] ?? null;
}

// Öppnas TV-sidan som localhost måste telefonerna ändå få datorns riktiga adress.
function joinUrl(request) {
  if (process.env.ADRESS) return process.env.ADRESS.replace(/\/+$/, '');
  const host = request.headers.host ?? '';
  const lan = lanAddress();
  if (/^(localhost|127\.|\[::1\])/.test(host) && lan) return `http://${lan}:${PORT}`;
  const protocol = String(request.headers['x-forwarded-proto'] ?? 'http').split(',')[0];
  return `${protocol === 'https' ? 'https' : 'http'}://${host}`;
}

// ---------- Sidor ----------

const PAGES = { '/': 'index.html', '/tv': 'tv.html', '/admin': 'admin.html' };
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

const server = createServer(async (request, response) => {
  try {
    const { pathname } = new URL(request.url, 'http://x');
    const route = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    const file = route === '/js/nosleep.js'
      ? path.join(ROOT, 'node_modules/nosleep.js/dist/NoSleep.min.js')
      : path.join(PUBLIC, PAGES[route] ?? decodeURIComponent(route));
    const type = TYPES[path.extname(file)];
    if (!type || (request.method !== 'GET' && request.method !== 'HEAD')
      || (file.startsWith(PUBLIC) ? !file.startsWith(PUBLIC + path.sep) : route !== '/js/nosleep.js')) {
      throw new Error('finns inte');
    }
    const body = await readFile(file);
    response.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': type === 'font/woff2' ? 'public, max-age=604800' : 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    });
    response.end(body);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Sidan finns inte.');
  }
});

// ---------- Livekoppling ----------

const sockets = new WebSocketServer({ server, maxPayload: 256 * 1024 });
const send = (socket, message) => socket.readyState === 1 && socket.send(JSON.stringify(message));

function viewFor(socket) {
  if (socket.role === 'admin') return game.adminView();
  if (socket.role === 'tv') return game.tvView();
  const player = game.playerFor(socket.playerId, socket.token);
  return player ? game.playerView(player) : game.publicView();
}

function broadcast() {
  game.online = new Set([...sockets.clients]
    .filter(s => s.readyState === 1 && s.role === 'player' && s.playerId).map(s => s.playerId));
  for (const socket of sockets.clients) if (socket.role) send(socket, { t: 'state', state: viewFor(socket) });
}

const handlers = {
  async hello(socket, message) {
    if (message.role === 'admin') {
      if (socket.checking) return;
      if (String(message.code ?? '').trim().toUpperCase() !== adminCode) {
        // En sekunds väntan gör det meningslöst att gissa sig fram till koden.
        socket.checking = true;
        await new Promise(resolve => setTimeout(resolve, 1000));
        socket.checking = false;
        return send(socket, { t: 'denied' });
      }
    } else if (message.role === 'player') {
      const player = game.playerFor(message.id, message.token);
      socket.playerId = player?.id;
      socket.token = player?.token;
    } else if (message.role !== 'tv') {
      return;
    }
    socket.role = message.role;
    if (socket.role !== 'player') {
      send(socket, { t: 'info', joinUrl: socket.joinUrl, qr: await QRCode.toString(socket.joinUrl, { type: 'svg', margin: 0, color: { light: '#0000' } }) });
    }
    broadcast();
  },

  join(socket, message) {
    if (socket.role !== 'player') return;
    const player = game.join({ ...message, playerId: socket.playerId, token: socket.token });
    socket.playerId = player.id;
    socket.token = player.token;
    send(socket, { t: 'you', id: player.id, token: player.token });
    changed();
  },

  buzz(socket) {
    const player = game.playerFor(socket.playerId, socket.token);
    if (player && game.buzz(player)) changed();
  },

  guess(socket, message) {
    const player = game.playerFor(socket.playerId, socket.token);
    if (!player) return;
    game.guess(player, message.value);
    changed();
  },

  admin(socket, message) {
    if (socket.role !== 'admin') return;
    const result = game.admin(message);
    if (result?.questionsChanged) save(QUESTIONS_FILE, game.questions);
    changed();
  }
};

function changed() {
  broadcast();
  saveGame();
}

sockets.on('connection', (socket, request) => {
  socket.joinUrl = joinUrl(request);
  socket.alive = true;
  socket.on('pong', () => { socket.alive = true; });
  socket.on('error', () => {});
  socket.on('close', () => { if (socket.role === 'player') broadcast(); });
  socket.on('message', async data => {
    try {
      const message = JSON.parse(data);
      if (message && Object.hasOwn(handlers, message.t)) await handlers[message.t](socket, message);
    } catch (error) {
      if (error instanceof GameError) send(socket, { t: 'error', message: error.message });
      else if (!(error instanceof SyntaxError)) console.error(error);
    }
  });
});

// Telefoner som tappat nätet märks inte annars. Klienterna lyssnar efter ping på samma sätt.
setInterval(() => {
  for (const socket of sockets.clients) {
    if (!socket.alive) {
      socket.terminate();
      continue;
    }
    socket.alive = false;
    socket.ping();
    send(socket, { t: 'ping' });
  }
}, 8000).unref();

// ---------- Start ----------

const failed = error => {
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${PORT} är upptagen. Är spelet redan igång? Välj annars en annan port: PORT=3001 npm start`
    : error);
  process.exit(1);
};
server.on('error', failed);
sockets.on('error', failed);

server.listen(PORT, async () => {
  const lan = lanAddress();
  const base = process.env.ADRESS?.replace(/\/+$/, '') ?? `http://${lan ?? 'localhost'}:${PORT}`;
  const admin = `${base}/admin#kod=${adminCode}`;
  console.log(`
  Jeopardy 2026 är igång

  TV:n         http://localhost:${PORT}/tv
  Spelarna     ${base}
  Spelledaren  ${base}/admin
  Din kod      ${adminCode}

  Skanna med din egen telefon för att bli spelledare:
`);
  console.log(await QRCode.toString(admin, { type: 'terminal', small: true }));
  if (!lan && !process.env.ADRESS) console.log('  Datorn verkar inte vara på något nätverk, så telefonerna når inte spelet än.\n');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await saveGame();
    process.exit(0);
  });
}
