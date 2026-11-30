import { el, FINAL_TRIAL, formatTime, phaseHint, phaseTitle, remainingMs, ritualFrame, store, syncClock } from '/shared/common.js';

const socket = io();
const $ = (id) => document.getElementById(id);
const ROOM_KEY = 'witch-trial-host-room';

let state = null;
let joinInfo = null;
let canControl = true;
let lastPhaseKey = '';

// { code, key } of the room this screen runs. Kept in the tab (never in the URL, which may be
// screenshared) so a refresh returns to the same village.
let room = null;
try { room = JSON.parse(store.get(sessionStorage, ROOM_KEY)); } catch { /* corrupted entry */ }

socket.on('connect', () => {
  socket.emit('host:hello', { code: room?.code, key: room?.key }, (res) => {
    if (!res.ok) return $('stage').replaceChildren(el('p', { class: 'error' }, res.error));
    canControl = res.canControl;
    if (room?.code !== res.code) joinInfo = null;
    room = { code: res.code, key: res.key };
    store.set(sessionStorage, ROOM_KEY, JSON.stringify(room));
    render();
  });
});

// The server closes a village that has gone an hour without a game in progress.
socket.on('host:closed', ({ error }) => {
  room = null;
  state = null;
  store.remove(sessionStorage, ROOM_KEY);
  $('stage').replaceChildren(
    el('p', { class: 'error' }, error),
    el('button', { class: 'primary', onclick: () => location.reload() }, 'Open a new village'));
});

// Refused by the server (too many connections from this network); it won't retry on its own.
socket.on('connect_error', (err) => {
  if (!socket.active) $('stage').replaceChildren(el('p', { class: 'error' }, err.message));
});

// Sent after every host:hello, once the QR code is ready.
socket.on('host:joinInfo', (info) => {
  if (room?.code !== info.code) return;
  joinInfo = info;
  render();
});

socket.on('host:state', (s) => {
  state = s;
  syncClock(s.timer);
  render();
});

function command(cmd, arg) {
  socket.emit('host:cmd', { cmd, arg }, (res) => {
    $('hostError').textContent = res.ok ? '' : res.error;
  });
}

$('btnPause').onclick = () => command(state?.timer?.pausedRemaining != null ? 'resume' : 'pause');
$('btnAdd').onclick = () => command('addTime');
$('btnLastCall').onclick = () => command('lastCall');
$('btnSkip').onclick = () => {
  // Moving on while someone still owes a spell or vote is worth a second thought; ending a discussion isn't.
  const waiting = state?.players.some((p) => p.acting && !p.done);
  if (!waiting || confirm('Move on without waiting for everyone?')) command('skip');
};

// ---------- rendering ----------

function timerNode() {
  return el('div', { class: 'timer', id: 'timer' });
}

function updateTimer() {
  const node = $('timer');
  if (!node || !state) return;
  const ms = remainingMs(state.timer);
  node.textContent = ms == null ? '' : formatTime(ms);
  node.classList.toggle('low', ms != null && ms <= 10_000 && state.timer.pausedRemaining == null);
  node.classList.toggle('paused', state.timer?.pausedRemaining != null);
}
setInterval(updateTimer, 200);

// The first-speaker ritual, in step with the phones: the table goes dark, the flame passes along
// the living players' names, then the chosen name is announced.
let ritualKey = '';

function updateRitual() {
  const node = $('ritual');
  const ritual = state?.phase.type === 'discuss' ? state.phase.ritual : null;
  const frame = ritualFrame(ritual);
  const key = frame ? `${frame.stage}:${frame.litId ?? ''}` : '';
  if (key === ritualKey) return;
  ritualKey = key;
  node.className = frame ? `ritual ${frame.stage}` : 'ritual hidden';
  if (!frame) return node.replaceChildren();
  const nameOf = (id) => state.players.find((p) => p.id === id)?.name ?? '?';
  const circle = [...new Set(ritual.hops.map((h) => h.id))];
  const content = {
    dark: [el('p', { class: 'whisper' }, 'The candles gutter out…')],
    hop: [el('div', { class: 'circle' }, circle.map((id) => el('span', { class: id === frame.litId ? 'lit' : '' }, nameOf(id))))],
    landed: [
      el('div', { class: 'flame' }, '🕯️'),
      el('div', { class: 'chosen display' }, nameOf(frame.litId)),
      el('p', { class: 'whisper' }, 'The flame has chosen. Speak first.'),
    ],
  };
  node.replaceChildren(...content[frame.stage]);
}
setInterval(updateRitual, 40);

