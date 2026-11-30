import { el, FINAL_TRIAL, formatTime, phaseTitle, remainingMs, ritualFrame, store, syncClock } from '/shared/common.js';

const socket = io();
const $ = (id) => document.getElementById(id);
const ROOM_KEY = 'witch-trial-room';
const NAME_KEY = 'witch-trial-name';
const tokenKey = (code) => `witch-trial-token:${code}`;

// The village code comes from the join link, or from this tab's earlier visit (e.g. back from the rules page).
let roomCode = (new URLSearchParams(location.search).get('room') ?? '').trim().toUpperCase()
  || store.get(sessionStorage, ROOM_KEY) || '';
if (roomCode) store.set(sessionStorage, ROOM_KEY, roomCode);

let state = null; // latest player view from the server
let joined = false;
let joinError = '';
let lastPhaseKey = '';
let lastSignature = '';

// Local UI state, reset when the phase changes.
let draft = { spell: null, targets: [], editing: false };
let roleShown = false;
const texts = { question: '', reply: '', answer: null }; // the Séance question and a Ghost's reply
const openPanels = new Set(); // which <details> panels the player has expanded

// ---------- connection ----------

socket.on('connect', () => {
  const token = roomCode && store.get(sessionStorage, tokenKey(roomCode));
  if (token) {
    socket.emit('player:join', { room: roomCode, token }, (res) => {
      if (res.ok) joined = true;
      else {
        store.remove(sessionStorage, tokenKey(roomCode));
        if (res.noRoom) joinError = 'That village has closed. Ask the host for a new link.';
      }
      render();
    });
  } else {
    render();
  }
});

// Refused by the server (too many connections from this network); it won't retry on its own.
socket.on('connect_error', (err) => {
  if (socket.active) return;
  joinError = err.message;
  render();
});

socket.on('state', (view) => {
  if (view.removed) {
    lastSignature = '';
    joined = false;
    state = null;
    store.remove(sessionStorage, tokenKey(roomCode));
    joinError = view.closed ? 'That village has closed. Ask the host for a new link.' : 'You were removed from the village.';
    return render();
  }
  state = view;
  syncClock(view.timer);
  // Other players' actions trigger broadcasts; skip re-rendering (which would disturb typing)
  // when nothing this phone shows has changed.
  const signature = JSON.stringify({ ...view, timer: null });
  if (signature === lastSignature) return updateTimer();
  lastSignature = signature;
  const key = `${view.phase.type}:${view.phase.step}:${view.phase.runoff ?? ''}:${view.phase.index ?? ''}`;
  const newPhase = key !== lastPhaseKey;
  if (newPhase) {
    if (lastPhaseKey) navigator.vibrate?.(180);
    lastPhaseKey = key;
    draft = { spell: null, targets: [], editing: false };
    Object.assign(texts, { question: '', reply: '', answer: null });
    if (view.phase.type === 'roles' || view.phase.type === 'lobby') roleShown = false;
  }
  render();
  // Entrance animations play once per phase, not on every update.
  if (!newPhase) $('screen').querySelectorAll('.fade-in').forEach((n) => n.classList.remove('fade-in'));
});

function act(action) {
  socket.emit('player:act', action, (res) => {
    if (!res.ok) toast(res.error);
  });
}

function toast(message) {
  const t = $('toast');
  t.textContent = message;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), 3000);
}

// ---------- timer ----------

function updateTimer() {
  const node = $('barTimer');
  const ms = state && !state.timer?.silent ? remainingMs(state.timer) : null;
  node.textContent = ms == null ? '' : (state.timer.pausedRemaining != null ? '⏸ ' : '') + formatTime(ms);
  node.classList.toggle('low', ms != null && ms <= 10_000);
  tickLastCall();
}
setInterval(updateTimer, 250);

// ---------- first-speaker ritual ----------
// Every phone goes black; the flame lights each living player's phone in turn, then the chosen
// player's flashes black and orange. It runs off the shared clock, so a phone that reconnects
// mid-ritual picks it up at the right moment.

