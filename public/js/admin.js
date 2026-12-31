import { connect, draw, html, icon, number, signed, store, trusted } from './shared.js';

const $ = id => document.getElementById(id);
const VALUES = [100, 200, 300, 400, 500];
const view = $('view');

// Länken i QR-koden i terminalen bär koden. Ta bort den ur adressfältet direkt.
const fromLink = new URLSearchParams(location.hash.slice(1)).get('kod');
if (fromLink) {
  store.set('kod', fromLink);
  history.replaceState(null, '', location.pathname);
}
let code = fromLink ?? store.get('kod') ?? '';
let state = null;
let info = null;
let page = 'game'; // game | people | questions
let importing = false;

const live = connect({
  hello: () => ({ role: 'admin', code }),
  on: {
    info: message => {
      info = message;
      store.set('kod', code);
      $('login').hidden = true;
      view.hidden = false;
    },
    state: message => {
      state = message.state;
      if (editor.dirty) editor.save();
      render();
    },
    denied: () => {
      $('login').hidden = false;
      view.hidden = true;
      if (code) $('login-error').textContent = 'Koden stämmer inte.';
      document.documentElement.classList.remove('offline');
    },
    error: message => { importing = false; toast(message.message); }
  }
});
const act = (name, details) => live.send({ t: 'admin', do: name, ...details })
  || toast('Ingen kontakt med spelet. Försök igen om en stund.');

$('login').addEventListener('submit', event => {
  event.preventDefault();
  $('login-error').textContent = '';
  code = $('code').value.trim();
  live.hello();
});

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}

const awake = window.NoSleep ? new window.NoSleep() : null;
document.addEventListener('click', () => {
  if (awake && !awake.isEnabled) Promise.resolve(awake.enable()).catch(() => {});
});

// ---------- Delar ----------

const undoButton = () => html`<button type="button" class="wide" data-do="undo" data-id="${state.undo?.id}" ${state.undo ? '' : 'disabled'}>Ångra
  ${state.undo && html`<small>${state.undo.label}</small>`}</button>`;

const scores = () => html`<div class="scores">${state.teams.map((t, i) => html`<div data-team="${i}">
  <div class="score ${i === state.picking && state.phase === 'board' ? 'on' : ''}"><span>${t.label}</span><b>${number(t.score)}</b></div>
  <button type="button" class="step" data-do="adjust" data-t="${i}" data-delta="-100" aria-label="Ta bort 100 poäng från ${t.label}">−</button>
  <button type="button" class="step" data-do="adjust" data-t="${i}" data-delta="100" aria-label="Ge 100 poäng till ${t.label}">+</button></div>`)}</div>`;

// Långa svar får mindre text så att de ändå syns direkt.
const secret = answer => html`<div class="secret"><div class="row"><span>Rätt svar</span><span>Syns bara här</span></div>
  <strong style="font-size:${answer.length < 12 ? 62 : answer.length < 22 ? 44 : 30}px">${answer || 'Svaret är inte skrivet än'}</strong></div>`;

const showAnswerButton = () => html`<button type="button" class="wide" data-do="showAnswer" ${state.card.answerShown ? 'disabled' : ''}>
  ${state.card.answerShown ? 'Svaret visas på TV:n' : 'Visa svaret på TV:n'}</button>`;

const missing = () => state.questions.categories.flatMap(c => c.cards).filter(card => !card.clue || !card.answer).length;

// ---------- Sidor ----------