function render() {
  if (!state) return;
  const { phase } = state;

  $('phaseName').textContent = phase.type === 'lobby' ? '' : phaseTitle(phase);
  $('roomCode').textContent = room ? `Village ${room.code}` : '';
  renderProgress();
  renderVillage();
  renderControls();

  const stage = $('stage');
  stage.replaceChildren(...[lastCallNode(), ...(screens[phase.type] ?? (() => []))()].filter(Boolean));
  // Entrance animations play once per phase, not on every broadcast.
  const phaseKey = `${phase.type}:${phase.step}:${phase.runoff ?? ''}:${phase.defense?.index ?? ''}`;
  if (phaseKey === lastPhaseKey) stage.querySelectorAll('.fade-in').forEach((n) => n.classList.remove('fade-in'));
  lastPhaseKey = phaseKey;
  updateTimer();
}

function renderProgress() {
  const { phase } = state;
  const bar = $('progress');
  if (phase.type === 'lobby') return bar.replaceChildren();
  bar.replaceChildren(
    ...Array.from({ length: phase.totalSteps }, (_, i) =>
      el('span', { class: i < phase.step ? 'done' : i === phase.step ? 'now' : '' })),
  );
}

function renderControls() {
  const { phase, timer } = state;
  const inGame = phase.type !== 'lobby' && phase.type !== 'reveal';
  $('controls').classList.toggle('hidden', !inGame || !canControl);
  $('btnPause').textContent = timer?.pausedRemaining != null ? 'Resume' : 'Pause';
  $('btnPause').disabled = !timer;
  $('btnAdd').disabled = !timer;
  $('btnLastCall').classList.toggle('hidden', !state.canLastCall);
}

// What the table says while a last call haunts the slow players' phones.
const LAST_CALL_LINES = {
  eyes: (names) => `The village stares at ${names}…`,
  knock: (names) => `The village knocks for ${names}…`,
  candle: (names) => `The candle burns low for ${names}…`,
};
const LAST_CALL_ICONS = { eyes: '👁️', knock: '🚪', candle: '🕯️' };

