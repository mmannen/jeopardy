import { connect, draw, html, icon, number, signed, trusted } from './shared.js';
import { play, unlockSound } from './sound.js';
import { fireworks } from './fireworks.js';

const $ = id => document.getElementById(id);
const VALUES = [100, 200, 300, 400, 500];
const [stage, room, scene, bar] = ['stage', 'room', 'scene', 'bar'].map($);
let state = null;
let info = null;

connect({
  hello: () => ({ role: 'tv' }),
  on: {
    info: message => { info = message; if (state) render(); },
    state: message => {
      const before = state;
      state = message.state;
      render();
      if (before) soundFor(before, state);
    }
  }
});

function resize() {
  const scale = Math.min(innerWidth / 1280, innerHeight / 720);
  stage.style.transform = `translate(${(innerWidth - 1280 * scale) / 2}px, ${(innerHeight - 720 * scale) / 2}px) scale(${scale})`;
}
addEventListener('resize', resize);
resize();

$('unlock').addEventListener('click', async () => {
  $('unlock').hidden = true;
  unlockSound().then(() => play('open'));
  document.documentElement.requestFullscreen?.().catch(() => {});
  navigator.wakeLock?.request('screen').catch(() => {});
});

let mouseTimer;
addEventListener('mousemove', () => {
  document.body.classList.add('mouse');
  clearTimeout(mouseTimer);
  mouseTimer = setTimeout(() => document.body.classList.remove('mouse'), 2500);
});

function soundFor(before, now) {
  const buzzed = now.card?.buzz && now.card.buzz.id !== before.card?.buzz?.id;
  if (now.phase === 'winner' && before.phase !== 'winner') play('winner');
  else if (now.final?.revealed && !before.final?.revealed) play('right');
  else if (now.phase === 'result' && before.phase === 'card') play('right');
  else if ((now.card?.misses.length ?? 0) > (before.card?.misses.length ?? 0)) play('wrong');
  // Ångrar spelledaren en dom kommer samma tryck tillbaka, och då ska det vara tyst.
  else if (buzzed && before.card?.open.length && now.card.misses.length === before.card.misses.length) play('buzz', now.card.buzz.team);
  else if (now.rules && now.rules.step !== before.rules?.step) play('open');
  else if ((now.phase === 'card' && before.phase === 'board') || (now.phase === 'final' && before.phase === 'board')) play('open');
}

// ---------- Reglerna ----------

// En sida per titel i RULES i lib/game.js, i samma ordning.
const rulePages = [
  () => html`<ol class="how">
    <li><div class="show mini">${[200, 300].map(value => state.categories.slice(0, 3).map((_, c) => html`
        <div class="cell neon ${value === 300 && c === 1 ? 'picked' : ''}">${value}</div>`))}</div>
      <h2><b class="neon">1</b>Välj ett kort</h2><p>Laget som svarar rätt väljer nästa kort.</p></li>
    <li><div class="show"><div class="phone"><div class="neon">Svara</div></div></div>
      <h2><b class="neon">2</b>Tryck på telefonen</h2><p>Knappen tänds när kortet syns på TV:n.</p></li>
    <li><div class="show"><div class="turn neon glow">Din tur</div></div>
      <h2><b class="neon">3</b>Först får svara</h2><p>Säg svaret högt. Spelledaren dömer.</p></li>
  </ol>`,

  () => html`<div class="ask">
    <div class="says"><span>På TV:n står det</span><b>Den här staden är Sveriges huvudstad.</b></div>
    <div class="answers">
      <div class="bad">${icon('cross', 58, 3.2)}<b>Stockholm</b></div>
      <div class="good">${icon('check', 70, 3.2)}<b class="neon">Vad är Stockholm?</b></div>
    </div>
    <p>Börja med <b>Vad är</b> eller <b>Vem är</b>. Annars räknas det som fel.</p>
  </div>`,

  () => html`<div class="worth">
    <div class="ladder">${VALUES.map(value => html`<div class="cell neon ${value === 300 ? 'picked' : ''}">${value}</div>`)}</div>
    <p>Siffran på kortet är det ni spelar om. Så här blir det med 300:</p>
    <div class="outcomes">
      <div style="--c:var(--green)"><h2>${icon('check', 40, 3.4)}Rätt svar</h2><strong class="neon glow">+300</strong><p>Laget får poängen och väljer nästa kort.</p></div>
      <div style="--c:var(--orange)"><h2>${icon('cross', 40, 3.4)}Fel svar</h2><strong class="neon glow">−300</strong><p>Varje fel ger minus, och turen går över.</p></div>
    </div>
    <p>Det går fram och tillbaka tills någon svarar rätt eller spelledaren avslutar kortet.</p>
  </div>`,

  // Avstånden på linjen stämmer med talen: ett steg är 0,75 %.
  ({ finalPoints }) => html`<div class="closest">
    <p>Alla skriver ett tal på telefonen. Laget som är närmast får <b class="points">${number(finalPoints)}</b> poäng.</p>
    <div class="line">
      <i></i>
      <div class="pin near" data-team="0" style="left:30%"><b class="neon glow">80</b><span>Närmast!</span></div>
      <div class="pin right" style="left:45%"><b class="neon">100</b><span>Rätt svar</span></div>
      <div class="pin" data-team="1" style="left:82.5%"><b class="neon">150</b><span>För långt bort</span></div>
    </div>
    <p>Här kan ingen förlora poäng.</p>
  </div>`
];