function lobbyPage() {
  const empty = state.teams.filter(t => !t.players.length);
  return html`
    <h1 class="title">Lobby</h1>
    ${info && html`<div class="join"><div class="qr" role="img" aria-label="QR-kod till spelet">${trusted(info.qr)}</div>
      <p>Spelarna går in på<br>${info.joinUrl.replace(/^https?:\/\//, '')}</p></div>`}
    ${teamsEditor()}
    <div class="stack"><h2 style="font-weight:700">Vem väljer första kortet?</h2>
      <div class="pair choice">${state.teams.map((t, i) => html`
        <button type="button" data-team="${i}" data-do="picking" data-t="${i}" aria-pressed="${i === state.picking}">${t.label}</button>`)}</div></div>
    <button type="button" class="wide" data-page="questions">Frågor
      <small>${missing() ? `${missing()} av 30 kort är inte klara` : 'Alla 30 kort är klara'}</small></button>
    <div class="bottom">
      ${empty.length > 0 && html`<p>${empty.length === 2 ? 'Ingen har gått med än.' : `${empty[0].label} har inga spelare än.`}</p>`}
      <button type="button" class="wide yellow" data-do="start">Gå till reglerna</button>
    </div>`;
}

const teamsEditor = () => state.teams.map((t, i) => html`<section class="people" data-team="${i}">
  <input type="text" maxlength="20" value="${t.name}" placeholder="Lag ${i + 1}" data-rename="${i}" aria-label="Namn på lag ${i + 1}">
  <ul class="stack">${t.players.map(p => html`<li class="${p.online ? '' : 'away'}"><span>${p.name}${!p.online && html`<small>Inte ansluten</small>`}</span>
    <button type="button" class="small" data-do="movePlayer" data-id="${p.id}" aria-label="Flytta ${p.name} till andra laget">Byt lag</button>
    <button type="button" class="small remove" data-do="removePlayer" data-id="${p.id}" data-ask="Ta bort ${p.name} från spelet?" aria-label="Ta bort ${p.name}">${icon('cross', 20, 3)}</button></li>`)}
    ${!t.players.length && html`<li>Inga spelare än</li>`}</ul></section>`);

// Stöd för dig som läser högt. Samma ordning som RULES i lib/game.js.
const ruleNotes = [
  () => 'Ett lag väljer ett kort. Den som trycker först på sin telefon får svara. Den som svarar rätt väljer nästa kort till sitt lag.',
  () => 'Svaret måste vara en fråga, till exempel ”Vad är Stockholm?”. Annars räknas det som fel.',
  () => 'Rätt ger poängen på kortet. Fel ger lika många minuspoäng och låser hela laget, och då får det andra laget chansen.',
  points => `Alla skriver ett tal på telefonen. Laget som är närmast får ${number(points)} poäng. Ingen kan förlora poäng.`
];

function rulesPage() {
  const { step, titles, finalPoints } = state.rules;
  const last = step === titles.length - 1;
  return html`
    <div class="row"><h1 class="title">Regler</h1><span class="pill">${step + 1} av ${titles.length}</span></div>
    <div class="now idle"><p>På TV:n nu</p><b>${titles[step]}</b></div>
    <p class="clue">${ruleNotes[step](finalPoints)}</p>
    <div class="bottom">
      ${!last && html`<button type="button" class="wide" data-do="play">Hoppa över reglerna</button>`}
      ${step
    ? html`<button type="button" class="wide" data-do="rules" data-step="${step - 1}">Tillbaka</button>`
    : html`<button type="button" class="wide" data-do="toLobby">Tillbaka till lobbyn</button>`}
      ${last
    ? html`<button type="button" class="wide yellow" data-do="play">Starta spelet</button>`
    : html`<button type="button" class="wide yellow" data-do="rules" data-step="${step + 1}">Nästa: ${titles[step + 1]}</button>`}
    </div>`;
}

function boardPage() {
  const left = 30 - state.used.length;
  return html`
    <div class="row"><h1 class="title">Välj kort</h1>
      <button type="button" class="tag" data-team="${state.picking}" data-do="picking" data-t="${1 - state.picking}" aria-label="${state.teams[state.picking].label} väljer. Byt lag.">
        ${state.teams[state.picking].label} väljer ${icon('swap', 18, 2.6)}</button></div>
    <div class="categories">${state.questions.categories.map((category, c) => html`<section><h2>${category.name}</h2>
      <div class="cards">${VALUES.map((value, i) => {
    const used = state.used.includes(`${c}-${i}`);
    const { clue, answer } = category.cards[i];
    return html`<button type="button" data-do="open" data-c="${c}" data-i="${i}" ${used ? 'disabled' : ''} class="${!used && (!clue || !answer) ? 'empty' : ''}"
          aria-label="${category.name} ${value}${used ? ', spelat' : !clue || !answer ? ', inte klart' : ''}">${used ? '' : value}</button>`;
  })}</div></section>`)}</div>
    ${left === 0 && html`<p><b>Alla kort är spelade.</b> Dags för finalen.</p>`}
    <div class="bottom">${scores()}
      <div class="pair">${undoButton()}<button type="button" class="wide" data-do="final" data-ask="${left ? `Det är ${left} kort kvar. Gå till finalen ändå?` : ''}">Gå till finalen</button></div>
      <div class="pair"><button type="button" class="wide" data-page="people">Spelare och lag</button><button type="button" class="wide" data-page="questions">Frågor</button></div>
      <button type="button" class="wide" data-do="winner" data-ask="Avsluta utan final och visa vinnaren?">Avsluta utan final</button></div>`;
}

function cardPage() {
  const { card, teams } = state;
  const { buzz, locked, open, value } = card;
  let status;
  if (buzz) {
    status = html`<div class="now on" data-team="${buzz.team}"><b>${buzz.name} svarar</b><p>${teams[buzz.team].label} var först</p></div>`;
  } else if (card.answerShown) {
    status = html`<div class="now idle"><b>Svaret visas på TV:n</b><p>Ingen kan trycka längre.</p></div>`;
  } else if (!open.length) {
    status = html`<div class="now idle"><b>Båda lagen svarade fel</b><p>Visa svaret eller gå till brädet.</p></div>`;
  } else {
    status = html`<div class="now idle"><b>Väntar på ett tryck</b><p>${locked.length ? `Bara ${teams[open[0]].label} kan svara nu.` : 'Båda lagen kan svara.'}</p></div>`;
  }
  const done = !buzz && !open.length;
  return html`
    <div class="row"><span class="pill">${card.category}</span><span class="points" style="font-size:34px;line-height:1.1">${value}</span></div>
    <p class="clue">${card.clue || 'Den här frågan är inte skriven än.'}</p>
    ${secret(card.answer)}
    ${status}
    ${!done && html`<div class="judge">
      <button type="button" style="--k:var(--green)" data-do="judge" data-right="1" data-buzz="${buzz?.id}" ${buzz ? '' : 'disabled'}>${icon('check', 40, 3.2)}<span><b>Rätt</b><span>${signed(value)} poäng</span></span></button>
      <button type="button" style="--k:var(--orange)" data-do="judge" data-buzz="${buzz?.id}" ${buzz ? '' : 'disabled'}>${icon('cross', 40, 3.2)}<span><b>Fel</b><span>${signed(-value)} poäng</span></span></button>
    </div>`}
    <div class="bottom">${showAnswerButton()}
      <div class="pair">${undoButton()}<button type="button" class="wide ${done ? 'yellow' : ''}" data-do="toBoard" ${buzz ? 'disabled' : ''}>${done ? 'Till brädet' : 'Stäng kortet'}</button></div></div>`;
}

function resultPage() {
  const { card, teams } = state;
  return html`
    <div class="row"><span class="pill">${card.category}</span><span class="points" style="font-size:34px;line-height:1.1">${card.value}</span></div>
    ${secret(card.answer)}
    <div class="now on" data-team="${card.won.team}"><b>${signed(card.won.value)} till ${teams[card.won.team].label}</b><p>${card.won.name} svarade rätt. Laget väljer nästa kort.</p></div>
    ${scores()}
    <div class="bottom">${showAnswerButton()}${undoButton()}
      <button type="button" class="wide yellow" data-do="toBoard">Till brädet</button></div>`;
}

function finalPage() {
  const { final, teams } = state;
  const players = teams.flatMap(t => t.players);
  const waiting = players.filter(p => !final.guessed.includes(p.id));
  return html`
    <div class="row"><h1 class="title">Finalen</h1><span class="points" style="font-size:34px;line-height:1.1">${number(final.points)}</span></div>
    <p class="clue">${final.clue}</p>
    ${secret(number(final.answer))}
    <div class="stack"><h2 style="font-weight:700">Gissningar, närmast först</h2>
      <ul class="guesses">${final.guesses.map(g => html`<li data-team="${g.team}"><span>${g.name}</span><span>${number(g.value)}</span></li>`)}</ul>
      ${final.revealed
    ? html`<p>${final.winners.length === 2 ? 'Lika nära! Båda lagen får poängen.' : final.winners.length ? `${teams[final.winners[0]].label} får ${number(final.points)} poäng.` : 'Ingen gissade, så ingen får poäng.'}</p>`
    : html`<p>${waiting.length ? `Väntar på ${waiting.map(p => p.name).join(', ')}.` : players.length ? 'Alla har gissat.' : 'Inga spelare är med.'}</p>`}</div>
    ${final.revealed && scores()}
    <div class="bottom">${undoButton()}
      ${final.revealed
    ? html`<button type="button" class="wide yellow" data-do="winner">Visa vinnaren</button>`
    : html`<button type="button" class="wide yellow" data-do="revealFinal" data-ask="${waiting.length && final.guesses.length ? 'Alla har inte gissat än. Visa resultatet ändå?' : ''}">Visa resultatet på TV:n</button>`}</div>`;
}

function winnerPage() {
  const [a, b] = state.teams;
  return html`<h1 class="title">${a.score === b.score ? 'Oavgjort!' : `${(a.score > b.score ? a : b).label} vann!`}</h1>
    ${scores()}
    <div class="bottom">${undoButton()}${restartButtons()}</div>`;
}

const restartButtons = () => html`
  <button type="button" class="wide" data-do="restart" data-ask="Nollställa poängen och alla kort? Spelarna är kvar.">Nytt spel, samma spelare</button>
  <button type="button" class="wide danger" data-do="restart" data-everyone="1" data-ask="Ta bort alla spelare, lagnamn och poäng? Frågorna är kvar.">Töm allt</button>`;

function peoplePage() {
  return html`<div class="head"><button type="button" class="back" data-page="game" aria-label="Tillbaka till spelet">${icon('back')}</button><h1 class="title">Spelare och lag</h1></div>
    ${teamsEditor()}
    <div class="bottom">${restartButtons()}</div>`;
}

// ---------- Frågor ----------

const editor = {
  dirty: false,
  timer: null,

  open() {
    const q = state.questions;
    const field = (path, label, value, max, rows) => html`<label>${label}${rows
      ? html`<textarea rows="${rows}" maxlength="${max}" data-path="${path}">${value}</textarea>`
      : html`<input type="text" maxlength="${max}" value="${value}" data-path="${path}" autocomplete="off">`}</label>`;
    draw(view, html``);
    draw(view, html`<div class="head"><button type="button" class="back" data-page="game" aria-label="Tillbaka till spelet">${icon('back')}</button>
        <h1 class="title">Frågor</h1><span class="status" id="saved" role="status">Sparas direkt</span></div>
      ${q.categories.map((category, c) => html`<details name="category"><summary>${category.name} <small>${category.cards.filter(k => k.clue && k.answer).length} av 5 klara</small></summary>
        <div class="edit">${field(`categories.${c}.name`, 'Kategorins namn', category.name, 40)}
          ${category.cards.map((card, i) => html`<fieldset><legend>${VALUES[i]}</legend>
            ${field(`categories.${c}.cards.${i}.clue`, 'Ledtråd på TV:n', card.clue, 300, 3)}
            ${field(`categories.${c}.cards.${i}.answer`, 'Rätt svar', card.answer, 120)}</fieldset>`)}</div></details>`)}
      <details name="category"><summary>Final <small>närmast vinner</small></summary><div class="edit"><fieldset>
        ${field('final.clue', 'Fråga', q.final.clue, 300, 3)}
        ${field('final.answer', 'Rätt svar i siffror', q.final.answer, 30)}
        ${field('final.points', 'Poäng till det lag som är närmast', q.final.points, 5)}</fieldset></div></details>
      <div class="bottom"><div class="pair">
        <label class="wide file">Importera fil<input type="file" id="import" accept=".json,application/json"></label>
        <button type="button" class="wide" id="export">Exportera fil</button></div></div>`);
  },

  // Läser hela formuläret, så att filen på servern alltid är komplett.
  read() {
    const questions = structuredClone(state.questions);
    for (const input of view.querySelectorAll('[data-path]')) {
      const keys = input.dataset.path.split('.');
      const last = keys.pop();
      keys.reduce((object, key) => object[key], questions)[last] = input.value;
    }
    return questions;
  },

  changed() {
    this.dirty = true;
    $('saved').textContent = 'Sparar …';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), 500);
  },

  save() {
    clearTimeout(this.timer);
    if (!this.dirty || page !== 'questions') return;
    if (live.send({ t: 'admin', do: 'questions', questions: this.read() })) {
      this.dirty = false;
      $('saved').textContent = 'Sparat';
    } else {
      $('saved').textContent = 'Inte sparat än';
    }
  }
};

view.addEventListener('input', event => {
  if (event.target.dataset.path) editor.changed();
});

view.addEventListener('change', async event => {
  const { target } = event;
  if (target.dataset.rename !== undefined) act('renameTeam', { team: Number(target.dataset.rename), name: target.value });
  if (target.id === 'import' && target.files[0]) {
    let questions;
    try {
      questions = JSON.parse(await target.files[0].text());
    } catch {
      target.value = '';
      return toast('Filen gick inte att läsa. Den ska vara en frågefil i JSON-format.');
    }
    target.value = '';
    if (!confirm('Byta ut alla frågor mot dem i filen?')) return;
    editor.dirty = false;
    importing = true;
    act('questions', { questions });
  }
});

// ---------- Rita och lyssna ----------

function render() {
  if (page === 'questions') {
    if (importing) {
      importing = false;
      editor.open();
      $('saved').textContent = 'Importerat';
    }
    return;
  }
  // Rita inte om medan ett lagnamn skrivs.
  if (document.activeElement?.dataset?.rename !== undefined) return;
  const pages = { lobby: lobbyPage, rules: rulesPage, board: boardPage, card: cardPage, result: resultPage, final: finalPage, winner: winnerPage };
  draw(view, html`${page === 'people' ? peoplePage() : pages[state.phase]()}`);
}
view.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.dataset.rename !== undefined) event.target.blur();
});
view.addEventListener('focusout', event => {
  if (event.target.dataset.rename !== undefined) setTimeout(render);
});

view.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || !state) return;
  const { dataset } = button;
  if (dataset.page) {
    if (page === 'questions') {
      if (editor.dirty) editor.save();
      if (editor.dirty && !confirm('Det senaste är inte sparat. Lämna ändå?')) return;
      editor.dirty = false;
    }
    page = dataset.page;
    if (page === 'questions') editor.open();
    else render();
    scrollTo(0, 0);
    return;
  }
  if (button.id === 'export') {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(editor.read(), null, 2)], { type: 'application/json' }));
    link.download = 'jeopardy-fragor.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    return;
  }
  if (!dataset.do || (dataset.ask && !confirm(dataset.ask))) return;
  const team = Number(dataset.t);
  const details = {
    rules: () => ({ step: Number(dataset.step) }),
    open: () => ({ c: Number(dataset.c), i: Number(dataset.i) }),
    judge: () => ({ buzzId: dataset.buzz, right: dataset.right === '1' }),
    picking: () => ({ team }),
    adjust: () => ({ team, delta: Number(dataset.delta) }),
    undo: () => ({ id: dataset.id }),
    movePlayer: () => ({ id: dataset.id }),
    removePlayer: () => ({ id: dataset.id }),
    restart: () => ({ everyone: dataset.everyone === '1' })
  }[dataset.do]?.() ?? {};
  if (dataset.do === 'restart') page = 'game';
  act(dataset.do, details);
});

let lastPhase = null;
new MutationObserver(() => {
  if (state && state.phase !== lastPhase && page === 'game') scrollTo(0, 0);
  lastPhase = state?.phase;
}).observe(view, { childList: true });
