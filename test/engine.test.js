import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignRoles, MAX_PLAYERS, MIN_PLAYERS, ROLE_INFO, rolesForCount, traitsOf } from '../server/engine/roles.js';
import { forgedClue, trueClue, trueScryClue } from '../server/engine/clues.js';
import { resolveRound } from '../server/engine/spells.js';
import { evaluate } from '../server/engine/outcome.js';
import { Game, RITUAL_MS, SCHEDULE, scheduleFor } from '../server/engine/game.js';
import { seeded } from '../server/engine/util.js';

const ROLES = Object.keys(ROLE_INFO);
const ALL_ROLES_IN_PLAY = ['witch', 'familiar', 'werewolf', 'hunter', 'medium', 'villager', 'villager'];

// --- roles ---

test('role assignment always includes the five required roles', () => {
  for (let n = 5; n <= MAX_PLAYERS; n++) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const roles = Object.values(assignRoles(ids, seeded(n)));
    assert.equal(roles.length, n);
    for (const r of ['witch', 'familiar', 'werewolf', 'hunter', 'medium']) {
      assert.equal(roles.filter((x) => x === r).length, 1, `${r} with ${n} players`);
    }
  }
  assert.deepEqual(rolesForCount(5), ['witch', 'familiar', 'werewolf', 'hunter', 'medium']);
  assert.deepEqual(rolesForCount(6), ['witch', 'familiar', 'werewolf', 'hunter', 'medium', 'villager']);
});

test('four players are too few for all roles, so they are dealt the simple set', () => {
  assert.equal(MIN_PLAYERS, 4);
  assert.deepEqual(rolesForCount(4), ['witch', 'familiar', 'villager', 'villager']);
  assert.deepEqual(rolesForCount(4, 'simple'), ['witch', 'familiar', 'villager', 'villager']);
});

test('the simple role set deals only the Witch, the Familiar, and Villagers', () => {
  assert.deepEqual(rolesForCount(5, 'simple'), ['witch', 'familiar', 'villager', 'villager', 'villager']);
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const roles = Object.values(assignRoles(ids, seeded(n), 'simple'));
    assert.equal(roles.filter((r) => r === 'witch').length, 1);
    assert.equal(roles.filter((r) => r === 'familiar').length, 1);
    assert.equal(roles.filter((r) => r === 'villager').length, n - 2);
  }
});

test('every role card states a goal and suggests how to reach it', () => {
  for (const [role, info] of Object.entries(ROLE_INFO)) {
    assert.ok(info.goal, role);
    assert.ok(info.tips.length >= 2 && info.tips.every((t) => typeof t === 'string' && t), role);
    // What a Curse quietly tells its caster is a secret of the game, never hinted on the card.
    assert.ok(info.tips.every((t) => !/curse (a|someone|them)\b.*\b(learn|tells|reveals)/i.test(t)), role);
  }
  const { game, ids } = newGame(5);
  game.start();
  const you = game.playerView(ids[0]).you;
  assert.deepEqual(you.tips, ROLE_INFO[you.role].tips);
});

// --- clues ---

// Checks a clue's text against real traits by recognising each template.
function isTruthfulSingle(text, name, role) {
  const t = traitsOf(role);
  const checks = [
    [`${name} is not the Witch.`, role !== 'witch'],
    [`${name} is supernatural.`, t.supernatural],
    [`${name} is entirely human.`, !t.supernatural],
    [`Dark magic surrounds ${name}.`, t.darkMagic],
    [`No dark magic clings to ${name}.`, !t.darkMagic],
    [`${name} has an investigative gift.`, t.investigative],
    [`${name} has no gift for seeing hidden things.`, !t.investigative],
    [`${name}'s identity appears unstable.`, t.unstable],
    [`${name} wears only one shape.`, !t.unstable],
    [`${name} is aligned with the Witch.`, t.aligned],
    [`${name} is not aligned with the Witch.`, !t.aligned],
    [`${name} is supernatural, but does not serve the Witch.`, t.supernatural && !t.aligned],
    [`${name} is human and does not serve the Witch.`, !t.supernatural && !t.aligned],
    [`${name} carries dark magic and walks in the Witch's shadow.`, t.aligned && t.darkMagic],
  ];
  for (const [template, truth] of checks) if (text === template) return truth;
  const m = text.match(new RegExp(`^${name} is either (.+) or (.+)\\.$`));
  if (m) {
    const label = (r) => (r === 'villager' ? 'a Villager' : `the ${ROLE_INFO[r].name}`);
    return [m[1], m[2]].includes(label(role));
  }
  throw new Error(`Unrecognised clue: ${text}`);
}

