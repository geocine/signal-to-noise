# SIGNAL / NOISE

A quiet 15–20 minute party game for 3–24 players. The TV shows the shared
screen; everyone plays silently on their own phone at the same time.

Each round most players get the **real word**, two get a close **decoy** (without being told),
and one is **Blind** (category only). Everyone types one clue; duplicate clues cancel (plurals, word endings like FLY/FLYING and small typos count as duplicates; synonyms do not). Then
everyone votes for 2 suspects, and anyone who doubts their word can guess the real one.

## How it runs (no server)

The site is fully static, so it deploys to Netlify as is.

- **The TV page is the host.** It runs the game engine in the browser and saves the game to
  `localStorage`, so refreshing the TV resumes the game.
- **Phones and TV talk over MQTT** (secure WebSockets) through a free public broker.
  Default: `broker.emqx.io`. Fallback: add `?broker=hivemq` to the TV URL (the QR code
  carries it to the phones).
- Each phone gets its own private topic named after a random secret, so only that phone
  receives its word.

```
public/
  index.html, js/phone.js, css/phone.css   phone controller (players open this)
  tv.html,    js/tv.js,    css/tv.css      TV screen + host
  js/game.js    game engine (rounds, roles, scoring, awards); also runs in Node
  js/host.js    MQTT transport for the host
  js/net.js     broker list and topic layout
  js/words.js   40 word pairs, edit freely
  vendor/       mqtt.js and qrcode-generator (bundled, no CDN)
```

## Deploy to Netlify

`netlify.toml` already says to publish `public/` with no build step. Either:

- drag the `public` folder onto https://app.netlify.com/drop, or
- connect the repo in Netlify (settings are picked up from `netlify.toml`), or
- `npx netlify-cli deploy --prod` from this folder.

## Game night

1. Open `https://<your-site>/tv` on the TV computer (full screen: F11) and click **Open the room**.
2. Players scan the QR code (or open the site and type the 4-letter room code) and enter a name.
3. Press **S** to start. The game runs itself: 25s rules, then 5 rounds of about 3 minutes
   (round 5 is faster and worth double), then the podium.

Host keys on the TV: **S** start · **N** / → skip to the next phase · **P** pause ·
**E** twice: end game · **M** mute · **H** hide the host bar.
Hover a player chip in the lobby and click × twice to remove them.
**New room** (lobby/podium only) makes a fresh code and clears the old room.

Good to know:
- Phones that lock or drop Wi-Fi reconnect into the same seat automatically.
- Clues end early once every connected player has locked in. Votes work the same way.
- Someone who joins mid-game is dealt in at the next round.
- If too few phones are connected when a round should start, the TV waits instead of ending the game.

## Scoring

| | points |
|---|---|
| Signal whose clue wasn't cancelled | +50 |
| Each correct suspect (anyone) | +100 |
| Decoy/Blind who submitted a clue and got votes from fewer than half the room | +100 |
| Decoy/Blind who guesses the real word (typos and listed aliases are accepted) | +150 |
| Final round | ×2 |

Roles scale with the room: 10+ players get 2 Decoys + 1 Blind; 5–9 get 1 + 1; 3–4 get 1 Decoy.
Outlier slots rotate so everyone gets a turn before anyone repeats.

## Testing locally

```
npm install
npm run dev                      # serves public/ on your LAN, prints the TV URL
node bots.js ROOM 12             # fill a real TV room with 12 bot phones
npm run rehearse                 # full game in Node: host + 13 bots, fast timers, prints every round
```

Add `?speed=0.3` to the TV URL to run all timers at 30% for quick tests.

## Privacy note

The public broker is shared infrastructure. Messages are not encrypted beyond TLS to the
broker, so a technically determined player who subscribes to the right topics could read
other players' words. That's fine for an office party. For more privacy, run your own broker
(for example a free HiveMQ Cloud or EMQX Serverless instance) and pass it with
`?broker=wss://your-broker:8884/mqtt`. Private brokers usually require a username and
password, which this code doesn't send yet.
