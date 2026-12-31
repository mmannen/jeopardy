import { connect, draw, html, icon, number, signed, store } from './shared.js';

const $ = id => document.getElementById(id);
let me = store.get('spelare') ?? {};
let state = null;
let team = null;      // valt lag i formuläret
let editing = false;  // ändrar namn eller lag i lobbyn

const live = connect({
  hello: () => ({ role: 'player', id: me.id, token: me.token }),
  on: {
    state: message => { state = message.state; render(); },
    you: message => {
      me = { id: message.id, token: message.token };
      store.set('spelare', me);
      editing = false;
      $('join-error').textContent = '';
    },
    error: message => { ($('join').hidden ? $('final-error') ?? {} : $('join-error')).textContent = message.message; }
  }
});

// Håller skärmen tänd, så att telefonen inte somnar mitt i spelet. Kräver ett tryck först.
const awake = window.NoSleep ? new window.NoSleep() : null;
document.addEventListener('click', () => {
  if (awake && !awake.isEnabled) Promise.resolve(awake.enable()).catch(() => {});
});

// ---------- Gå med ----------

function renderJoin() {
  // Föreslå laget med minst spelare tills man har valt själv.
  const chosen = team ?? state.me?.team ?? (state.teams[1].players.length < state.teams[0].players.length ? 1 : 0);
  draw($('teams'), html`${state.teams.map((t, i) => html`
    <button type="button" class="team" data-team="${i}" aria-pressed="${i === chosen}">
      <span>${t.name || 'Nytt lag'}</span>
      <small>${t.players.length ? t.players.map(p => p.name).join(', ') : t.name ? 'Ingen här än' : 'Du är först'}</small>
    </button>`)}`);
  $('team-name-field').hidden = Boolean(state.teams[chosen].name);
  $('join').dataset.team = chosen;
}

$('teams').addEventListener('click', event => {
  const button = event.target.closest('[data-team]');
  if (!button) return;
  team = Number(button.dataset.team);
  renderJoin();
});

$('join').addEventListener('submit', event => {
  event.preventDefault();
  const sent = live.send({
    t: 'join', name: $('name').value, team: Number($('join').dataset.team), teamName: $('team-name').value
  });
  $('join-error').textContent = sent ? '' : 'Ingen kontakt med spelet. Vänta ett ögonblick och försök igen.';
});

// ---------- Spela ----------

const sign = (word, below, { kind = '', size = 104, vw = 26.5 } = {}) => html`
  <div class="sign ${kind}" style="--size:${size}px;--size-vw:${vw}"><strong>${word}</strong><span>${below}</span></div>`;
const foot = (title, text) => html`<div class="foot"><b>${title}</b><p>${text}</p></div>`;
const colored = (text, t) => html`<em data-team="${t}">${text}</em>`;

function scene() {
  const { me: player, teams, phase, picking, card, final } = state;
  const mine = player.team;
  const opponent = teams[1 - mine].label;
  const dark = view => ({ glow: 'low', view });
  const bright = view => ({ glow: 'high', view });

  if (phase === 'lobby') {
    return dark(html`${sign('Vänta', 'Du är med')}
      ${foot(`Du spelar för ${teams[mine].label}`, 'Spelet börjar när spelledaren startar.')}
      <button type="button" class="link" data-do="edit">Byt namn eller lag</button>`);
  }

  if (phase === 'rules') {
    return dark(html`${sign('Kolla', 'på TV:n')}
      ${foot('Nu går vi igenom reglerna', 'Spelet börjar strax.')}`);
  }

  if (phase === 'board') {
    return dark(html`${sign('Vänta', 'Snart dags')}
      ${foot(picking === mine ? 'Ert lag väljer kort' : `${opponent} väljer kort`, 'Knappen tänds när kortet syns på TV:n.')}`);
  }

  if (phase === 'card') {
    if (player.canBuzz) {
      return bright(html`<button type="button" class="sign buzzer" style="--size:122px;--size-vw:30" data-do="buzz">
          <strong>Svara</strong><span>för ${card.value} poäng</span></button>
        ${foot('Tryck om du kan svaret', `Rätt ger ${card.value}. Fel kostar ${card.value}.`)}`);
    }
    const locked = (title, text) => dark(html`${sign('Låst', icon('lock', 64, 2), { kind: 'locked', size: 116, vw: 29 })}${foot(title, text)}`);
    if (card.buzz?.playerId === player.id) {
      return bright(html`${sign(html`Din<br>tur`, html`Du var först.<br>Säg svaret högt.`, { kind: 'lit', size: 190, vw: 46 })}
        ${foot('Spelledaren dömer', `Rätt ger ${card.value}. Fel kostar ${card.value}.`)}`);
    }
    if (card.answerShown) return dark(html`${sign('Vänta', 'Kortet är klart')}${foot('Svaret visas på TV:n', 'Snart väljs nästa kort.')}`);
    if (card.buzz) {
      const first = html`${colored(card.buzz.name, card.buzz.team)} hann före`;
      if (card.buzz.team === mine) return locked(first, 'Ditt lag svarar nu.');
      return locked(first, card.locked.includes(mine)
        ? 'Ert lag har redan svarat på det här kortet.'
        : `Svarar ${opponent} fel får ni chansen.`);
    }
    return locked('Ert lag svarade fel', card.locked.length === 2 ? 'Ingen kan svara på kortet längre.' : `Nu har ${opponent} chansen.`);
  }

  if (phase === 'result') {
    const { won } = card;
    if (won.team === mine) {
      return bright(html`${sign('Rätt!', `${signed(won.value)} till ert lag`, { kind: 'lit', size: 150, vw: 38 })}
        ${foot(`${won.name} svarade`, 'Ert lag väljer nästa kort.')}`);
    }
    return dark(html`${sign('Vänta', 'Snart dags')}${foot(`${opponent} fick ${won.value} poäng`, 'De väljer nästa kort.')}`);
  }

  if (phase === 'winner') {
    const [ours, theirs] = [teams[mine].score, teams[1 - mine].score];
    const result = `${number(ours)} mot ${number(theirs)}`;
    if (ours === theirs) return bright(html`${sign(html`Oav&shy;gjort`, result, { kind: 'lit', size: 110, vw: 27 })}${foot('Lika många poäng', 'Tack för spelet!')}`);
    if (ours > theirs) return bright(html`${sign(html`Ni<br>vann`, result, { kind: 'lit', size: 148, vw: 37 })}${foot('Grattis!', 'Tack för spelet!')}`);
    return dark(html`${sign('Tvåa', result, { size: 116, vw: 29 })}${foot(`${opponent} vann`, 'Tack för spelet!')}`);
  }
  return dark('');
}

