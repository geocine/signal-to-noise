# SIGNAL / NOISE

A quiet party game for 3–24 players. The TV shows the shared
screen; everyone plays silently on their own phone at the same time.

Each round most players get the **real word** and 1–3 **imposters** get nothing (not even a category: they bluff from the other clues).
Everyone types one clue; nobody can type the secret word itself. Duplicate clues cancel (plurals, word endings like FLY/FLYING and small typos count as duplicates; synonyms do not). Then
everyone votes for as many suspects as there are imposters, and imposters can guess the real word.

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
  js/words.js   39 secret words, edit freely (the category field is only for sorting; players never see it) (AIRPORT is kept out: the slides use it as the example)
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
3. Press **S** to start: 5 rounds (round 5 is worth double), then the podium. Each round is three screens:
   **Clue** (the phone flashes your word for 4 seconds, then hides it: remember it) →
   **Vote** (the clues flip in on the TV) → **Reveal**.
   There are no timers. Clue and vote move on by themselves once every connected player is in;
   the host presses **N** after the reveal, or to skip someone who is taking too long.

Host keys on the TV: **S** start · **N** / → next step · **E** twice: end game · **M** mute · **H** hide the host bar.
Hover a player chip in the lobby and click × twice to remove them.
**New room** (lobby/podium only) makes a fresh code and clears the old room.

Good to know:
- Phones that lock or drop Wi-Fi reconnect into the same seat automatically.
- During clue and vote the TV shows every player's card, so you can see who hasn't locked in yet.
- Someone who joins mid-game is dealt in at the next round.
- If too few phones are connected when a round should start, the TV stays put and says so; press N again once they're back.

## Scoring

| | points |
|---|---|
| Signal whose clue wasn't cancelled | +50 |
| Each correct suspect (anyone) | +100 |
| Imposter who submitted a clue and got votes from fewer than half the room | +100 |
| Imposter who guesses the real word (typos and listed aliases are accepted) | +150 |
| Final round | ×2 |

Imposters scale with the room: 3–5 players get 1, 6–9 get 2, 10+ get 3.
Imposter slots rotate so everyone gets a turn before anyone repeats.

Clue rules: Signals can't type anything that contains their word or hides inside it. Imposters can't type
the word itself (plurals and word endings included), but substrings are allowed for them, so a rejected clue
can't be used to probe for pieces of the word.

## Testing locally

```
npm install
npm run dev                      # serves public/ on your LAN, prints the TV URL
node bots.js ROOM 12             # fill a real TV room with 12 bot phones
npm run rehearse                 # full game in Node: host + 13 bots, presses Next itself, prints every round
```

## Privacy note

The public broker is shared infrastructure. Messages are not encrypted beyond TLS to the
broker, so a technically determined player who subscribes to the right topics could read
other players' words. That's fine for an office party. For more privacy, run your own broker
(for example a free HiveMQ Cloud or EMQX Serverless instance) and pass it with
`?broker=wss://your-broker:8884/mqtt`. Private brokers usually require a username and
password, which this code doesn't send yet.