const rulesScene = ({ step, titles, finalPoints }) => html`<div class="rules">
  <header><h1>${titles[step]}</h1><div class="dots" role="img" aria-label="Sida ${step + 1} av ${titles.length}">${titles.map((_, i) => html`<i class="${i === step ? 'on' : ''}"></i>`)}</div></header>
  ${rulePages[step]({ finalPoints })}</div>`;

// ---------- Scenen ----------

function sceneFor() {
  const { phase, card, final, teams } = state;

  if (phase === 'lobby') {
    return html`<div class="lobby">
      <h1 class="neon glow">Jeopardy<br><span class="year">2026</span></h1>
      ${info && html`<div class="scan"><div class="qr" role="img" aria-label="QR-kod till spelet">${trusted(info.qr)}</div>
        <h2>Skanna och gå med</h2><p>${info.joinUrl.replace(/^https?:\/\//, '')}</p></div>`}
    </div>`;
  }

  if (phase === 'rules') return rulesScene(state.rules);

  if (phase === 'board') {
    return html`<div class="board">
      ${state.categories.map(name => html`<div class="category ${name.length > 26 ? 'long' : ''}">${name}</div>`)}
      ${VALUES.map((value, i) => state.categories.map((_, c) => state.used.includes(`${c}-${i}`)
    ? html`<div class="cell used"></div>` : html`<div class="cell neon">${value}</div>`))}
    </div>`;
  }

  if (phase === 'card') {
    const miss = card.misses.at(-1);
    return html`<div class="top"><div class="pill blue">${card.category}</div>
        ${miss && html`<div class="miss" data-team="${miss.team}">${miss.name} svarade fel, ${signed(-card.value)}</div>`}
        <div class="points">${card.value}</div></div>
      <div class="clue"><h1 data-fit="${card.answerShown ? '46 28 110' : '76 34 330'}">${card.clue || 'Den här frågan är inte skriven än.'}</h1>
        ${card.answerShown && html`<div class="answer neon ignite" data-fit="130 48 220">${card.answer || 'Svaret saknas'}</div>`}</div>`;
  }

  if (phase === 'result') {
    return html`<div class="party ${card.answerShown ? 'with-answer' : ''}" data-team="${card.won.team}">
      <h1 class="neon glow ignite">Rätt!</h1>
      ${card.answerShown && html`<div class="answer neon" data-fit="92 40 110">${card.answer}</div>`}
      <div class="pill yellow">${signed(card.won.value)} till ${teams[card.won.team].label}</div>
    </div>`;
  }

  if (phase === 'final' && !final.revealed) {
    return html`<div class="top"><div class="pill blue">Final</div><div class="points">${number(final.points)}</div></div>
      <div class="clue"><h1 data-fit="76 34 290">${final.clue}</h1>
        <p style="font-size:30px">Gissa på telefonen. Närmast vinner.</p></div>`;
  }

  if (phase === 'final') {
    return html`<div class="finale"><div><h1>${final.clue}</h1><h2>Rätt svar</h2>
        <div class="answer neon ignite" data-fit="130 60 150">${number(final.answer)}</div></div>
      <ul class="guesses">${final.guesses.slice(0, 5).map((g, i) => html`
        <li data-team="${g.team}" class="${i === 0 ? 'best' : ''}"><span>${g.name}</span><span class="neon">${number(g.value)}</span></li>`)}
        ${!final.guesses.length && html`<li>Ingen gissade</li>`}</ul></div>`;
  }

  const [a, b] = teams.map(t => t.score);
  if (a === b) return html`<div class="party"><h1 class="neon glow ignite" data-fit="250 100 300">Oavgjort!</h1><h2>Lika många poäng</h2></div>`;
  const best = a > b ? 0 : 1;
  return html`<div class="party" data-team="${best}"><h1 class="neon glow ignite" data-fit="270 80 320">${teams[best].label}</h1><h2>vinner Jeopardy 2026!</h2></div>`;
}

// ---------- Lagen längst ner ----------

function teamBox(t) {
  const { phase, card, final, teams, picking } = state;
  const { label, name, score, players } = teams[t];
  const points = html`<div class="score neon">${number(score)}</div>`;
  const box = (look, pill) => ({ look, body: html`<div class="name" data-fit-width="34 20 ${pill ? 235 : 370}">${label}</div>${pill && html`<div class="pill">${pill}</div>`}${points}` });

  if (phase === 'lobby') {
    return { look: name ? 'on' : '', body: html`<div class="name">${name || 'Ledigt lag'}</div>
      <div class="players">${players.length ? players.map(p => html`<span>${p.name}</span>`) : 'Först in väljer namn'}</div>` };
  }
  if (phase === 'rules') return box(t === picking ? 'on' : '', t === picking && 'Börjar');
  if (phase === 'board') return box(t === picking ? 'on' : '', t === picking && 'Väljer kort');
  if (phase === 'card') {
    if (card.buzz?.team === t) {
      return { look: 'on big', body: html`<div class="who neon glow ignite" data-fit-width="170 60 430">${card.buzz.name}</div><div class="first">var<br>först</div>
        <div class="side"><div class="name" data-fit-width="28 18 205">${label}</div>${points}</div>` };
    }
    if (card.buzz) return { look: 'off small', body: html`<div class="name" data-fit-width="28 18 205">${label}</div>${points}` };
    if (card.open.includes(t)) return box('on', 'Kan svara');
    return box('off', card.locked.includes(t) && 'Låst');
  }
  if (phase === 'result') return box(t === card.won.team ? 'on' : '', t === card.won.team && 'Väljer nästa');
  if (phase === 'final' && !final.revealed) {
    const sent = players.filter(p => final.guessed.includes(p.id)).length;
    return box('on', `${sent} av ${players.length} har gissat`);
  }
  if (phase === 'final') return box(final.winners.includes(t) ? 'on' : 'off', final.winners.includes(t) && signed(final.points));
  return box(score >= teams[1 - t].score ? 'on' : 'off');
}

// ---------- Konfetti ----------

function confetti(team) {
  const lead = team === 1 ? '--pink' : '--cyan';
  const colors = ['rgb(var(--yellow))', `rgb(var(${lead}))`, '#fff'];
  return Array.from({ length: 90 }, (_, i) => {
    const x = Math.random() * 100;
    const edge = Math.abs(x - 50) / 50;
    const dot = i % 3 === 0;
    const size = 10 + Math.random() * 8;
    return html`<i style="left:${x.toFixed(1)}%;top:${(Math.random() * (12 + edge * 66) - 2).toFixed(1)}%;width:${dot ? size.toFixed(0) : 7}px;height:${(dot ? size : 30 + Math.random() * 28).toFixed(0)}px;--k:${colors[i % 5 % 3]};--r:${(Math.random() * 180).toFixed(0)}deg;--t:${(1.2 + Math.random() * 1.4).toFixed(2)}s;--d:${(Math.random() * .5).toFixed(2)}s"></i>`;
  });
}

// ---------- Rita ----------

function render() {
  const { phase, card, final, teams } = state;
  const [a, b] = teams.map(t => t.score);
  const winner = phase === 'winner' ? (a === b ? 'x' : a > b ? 0 : 1)
    : phase === 'result' ? card.won.team
      : final?.revealed && final.winners.length ? (final.winners.length > 1 ? 'x' : final.winners[0]) : null;

  document.body.dataset.phase = phase;
  room.dataset.mood = winner !== null ? 'party' : card?.buzz ? 'buzz' : '';
  room.dataset.team = winner ?? card?.buzz?.team ?? '';
  room.style.setProperty('--spot', card?.buzz?.team === 1 ? '66%' : '34%');

  bar.dataset.mode = phase === 'lobby' ? 'lobby' : card?.buzz ? `buzz${card.buzz.team}` : 'normal';
  [...bar.children].forEach((element, t) => {
    const { look, body } = teamBox(t);
    element.className = `team ${look}`;
    if (draw(element, body)) fit(element);
  });

  if (draw(scene, sceneFor())) fit(scene);

  const burning = fireworks($('fireworks'), phase === 'winner' && winner !== 'x' ? winner : null);
  const party = winner === null || phase === 'final' || burning ? '' : `${phase}-${winner}`;
  if ($('confetti').dataset.party !== party) {
    $('confetti').dataset.party = party;
    draw($('confetti'), party ? html`${confetti(winner)}` : html``);
  }
  stage.classList.add('ready');
}

// Krymper texten tills den får plats. data-fit="störst minst höjd", data-fit-width="störst minst bredd".
function fit(root) {
  for (const element of root.querySelectorAll('[data-fit], [data-fit-width]')) {
    const byWidth = 'fitWidth' in element.dataset;
    const [max, min, limit] = (element.dataset.fitWidth ?? element.dataset.fit).split(' ').map(Number);
    let size = max;
    const tooBig = () => {
      element.style.fontSize = `${size}px`;
      return byWidth ? element.scrollWidth > limit : element.offsetHeight > limit || element.scrollWidth > element.parentElement.clientWidth;
    };
    while (tooBig() && size > min) size -= 2;
  }
}
document.fonts.ready.then(() => { fit(scene); fit(bar); });