// Formuläret i finalen ritas en gång, så att det man skriver inte försvinner när andra gissar.
function renderFinal() {
  const { me: player, final } = state;
  document.body.dataset.glow = 'low';
  if (final.revealed) {
    const mine = final.winners.includes(player.team);
    draw($('scene'), html`<div class="final"><h1>${final.clue}</h1></div>
      ${sign(number(final.answer), 'Rätt svar', { kind: 'lit', size: 84, vw: 20 })}
      ${foot(mine ? `Ert lag var närmast: ${signed(final.points)}` : final.winners.length ? `${state.teams[1 - player.team].label} var närmast` : 'Ingen gissade',
    player.guess === undefined ? 'Du skickade ingen gissning.' : `Du gissade ${number(player.guess)}.`)}`);
    return;
  }
  draw($('scene'), html`<div class="final">
    <h1>${final.clue}</h1>
    <form id="guess" novalidate>
      <label for="number">Din gissning</label>
      <input id="number" type="text" inputmode="decimal" maxlength="16" autocomplete="off" enterkeyhint="send">
      <button class="primary" type="submit" id="send-guess">Skicka gissning</button>
      <p id="final-error" class="error" role="alert"></p>
      <p id="sent" class="sent" role="status"></p>
    </form>
    <p>Närmast vinner ${number(final.points)} poäng till sitt lag. Ingen kan förlora poäng.</p>
  </div>`);
  const sent = player.guess !== undefined;
  $('sent').textContent = sent ? `Skickat: ${number(player.guess)}. Du kan ändra dig tills resultatet visas.` : '';
  $('send-guess').textContent = sent ? 'Ändra gissning' : 'Skicka gissning';
}

let couldBuzz = false;

function render() {
  if (state.phase !== 'lobby') editing = false;
  const joining = !state.me || editing;
  $('join').hidden = !joining;
  $('play').hidden = joining;
  if (joining) {
    delete document.body.dataset.glow;
    delete document.body.dataset.team;
    return renderJoin();
  }
  const { me: player } = state;
  document.body.dataset.team = player.team;
  draw($('head'), html`<div class="initial" aria-hidden="true">${[...player.name][0].toUpperCase()}</div>
    <div class="who"><b>${player.name}</b><span>${state.teams[player.team].label}</span></div>
    <div class="points" aria-label="${number(state.teams[player.team].score)} poäng">${number(state.teams[player.team].score)}</div>`);
  if (state.phase === 'final') renderFinal();
  else {
    const { glow, view } = scene();
    document.body.dataset.glow = glow;
    draw($('scene'), view);
  }
  // Står knappen kvar har trycket inte kommit fram, så då ska det gå att trycka igen.
  if (player.canBuzz) $('scene').querySelector('.pressed')?.classList.remove('pressed');
  if (player.canBuzz && !couldBuzz) navigator.vibrate?.(60);
  couldBuzz = player.canBuzz;
}

// Redan när fingret nuddar knappen, inte när det lyfts.
$('scene').addEventListener('pointerdown', event => {
  const button = event.target.closest('[data-do=buzz]');
  if (button) buzz(button);
});
$('scene').addEventListener('click', event => {
  const button = event.target.closest('[data-do]');
  if (button?.dataset.do === 'buzz') buzz(button);
  if (button?.dataset.do === 'edit') {
    editing = true;
    team = null;
    $('name').value = state.me.name;
    render();
  }
});
function buzz(button) {
  if (button.classList.contains('pressed')) return;
  if (live.send({ t: 'buzz' })) {
    button.classList.add('pressed');
    navigator.vibrate?.(120);
  }
}

$('scene').addEventListener('submit', event => {
  event.preventDefault();
  $('final-error').textContent = '';
  if (live.send({ t: 'guess', value: $('number').value })) $('number').blur();
});