let ritualKey = '';

function updateRitual() {
  const node = $('ritual');
  const frame = joined && state?.phase.type === 'discuss' ? ritualFrame(state.phase.ritual) : null;
  const mine = frame?.litId === state?.you.id;
  const key = frame ? `${frame.stage}:${mine}` : '';
  if (key === ritualKey) return;
  ritualKey = key;
  node.className = frame ? `ritual ${frame.stage} ${mine ? 'mine' : ''}` : 'ritual hidden';
  if (!frame) return node.replaceChildren();
  if (mine) navigator.vibrate?.(frame.stage === 'landed' ? [120, 80, 120, 80, 300] : 30);
  const flame = el('div', { class: 'flame' }, '🕯️');
  const content = {
    dark: [el('p', { class: 'whisper' }, 'The candles gutter out…')],
    hop: mine ? [flame] : [],
    landed: mine ? [flame, el('div', { class: 'call' }, 'You speak first')] : [el('p', { class: 'whisper' }, 'The flame has chosen…')],
  };
  node.replaceChildren(...content[frame.stage]);
}
setInterval(updateRitual, 40);

// ---------- last call ----------
// When the host sounds a last call, every player who still owes an action is haunted by one of three
// effects (picked by the server) until they act or time runs out. The effects never block a tap.
// Everyone else just gets a line saying who the village is waiting on.

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven'];
const HURRY = {
  roles: 'Tap “I know my role”.',
  cast: 'Cast your spell before it is too late.',
  vote: 'Cast your vote before it is too late.',
  nominate: 'Name your suspect before it is too late.',
  discuss: 'Say your piece. The vote is coming.',
};
const WAITING_LINE = {
  eyes: (names) => `👁️ The village stares at ${names}…`,
  knock: (names) => `🚪 The village knocks for ${names}…`,
  candle: (names) => `🕯️ The candle burns low for ${names}…`,
};

let lastCallKey = '';
let nextKnockAt = 0;

const hauntingMe = () => !!state.phase.lastCall?.waiting.some((p) => p.id === state.you.id);