function listNames(names) {
  return names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`;
}

function lastCallNode() {
  const call = state.phase.lastCall;
  if (!call) return null;
  const text = state.phase.type === 'discuss'
    ? 'Last call. The vote is coming…'
    : LAST_CALL_LINES[call.style](listNames(call.waiting.map((p) => p.name)));
  return el('div', { class: 'last-call display' }, `${LAST_CALL_ICONS[call.style]} ${text}`);
}

function renderVillage() {
  const { phase, players } = state;
  const slow = new Set(phase.type === 'discuss' ? [] : phase.lastCall?.waiting.map((p) => p.id));
  const aside = $('village');
  const heading = phase.type === 'lobby'
    ? `Villagers (${players.length}/${state.maxPlayers})`
    : 'The Village';
  aside.replaceChildren(
    el('h3', { class: 'display' }, heading),
    ...players.map((p) => {
      const cls = ['vp'];
      if (p.ghost) cls.push('ghost');
      else if (!p.alive) cls.push('dead');
      if (p.acting) cls.push(p.done ? 'done' : 'waiting');
      if (!p.connected) cls.push('offline');
      if (slow.has(p.id)) cls.push('slow');
      return el('div', { class: cls.join(' ') },
        el('span', { class: 'dot' }),
        el('span', { class: 'name' }, p.name),
        p.ghost ? el('span', { class: 'tag' }, '👻 Ghost') : null,
        phase.type === 'lobby' && canControl
          ? el('button', { class: 'kick ghost-btn', title: 'Remove', onclick: () => command('kick', p.id) }, '×')
          : null);
    }),
  );
}

function progressLine() {
  const acting = state.players.filter((p) => p.acting);
  if (!acting.length) return null;
  const done = acting.filter((p) => p.done).length;
  const verb = { roles: 'ready', cast: 'cast', vote: 'voted', nominate: 'nominated' }[state.phase.type] ?? 'done';
  return el('div', { class: 'big-count' }, `${done} of ${acting.length} ${verb}`);
}

function tallyNode(tally) {
  const max = Math.max(1, ...tally.map((t) => t.count));
  return el('div', { class: 'tally' },
    tally.map((t, i) =>
      el('div', { class: `bar ${i === 0 && t.count > 0 ? 'top' : ''}` },
        el('span', {}, t.name),
        el('div', { class: 'fill', style: `width:${(t.count / max) * 100}%` }),
        el('span', {}, t.count))));
}

// The clipboard is only available over HTTPS or on localhost, so the button hides elsewhere.
function copyLinkButton() {
  if (!joinInfo || !canControl || !navigator.clipboard) return null;
  return el('button', {
    onclick: (e) => navigator.clipboard.writeText(joinInfo.url).then(() => { e.target.textContent = 'Copied ✓'; }),
  }, 'Copy link');
}

const ROLE_SET_CHOICES = [
  { key: 'full', label: 'All roles', desc: 'Witch, Familiar, Werewolf, Witch Hunter, Medium, and Villagers. Needs 5 or more players.' },
  { key: 'simple', label: 'Simple', desc: 'Just the Witch, the Familiar, and Villagers. Good for small tables or a first game.' },
];

// Picks which roles the next game deals. Players see the choice in their lobby. A table too small
// for the choice is dealt Simple roles, and the picker says so.
function roleSetPicker() {
  const current = ROLE_SET_CHOICES.find((c) => c.key === state.roleSetChoice) ?? ROLE_SET_CHOICES[0];
  const forced = state.roleSet !== state.roleSetChoice;
  return el('div', { class: 'role-set' },
    el('div', { class: 'status-row' },
      el('span', { class: 'muted' }, 'Roles:'),
      ROLE_SET_CHOICES.map((c) => el('button', {
        class: c.key === current.key ? 'selected' : '',
        onclick: () => command('roleSet', c.key),
      }, c.label))),
    el('p', { class: 'muted' }, current.desc),
    forced ? el('p', { class: 'muted' }, `With ${state.players.length} players, this game will be Simple.`) : null);
}

const screens = {
  lobby() {
    const enough = state.players.length >= state.minPlayers;
    return [
      el('div', { class: 'lobby fade-in' },
        joinInfo ? el('img', { class: 'qr', src: joinInfo.qr, alt: 'Scan to join' }) : el('div'),
        el('div', { class: 'stack' },
          el('h1', { class: 'title' }, 'Gather the village'),
          el('p', { class: 'steps' }, 'Scan the code, or open this link on your phone:'),
          el('div', { class: 'url' }, joinInfo?.url ?? '…'),
          copyLinkButton(),
          el('p', { class: 'muted' }, 'On a video call? Paste the link into the chat. ',
            'Village code: ', el('strong', { class: 'code' }, room?.code ?? '')),
          el('p', { class: 'muted' }, `${state.minPlayers}–${state.maxPlayers} players. Whoever is running this screen should join on their phone too.`),
          el('p', { class: 'muted' }, 'New players: the rules are on the join screen, under “How to play”.'),
          canControl ? roleSetPicker() : null,
          canControl
            ? el('button', {
                class: 'primary', disabled: !enough,
                style: 'font-size:22px;padding:18px 34px;margin-top:10px',
                onclick: () => command('start'),
              }, enough ? 'Begin the game' : `Waiting for ${state.minPlayers - state.players.length} more…`)
            : null)),
    ];
  },

  roles() {
    return [
      el('p', { class: 'intro fade-in' }, `“${state.intro}”`),
      el('p', { class: 'hint' }, phaseHint(state.phase)),
      timerNode(),
      progressLine(),
    ];
  },

  cast() {
    return [
      el('h1', { class: 'title' }, phaseTitle(state.phase)),
      el('p', { class: 'hint' }, phaseHint(state.phase)),
      timerNode(),
      progressLine(),
    ];
  },

  discuss() {
    return [
      el('h1', { class: 'title' }, 'Discuss'),
      el('div', { class: 'first-speaker display' }, `🕯️ ${state.phase.firstSpeaker.name} speaks first`),
      el('p', { class: 'hint' }, phaseHint(state.phase)),
      timerNode(),
    ];
  },

  vote() {
    const { phase } = state;
    const showCandidates = phase.runoff || phase.trial === FINAL_TRIAL;
    return [
      el('h1', { class: 'title' }, phaseTitle(phase)),
      el('p', { class: 'hint' }, phaseHint(phase)),
      showCandidates ? el('div', { class: 'candidates' }, phase.candidates.map((c) => el('span', {}, c.name))) : null,
      timerNode(),
      progressLine(),
    ];
  },

  verdict() {
    const trial = state.trials.find((t) => t.trial === state.phase.trial);
    if (!trial) return [];
    const parts = [];
    if (trial.condemned) {
      parts.push(el('div', { class: 'display muted', style: 'font-size:28px' }, 'The village has condemned'));
      parts.push(el('div', { class: 'condemned display fade-in' }, trial.condemned.name));
      if (trial.trial !== FINAL_TRIAL) {
        parts.push(el('p', { class: 'hint' }, 'They become a Ghost. Their role stays a mystery… for now.'));
      } else {
        parts.push(el('div', { class: 'role-reveal display fade-in' }, `They were the ${trial.condemnedRole}.`));
      }
      if (trial.randomTieBreak) parts.push(el('p', { class: 'muted' }, 'The runoff was still tied, so fate chose.'));
    } else {
      parts.push(el('div', { class: 'condemned display' }, 'No verdict'));
      parts.push(el('p', { class: 'hint' }, 'The village could not agree. Nobody is condemned.'));
    }
    parts.push(tallyNode(trial.tally));
    return parts;
  },

  nominate() {
    return [
      el('h1', { class: 'title' }, phaseTitle(state.phase)),
      el('p', { class: 'hint' }, phaseHint(state.phase)),
      timerNode(),
      progressLine(),
    ];
  },

  defense() {
    const d = state.phase.defense;
    return [
      el('div', { class: 'display muted', style: 'font-size:26px' }, `Accused ${d.index + 1} of ${d.total}`),
      el('div', { class: 'spotlight display fade-in' }, d.name),
      el('p', { class: 'hint' }, 'Speak in your own defence.'),
      timerNode(),
      el('div', { class: 'candidates' }, state.nominees.map((n) => el('span', {}, `${n.name} · ${n.count} nomination${n.count === 1 ? '' : 's'}`))),
    ];
  },

  reveal() {
    const o = state.outcome;
    const head = o.village ? 'The Witch has been caught.' : 'The Witch walks free.';
    return [
      el('h1', { class: 'outcome-head display fade-in' }, head),
      el('div', { class: 'factions' },
        el('div', { class: `faction ${o.village ? 'win' : 'lose'}` }, `Village ${o.village ? 'wins' : 'loses'}`),
        el('div', { class: `faction ${o.witch ? 'win' : 'lose'}` }, `Witch & Familiar ${o.witch ? 'win' : 'lose'}`),
        o.players.some((p) => p.role === 'werewolf')
          ? el('div', { class: `faction ${o.werewolf ? 'win' : 'lose'}` }, `Werewolf ${o.werewolf ? 'wins' : 'loses'}`)
          : null),
      el('div', { class: 'roster' },
        o.players.map((p) =>
          el('div', { class: `card fade-in ${p.won ? 'won' : 'lost'}` },
            el('div', { class: 'who' }, p.name),
            el('div', { class: 'role' }, p.roleName),
            el('div', { class: 'fate' }, p.fate),
            el('div', { class: 'res' }, p.won ? 'Victory' : 'Defeat')))),
      canControl
        ? el('div', { class: 'status-row' },
            el('button', { class: 'primary', onclick: () => command('newGame') }, 'Play again with these players'),
            el('button', { onclick: () => confirm('Clear all players and start fresh?') && command('endGame') }, 'New village'))
        : null,
    ];
  },
};
