// End-to-end rehearsal over the real MQTT broker: one host + N bot phones, fast timers.
//   node rehearse.js [bots=13] [--scale=0.1] [--broker=hivemq]
// Prints each round's words, roles, clues, votes and scores, then the podium.
'use strict';
const mqtt = require('mqtt');
const { Game, ROUNDS } = require('./public/js/game.js');
const { createHost } = require('./public/js/host.js');
const SNNet = require('./public/js/net.js');

const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a))) || 13;
const scale = Number((args.find((a) => a.startsWith('--scale=')) || '--scale=0.1').split('=')[1]);
const brokerArg = (args.find((a) => a.startsWith('--broker=')) || '').split('=')[1];
const broker = SNNet.broker(brokerArg ? `?broker=${brokerArg}` : '');
const T = SNNet.topics;

const NAMES = ['Ana', 'Ben', 'Cai', 'Dee', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jo', 'Kit', 'Lia', 'Max', 'Noa', 'Oli', 'Pia', 'Quin', 'Ray'];
const VOCAB = ['cozy', 'warm', 'morning', 'travel', 'loud', 'sweet', 'winter', 'shiny', 'fast', 'small', 'round', 'party', 'holiday', 'night', 'cold', 'soft', 'paper', 'family', 'bright', 'music', 'red', 'green', 'gift', 'snow', 'fun'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const game = new Game({ timeScale: scale });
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
      // blind bots and some others guess; a blind bot gets it right half the time
      let guess = '';
      if (!s.card.word) guess = Math.random() < 0.5 ? game.cur.pair.real.toLowerCase() : 'no idea';
      else if (Math.random() < 0.2) guess = s.card.word;
      send({ t: 'vote', picks: opts.slice(0, 1), guess, lock: false }); // a draft first
      setTimeout(() => send({ t: 'vote', picks: opts.slice(0, s.vote.max), guess, lock: true }), 150);
    }, 200 + Math.random() * 1500);
  }
}

(async () => {
  console.log(`Room ${room} on ${broker.url}, ${N} bots, time scale ${scale}`);
  await sleep(1500);
  for (let i = 0; i < N; i++) bots.push(makeBot(i));
  // wait until everyone has joined
  for (let t = 0; t < 60 && Object.keys(game.players).length < N; t++) await sleep(250);
  console.log(`${Object.keys(game.players).length}/${N} joined: ${game.list().map((p) => p.name).join(', ')}`);
  const r = host.command('start');
  if (r && r.error) { console.log('start failed:', r.error); process.exit(1); }

  let lastPhase = '';
  const started = Date.now();
  while (game.phase !== 'podium' && Date.now() - started < 10 * 60000) {
    if (game.phase !== lastPhase) {
      lastPhase = game.phase;
      const c = game.cur;
      if (game.phase === 'reveal') {
        console.log(`\n== Round ${c.n}/${ROUNDS}${c.final ? ' (FINAL x2)' : ''}: ${c.pair.real} vs ${c.pair.decoy} [${c.pair.category}]`);
        for (const id of c.ids) {
          const res = c.results[id];
          const votes = (c.votes[id] || []).map((t) => c.names[t]).join('+') || '-';
          console.log(`  ${c.names[id].padEnd(6)} ${res.role.padEnd(6)} clue=${String(c.clues[id] || '-').padEnd(10)}${c.cancelled[id] ? ' X' : '  '} votes=${votes.padEnd(10)} against=${res.against} ${c.guesses[id] ? `guess=${c.guesses[id]}${res.guessed ? '(OK)' : ''}` : ''} +${res.delta}`);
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