test('scry clues are always truthful and never name the Witch outright', () => {
  const rng = seeded(1);
  for (const role of ROLES) {
    for (const round of [1, 2, 3]) {
      for (let i = 0; i < 200; i++) {
        const text = trueClue({ name: 'Ada', role }, round, ALL_ROLES_IN_PLAY, rng);
        assert.ok(isTruthfulSingle(text, 'Ada', role), `${role} R${round}: ${text}`);
        assert.doesNotMatch(text, /is the Witch\.|or the Witch\.|the Witch or /);
      }
    }
  }
});

test('forged clues are always false', () => {
  const rng = seeded(2);
  for (const role of ROLES) {
    for (const round of [1, 2]) {
      for (let i = 0; i < 200; i++) {
        const text = forgedClue({ name: 'Ada', role }, round, ALL_ROLES_IN_PLAY, rng);
        if (text) assert.equal(isTruthfulSingle(text, 'Ada', role), false, `${role} R${round}: ${text}`);
      }
    }
  }
});

test('the Werewolf never appears aligned with the Witch, even when forged', () => {
  const rng = seeded(3);
  const wolf = { name: 'Wolf', role: 'werewolf' };
  for (let i = 0; i < 500; i++) {
    for (const round of [1, 2, 3]) {
      const truth = trueClue(wolf, round, ALL_ROLES_IN_PLAY, rng);
      const forged = forgedClue(wolf, round, ALL_ROLES_IN_PLAY, rng);
      for (const text of [truth, forged]) {
        if (!text) continue;
        assert.doesNotMatch(text, /Witch's shadow/, text);
        if (/aligned with the Witch/.test(text)) assert.match(text, /not aligned/, text);
      }
      if (forged) assert.doesNotMatch(forged, /Familiar/, forged);
    }
  }
  assert.equal(trueScryClue(wolf), 'Wolf is supernatural, but not aligned with the Witch.');
});

test('True Scry reports the three categories', () => {
  assert.match(trueScryClue({ name: 'A', role: 'witch' }), /aligned with the Witch/);
  assert.match(trueScryClue({ name: 'A', role: 'familiar' }), /is aligned with the Witch/);
  assert.match(trueScryClue({ name: 'A', role: 'medium' }), /supernatural, but not aligned/);
  assert.match(trueScryClue({ name: 'A', role: 'villager' }), /innocent of witchcraft/);
  assert.match(trueScryClue({ name: 'A', role: 'hunter' }), /innocent of witchcraft/);
});

// --- spells ---

const PLAYERS = [
  { id: 'w', name: 'Wendy', role: 'witch', alive: true },
  { id: 'f', name: 'Fred', role: 'familiar', alive: true },
  { id: 'l', name: 'Lupin', role: 'werewolf', alive: true },
  { id: 'h', name: 'Hana', role: 'hunter', alive: true },
  { id: 'm', name: 'Mara', role: 'medium', alive: true },
  { id: 'v', name: 'Vic', role: 'villager', alive: true },
];

test('True Scry ignores even the Witch\'s Curse', () => {
  for (let seed = 0; seed < 50; seed++) {
    const { results } = resolveRound(
      {
        round: 1,
        players: PLAYERS,
        actions: { w: { type: 'curse', targets: ['h'] }, h: { type: 'trueScry', targets: ['f'] } },
      },
      seeded(seed),
    );
    assert.equal(results.h[0].text, 'True Scry: Fred is aligned with the Witch.');
  }
});

test('an ordinary Curse garbles, the Witch\'s Curse can forge', () => {
  let garbled = 0;
  let forged = 0;
  for (let seed = 0; seed < 100; seed++) {
    const r1 = resolveRound(
      { round: 1, players: PLAYERS, actions: { v: { type: 'curse', targets: ['m'] }, m: { type: 'scry', targets: ['h'] } } },
      seeded(seed),
    );
    if (/vision flickers|Whispers overlap|backwards/.test(r1.results.m[0].text)) garbled++;
    const r2 = resolveRound(
      { round: 1, players: PLAYERS, actions: { w: { type: 'curse', targets: ['m'] }, m: { type: 'scry', targets: ['h'] } } },
      seeded(seed),
    );
    const t = r2.results.m[0].text;
    if (!/vision flickers|Whispers overlap|backwards/.test(t) && !isTruthfulSingle(t, 'Hana', 'hunter')) forged++;
  }
  assert.equal(garbled, 100);
  assert.ok(forged > 40, `forged ${forged}`);
});

// --- Curse readings ---

const curseResult = (casterId, targetId, otherActions = {}, seed = 1) =>
  resolveRound(
    { round: 2, players: PLAYERS, actions: { [casterId]: { type: 'curse', targets: [targetId] }, ...otherActions } },
    seeded(seed),
  ).results[casterId][0].text;

test('a Villager\'s and Werewolf\'s Curse report what kind of magic the target used', () => {
  assert.equal(curseResult('v', 'h', { h: { type: 'scry', targets: ['w'] } }), 'Hana sought information.');
  assert.equal(curseResult('v', 'h', { h: { type: 'curse', targets: ['w'] } }), 'Hana interfered with magic.');
  assert.equal(curseResult('v', 'h'), 'Nothing unusual: Hana did not work any magic.');
  assert.equal(curseResult('l', 'm', { m: { type: 'vision', targets: [] } }), 'Mara used investigative magic.');
  assert.equal(curseResult('l', 'm', { m: { type: 'seance', targets: [], question: 'Who?' } }), 'Mara used investigative magic.');
  assert.equal(curseResult('l', 'm', { m: { type: 'curse', targets: ['w'] } }), 'Mara used disruptive magic.');
  assert.equal(curseResult('l', 'm'), 'Mara used neither investigative nor disruptive magic.');
});

test('the Familiar\'s Curse learns who the target\'s magic concerned, not what they learned', () => {
  assert.equal(curseResult('f', 'h', { h: { type: 'scry', targets: ['w'] } }), 'What Hana learned this round concerned Wendy.');
  assert.equal(curseResult('f', 'm', { m: { type: 'vision', targets: [] } }), 'What Mara learned this round concerned the Witch.');
  assert.equal(curseResult('f', 'm', { m: { type: 'seance', targets: [], question: 'Who?' } }), 'What Mara learned this round concerned the Ghosts.');
  assert.equal(curseResult('f', 'v', { v: { type: 'curse', targets: ['l'] } }), 'What Vic learned this round concerned Lupin.');
  assert.match(curseResult('f', 'v'), /worked no magic/);
});

test('the Witch Hunter\'s Curse detects another Curse on the target, ignoring its own', () => {
  assert.match(curseResult('h', 'v'), /^No disruptive/);
  assert.match(curseResult('h', 'v', { l: { type: 'curse', targets: ['v'] } }), /^Disruptive or corrupted magic touched Vic/);
  assert.match(curseResult('h', 'v', { m: { type: 'scry', targets: ['v'] } }), /^No disruptive/, 'a Scry is not disruptive');
});

test('the Medium\'s Curse detects supernatural magic around the target', () => {
  assert.match(curseResult('m', 'v'), /^No supernatural/);
  assert.match(curseResult('m', 'v', { h: { type: 'scry', targets: ['v'] } }), /^No supernatural/, 'the Hunter is human');
  assert.match(curseResult('m', 'v', { l: { type: 'scry', targets: ['v'] } }), /^Supernatural magic stirred around Vic/);
  assert.match(curseResult('m', 'f', { f: { type: 'scry', targets: ['h'] } }), /^Supernatural/, 'a supernatural target casting counts');
});

test('the Witch\'s Curse reports whether it corrupted a result', () => {
  assert.match(curseResult('w', 'h', { h: { type: 'scry', targets: ['v'] } }), /^Your Curse twisted what Hana learned/);
  assert.match(curseResult('w', 'h'), /^Your Curse found nothing to twist/);
  assert.match(curseResult('w', 'h', { h: { type: 'trueScry', targets: ['v'] } }), /found nothing/, 'True Scry resists the Curse');
  assert.match(curseResult('w', 'l', { l: { type: 'curse', targets: ['v'] } }), /twisted what Lupin learned/, 'another Curse reading can be corrupted');
});

test('a cursed caster\'s reading is itself corrupted', () => {
  // Vic (Villager) is cursed by Lupin: the reading arrives garbled but still true.
  const text = curseResult('v', 'h', { h: { type: 'scry', targets: ['w'] }, l: { type: 'curse', targets: ['v'] } });
  assert.match(text, /vision flickers|Whispers overlap|backwards/);
  // Under the Witch's Curse, a reading is sometimes an outright lie.
  let lies = 0;
  for (let seed = 0; seed < 60; seed++) {
    const t = curseResult('v', 'h', { h: { type: 'scry', targets: ['w'] }, w: { type: 'curse', targets: ['v'] } }, seed);
    if (/^(Hana interfered|Nothing unusual)/.test(t)) lies++;
  }
  assert.ok(lies > 20, `lies ${lies}`);
});

test('every role sees a plain Curse, and there is no Bind', () => {
  const { game } = newGame(6);
  game.start();
  game.hostCommand('skip');
  for (const p of game.players) {
    const spells = game.playerView(p.id).spells;
    assert.ok(!spells.some((s) => s.key === 'bind'));
    assert.deepEqual(spells.find((s) => s.key === 'curse'), { key: 'curse', label: 'Curse', targets: 1, desc: 'Curse another player.' });
  }
  const someone = game.players[0];
  assert.equal(game.act(someone.id, { type: 'cast', spell: 'bind', targets: [game.players[1].id, game.players[2].id] }).ok, false);
});

// --- outcome ---

function withFates(fates) {
  return PLAYERS.map((p) => ({ ...p, condemnedIn: fates[p.id] ?? null }));
}

test('village wins when the Witch is condemned at either trial', () => {
  assert.equal(evaluate(withFates({ w: 2 })).village, true);
  assert.equal(evaluate(withFates({ w: 1, v: 2 })).village, true);
  const o = evaluate(withFates({ v: 1, f: 2 }));
  assert.equal(o.village, false);
  assert.equal(o.witch, true);
  assert.equal(o.players.find((p) => p.id === 'f').won, true);
});

test('the Werewolf wins alongside either side when the Hunter falls', () => {
  const withWitch = evaluate(withFates({ h: 1, v: 2 }));
  assert.equal(withWitch.witch, true);
  assert.equal(withWitch.werewolf, true);
  const withVillage = evaluate(withFates({ h: 1, w: 2 }));
  assert.equal(withVillage.village, true);
  assert.equal(withVillage.werewolf, true);
  assert.equal(evaluate(withFates({ h: 1, l: 2 })).werewolf, false, 'condemned wolf loses');
  assert.equal(evaluate(withFates({ v: 1 })).werewolf, false, 'hunter survived');
  assert.equal(evaluate(withFates({ l: 1, h: 2 })).werewolf, false, 'wolf became the Ghost, so did not survive');
  assert.equal(evaluate(withFates({ h: 2 })).werewolf, true, 'hunter condemned at the Second Trial');
  assert.equal(evaluate(withFates({ h: 3 })).werewolf, true, 'hunter condemned at the Final Trial');
  assert.equal(evaluate(withFates({ l: 2, h: 3 })).werewolf, false, 'wolf condemned at the Second Trial');
});

// --- game flow ---

function newGame(n = 6, seed = 7) {
  let clock = 0;
  const game = new Game({ rng: seeded(seed), now: () => clock });
  const ids = [];
  for (let i = 0; i < n; i++) ids.push(game.join(`Player${i}`).id);
  const advance = (ms) => {
    clock += ms;
    game.tick();
  };
  return { game, ids, advance };
}

const byRole = (game, role) => game.players.find((p) => p.role === role);

test('lobby enforces minimum players and dedupes names', () => {
  const game = new Game();
  game.join('Sam');
  const second = game.join('sam');
  assert.equal(game.player(second.id).name, 'sam 2');
  assert.equal(game.start().ok, false);
});

test('rejoining with a token returns the same player', () => {
  const { game, ids } = newGame();
  game.start();
  const token = game.player(ids[0]).token;
  assert.equal(game.join('whatever', token).id, ids[0]);
  assert.equal(game.join('Late').ok, false);
});

test('a full game runs from roles to reveal', () => {
  const { game, advance } = newGame(7);
  assert.ok(game.start().ok);
  assert.equal(game.phase.type, 'roles');
  for (const p of game.players) game.act(p.id, { type: 'ready' });
  assert.equal(game.phase.type, 'cast', 'all ready auto-advances');

  assert.equal(game.playerView(byRole(game, 'medium').id).spells.some((s) => s.key === 'seance'), false, 'no Ghosts yet');
  // Round 1: everyone scries the next player.
  const living = () => game.living();
  const castAll = () => {
    const alive = living();
    alive.forEach((p, i) => {
      const target = alive[(i + 1) % alive.length];
      assert.ok(game.act(p.id, { type: 'cast', spell: 'scry', targets: [target.id] }).ok);
    });
  };
  castAll();
  assert.equal(game.phase.type, 'discuss');
  for (const p of game.players) assert.equal(game.playerView(p.id).inbox.length, 1);

  // A discussion has no clock: it lasts until the host moves on or sounds a last call.
  advance(10 * 60_000);
  assert.equal(game.phase.type, 'discuss');
  assert.ok(game.hostCommand('lastCall').ok);
  assert.equal(game.publicView().phase.lastCall.waiting.length, game.players.length, 'a discussion hurries everyone');
  advance(10_000);
  assert.equal(game.phase.type, 'vote');
  const villager = byRole(game, 'villager');
  for (const p of living()) {
    const target = p.id === villager.id ? byRole(game, 'hunter').id : villager.id;
    game.act(p.id, { type: 'vote', target });
  }
  assert.equal(game.phase.type, 'verdict');
  assert.equal(villager.alive, false);
  assert.deepEqual(game.ghosts().map((g) => g.id), [villager.id]);
  assert.equal(game.publicView().trials[0].condemnedRole, null, 'first trial hides role');

  advance(12_000);
  assert.equal(game.phase.type, 'cast');
  assert.equal(game.act(villager.id, { type: 'cast', spell: 'scry', targets: [byRole(game, 'witch').id] }).ok, false);
  const medium = byRole(game, 'medium');
  const mediumSpells = game.playerView(medium.id).spells.map((s) => s.key);
  assert.ok(mediumSpells.includes('vision') && mediumSpells.includes('seance'));

  // Round 2: the Medium holds a Séance; everyone else scries.
  assert.equal(game.act(medium.id, { type: 'cast', spell: 'seance', targets: [], question: '   ' }).ok, false, 'needs a question');
  assert.ok(game.act(medium.id, { type: 'cast', spell: 'seance', targets: [], question: 'Is the Witch  still alive?' }).ok);
  living().filter((p) => p.id !== medium.id).forEach((p, i, alive) => {
    assert.ok(game.act(p.id, { type: 'cast', spell: 'scry', targets: [alive[(i + 1) % alive.length].id] }).ok);
  });
  assert.equal(game.phase.type, 'discuss');
  assert.equal(game.playerView(medium.id).inbox.at(-1).text, 'Séance: you asked the Ghosts, “Is the Witch still alive?”');

  // The Ghost sees the question and replies; only the Medium learns the reply.
  assert.deepEqual(game.playerView(villager.id).seance, { question: 'Is the Witch still alive?', myReply: null });
  assert.deepEqual(game.playerView(medium.id).seance.waitingFor, [villager.name]);
  assert.equal(game.playerView(byRole(game, 'hunter').id).seance, undefined, 'the living never see the question');
  assert.equal(JSON.stringify(game.publicView()).includes('still alive'), false, 'nor does the table screen');
  assert.equal(game.act(byRole(game, 'hunter').id, { type: 'ghostReply', answer: 'Yes' }).ok, false, 'only Ghosts reply');
  assert.equal(game.act(villager.id, { type: 'ghostReply', answer: 'Maybe' }).ok, false);
  assert.equal(game.act(villager.id, { type: 'ghostReply', text: ' ' }).ok, false, 'a reply needs something in it');
  assert.ok(game.act(villager.id, { type: 'ghostReply', answer: 'Yes', text: 'But not for long. Watch the quiet one.' }).ok);
  assert.equal(game.act(villager.id, { type: 'ghostReply', answer: 'No' }).ok, false, 'only one reply');
  assert.equal(game.playerView(medium.id).inbox.at(-1).text, `👻 ${villager.name}: Yes. “But not for long. Watch the quiet one.”`);
  assert.deepEqual(game.playerView(medium.id).seance.waitingFor, []);

  // Ghosts see every other player's clues, the Séance included; the living do not.
  const ghostView = game.playerView(villager.id);
  const othersClues = game.players.filter((q) => q.id !== villager.id).reduce((n, q) => n + (game.inbox[q.id]?.length ?? 0), 0);
  assert.equal(ghostView.allClues.length, othersClues);
  assert.ok(ghostView.allClues.every((c) => c.player && c.text));
  assert.equal(game.playerView(medium.id).allClues, undefined);

  // The Second Trial follows straight on; the condemned player becomes a second Ghost, role hidden.
  game.hostCommand('skip');
  assert.equal(game.phase.type, 'vote');
  assert.equal(game.phase.trial, 2);
  assert.equal(game.act(villager.id, { type: 'ghostReply', answer: 'No' }).ok, false, 'the Séance closes with the discussion');
  assert.equal(game.act(villager.id, { type: 'vote', target: medium.id }).ok, false, 'Ghosts cannot vote');
  const villager2 = game.players.find((p) => p.role === 'villager' && p.alive);
  for (const p of living()) {
    const target = p.id === villager2.id ? byRole(game, 'hunter').id : villager2.id;
    game.act(p.id, { type: 'vote', target });
  }
  assert.equal(game.phase.type, 'verdict');
  assert.equal(villager2.alive, false);
  assert.deepEqual(game.ghosts().map((g) => g.id), [villager.id, villager2.id]);
  assert.equal(game.publicView().trials[1].condemnedRole, null, 'second trial hides role');
  assert.ok(game.playerView(villager2.id).you.isGhost);
  assert.ok(game.playerView(villager2.id).allClues.length > 0, 'the new Ghost sees everyone\'s clues');

  advance(12_000);
  assert.equal(game.phase.type, 'cast');
  assert.equal(game.phase.round, 3);
  assert.equal(game.playerView(medium.id).spells.some((s) => s.key === 'seance'), false, 'one Séance per game');
  castAll();
  assert.equal(game.playerView(villager.id).seance, undefined, 'no Séance this round');
  game.hostCommand('skip');
  assert.equal(game.phase.type, 'nominate', 'the Final Trial follows the last discussion');

  const witch = byRole(game, 'witch');
  const hunter = byRole(game, 'hunter');
  for (const p of living()) game.act(p.id, { type: 'nominate', target: p.id === witch.id ? hunter.id : witch.id });
  assert.equal(game.phase.type, 'defense');
  assert.equal(game.nominees.length, 2);
  advance(20_000);
  assert.equal(game.phase.index, 1);
  advance(20_000);
  assert.equal(game.phase.type, 'vote');
  assert.equal(game.phase.trial, 3);
  for (const p of living()) game.act(p.id, { type: 'vote', target: p.id === witch.id ? hunter.id : witch.id });
  assert.equal(game.phase.type, 'verdict');
  assert.equal(game.publicView().trials[2].condemnedRole, 'Witch');
  assert.equal(game.ghosts().length, 2, 'the Final Trial does not create a Ghost');

  advance(12_000);
  assert.equal(game.phase.type, 'reveal');
  const view = game.publicView();
  assert.equal(view.outcome.village, true);
  assert.equal(game.playerView(witch.id).you.won, false);
  assert.equal(game.playerView(hunter.id).you.won, true);
  assert.equal(game.phaseIndex, SCHEDULE.length - 1);
});

test('a tied First Trial goes to a runoff, then a random pick', () => {
  const { game, ids, advance } = newGame(6);
  game.start();
  game.hostCommand('skip'); // roles
  game.hostCommand('skip'); // cast
  game.hostCommand('skip'); // discuss
  assert.equal(game.phase.type, 'vote');
  game.hostCommand('skip'); // no votes at all → everyone tied
  assert.equal(game.phase.type, 'vote');
  assert.equal(game.trials[1].runoff, true);
  game.hostCommand('skip');
  assert.equal(game.phase.type, 'verdict');
  assert.ok(game.trials[1].randomTieBreak);
  assert.equal(game.living().length, ids.length - 1);
});

test('a tied Second Trial also ends in a random pick, creating a second Ghost', () => {
  const { game } = newGame(6);
  game.start();
  while (!(game.phase.type === 'vote' && game.phase.trial === 2)) game.hostCommand('skip');
  game.hostCommand('skip'); // → runoff
  assert.equal(game.trials[2].runoff, true);
  game.hostCommand('skip');
  assert.equal(game.phase.type, 'verdict');
  assert.ok(game.trials[2].randomTieBreak);
  assert.equal(game.ghosts().length, 2);
});

test('a deadlocked Final Trial condemns nobody', () => {
  const { game } = newGame(6);
  game.start();
  while (!(game.phase.type === 'vote' && game.phase.trial === 3)) game.hostCommand('skip');
  game.hostCommand('skip'); // → runoff
  assert.equal(game.phase.type, 'vote');
  game.hostCommand('skip');
  assert.equal(game.phase.type, 'verdict');
  assert.equal(game.publicView().trials[2].noVerdict, true);
  game.hostCommand('skip');
  assert.equal(game.phase.type, 'reveal');
  assert.equal(game.outcome.witch, byRole(game, 'witch').condemnedIn == null);
});

test('the table screen picks the role set in the lobby only, and it lasts into the next game', () => {
  const { game } = newGame(5);
  assert.equal(game.publicView().roleSet, 'full');
  assert.equal(game.hostCommand('roleSet', 'nonsense').ok, false);
  assert.equal(game.hostCommand('roleSet', 'toString').ok, false);
  assert.ok(game.hostCommand('roleSet', 'simple').ok);
  assert.equal(game.publicView().roleSet, 'simple');
  game.start();
  assert.equal(game.hostCommand('roleSet', 'full').ok, false);
  assert.deepEqual(new Set(game.players.map((p) => p.role)), new Set(['witch', 'familiar', 'villager']));
  game.hostCommand('newGame');
  assert.equal(game.roleSet, 'simple');
});

test('four players skip the Second Trial, so three stand at the Final Trial', () => {
  assert.equal(scheduleFor(5), SCHEDULE);
  assert.deepEqual(scheduleFor(4).filter((s) => s.trial).map((s) => `${s.type}${s.trial}`), ['vote1', 'verdict1', 'vote3', 'verdict3']);

  const { game } = newGame(4);
  assert.equal(game.publicView().roleSetChoice, 'full');
  assert.equal(game.publicView().roleSet, 'simple', 'the lobby warns that this table will be Simple');
  assert.ok(game.start().ok);
  assert.deepEqual(game.players.map((p) => p.role).sort(), ['familiar', 'villager', 'villager', 'witch']);
  assert.equal(game.playerView(game.players[0].id).roleSet, 'simple');
  assert.equal(game.publicView().phase.totalSteps, SCHEDULE.length - 2);

  const witch = byRole(game, 'witch');
  const seen = [];
  while (game.phase.type !== 'reveal') {
    seen.push(game.phase.type + (game.phase.trial ?? game.phase.round ?? ''));
    if (game.phase.type === 'vote' && game.phase.trial === 1) {
      // Condemn a Villager so the Witch reaches the Final Trial.
      const villager = byRole(game, 'villager');
      for (const p of game.living()) game.act(p.id, { type: 'vote', target: p === villager ? witch.id : villager.id });
      continue;
    }
    if (game.phase.type === 'nominate') {
      assert.equal(game.living().length, 3);
      const alive = game.living();
      alive.forEach((p, i) => game.act(p.id, { type: 'nominate', target: alive[(i + 1) % alive.length].id }));
      continue;
    }
    if (game.phase.type === 'vote' && game.phase.trial === 3) {
      assert.equal(game.trials[3].candidates.length, 3);
      for (const p of game.living()) game.act(p.id, { type: 'vote', target: p === witch ? game.living().find((q) => q !== witch).id : witch.id });
      continue;
    }
    game.hostCommand('skip');
  }
  assert.deepEqual(seen.filter((s) => /^(vote|verdict|cast)/.test(s)), ['cast1', 'vote1', 'verdict1', 'cast2', 'cast3', 'vote3', 'verdict3']);
  assert.equal(game.ghosts().length, 1);
  assert.equal(witch.condemnedIn, 3);
  assert.equal(game.outcome.village, true);

  game.hostCommand('newGame');
  assert.equal(game.roleSet, 'full', 'the table screen\'s choice survives a small game');
});

test('a simple game runs from roles to reveal with spells every round', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { game } = newGame(5, seed);
    game.hostCommand('roleSet', 'simple');
    game.start();
    while (game.phase.type !== 'reveal') {
      if (game.phase.type === 'cast') {
        const alive = game.living();
        alive.forEach((p, i) => {
          const target = alive[(i + 1) % alive.length];
          const spell = (i + game.phase.round) % 2 ? 'scry' : 'curse';
          assert.ok(game.act(p.id, { type: 'cast', spell, targets: [target.id] }).ok);
        });
        continue;
      }
      game.hostCommand('skip');
    }
    for (const p of game.players) {
      assert.ok((game.inbox[p.id] ?? []).every((c) => typeof c.text === 'string' && c.text), `seed ${seed}`);
    }
    assert.equal(game.outcome.werewolf, false);
    assert.equal(game.outcome.village, byRole(game, 'witch').condemnedIn != null);
  }
});