function listNames(names) {
  return names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`;
}

function lastCallCaption(title) {
  return el('div', { class: 'lc-caption' },
    el('div', { class: 'lc-title display' }, title),
    el('div', { class: 'lc-sub' }, HURRY[state.phase.type]));
}

// Pairs of eyes scattered around the edges of the screen, each blinking in its own time.
function eyePairs(count) {
  return Array.from({ length: count }, (_, i) => {
    const angle = i * 2.4 + 0.6;
    const x = 50 + 40 * Math.cos(angle);
    const y = 50 + 38 * Math.sin(angle);
    return el('div', { class: 'eye-pair', style: `left:${x}%;top:${y}%;--d:${(i * 0.45) % 2.7}s` }, el('i'), el('i'));
  });
}

const HAUNTINGS = {
  eyes(call) {
    const n = Math.min(call.watchers, NUMBER_WORDS.length - 1);
    const title = n ? `${NUMBER_WORDS[n]} pair${n === 1 ? '' : 's'} of eyes ${n === 1 ? 'is' : 'are'} upon you.` : 'Something is watching you.';
    return [...eyePairs(Math.max(1, n)), lastCallCaption(title)];
  },
  knock: () => [lastCallCaption('Knock. Knock. Knock. The village is at your door.')],
  candle: () => [
    el('div', { class: 'lc-candle' }, el('div', { class: 'smoke' }), el('div', { class: 'flame' }), el('div', { class: 'wick' }), el('div', { class: 'wax' })),
    lastCallCaption('The candle burns low…'),
  ],
};

function renderLastCall() {
  const node = $('lastCall');
  const call = joined && state && hauntingMe() ? state.phase.lastCall : null;
  const key = call ? `${state.phase.step}:${call.style}:${call.watchers}` : '';
  document.body.classList.toggle('haunted', !!call);
  if (key === lastCallKey) return;
  if (call && !lastCallKey) navigator.vibrate?.(200);
  lastCallKey = key;
  nextKnockAt = 0;
  node.className = call ? `last-call ${call.style}` : 'last-call hidden';
  node.replaceChildren(...(call ? HAUNTINGS[call.style](call) : []));
  tickLastCall();
}

// Keeps a haunting in step with the clock: the candle melts, the eyes creep closer, the knocks speed up.
function tickLastCall() {
  const node = $('lastCall');
  if (!lastCallKey || !state?.timer) return;
  const ms = remainingMs(state.timer);
  node.style.setProperty('--left', Math.max(0, Math.min(1, ms / state.timer.duration)));
  node.classList.toggle('low', ms < 5000);
  node.classList.toggle('out', ms < 400);
  const paused = state.timer.pausedRemaining != null;
  if (state.phase.lastCall.style === 'knock' && !paused && Date.now() >= nextKnockAt) {
    nextKnockAt = Date.now() + (ms < 6000 ? 1300 : 2600);
    document.body.classList.remove('knocking');
    void document.body.offsetWidth; // restart the shake animation
    document.body.classList.add('knocking');
    navigator.vibrate?.([70, 110, 70, 110, 70]);
  }
}

// What everyone who isn't being hurried sees.
function waitingNote() {
  const call = state.phase.lastCall;
  if (!call || hauntingMe()) return null;
  return el('div', { class: 'waiting-note' }, WAITING_LINE[call.style](listNames(call.waiting.map((p) => p.name))));
}

// ---------- helpers ----------

const nameOf = (id) => state.players.find((p) => p.id === id)?.name ?? '?';
const me = () => state.you;

function focusKeeper() {
  // Re-rendering replaces inputs; restore focus and caret to whichever one had it.
  const active = document.activeElement;
  const id = active?.id;
  const pos = active?.selectionStart;
  return () => {
    if (!id) return;
    const node = $(id);
    if (node && node !== document.activeElement) {
      node.focus();
      if (pos != null) node.setSelectionRange(pos, pos);
    }
  };
}

// ---------- render ----------

function render() {
  const restoreFocus = focusKeeper();
  $('barTitle').textContent = state && joined ? phaseTitle(state.phase) || 'Witch Trial' : 'Witch Trial';
  const screen = $('screen');
  if (!joined || !state) screen.replaceChildren(...joinScreen());
  else {
    const parts = [waitingNote(), ...(views[state.phase.type] ?? (() => []))()];
    if (state.allClues && state.phase.type !== 'reveal') parts.push(ghostSight());
    screen.replaceChildren(...parts.filter(Boolean));
  }
  renderLastCall();
  updateTimer();
  restoreFocus();
}

// What the player has typed on the join screen, so a failed join doesn't clear it.
const joinDraft = { name: store.get(localStorage, NAME_KEY) ?? '', code: roomCode };

function joinScreen() {
  const input = el('input', {
    id: 'nameInput', placeholder: 'Your name', maxlength: 16, autocomplete: 'off',
    value: joinDraft.name, oninput: (e) => { joinDraft.name = e.target.value; },
  });
  const codeInput = el('input', {
    id: 'codeInput', placeholder: 'Village code', maxlength: 6, autocomplete: 'off',
    autocapitalize: 'characters', style: 'text-transform:uppercase',
    value: joinDraft.code, oninput: (e) => { joinDraft.code = e.target.value; },
  });
  const submit = () => {
    const name = input.value.trim();
    socket.emit('player:join', { room: codeInput.value, name }, (res) => {
      if (res.ok) {
        joined = true;
        joinError = '';
        roomCode = res.code;
        store.set(sessionStorage, ROOM_KEY, roomCode);
        store.set(sessionStorage, tokenKey(roomCode), res.token);
        store.set(localStorage, NAME_KEY, name);
        history.replaceState(null, '', `/play/?room=${roomCode}`);
      } else {
        joinError = res.error;
      }
      render();
    });
  };
  for (const field of [input, codeInput]) field.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
  return [
    el('div', { class: 'center', style: 'margin-top:8vh' },
      el('div', { style: 'font-size:64px' }, '🕯️'),
      el('h2', { class: 'flicker' }, 'Witch Trial')),
    el('p', { class: 'muted center' }, 'Something supernatural has infiltrated the village.'),
    input,
    codeInput,
    el('button', { class: 'primary', onclick: submit }, 'Enter the village'),
    el('p', { class: 'error' }, joinError),
    rulesLink('First time? Read how to play'),
  ];
}

// Opens in this tab so the session token survives; returning rejoins automatically.
function rulesLink(text) {
  return el('a', { class: 'rules-link', href: '/rules/' }, text);
}

function ghostBanner() {
  if (!me().isGhost || state.phase.type === 'reveal') return null;
  return el('div', { class: 'ghost-banner' }, `👻 You are a Ghost. Do not speak aloud. ${ghostVoice()} You can now see every clue the living receive.`);
}

function ghostVoice() {
  return state.roleSet === 'simple'
    ? 'Ghosts have no voice in this game.'
    : 'If the Medium holds a Séance, you can answer them in secret.';
}

const SIDES = { village: 'Side: the Village', witch: 'Side: the Witch', werewolf: 'Side: nobody but yourself' };

function roleCard() {
  const y = me();
  if (!roleShown) {
    return el('div', { class: 'role-card concealed', onclick: () => { roleShown = true; render(); } },
      el('div', { class: 'sigil' }, '🗝️'),
      el('div', { class: 'label' }, 'Tap to reveal your role'),
      el('div', { class: 'muted', style: 'font-size:14px' }, 'Shield your screen'));
  }
  return el('div', { class: 'role-card fade-in', onclick: () => { roleShown = false; render(); } },
    el('div', { class: 'label' }, 'You are the'),
    el('div', { class: 'role-name' }, y.roleName),
    el('div', { class: 'tagline' }, y.tagline),
    el('div', { class: 'side' }, SIDES[y.team]),
    el('div', { class: 'goal-box' },
      el('div', { class: 'label' }, '🎯 Your goal'),
      el('div', { class: 'goal' }, y.goal)),
    y.witchName ? el('div', { class: 'secret' }, `🐈‍⬛ The Witch is `, el('strong', {}, y.witchName), '.') : null,
    el('div', { class: 'tips' },
      el('div', { class: 'label' }, 'How to win'),
      el('ul', {}, y.tips.map((t) => el('li', {}, t)))),
    el('div', { class: 'label' }, 'Your power'),
    el('div', { class: 'ability' }, y.ability),
    y.role === 'hunter' ? el('div', { class: 'muted', style: 'font-size:13px;margin-top:8px' }, y.trueScryUsed ? 'True Scry: used' : 'True Scry: available') : null,
    y.role === 'medium' ? el('div', { class: 'muted', style: 'font-size:13px;margin-top:8px' }, y.visionUsed ? 'Vision: used' : 'Vision: available from Round 2') : null,
    y.role === 'medium' ? el('div', { class: 'muted', style: 'font-size:13px' }, y.seanceUsed ? 'Séance: used' : 'Séance: available once there is a Ghost') : null,
    el('div', { class: 'label', style: 'margin-top:12px' }, 'Tap to hide'));
}

function clueNode(c) {
  return el('div', { class: `clue ${c.kind}` }, el('span', { class: 'round' }, `Round ${c.round}`), c.text);
}

// A <details> panel that stays open or closed across re-renders.
function panel(key, summary, body) {
  const node = el('details', { class: 'inbox', open: openPanels.has(key) }, el('summary', {}, summary), body);
  node.addEventListener('toggle', () => (node.open ? openPanels.add(key) : openPanels.delete(key)));
  return node;
}

function inbox({ exceptRound = null } = {}) {
  const list = state.inbox.filter((c) => c.round !== exceptRound);
  if (!list.length) return null;
  return panel('inbox', `📜 Your clues so far (${list.length})`,
    el('div', { class: 'stack' }, [...list].reverse().map(clueNode)));
}

function roleToggle() {
  return panel('role', '🗝️ Your role', el('div', { style: 'margin-top:8px' }, roleCard()));
}

// The Ghost sees every clue the living have received, grouped by round.
function ghostSight() {
  const clues = state.allClues;
  const rounds = [...new Set(clues.map((c) => c.round))];
  return panel('ghostSight', `👁️ Everyone's clues (${clues.length})`,
    clues.length
      ? el('div', { class: 'stack' }, rounds.reverse().map((r) => el('div', { class: 'stack' },
          el('h3', { class: 'display' }, `Round ${r}`),
          clues.filter((c) => c.round === r).map((c) =>
            el('div', { class: `clue ${c.kind}` }, el('span', { class: 'round' }, c.player), c.text)))))
      : el('p', { class: 'muted' }, 'No clues yet.'));
}

