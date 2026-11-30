import { shuffle } from './util.js';

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 12;

// `goal` is how the role wins, said plainly. `tagline` and `tips` (how to get there) set the tone on
// the role card. Tips never hint at what a Curse quietly tells its caster.
export const ROLE_INFO = {
  witch: {
    name: 'Witch',
    team: 'witch',
    traits: { supernatural: true, aligned: true, darkMagic: true, investigative: false, unstable: false },
    tagline: 'You are the problem. Everyone is looking for you. Smile.',
    goal: 'Escape every trial. If you are condemned at any of them, you lose.',
    ability: 'Your Curse is extra nasty: it can make your victim\'s magic lie to them outright. Delicious.',
    tips: [
      'Act like a Villager. Gasp at clues. Accuse people. Be appalled by witchcraft.',
      'Curse whoever is getting close. Their next clue may come out as a lie, and they\'ll repeat it to everyone.',
      'Somewhere out there your Familiar is quietly covering for you. You don\'t know who. Trust no one, including them.',
    ],
  },
  familiar: {
    name: 'Familiar',
    team: 'witch',
    traits: { supernatural: true, aligned: true, darkMagic: true, investigative: false, unstable: false },
    tagline: 'You are the Witch\'s little secret. They don\'t even know you exist. Devotion is like that.',
    goal: 'Keep the Witch from being condemned at any trial. If the Witch escapes, you win too.',
    ability: 'You know exactly who the Witch is. They don\'t know you. Lie, redirect, invent wild theories.',
    tips: [
      'Clues pointing at the Witch? Obviously cursed. Say so, loudly.',
      'Don\'t defend the Witch too hard. Nothing gives a coven away like a suspiciously loyal friend.',
      'Throw yourself on the pyre if you must: every trial that condemns you instead of the Witch is a win.',
    ],
  },
  werewolf: {
    name: 'Werewolf',
    team: 'werewolf',
    traits: { supernatural: true, aligned: false, darkMagic: false, investigative: false, unstable: true },
    tagline: 'You serve no one. You have a vendetta. You might also have fleas.',
    goal: 'Get the Witch Hunter condemned at any trial, and never be condemned yourself. You win alone, whichever side wins.',
    ability: 'You are supernatural but not on the Witch\'s side. Magic may find you suspicious, but never Witch-aligned.',
    tips: [
      'Sniff out the Witch Hunter: they have a gift for seeing things, and one clue no Curse can touch.',
      'Then convince everyone the Hunter is the Witch. Mass hysteria is your friend.',
      'Never get condemned. Not even a little. Becoming a Ghost counts, and Ghosts can\'t hunt.',
    ],
  },
  hunter: {
    name: 'Witch Hunter',
    team: 'village',
    traits: { supernatural: false, aligned: false, darkMagic: false, investigative: true, unstable: false },
    tagline: 'You get one perfect shot at the truth. Don\'t waste it on a hunch about the quiet one.',
    goal: 'Get the Witch condemned at any trial.',
    ability: 'Once per game you may cast True Scry: a reading no Curse can corrupt.',
    tips: [
      'Save True Scry for the player you\'d bet your hat on. It cannot be cursed. It cannot lie.',
      'Careful who you tell. The Werewolf wants you condemned and will happily help.',
      'Everyone else\'s clues might be cursed lies. Including your friends\'. Especially your friends\'.',
    ],
  },
  medium: {
    name: 'Medium',
    team: 'village',
    traits: { supernatural: true, aligned: false, darkMagic: false, investigative: true, unstable: false },
    tagline: 'The dead won\'t shut up, and only you can hear them. Lucky you.',
    goal: 'Get the Witch condemned at any trial.',
    ability: 'Once, from Round 2, you may hold a Séance: ask the Ghosts a question, and only you will see their replies. Once, in Round 2 or 3, you may receive a Vision of the Witch.',
    tips: [
      'Ghosts have seen every clue the living got. Hold a Séance and ask them something pointed.',
      'Use your Vision in Round 2 or 3 to glimpse the Witch through the fog.',
      'The Witch can Curse you too. If your Vision seems off, maybe it is.',
    ],
  },
  villager: {
    name: 'Villager',
    team: 'village',
    traits: { supernatural: false, aligned: false, darkMagic: false, investigative: false, unstable: false },
    tagline: 'No powers. No allies. Just vibes and a pitchfork.',
    goal: 'Get the Witch condemned at any trial.',
    ability: 'No special power, but you can still cast spells, bluff, accuse, and vote. Mostly accuse.',
    tips: [
      'Scry people. Hoard clues like a crow, then share them at the perfect moment.',
      'Any clue might be cursed. If three clues agree, believe them. If only one does, glare at it.',
      'Someone is protecting the Witch. Watch who keeps changing the subject.',
    ],
  },
};

export function traitsOf(role) {
  return ROLE_INFO[role].traits;
}

// The roles every game includes; the rest of the table are Villagers. The table screen picks one
// in the lobby. 'simple' leaves out every power role, for small tables and first games.
export const ROLE_SETS = {
  full: ['witch', 'familiar', 'werewolf', 'hunter', 'medium'],
  simple: ['witch', 'familiar'],
};

// A set deals each of its roles once, so it needs a seat for every one. A table too small for the
// chosen set plays the Simple one instead.
export function roleSetFor(n, roleSet) {
  return n < ROLE_SETS[roleSet].length ? 'simple' : roleSet;
}

export function rolesForCount(n, roleSet = 'full') {
  const roles = [...ROLE_SETS[roleSetFor(n, roleSet)]];
  while (roles.length < n) roles.push('villager');
  return roles;
}

// Returns { [playerId]: role }.
export function assignRoles(playerIds, rng = Math.random, roleSet = 'full') {
  const roles = shuffle(rolesForCount(playerIds.length, roleSet), rng);
  return Object.fromEntries(playerIds.map((id, i) => [id, roles[i]]));
}
