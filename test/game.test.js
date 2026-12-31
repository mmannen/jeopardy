import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, RULES, checkQuestions, parseNumber } from '../lib/game.js';

const questions = () => checkQuestions({
  categories: Array.from({ length: 6 }, (_, c) => ({
    name: `Kategori ${c}`,
    cards: Array.from({ length: 5 }, (_, i) => ({ clue: `ledtråd ${c}-${i}`, answer: `svar ${c}-${i}` }))
  })),
  final: { clue: 'Hur många?', answer: '50 400', points: 1000 }
});

function setup() {
  const game = new Game({ questions: questions() });
  const lisa = game.join({ name: 'Lisa', team: 0, teamName: 'Glittergänget' });
  const sara = game.join({ name: 'Sara', team: 1, teamName: 'Team Mogga' });
  const ali = game.join({ name: 'Ali', team: 1 });
  const admin = (name, details) => game.admin({ do: name, ...details });
  const judge = right => admin('judge', { buzzId: game.round.card.buzz.id, right });
  const undo = () => admin('undo', { id: game.adminView().undo.id });
  admin('start');
  admin('play');
  return { game, lisa, sara, ali, admin, judge, undo };
}

test('första spelaren döper laget, resten går bara med', () => {
  const { game } = setup();
  assert.deepEqual(game.teams.map(t => t.name), ['Glittergänget', 'Team Mogga']);
  const late = game.join({ name: 'Bo', team: 0, teamName: 'Något annat' });
  assert.equal(late.team, 0);
  assert.equal(game.teams[0].name, 'Glittergänget');
});

test('namn måste vara ifyllda och unika', () => {
  const { game } = setup();
  assert.throws(() => game.join({ name: '  ', team: 0 }), /Skriv vad du heter/);
  assert.throws(() => game.join({ name: 'lisa', team: 1 }), /upptaget/);
  assert.throws(() => game.join({ name: 'Bo', team: 7 }), /Välj ett lag/);
  assert.throws(() => new Game({ questions: questions() }).join({ name: 'Bo', team: 0 }), /laget ska heta/);
});

test('det går inte att byta lag själv när spelet har börjat', () => {
  const { game, lisa } = setup();
  assert.throws(() => game.join({ name: 'Lisa', team: 1, playerId: lisa.id, token: lisa.token }), /spelledaren/);
});

test('reglerna visas innan brädet, och spelledaren bläddrar', () => {
  const { game, lisa, admin, undo } = setup();
  admin('restart', {});
  admin('picking', { team: 1 });
  admin('start');
  assert.equal(game.tvView().phase, 'rules');
  assert.deepEqual(game.tvView().rules, { step: 0, titles: RULES, finalPoints: 1000 });
  admin('open', { c: 0, i: 0 });
  assert.equal(game.round.card, null, 'inga kort går att öppna än');
  assert.equal(game.buzz(lisa), false);

  admin('rules', { step: 1 });
  admin('rules', { step: 1 });
  assert.equal(game.tvView().rules.step, 1, 'ett dubbeltryck hoppar inte över en sida');
  for (const step of [-1, RULES.length, 1.5, '2', undefined]) admin('rules', { step });
  assert.equal(game.tvView().rules.step, 1);

  admin('toLobby');
  assert.equal(game.tvView().phase, 'lobby');
  admin('start');
  assert.equal(game.tvView().rules.step, 0);
  admin('rules', { step: 3 });
  admin('play');
  assert.equal(game.tvView().phase, 'board');
  assert.equal(game.tvView().rules, undefined);
  assert.equal(game.round.picking, 1, 'valet från lobbyn är kvar');
  undo();
  assert.equal(game.tvView().rules.step, 3, 'ångra går tillbaka till reglerna');
});

test('regelknapparna gör ingenting mitt i spelet', () => {
  const { game, admin } = setup();
  admin('open', { c: 0, i: 0 });
  for (const name of ['start', 'toLobby', 'play']) admin(name);
  admin('rules', { step: 2 });
  assert.equal(game.publicView().phase, 'card');
});

