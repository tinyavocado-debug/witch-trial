# 🕯️ Witch Trial

A ~20-minute social-deduction party game for 4–12 players. Everyone plays on their own phone, and one person runs the shared **table screen** (timer, verdicts, reveal), either on a laptop or TV in the room or screenshared on a video call.

**Play now:** open [GAME_URL/host](GAME_URL/host) on the shared screen.

## Running a game

1. The host opens **[GAME_URL/host](GAME_URL/host)** (or **http://localhost:3003/host** when running locally). This creates a new village with a six-letter code, such as `KXRPMW`.
2. Put that screen where everyone can see it, or share it on the video call.
3. Players open the join link shown on the screen: scan the QR code in person, or paste the link into the call's chat. They can also go to `/play` and type the village code.
4. The host joins on their own phone too, because the table screen is public.
5. Choose the roles under the join link: **All roles**, or **Simple** (just the Witch, the Familiar, and Villagers) for a small table or a first game. All roles needs 5 or more players, so a 4-player game is always Simple. The choice carries over to **Play again**.
6. Press **Begin the game** once 4 or more players have joined.

First-time players can read the rules at **/rules**. The phone join screen and lobby link to it.

The table screen has the game's controls: **Next ▸** moves on to the next step (it asks first if someone still hasn't acted), **🕯️ Last call** hurries whoever is holding things up (see below), and **Pause** and **+30s** work whenever a countdown is running. Only the browser tab that created the village can use them, so players can't skip phases from their phones. Refreshing that tab keeps the same village, but opening `/host` in a new tab starts a new one.

If a phone refreshes or loses its connection, reopening the page in the same browser tab rejoins that player automatically. A village is deleted 10 minutes after everyone (table screen and phones) has disconnected.

Several groups can play at once; each table screen runs its own village.

The server sleeps after about 15 minutes without visitors, so the first visit afterwards can take up to a minute. Open the table screen a minute before you start.

## Running locally

```bash
npm install
npm start
```

Open http://localhost:3003/host. Phones on the same Wi-Fi can join using the link the table screen shows (e.g. `http://192.168.x.x:3003/play/?room=KXRPMW`).

## Game flow

Most of the game has no clock. Each step waits until everyone has acted, or until the host taps **Next ▸** or sounds a **last call**. Discussions last until the host moves on.

| Phase | Timing |
|---|---|
| Secret Roles | Moves on once everyone is ready |
| Spell Round 1 → discussion | Casting moves on once everyone has cast; the discussion lasts until the host moves on |
| First Witch Trial → verdict | Moves on once everyone has voted. The verdict holds for 12s (no visible clock). The condemned player becomes a **Ghost**; their role stays hidden. |
| Spell Round 2 → discussion | As Round 1 |
| Second Witch Trial → verdict | As the First Trial. The condemned player becomes a **second Ghost**; their role stays hidden. Skipped with 4 players (see House rules). |
| Spell Round 3 → discussion | As Round 1. The last chance to cast. |
| Final Trial | Nominations move on once everyone has nominated. Then each accused (top 3) gets a **20s countdown** to defend themselves, followed by a simultaneous vote. The condemned player's role is revealed. |
| Reveal | Every phone shows its player's role and whether they won. |

Each discussion opens with about 9 seconds of first-speaker ritual (below). Durations live in `DEFAULT_DURATIONS` in [server/engine/game.js](server/engine/game.js); 0 means no clock.

### Last call
During roles, spells, discussions, votes, and nominations, the host can tap **🕯️ Last call** once per step. A 10-second countdown starts, and every player who still owes an action is haunted by one of three effects, picked at random and never the same twice in a row:
- **Eyes in the dark:** the screen's edges go black and glowing eyes blink open, one pair for each player waiting on them, creeping closer as time runs out.
- **Knocking at the door:** the screen jolts with three knocks (and Android phones buzz in a knock pattern), faster near the end.
- **The candle burns low:** a candle melts down with the countdown, flickers harder near the end, and snuffs out.

The effects never block a tap. The table screen names who the village is waiting on and makes their names glow, and other phones get a one-line note. A discussion's last call hurries everyone. When the countdown ends it works like **Next ▸**: an uncast spell fizzles, a missing vote doesn't count, and the game moves on.

### House rules chosen where the original rules were open
- Each living player gets **one action per round**. True Scry, Vision, and Séance use up that round's action.
- The Witch Hunter's **True Scry** can be used once, in any round. The Medium's **Vision** can be used once, in Round 2 or 3, and so can their **Séance**.
- **Ghosts** cannot cast spells, vote, nominate, or send messages to the table. Their only voice is the Medium's Séance. From the moment they're condemned, their phone shows **every clue the other players have received**.
- **Séance:** a Medium spell, not a phase of its own. When casting it, the Medium types a question on their phone. During that round's discussion each Ghost sees the question and replies Yes / No / Unclear, writes anything they like (up to 200 characters), or both. Each reply reaches **only the Medium's phone** as soon as it's sent, labeled by Ghost. Nobody else, and not the table screen, sees the question or the replies. Replies close when the discussion ends. No Curse can corrupt a Séance.
- **Werewolf victory:** the Werewolf wins only if they are **never condemned** (becoming a Ghost counts as condemned) **and** the Witch Hunter is condemned at any of the three trials. They can win alongside either side.
- Every game has at least one Witch, Familiar, Werewolf, Witch Hunter, and **Medium**; any remaining players are Villagers. With exactly 5 players there are no Villagers. With 4 the game is always Simple.
- A **Simple** game (picked on the table screen in the lobby) has only the Witch, the Familiar, and Villagers. There is no True Scry, Vision, or Séance, so Ghosts have no voice at all.
- **Four players:** the game is always Simple and skips the Second Trial, going straight from Round 2's discussion to Round 3. With both early trials, only two players would be left at the Final Trial; neither can vote for themselves, so it would always deadlock.
- **First speaker:** at the start of each discussion every phone and the table screen go black, and a candle flame hops between the living players' phones, slowing down until it stops on one of them. That player's phone flashes black and orange (twice a second, or a steady glow if the phone is set to reduce motion) and they speak first. The table screen then names them. It's never a Ghost, and never the same player twice in a row.
- **Ties:**
  - A tied First or Second Trial goes to one runoff; if it's still tied, one of the tied players is picked at random.
  - A tied Final Trial goes to one runoff; if it's still tied, **nobody is condemned** (and the Witch survives).