test('each discussion opens with a ritual that lands on a living first speaker', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { game } = newGame(7, seed);
    game.start();
    let previous = null;
    while (game.phase.type !== 'reveal') {
      if (game.phase.type === 'discuss') {
        const { firstSpeaker, ritual } = game.phase;
        const speaker = game.player(firstSpeaker.id);
        assert.ok(speaker.alive, 'a Ghost never speaks first');
        assert.notEqual(firstSpeaker.id, previous, 'never the same player twice in a row');
        previous = firstSpeaker.id;
        assert.equal(ritual.hops.at(-1).id, firstSpeaker.id, 'the flame stops on the first speaker');
        assert.ok(ritual.hops.every((h) => game.player(h.id).alive));
        assert.ok(ritual.hops.every((h, i) => i === 0 || (h.at > ritual.hops[i - 1].at && h.id !== ritual.hops[i - 1].id)));
        assert.ok(ritual.landAt > ritual.hops.at(-1).at && ritual.endsAt <= RITUAL_MS + 1);
        assert.deepEqual(game.publicView().phase.firstSpeaker, game.playerView(speaker.id).phase.firstSpeaker);
      }
      game.hostCommand('skip');
    }
  }
});

test('only defences and last calls show a countdown; a verdict moves on by itself', () => {
  const { game, ids, advance } = newGame(5);
  game.start();
  assert.equal(game.timer, null, 'roles wait for everyone');
  advance(60 * 60_000);
  assert.equal(game.phase.type, 'roles');
  for (const id of ids) game.act(id, { type: 'ready' });
  assert.equal(game.timer, null, 'spells wait for everyone');
  while (game.phase.type !== 'verdict') game.hostCommand('skip');
  assert.equal(game.publicView().timer.silent, true, 'the verdict pause has no visible clock');
  assert.equal(game.hostCommand('lastCall').ok, false);
  advance(12_000);
  assert.equal(game.phase.type, 'cast');
  while (game.phase.type !== 'nominate') game.hostCommand('skip');
  const [accused, ...accusers] = game.living();
  for (const p of accusers) game.act(p.id, { type: 'nominate', target: accused.id });
  game.act(accused.id, { type: 'nominate', target: accusers[0].id });
  assert.equal(game.phase.type, 'defense');
  assert.equal(game.publicView().timer.duration, 20_000);
  assert.equal(game.publicView().timer.silent, false);
  assert.equal(game.hostCommand('lastCall').ok, false, 'defences already have a clock');
});