test('knappen är död tills ett kort är öppet, och bara den första räknas', () => {
  const { game, lisa, sara, admin } = setup();
  assert.equal(game.buzz(lisa), false);
  admin('open', { c: 5, i: 2 });
  assert.equal(game.buzz(sara), true);
  assert.equal(game.buzz(lisa), false);
  assert.equal(game.publicView().card.buzz.name, 'Sara');
});

test('rätt svar ger poäng och laget väljer nästa kort', () => {
  const { game, sara, admin, judge } = setup();
  admin('open', { c: 5, i: 2 });
  game.buzz(sara);
  judge(true);
  assert.deepEqual(game.round.scores, [0, 300]);
  assert.equal(game.round.picking, 1);
  assert.equal(game.round.phase, 'result');
  admin('toBoard');
  assert.equal(game.round.phase, 'board');
  assert.deepEqual(game.round.used, ['5-2']);
});

test('fel svar ger minuspoäng, och turen går fram och tillbaka mellan lagen', () => {
  const { game, lisa, sara, ali, admin, judge } = setup();
  admin('open', { c: 0, i: 4 });
  game.buzz(sara);
  judge(false);
  assert.deepEqual(game.round.scores, [0, -500]);
  assert.equal(game.buzz(ali), false);
  assert.equal(game.buzz(lisa), true);
  judge(false);
  assert.deepEqual(game.round.scores, [-500, -500]);
  assert.equal(game.buzz(lisa), false, 'laget som svarade fel senast är låst');
  assert.equal(game.buzz(ali), true, 'första laget får försöka igen');
  judge(false);
  assert.deepEqual(game.round.scores, [-500, -1000], 'varje fel kostar');
  assert.deepEqual(game.publicView().card.open, [0]);
  game.buzz(lisa);
  judge(true);
  assert.deepEqual(game.round.scores, [0, -1000]);
});

test('spelledaren kan alltid avsluta kortet, och poängen står kvar', () => {
  const { game, lisa, sara, admin, judge, undo } = setup();
  admin('open', { c: 0, i: 0 });
  admin('toBoard');
  assert.equal(game.round.phase, 'board');
  assert.deepEqual(game.round.scores, [0, 0], 'ingen svarade, så ingen får poäng');

  admin('open', { c: 0, i: 1 });
  game.buzz(sara);
  judge(false);
  game.buzz(lisa);
  admin('toBoard');
  assert.equal(game.round.phase, 'board', 'går även när någon har tryckt');
  assert.deepEqual(game.round.scores, [0, -200], 'minus står kvar');
  assert.equal(game.round.picking, 0, 'samma lag väljer igen');
  undo();
  assert.equal(game.round.card.buzz.name, 'Lisa');
});

test('ett dubbeltryck på Fel dömer inte nästa person', () => {
  const { game, lisa, sara, admin } = setup();
  admin('open', { c: 0, i: 0 });
  game.buzz(sara);
  const buzzId = game.round.card.buzz.id;
  admin('judge', { buzzId, right: false });
  game.buzz(lisa);
  admin('judge', { buzzId, right: false });
  assert.deepEqual(game.round.scores, [0, -100]);
  assert.equal(game.round.card.buzz.name, 'Lisa');
});

test('spelade kort går inte att öppna igen', () => {
  const { game, admin } = setup();
  admin('open', { c: 1, i: 1 });
  admin('toBoard');
  admin('open', { c: 1, i: 1 });
  assert.equal(game.round.phase, 'board');
  assert.throws(() => admin('open', { c: 9, i: 1 }), /finns inte/);
});

test('ångra tar tillbaka ett steg i taget', () => {
  const { game, lisa, admin, judge, undo } = setup();
  admin('open', { c: 2, i: 3 });
  game.buzz(lisa);
  judge(false);
  undo();
  assert.deepEqual(game.round.scores, [0, 0]);
  assert.equal(game.round.card.buzz.name, 'Lisa');
  undo();
  assert.equal(game.canBuzz(0), true, 'knappen är släppt igen');
  undo();
  assert.equal(game.round.phase, 'board');
  assert.deepEqual(game.round.used, []);
});

test('ångra gör ingenting om något hann hända emellan', () => {
  const { game, lisa, sara, admin, judge } = setup();
  admin('open', { c: 2, i: 3 });
  game.buzz(lisa);
  judge(false);
  const { id } = game.adminView().undo;
  game.buzz(sara);
  admin('undo', { id });
  assert.equal(game.round.card.buzz.name, 'Sara');
  assert.deepEqual(game.round.scores, [-400, 0]);
});