- **Spells:** each round, a living player chooses **Scry** or **Curse** (plus True Scry, Vision, or Séance if their role has it). There is no Bind.
- **Curses:**
  - On every phone the spell is just "Curse — Curse another player." Players aren't told that it gives them anything back.
  - An ordinary Curse garbles the target's information this round but keeps it technically true.
  - The Witch's Curse can make it an outright lie.
  - True Scry and Séance are immune to all Curses.
  - After the round, the caster quietly receives a reading that depends on their role:

    | Role | The caster learns |
    |---|---|
    | Witch | Whether her Curse actually corrupted something the target learned |
    | Familiar | Who or what the target's own magic was about (e.g. "concerned Wendy", "concerned the Witch", "concerned the Ghosts"), not what they learned |
    | Werewolf | Whether the target used investigative magic (Scry, True Scry, Vision, Séance), disruptive magic (Curse), or neither |
    | Witch Hunter | Whether anyone else's Curse landed on the target |
    | Medium | Whether a supernatural player (Witch, Familiar, Werewolf, Medium) cast a spell at the target, or the target is supernatural and cast one |
    | Villager | Whether the target sought information, interfered with magic, or did nothing unusual |

  - Readings are information too, so a caster who is cursed that round gets a garbled reading, or a false one under the Witch's Curse. A caster's own Curse never appears in their own reading.
- The **Werewolf** is never shown as Witch-aligned, even by a forged clue.

## Development

```bash
npm test            # engine tests (roles, clue truthfulness, curses and their readings, ties, win conditions, full game)
npm run dev         # server with every timer shortened to 1/6
npm run bots -- KXRPMW 5   # fill village KXRPMW with 5 bots that play randomly (join from your own browser too)
```

The village code is shown on the table screen. To send bots to a deployed server, add its URL: `npm run bots -- KXRPMW 5 GAME_URL`.

Each browser **tab** counts as a separate player, so you can also test by opening several tabs of `/play`.

### Layout
```bash
witch-trial/
│
├── public/
│   │
│   ├── host/
│   │   ├── index.html     ← shell for shared screen
│   │   ├── host.js        ← render shared screen
│   │   └── host.css       ← appearance
│   │
│   ├── play/
│   │   ├── index.html     ← shell for phones
│   │   ├── play.js        ← render/interact on phones
│   │   └── play.css
│   │
│   ├── shared/            ← browser helpers/theme
│   └── rules/             ← game instructions
│
├── server/
│   │
│   ├── index.js           ← HTTP + Socket.IO + rooms
│   │
│   └── engine/
│       ├── game.js        ← main referee/state machine
│       ├── roles.js       ← who everyone is
│       ├── spells.js      ← spell-round resolution
│       ├── clues.js       ← clue generation
│       ├── readings.js    ← curse/readout logic
│       ├── vision.js      ← Medium's Vision
│       ├── outcome.js     ← victory calculation
│       └── util.js        ← generic helpers
│
├── test/                  ← engine/server tests
├── scripts/
│   └── bots.js            ← automated players/testing
│
└── package.json           ← dependencies + commands
```

## Server notes

The live game runs on Render's free tier.

Games live only in the server's memory. A redeploy or restart ends every game in progress, so don't push changes while people are playing.

Join links and QR codes use the public address, which the server reads from Render's `RENDER_EXTERNAL_URL`. To use a custom domain, set `PUBLIC_URL` (e.g. `https://witchtrial.example.com`).

The server reads each visitor's real address from Cloudflare's `CF-Connecting-IP` header, which Render sets. Behind a different proxy, set `CLIENT_IP_HEADER` to the header that proxy sets to the client's address; without a proxy, leave it unset.

Limits that keep one visitor from filling the server or finding other people's villages (counted per network, so a group sharing Wi-Fi counts as one):
- Up to 200 villages in total, and 5 open at once from any one network.
- Up to 60 connections from any one network.
- Up to 20 wrong village codes a minute from any one network. Past that, joining by code is refused until the minute is up, so live villages can't be found by guessing codes.
- Up to 20 new players a minute from any one network, and one player per connection.
- A village nobody is connected to closes after 10 minutes. One with no game in progress (sitting in the lobby or on the final reveal) closes after an hour, even if the table screen is still open.