test('a last call hurries whoever has not acted, then moves on', () => {
  const { game, ids, advance } = newGame(6);
  game.start();
  for (const id of ids) game.act(id, { type: 'ready' });
  assert.equal(game.phase.type, 'cast');
  assert.equal(game.publicView().canLastCall, true);
  const [slow, slower, ...quick] = game.players;
  quick.forEach((p, i) => game.act(p.id, { type: 'cast', spell: 'scry', targets: [game.players[i].id] }));

  assert.ok(game.hostCommand('lastCall').ok);
  assert.equal(game.hostCommand('lastCall').ok, false, 'one last call per phase');
  assert.equal(game.publicView().canLastCall, false);
  const call = game.playerView(slow.id).phase.lastCall;
  assert.ok(['eyes', 'knock', 'candle'].includes(call.style));
  assert.deepEqual(call.waiting.map((p) => p.id), [slow.id, slower.id]);
  assert.equal(call.watchers, quick.length);
  assert.equal(game.timer.duration, 10_000);

  game.act(slow.id, { type: 'cast', spell: 'curse', targets: [slower.id] });
  assert.deepEqual(game.publicView().phase.lastCall.waiting.map((p) => p.id), [slower.id]);
  assert.equal(game.publicView().phase.lastCall.watchers, quick.length + 1, 'another pair of eyes opens');

  // Pausing holds the last call; +30s extends it.
  game.hostCommand('pause');
  advance(120_000);
  assert.equal(game.phase.type, 'cast');
  game.hostCommand('resume');
  game.hostCommand('addTime');
  advance(35_000);
  assert.equal(game.phase.type, 'cast');
  advance(6_000);
  assert.equal(game.phase.type, 'discuss');
  assert.equal(game.inbox[slower.id].at(-1).text, 'You cast nothing this round.');

  // The effect never repeats from one last call to the next.
  const styles = [game.phase.lastCall ?? null];
  for (let i = 0; i < 30; i++) {
    game.hostCommand('lastCall');
    styles.push(game.phase.lastCall);
    game.hostCommand('skip');
    if (!['roles', 'cast', 'discuss', 'vote', 'nominate'].includes(game.phase.type)) break;
  }
  const called = styles.filter(Boolean);
  assert.ok(called.every((st, i) => i === 0 || st !== called[i - 1]));
});

test('player views never leak other roles before the reveal', () => {
  const { game } = newGame(6);
  game.start();
  const view = JSON.stringify(game.playerView(byRole(game, 'villager').id));
  for (const role of ['witch', 'familiar', 'werewolf', 'hunter', 'medium']) {
    assert.doesNotMatch(view, new RegExp(`"role":"${role}"`));
  }
  assert.doesNotMatch(JSON.stringify(game.publicView()), /"role":/);
  const familiarView = game.playerView(byRole(game, 'familiar').id);
  assert.equal(familiarView.you.witchName, byRole(game, 'witch').name);
});