test('svaret syns bara för spelledaren tills det visas', () => {
  const { game, lisa, admin } = setup();
  admin('open', { c: 5, i: 2 });
  const seesAnswer = view => JSON.stringify(view).includes('svar 5-2');
  assert.equal(seesAnswer(game.adminView()), true);
  assert.equal(seesAnswer(game.tvView()), false);
  assert.equal(seesAnswer(game.playerView(lisa)), false);
  assert.equal(seesAnswer(game.publicView()), false);
  admin('showAnswer');
  assert.equal(game.tvView().card.answer, 'svar 5-2');
  assert.equal(seesAnswer(game.playerView(lisa)), false);
  assert.equal(game.buzz(lisa), false, 'ingen kan trycka när svaret syns');
});

test('finalen: närmast vinner, ingen förlorar poäng', () => {
  const { game, lisa, sara, ali, admin } = setup();
  admin('final');
  game.guess(lisa, '40 000');
  game.guess(sara, '61000');
  game.guess(ali, '51 000');
  assert.throws(() => game.guess(lisa, 'många'), /tal/);
  assert.equal(JSON.stringify(game.tvView()).includes('50400'), false);
  assert.equal(JSON.stringify(game.playerView(lisa)).includes('51000'), false);
  admin('revealFinal');
  assert.deepEqual(game.round.scores, [0, 1000]);
  assert.equal(game.tvView().final.guesses[0].name, 'Ali');
  assert.throws(() => game.guess(lisa, '50400'), /stängda/);
  admin('winner');
  assert.equal(game.publicView().phase, 'winner');
});

test('finalen: exakt lika nära ger båda lagen poäng, och inga gissningar ger ingen', () => {
  const tie = setup();
  tie.admin('final');
  tie.game.guess(tie.lisa, '50399');
  tie.game.guess(tie.sara, '50401');
  tie.admin('revealFinal');
  assert.deepEqual(tie.game.round.scores, [1000, 1000]);
  const none = setup();
  none.admin('final');
  none.admin('revealFinal');
  assert.deepEqual(none.game.round.scores, [0, 0]);
});

test('finalen startar inte utan ett svar i siffror', () => {
  const { game, admin } = setup();
  game.questions.final.answer = 'femtiotusen';
  assert.throws(() => admin('final'), /siffror/);
});

test('ett sparat spel fortsätter där det var', () => {
  const { game, lisa, admin } = setup();
  admin('open', { c: 0, i: 0 });
  game.buzz(lisa);
  const again = new Game({ questions: questions(), saved: JSON.parse(JSON.stringify(game)) });
  assert.equal(again.round.card.buzz.name, 'Lisa');
  assert.equal(again.playerFor(lisa.id, lisa.token).name, 'Lisa');
  assert.equal(again.playerFor(lisa.id, 'fel'), null);
});

test('nytt spel nollställer poängen men behåller spelarna', () => {
  const { game, admin } = setup();
  admin('adjust', { team: 0, delta: 100 });
  admin('restart', {});
  assert.deepEqual(game.round.scores, [0, 0]);
  assert.equal(game.publicView().phase, 'lobby');
  assert.equal(Object.keys(game.players).length, 3);
  admin('restart', { everyone: true });
  assert.equal(Object.keys(game.players).length, 0);
});

test('tal kan skrivas på flera sätt', () => {
  assert.equal(parseNumber('50 400'), 50400);
  assert.equal(parseNumber('50.400'), 50400);
  assert.equal(parseNumber('6,31'), 6.31);
  assert.equal(parseNumber('6.31'), 6.31);
  assert.equal(parseNumber('−12'), -12);
  for (const bad of ['', 'tolv', '1e9', '12 nov', null]) assert.equal(parseNumber(bad), null);
});

test('frågefiler med fel form stoppas', () => {
  assert.throws(() => checkQuestions({}), /6 kategorier/);
  const short = questions();
  short.categories[2].cards.pop();
  assert.throws(() => checkQuestions(short), /Kategori 3/);
});
