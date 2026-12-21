// Fill a real TV room with bot phones for testing: node bots.js ROOM [count=12] [--broker=hivemq]
'use strict';
const mqtt = require('mqtt');
const SNNet = require('./public/js/net.js');
const { rid } = require('./public/js/game.js');

const args = process.argv.slice(2);
const room = String(args[0] || '').toUpperCase();
if (!room) { console.log('usage: node bots.js ROOM [count]'); process.exit(1); }
const N = Number(args[1]) || 12;
const brokerArg = (args.find((a) => a.startsWith('--broker=')) || '').split('=')[1];
const broker = SNNet.broker(brokerArg ? `?broker=${brokerArg}` : '');
const T = SNNet.topics;
const NAMES = ['Ana', 'Ben', 'Cai', 'Dee', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jo', 'Kit', 'Lia', 'Max', 'Noa', 'Oli', 'Pia', 'Quin', 'Ray'];
const VOCAB = ['cozy', 'warm', 'morning', 'travel', 'loud', 'sweet', 'winter', 'shiny', 'fast', 'small', 'round', 'party', 'holiday', 'night', 'cold', 'soft', 'paper', 'family', 'bright', 'music', 'red', 'green', 'gift', 'snow', 'tiny', 'busy', 'noisy', 'quiet', 'fancy', 'cheap'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

for (let i = 0; i < N; i++) {
  const b = { name: NAMES[i % NAMES.length], secret: rid(16), acted: {}, used: new Set() };
  const c = mqtt.connect(broker.url, { will: { topic: T.in(room), payload: JSON.stringify({ t: 'bye', s: b.secret }), qos: 1 } });
  const send = (m) => c.publish(T.in(room), JSON.stringify(Object.assign({ s: b.secret }, m)), { qos: 1 });
  c.on('connect', () => c.subscribe(T.priv(room, b.secret), { qos: 1 }, () => send({ t: 'join', name: b.name })));
  setInterval(() => send({ t: 'ping' }), 4000);
  const clue = () => {
    let w = Math.random() < 0.3 ? pick(['cozy', 'holiday', 'warm']) : pick(VOCAB);
    send({ t: 'clue', text: w });
  };
  c.on('message', (topic, buf) => {
    if (!buf.length) return;
    const s = JSON.parse(String(buf));
    if (s.t === 'error' && s.where === 'clue') return setTimeout(clue, 300);
    if (s.t === 'state' && (s.phase === 'intro' || s.phase === 'lobby')) b.acted = {}; // new game
    if (s.t !== 'state' || !s.inRound) return;
    const key = s.phase + s.round;
    if (s.phase === 'clue' && !s.myClue && !b.acted[key]) { b.acted[key] = 1; setTimeout(clue, 1500 + Math.random() * 6000); }
    if (s.phase === 'vote' && !s.vote.locked && !b.acted[key]) {
      b.acted[key] = 1;
      setTimeout(() => {
        const picks = s.options.map((o) => o.id).sort(() => Math.random() - 0.5).slice(0, s.vote.max);
        send({ t: 'vote', picks, guess: s.card.word ? '' : pick(VOCAB), lock: true });
      }, 2000 + Math.random() * 8000);
    }
  });
}
console.log(`${N} bots joining room ${room} on ${broker.url}. Ctrl+C to stop.`);