// A Ghost's reply to this round's Séance: Yes / No / Unclear, anything they want to write, or both.
function seanceReply() {
  const s = state.seance;
  if (!s || !me().isGhost) return null;
  if (s.myReply) {
    const said = [s.myReply.answer, s.myReply.text && `“${s.myReply.text}”`].filter(Boolean).join(' ');
    return el('div', { class: 'done-box' }, `You answered the Medium: ${said}`);
  }
  const input = el('textarea', { id: 'replyInput', rows: 3, maxlength: 200, placeholder: 'Write anything you like (optional)…' });
  input.value = texts.reply;
  input.addEventListener('input', () => { texts.reply = input.value; });
  return el('div', { class: 'stack' },
    el('h3', { class: 'display' }, '🔮 The Medium holds a Séance'),
    el('div', { class: 'ghost-msg' }, `“${s.question}”`),
    el('p', { class: 'muted', style: 'font-size:14px' }, 'Reply before the discussion ends. Only the Medium will see it.'),
    el('div', { class: 'answer-row' }, ['Yes', 'No', 'Unclear'].map((a) => el('button', {
      class: texts.answer === a ? 'selected' : '',
      onclick: () => { texts.answer = texts.answer === a ? null : a; render(); },
    }, a))),
    input,
    el('button', { class: 'primary', onclick: () => act({ type: 'ghostReply', answer: texts.answer, text: texts.reply }) }, 'Send to the Medium'));
}

