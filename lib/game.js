// Spelets regler. Inget nätverk här: servern anropar metoderna och skickar ut vyerna.
import { randomBytes } from 'node:crypto';

export const VALUES = [100, 200, 300, 400, 500];
export const CATEGORY_COUNT = 6;
// Sidorna i regelguiden. tv.js ritar dem och admin.js har stödtexten, i samma ordning.
export const RULES = ['Så spelar ni', 'Svara med en fråga', 'Poängen', 'Finalen'];
const HISTORY_LIMIT = 60;
const MAX_PLAYERS = 40;

export class GameError extends Error {}

const id = (bytes = 6) => randomBytes(bytes).toString('hex');
const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const other = team => 1 - team;

const freshRound = () => ({
  phase: 'board', // rules | board | card | result | final | winner
  step: 0, // sidan i regelguiden
  scores: [0, 0],
  picking: 0,
  used: [],
  card: null, // { c, i, buzz: { id, playerId, name, team } | null, misses: [{ name, team }], answerShown }
  final: null // { guesses: { playerId: { name, team, value } }, revealed, winners: [team] }
});

export class Game {
  constructor({ questions, saved } = {}) {
    this.questions = questions;
    this.started = saved?.started ?? false;
    this.teams = saved?.teams ?? [{ name: '' }, { name: '' }];
    this.players = saved?.players ?? {};
    this.round = saved?.round ?? freshRound();
    this.history = saved?.history ?? [];
    this.online = new Set();
  }

  toJSON() {
    const { started, teams, players, round, history } = this;
    return { started, teams, players, round, history };
  }

  teamName(team) {
    return this.teams[team].name || `Lag ${team + 1}`;
  }

  // ---------- Spelare ----------

  join({ name, team, teamName, playerId, token }) {
    name = clean(name, 16);
    if (!name) throw new GameError('Skriv vad du heter.');
    if (team !== 0 && team !== 1) throw new GameError('Välj ett lag.');
    const existing = this.playerFor(playerId, token);
    if (existing && this.started && existing.team !== team) {
      throw new GameError('Be spelledaren flytta dig till det andra laget.');
    }
    const taken = Object.values(this.players).some(p =>
      p !== existing && p.name.toLowerCase() === name.toLowerCase());
    if (taken) throw new GameError('Namnet är upptaget. Välj ett annat.');
    if (!this.teams[team].name) {
      const wanted = clean(teamName, 20);
      if (!wanted) throw new GameError('Skriv vad laget ska heta.');
      if (wanted.toLowerCase() === this.teams[other(team)].name.toLowerCase()) {
        throw new GameError('Det andra laget heter redan så.');
      }
      this.teams[team].name = wanted;
    }
    if (existing) {
      Object.assign(existing, { name, team });
      return existing;
    }
    if (Object.keys(this.players).length >= MAX_PLAYERS) throw new GameError('Spelet är fullt.');
    const player = { id: id(), token: id(16), name, team };
    this.players[player.id] = player;
    return player;
  }

  playerFor(playerId, token) {
    const player = Object.hasOwn(this.players, String(playerId)) ? this.players[playerId] : null;
    return player && player.token === token ? player : null;
  }

  // Turen går fram och tillbaka: bara laget som svarade fel senast är låst.
  isLocked(team) {
    return this.round.card?.misses.at(-1)?.team === team;
  }

  canBuzz(team) {
    const { phase, card } = this.round;
    return this.started && phase === 'card' && !card.buzz && !card.answerShown && !this.isLocked(team);
  }

  // Den som kommer fram till servern först vinner. Alla senare tryck gör ingenting.
  buzz(player) {
    if (!this.canBuzz(player.team)) return false;
    this.remember(`${player.name} tryckte`);
    this.round.card.buzz = { id: id(4), playerId: player.id, name: player.name, team: player.team };
    return true;
  }

  guess(player, value) {
    const { phase, final } = this.round;
    if (phase !== 'final' || final.revealed) throw new GameError('Gissningarna är stängda.');
    const number = parseNumber(value);
    if (number === null) throw new GameError('Skriv ett tal.');
    final.guesses[player.id] = { name: player.name, team: player.team, value: number };
  }

  // ---------- Spelledaren ----------

  admin(message) {
    const action = ADMIN_ACTIONS[message.do];
    if (!action) throw new GameError('Okänt kommando.');
    return action.call(this, message);
  }

  remember(label) {
    this.history.push({ id: id(4), label, round: structuredClone(this.round) });
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
  }

  question(c, i) {
    return this.questions.categories[c]?.cards[i];
  }

  // ---------- Vyer ----------

