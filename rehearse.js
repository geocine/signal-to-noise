// End-to-end rehearsal over the real MQTT broker: one host + N bot phones.
// There are no timers: the script plays the host and presses Next on the screens that wait for it.
//   node rehearse.js [bots=13] [--hold=400] [--broker=hivemq]
// Prints each round's words, roles, clues, votes and scores, then the podium.
'use strict';
const mqtt = require('mqtt');
const { Game, ROUNDS } = require('./public/js/game.js');
const { createHost } = require('./public/js/host.js');
const SNNet = require('./public/js/net.js');

const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a))) || 13;
const hold = Number((args.find((a) => a.startsWith('--hold=')) || '--hold=400').split('=')[1]); // ms on each Next screen
const brokerArg = (args.find((a) => a.startsWith('--broker=')) || '').split('=')[1];
const broker = SNNet.broker(brokerArg ? `?broker=${brokerArg}` : '');
const T = SNNet.topics;

const NAMES = ['Ana', 'Ben', 'Cai', 'Dee', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jo', 'Kit', 'Lia', 'Max', 'Noa', 'Oli', 'Pia', 'Quin', 'Ray'];
const VOCAB = ['cozy', 'warm', 'morning', 'travel', 'loud', 'sweet', 'winter', 'shiny', 'fast', 'small', 'round', 'party', 'holiday', 'night', 'cold', 'soft', 'paper', 'family', 'bright', 'music', 'red', 'green', 'gift', 'snow', 'fun'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const game = new Game();
const room = game.room;
let errors = 0;
const host = createHost({
  mqtt, brokerUrl: broker.url, game,
  onStatus: (s) => console.log(`[host] ${s}`),
  onError: (e) => console.log(`[host] error: ${e}`),
});

const bots = [];
function makeBot(i) {
  const b = { name: NAMES[i % NAMES.length], secret: require('./public/js/game.js').rid(16), state: null, acted: {} };
  b.c = mqtt.connect(broker.url, {
    clientId: `sn-bot-${room}-${i}-${Math.random().toString(36).slice(2, 6)}`,
    will: { topic: T.in(room), payload: JSON.stringify({ t: 'bye', s: b.secret }), qos: 1 },
  });
  const send = (m) => b.c.publish(T.in(room), JSON.stringify(Object.assign({ s: b.secret }, m)), { qos: 1 });
  b.c.on('connect', () => {
    b.c.subscribe(T.priv(room, b.secret), { qos: 1 }, () => send({ t: 'join', name: b.name }));
  });
  b.ping = setInterval(() => send({ t: 'ping' }), 4000);
  b.c.on('message', (topic, buf) => {
    if (!buf.length) return;
    const m = JSON.parse(String(buf));
    if (m.t === 'error') {
      if (m.where === 'clue') { b.acted['clue' + b.state.round] = false; return; } // retry with another word
      errors++; console.log(`[${b.name}] error ${m.where}: ${m.msg}`); return;
    }
    if (m.t !== 'state') return;
    b.state = m;
    act(b, send);
  });
  return b;
}

function act(b, send) {
  const s = b.state;
  if (!s.inRound) return;
  const key = s.phase + s.round;
  if (s.phase === 'clue' && !s.myClue && !b.acted[key]) {
    b.acted[key] = true;
    setTimeout(() => {
      // 35% chance of a "common" clue so duplicates happen
      const word = Math.random() < 0.35 ? pick(['cozy', 'holiday', 'fun']) : pick(VOCAB) + (Math.random() < 0.5 ? '' : Math.floor(Math.random() * 99));
      send({ t: 'clue', text: word });
    }, 200 + Math.random() * 1500);
  }
  if (s.phase === 'vote' && s.vote && !s.vote.locked && !b.acted[key]) {
    b.acted[key] = true;
    setTimeout(() => {
      const opts = s.options.map((o) => o.id).sort(() => Math.random() - 0.5);
      // imposter bots guess and get it right half the time; some Signals guess too
      let guess = '';
      if (!s.card.word) guess = Math.random() < 0.5 ? game.cur.pair.real.toLowerCase() : 'no idea';
      else if (Math.random() < 0.2) guess = s.card.word;
      send({ t: 'vote', picks: opts.slice(0, 1), guess, lock: false }); // a draft first
      setTimeout(() => send({ t: 'vote', picks: opts.slice(0, s.vote.max), guess, lock: true }), 150);
    }, 200 + Math.random() * 1500);
  }
}

(async () => {
  console.log(`Room ${room} on ${broker.url}, ${N} bots`);
  await sleep(1500);
  for (let i = 0; i < N; i++) bots.push(makeBot(i));
  // wait until everyone has joined
  for (let t = 0; t < 60 && Object.keys(game.players).length < N; t++) await sleep(250);
  console.log(`${Object.keys(game.players).length}/${N} joined: ${game.list().map((p) => p.name).join(', ')}`);
  const r = host.command('start');
  if (r && r.error) { console.log('start failed:', r.error); process.exit(1); }

  let lastPhase = '';
  let enteredAt = 0;
  const started = Date.now();
  while (game.phase !== 'podium' && Date.now() - started < 10 * 60000) {
    // Clue and vote move on by themselves once every bot is in; everything else waits for the host.
    // If a clue/vote phase stalls (lost message), skip it the way a host would.
    const wait = ['clue', 'vote'].includes(game.phase) ? 20000 : hold;
    if (game.phase === lastPhase && Date.now() - enteredAt > wait) {
      if (wait > hold) { errors++; console.log(`  [host] ${game.phase} stalled, pressing Next`); }
      enteredAt = Date.now();
      host.command('next');
    }
    if (game.phase !== lastPhase) {
      lastPhase = game.phase;
      enteredAt = Date.now();
      const c = game.cur;
      if (game.phase === 'reveal') {
        console.log(`\n== Round ${c.n}/${ROUNDS}${c.final ? ' (FINAL x2)' : ''}: ${c.pair.real} [${c.pair.category}], ${c.picks} imposter(s)`);
        for (const id of c.ids) {
          const res = c.results[id];
          const votes = (c.votes[id] || []).map((t) => c.names[t]).join('+') || '-';
          console.log(`  ${c.names[id].padEnd(6)} ${res.role.padEnd(8)} clue=${String(c.clues[id] || '-').padEnd(10)}${c.cancelled[id] ? ' X' : '  '} votes=${votes.padEnd(10)} against=${res.against} ${c.guesses[id] ? `guess=${c.guesses[id]}${res.guessed ? '(OK)' : ''}` : ''} +${res.delta}`);
        }
      } else if (game.phase === 'flip') {
        console.log(`  [flip] ${Object.keys(game.cur.clues).length}/${game.cur.ids.length} clues in after ${((Date.now() - started) / 1000).toFixed(1)}s`);
      }
    }
    await sleep(100);
  }
  console.log('\n== PODIUM');
  for (const r of game.ranking()) console.log(`  #${r.rank} ${r.name.padEnd(6)} ${r.score}`);
  for (const a of game.podium.awards) console.log(`  * ${a.title}: ${a.names.join(' & ')} (${a.detail})`);
  // check a phone view at podium
  const b0 = bots[0];
  for (let t = 0; t < 40 && !(b0.state && b0.state.podium); t++) await sleep(250);
  if (!b0.state.podium) { console.log('bot never received podium view'); errors++; }
  else console.log(`\nbot ${b0.name} final view: rank ${b0.state.me.rank}/${b0.state.me.of}, score ${b0.state.me.score}, awards ${b0.state.podium.awards.length}`);
  console.log(`errors: ${errors}, elapsed ${((Date.now() - started) / 1000).toFixed(1)}s`);
  for (const b of bots) { clearInterval(b.ping); b.c.end(true); }
  await host.stop(true);
  process.exit(errors ? 1 : 0);
})();
