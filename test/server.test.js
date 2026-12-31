import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORT = 3900 + (process.pid % 90);
const ROOT = path.join(import.meta.dirname, '..');
let data, server;

async function start() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT, env: { ...process.env, PORT, DATA_DIR: data, ADMIN_KOD: 'TESTKOD' }, stdio: ['ignore', 'pipe', 'inherit']
  });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', text => String(text).includes('Din kod') && resolve());
    server.on('exit', code => reject(new Error(`servern stannade: ${code}`)));
  });
}
const stop = () => new Promise(resolve => { server.removeAllListeners('exit'); server.on('exit', resolve); server.kill('SIGTERM'); });

before(async () => {
  data = await mkdtemp(path.join(tmpdir(), 'jeopardy-'));
  const questions = JSON.parse(await readFile(path.join(ROOT, 'fragor.exempel.json'), 'utf8'));
  questions.categories[5].cards[2] = { clue: 'Vem gjorde burken?', answer: 'Hemligheten' };
  questions.final = { clue: 'Hur många?', answer: '100', points: 1000 };
  await writeFile(path.join(data, 'fragor.json'), JSON.stringify(questions));
  await start();
});
after(async () => {
  await stop();
  await rm(data, { recursive: true, force: true });
});

function client(hello) {
  const socket = new WebSocket(`ws://localhost:${PORT}`);
  const got = [];
  const waiting = [];
  socket.on('message', raw => {
    got.push(JSON.parse(raw));
    for (const check of [...waiting]) check();
  });
  socket.on('open', () => socket.send(JSON.stringify({ t: 'hello', ...hello })));
  const until = condition => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`väntade förgäves: ${condition}`)), 4000);
    const check = () => {
      const hit = got.findLast(condition);
      if (!hit) return;
      clearTimeout(timer);
      waiting.splice(waiting.indexOf(check), 1);
      resolve(hit);
    };
    waiting.push(check);
    check();
  });
  return {
    got, until, close: () => socket.close(),
    send: message => socket.send(JSON.stringify(message)),
    state: condition => until(m => m.t === 'state' && condition(m.state) && m === got.findLast(x => x.t === 'state'))
  };
}

test('ett helt kort: gå med, öppna, trycka, döma, och svaret läcker inte', async () => {
  const admin = client({ role: 'admin', code: 'testkod' });
  const tv = client({ role: 'tv' });
  const lisa = client({ role: 'player' });
  const sara = client({ role: 'player' });
  await Promise.all([admin, tv, lisa, sara].map(c => c.state(() => true)));

  lisa.send({ t: 'join', name: 'Lisa', team: 0, teamName: 'Glittergänget' });
  sara.send({ t: 'join', name: 'Sara', team: 1, teamName: 'Team Mogga' });
  await tv.state(s => s.teams[0].name === 'Glittergänget' && s.teams[1].name === 'Team Mogga');

  admin.send({ t: 'admin', do: 'start' });
  await Promise.all([tv, lisa, sara].map(c => c.state(s => s.phase === 'rules')));
  admin.send({ t: 'admin', do: 'play' });
  admin.send({ t: 'admin', do: 'open', c: 5, i: 2 });
  await Promise.all([lisa, sara].map(c => c.state(s => s.me?.canBuzz)));
  assert.equal((await tv.state(s => s.card)).state.card.clue, 'Vem gjorde burken?');

  lisa.send({ t: 'buzz' });
  sara.send({ t: 'buzz' });
  const { state } = await admin.state(s => s.card?.buzz);
  assert.equal(state.card.answer, 'Hemligheten');
  admin.send({ t: 'admin', do: 'judge', buzzId: state.card.buzz.id, right: true });
  const winner = state.card.buzz.team;
  const result = await tv.state(s => s.phase === 'result');
  assert.equal(result.state.teams[winner].score, 300);

  for (const other of [tv, lisa, sara]) assert.equal(JSON.stringify(other.got).includes('Hemligheten'), false);
  for (const c of [admin, tv, lisa, sara]) c.close();
});

test('fel kod släpper inte in någon, och spelare kan inte styra spelet', async () => {
  const guess = client({ role: 'admin', code: 'FEL' });
  await guess.until(m => m.t === 'denied');
  assert.equal(guess.got.some(m => m.t === 'state'), false);
  guess.send({ t: 'admin', do: 'restart', everyone: true });

  const cheat = client({ role: 'player' });
  await cheat.state(() => true);
  cheat.send({ t: 'admin', do: 'restart', everyone: true });
  cheat.send({ t: 'buzz' });
  cheat.send({ t: '__proto__' });

  const tv = client({ role: 'tv' });
  const { state } = await tv.state(() => true);
  assert.equal(state.phase, 'result');
  assert.equal(state.teams[0].players.length, 1);
  for (const c of [guess, cheat, tv]) c.close();
});

test('spelet och spelarna finns kvar efter en omstart', async () => {
  const lisa = client({ role: 'player' });
  await lisa.state(() => true);
  lisa.send({ t: 'join', name: 'Bo', team: 0 });
  const you = await lisa.until(m => m.t === 'you');
  lisa.close();
  await stop();
  await start();
  const again = client({ role: 'player', id: you.id, token: you.token });
  const { state } = await again.state(s => s.me);
  assert.equal(state.me.name, 'Bo');
  assert.equal(state.phase, 'result');
  again.close();
});

test('sidorna finns, men inte sparade filer eller källkod', async () => {
  const get = url => fetch(`http://localhost:${PORT}${url}`);
  for (const url of ['/', '/tv', '/admin', '/js/nosleep.js', '/css/base.css']) assert.equal((await get(url)).status, 200, url);
  for (const url of ['/data/fragor.json', '/fragor.exempel.json', '/server.js', '/..%2fserver.js', '/%2e%2e/data/spel.json', '/..%2fpublic-x/a.js']) {
    assert.equal((await get(url)).status, 404, url);
  }
});