  publicView() {
    const { phase, scores, picking, used, card, final } = this.round;
    const view = {
      phase: this.started ? phase : 'lobby',
      teams: [0, 1].map(t => ({
        name: this.teams[t].name,
        label: this.teamName(t),
        score: scores[t],
        players: Object.values(this.players).filter(p => p.team === t)
          .map(p => ({ id: p.id, name: p.name, online: this.online.has(p.id) }))
      })),
      picking,
      used,
      categories: this.questions.categories.map(c => c.name)
    };
    if (view.phase === 'rules') {
      view.rules = { step: this.round.step, titles: RULES, finalPoints: this.questions.final.points };
    }
    if (this.started && card) {
      const { c, i, buzz, misses, answerShown, won } = card;
      view.card = {
        c, i, category: this.questions.categories[c].name, value: VALUES[i],
        buzz, misses, answerShown, won: won ?? null,
        locked: [0, 1].filter(t => this.isLocked(t)),
        open: [0, 1].filter(t => this.canBuzz(t))
      };
    }
    if (this.started && final) {
      view.final = {
        clue: this.questions.final.clue,
        points: this.questions.final.points,
        revealed: final.revealed,
        guessed: Object.keys(final.guesses),
        ...(final.revealed && {
          answer: this.finalAnswer(),
          winners: final.winners,
          guesses: this.rankedGuesses()
        })
      };
    }
    return view;
  }

  tvView() {
    const view = this.publicView();
    if (view.card) {
      const { clue, answer } = this.question(view.card.c, view.card.i);
      view.card.clue = clue;
      if (view.card.answerShown) view.card.answer = answer;
    }
    return view;
  }

  playerView(player) {
    const view = this.publicView();
    view.me = { id: player.id, name: player.name, team: player.team, canBuzz: this.canBuzz(player.team) };
    const mine = this.round.final?.guesses[player.id];
    if (mine) view.me.guess = mine.value;
    return view;
  }

  adminView() {
    const view = this.tvView();
    view.questions = this.questions;
    const last = this.history.at(-1);
    view.undo = last ? { id: last.id, label: last.label } : null;
    if (view.card) view.card.answer = this.question(view.card.c, view.card.i).answer;
    if (view.final) {
      view.final.answer = this.finalAnswer();
      view.final.guesses = this.rankedGuesses();
    }
    return view;
  }

  finalAnswer() {
    return parseNumber(this.questions.final.answer);
  }

  rankedGuesses() {
    const answer = this.finalAnswer();
    const distance = g => (answer === null ? 0 : Math.abs(g.value - answer));
    return Object.values(this.round.final.guesses).sort((a, b) => distance(a) - distance(b));
  }
}