// The Medium's view of their Séance while the Ghosts are still replying.
function seanceWaiting() {
  const s = state.seance;
  if (!s?.waitingFor?.length) return null;
  return el('p', { class: 'muted' }, `Waiting for ${s.waitingFor.join(' and ')} to answer from beyond…`);
}

function playerButtons({ ids, selected = [], onPick }) {
  return el('div', { class: 'grid' },
    ids.map((id) => {
      const p = state.players.find((q) => q.id === id);
      return el('button', {
        class: `player-btn ${selected.includes(id) ? 'selected' : ''} ${p?.ghost ? 'ghostly' : ''}`,
        onclick: () => onPick(id),
      }, (p?.ghost ? '👻 ' : '') + (p?.name ?? '?'));
    }));
}

// ---------- phase views ----------

const views = {
  lobby() {
    return [
      el('h2', {}, `Welcome, ${me().name}`),
      el('p', { class: 'muted' }, 'Waiting for the host to begin. Keep this screen open.'),
      state.roleSet === 'simple'
        ? el('p', { class: 'muted' }, 'Simple game: the only roles are the Witch, the Familiar, and Villagers.')
        : null,
      el('div', { class: 'stack' },
        el('h3', { class: 'display' }, `In the village (${state.players.length})`),
        el('div', { class: 'roster' }, state.players.map((p) => el('div', { class: 'row' }, p.name)))),
      rulesLink('📖 How to play (read while you wait)'),
    ];
  },

  roles() {
    return [
      el('p', { class: 'muted', style: 'font-style:italic' }, state.intro),
      roleCard(),
      state.acted
        ? el('div', { class: 'done-box center' }, 'Ready. Waiting for the others…')
        : el('button', { class: 'primary', onclick: () => act({ type: 'ready' }) }, 'I know my role'),
    ];
  },

  cast() {
    const y = me();
    if (!y.alive) {
      return [ghostBanner(), el('p', { class: 'muted' }, 'The living are casting spells. Watch them closely.'), inbox(), roleToggle()];
    }
    const chosen = state.myAction;
    if (chosen && !draft.editing) {
      const targetNames = chosen.targets.map(nameOf).join(' & ');
      const label = state.spells.find((s) => s.key === chosen.type)?.label ?? chosen.type;
      return [
        el('div', { class: 'done-box' }, `✨ ${label}${targetNames ? ` → ${targetNames}` : ''}${chosen.question ? `: “${chosen.question}”` : ''}`),
        el('p', { class: 'muted' }, 'Your spell will resolve when the round ends. You can still change it.'),
        el('button', {
          onclick: () => {
            draft = { spell: chosen.type, targets: [...chosen.targets], editing: true };
            texts.question = chosen.question ?? texts.question;
            render();
          },
        }, 'Change spell'),
        inbox(),
        roleToggle(),
      ];
    }

    const parts = [el('h3', { class: 'display' }, 'Choose one spell')];
    parts.push(el('div', { class: 'stack' },
      state.spells.map((s) =>
        el('button', {
          class: `spell ${draft.spell === s.key ? 'selected' : ''} ${['trueScry', 'vision', 'seance'].includes(s.key) ? 'special' : ''}`,
          onclick: () => { draft.spell = s.key; draft.targets = []; render(); },
        }, el('span', { class: 'name' }, s.label), el('span', { class: 'desc' }, s.desc)))));

    const spell = state.spells.find((s) => s.key === draft.spell);
    if (spell) {
      if (spell.targets > 0) {
        const living = state.players.filter((p) => p.alive);
        const ids = spell.key === 'curse'
          ? living.filter((p) => p.id !== y.id).map((p) => p.id)
          : state.players.filter((p) => p.id !== y.id).map((p) => p.id);
        parts.push(el('h3', { class: 'display' }, 'Choose a target'));
        parts.push(playerButtons({
          ids,
          selected: draft.targets,
          onPick: (id) => {
            draft.targets = [id];
            render();
          },
        }));
      }
      const isSeance = spell.key === 'seance';
      const castButton = el('button', {
        class: 'primary', disabled: draft.targets.length !== spell.targets || (isSeance && !texts.question.trim()),
        onclick: () => {
          act({ type: 'cast', spell: draft.spell, targets: draft.targets, question: isSeance ? texts.question : undefined });
          draft.editing = false;
        },
      }, `Cast ${spell.label}`);
      if (isSeance) {
        const input = el('textarea', { id: 'questionInput', rows: 2, maxlength: 140, placeholder: 'Your question for the Ghosts…' });
        input.value = texts.question;
        input.addEventListener('input', () => {
          texts.question = input.value;
          castButton.disabled = !input.value.trim();
        });
        parts.push(
          el('h3', { class: 'display' }, 'Ask the Ghosts a question'),
          el('p', { class: 'muted', style: 'font-size:14px' }, 'They reply during the discussion. Only you will see what they say.'),
          input);
      }
      parts.push(castButton);
    }
    if (draft.editing) parts.push(el('button', { class: 'ghost-btn', onclick: () => { draft.editing = false; render(); } }, 'Keep my previous spell'));
    parts.push(roleToggle());
    return parts;
  },

  discuss() {
    const round = state.phase.round;
    const fresh = state.inbox.filter((c) => c.round === round);
    const first = state.phase.firstSpeaker;
    return [
      el('div', { class: 'first-speaker' }, first.id === me().id ? '🕯️ The flame chose you. Speak first.' : `🕯️ ${first.name} speaks first.`),
      ghostBanner(),
      seanceReply(),
      fresh.length ? el('h3', { class: 'display' }, fresh.length > 1 ? 'Your results' : 'Your result') : null,
      ...fresh.map(clueNode),
      seanceWaiting(),
      el('p', { class: 'muted' }, me().isGhost
        ? 'Listen to the living argue.'
        : 'Share it, twist it, hide it, or lie. Nobody can see your screen.'),
      inbox({ exceptRound: round }),
      roleToggle(),
    ];
  },

  vote() {
    const y = me();
    const { phase } = state;
    if (!y.alive) return [ghostBanner(), el('p', { class: 'muted' }, 'The living are voting.'), inbox()];
    const ids = phase.candidates.map((c) => c.id).filter((id) => id !== y.id);
    return [
      el('h3', { class: 'display' }, phase.runoff ? 'Runoff: choose between the tied' : phase.trial !== FINAL_TRIAL ? 'Who is most suspicious?' : 'Condemn one of the accused'),
      playerButtons({ ids, selected: state.myVote ? [state.myVote] : [], onPick: (id) => act({ type: 'vote', target: id }) }),
      state.myVote
        ? el('p', { class: 'muted center' }, `Your vote: ${nameOf(state.myVote)}. Tap another name to change it.`)
        : el('p', { class: 'muted center' }, 'Tap a name to cast your vote.'),
      inbox(),
    ];
  },

  verdict() {
    const trial = state.trials.find((t) => t.trial === state.phase.trial);
    if (!trial) return [];
    const mine = trial.condemned?.id === me().id;
    const parts = [];
    if (trial.condemned) {
      parts.push(el('p', { class: 'muted center' }, 'The village has condemned'));
      parts.push(el('div', { class: 'result-big' }, trial.condemned.name));
      if (trial.condemnedRole) parts.push(el('p', { class: 'center display', style: 'font-size:24px' }, `They were the ${trial.condemnedRole}.`));
    } else {
      parts.push(el('div', { class: 'result-big' }, 'No verdict'));
    }
    if (mine && trial.trial !== FINAL_TRIAL) {
      parts.push(el('div', { class: 'ghost-banner' },
        `👻 You are now a Ghost. From this moment you may not speak aloud. ${ghostVoice()} You can also now see every clue the living receive.`));
    }
    return parts;
  },

  nominate() {
    const y = me();
    if (!y.alive) return [ghostBanner(), el('p', { class: 'muted' }, 'The living are naming their suspects.')];
    const ids = state.players.filter((p) => p.alive && p.id !== y.id).map((p) => p.id);
    return [
      el('h3', { class: 'display' }, 'Nominate your main suspect'),
      playerButtons({ ids, selected: state.myNomination ? [state.myNomination] : [], onPick: (id) => act({ type: 'nominate', target: id }) }),
      el('p', { class: 'muted center' }, state.myNomination ? `You named ${nameOf(state.myNomination)}.` : 'The three most-named players will stand trial.'),
      inbox(),
    ];
  },

  defense() {
    const d = state.phase.defense;
    const mine = d.id === me().id;
    return [
      ghostBanner(),
      el('p', { class: 'muted center' }, `Accused ${d.index + 1} of ${d.total}`),
      el('div', { class: 'result-big' }, d.name),
      el('p', { class: 'center' }, mine ? '🗣️ Defend yourself now! You have 20 seconds.' : 'Listen to their defence.'),
      inbox(),
    ];
  },

  reveal() {
    const y = me();
    const o = state.outcome;
    return [
      el('p', { class: 'muted center' }, 'You were the'),
      el('div', { class: 'result-big', style: 'color:var(--accent)' }, y.roleName),
      el('div', { class: `result-big ${y.won ? 'won' : 'lost'}` }, y.won ? 'Victory' : 'Defeat'),
      el('p', { class: 'center display', style: 'font-size:22px' }, o.village ? 'The Witch was caught.' : 'The Witch walks free.'),
      o.werewolf ? el('p', { class: 'center muted' }, 'The Werewolf also claims victory.') : null,
      el('div', { class: 'roster' },
        o.players.map((p) => el('div', { class: `row ${p.won ? 'won' : 'lost'}` },
          el('span', {}, p.name), el('span', { class: 'r' }, p.roleName)))),
      el('p', { class: 'muted center', style: 'font-size:14px' }, 'Look at the big screen for the full story.'),
    ];
  },
};