const ADMIN_ACTIONS = {
  // Reglerna visas alltid före brädet.
  start() {
    if (this.started) return;
    this.started = true;
    this.round.phase = 'rules';
    this.round.step = 0;
  },

  // Knappen skickar vilken sida den leder till, så att ett dubbeltryck inte hoppar över en sida.
  rules({ step }) {
    if (this.round.phase !== 'rules' || !Number.isInteger(step) || step < 0 || step >= RULES.length) return;
    this.round.step = step;
  },

  toLobby() {
    if (this.round.phase !== 'rules') return;
    this.started = false;
    this.round.phase = 'board';
  },

  play() {
    if (this.round.phase !== 'rules') return;
    this.remember('spelet startade');
    this.round.phase = 'board';
  },

  open({ c, i }) {
    const { phase, used } = this.round;
    if (!this.started || phase !== 'board') return;
    if (!Number.isInteger(c) || !Number.isInteger(i) || !this.question(c, i)) throw new GameError('Kortet finns inte.');
    if (used.includes(`${c}-${i}`)) return;
    this.remember('kortet öppnades');
    used.push(`${c}-${i}`);
    this.round.phase = 'card';
    this.round.card = { c, i, buzz: null, misses: [], answerShown: false };
  },

  // buzzId gör att ett dubbeltryck aldrig kan döma nästa person.
  judge({ buzzId, right }) {
    const { phase, card, scores } = this.round;
    if (phase !== 'card' || !card.buzz || card.buzz.id !== buzzId) return;
    const { name, team } = card.buzz;
    this.remember(right ? `rätt för ${name}` : `fel för ${name}`);
    const value = VALUES[card.i];
    if (right) {
      scores[team] += value;
      this.round.picking = team;
      this.round.phase = 'result';
      card.won = { name, team, value };
    } else {
      scores[team] -= value;
      card.misses.push({ name, team });
    }
    card.buzz = null;
  },

  showAnswer() {
    const { card, phase } = this.round;
    if (!card || card.answerShown || (phase !== 'card' && phase !== 'result')) return;
    this.remember('svaret visades');
    card.answerShown = true;
  },

  // Går alltid, även när någon har tryckt. Poängen ändras inte, så minus från felsvar står kvar.
  toBoard() {
    if (this.round.phase !== 'card' && this.round.phase !== 'result') return;
    this.remember('kortet avslutades');
    this.round.card = null;
    this.round.phase = 'board';
  },

  picking({ team }) {
    if ((team !== 0 && team !== 1) || team === this.round.picking) return;
    if (this.started) this.remember('bytte lag som väljer');
    this.round.picking = team;
  },

  adjust({ team, delta }) {
    if ((team !== 0 && team !== 1) || (delta !== 100 && delta !== -100)) return;
    this.remember(`${delta > 0 ? '+' : '−'}100 till ${this.teamName(team)}`);
    this.round.scores[team] += delta;
  },

  // Id:t gör att Ångra bara tar tillbaka det som stod på knappen, även om någon hann trycka emellan.
  undo({ id: undoId }) {
    if (!this.history.length || this.history.at(-1).id !== undoId) return;
    this.round = this.history.pop().round;
  },

  final() {
    if (!this.started || this.round.phase !== 'board') return;
    if (!this.questions.final.clue || this.finalAnswer() === null) {
      throw new GameError('Finalfrågan saknar text eller ett svar i siffror.');
    }
    this.remember('finalen startade');
    this.round.phase = 'final';
    this.round.final = { guesses: {}, revealed: false, winners: [] };
  },

  revealFinal() {
    const { phase, final, scores } = this.round;
    if (phase !== 'final' || final.revealed) return;
    this.remember('resultatet visades');
    const answer = this.finalAnswer();
    const ranked = this.rankedGuesses();
    const best = ranked.length ? Math.abs(ranked[0].value - answer) : null;
    // Är två lag exakt lika nära får båda poängen.
    final.winners = [0, 1].filter(t => ranked.some(g => g.team === t && Math.abs(g.value - answer) === best));
    for (const t of final.winners) scores[t] += this.questions.final.points;
    final.revealed = true;
  },

  winner() {
    if (!this.started || !['board', 'final'].includes(this.round.phase)) return;
    this.remember('vinnaren visades');
    this.round.phase = 'winner';
  },

  renameTeam({ team, name }) {
    name = clean(name, 20);
    if ((team !== 0 && team !== 1) || !name) return;
    this.teams[team].name = name;
  },

  movePlayer({ id: playerId }) {
    const player = Object.hasOwn(this.players, String(playerId)) && this.players[playerId];
    if (player) player.team = other(player.team);
  },

  removePlayer({ id: playerId }) {
    if (Object.hasOwn(this.players, String(playerId))) delete this.players[playerId];
  },

  // Nytt spel med samma spelare, eller töm allt.
  restart({ everyone }) {
    this.round = freshRound();
    this.history = [];
    this.started = false;
    if (everyone) {
      this.players = {};
      this.teams = [{ name: '' }, { name: '' }];
    }
  },

  questions({ questions }) {
    this.questions = checkQuestions(questions);
    return { questionsChanged: true };
  }
};

// "50 400", "50.400", "-3,5" och "6,31" ska alla gå att skriva på en telefon.
export function parseNumber(value) {
  let text = String(value ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(/[−–]/g, '-');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) text = text.replace(/\./g, '');
  text = text.replace(',', '.');
  if (!/^-?\d{1,15}(\.\d{1,6})?$/.test(text)) return null;
  return Number(text);
}

export function checkQuestions(input) {
  const text = (value, max) => String(value ?? '').trim().slice(0, max);
  if (!Array.isArray(input?.categories) || input.categories.length !== CATEGORY_COUNT) {
    throw new GameError(`Filen ska ha ${CATEGORY_COUNT} kategorier.`);
  }
  const categories = input.categories.map((category, c) => {
    if (!Array.isArray(category?.cards) || category.cards.length !== VALUES.length) {
      throw new GameError(`Kategori ${c + 1} ska ha ${VALUES.length} kort.`);
    }
    return {
      name: text(category.name, 40) || `Kategori ${c + 1}`,
      cards: category.cards.map(card => ({ clue: text(card?.clue, 300), answer: text(card?.answer, 120) }))
    };
  });
  const points = Math.round(Number(input.final?.points));
  return {
    categories,
    final: {
      clue: text(input.final?.clue, 300),
      answer: text(input.final?.answer, 30),
      points: points > 0 && points <= 10000 ? points : 1000
    }
  };
}
