// SIGNAL / NOISE game engine. Pure state machine: runs in the TV browser (the host) and in Node (rehearsal).
// It knows nothing about the network: the host feeds it messages and publishes its views.
(function (root, factory) {
  const pairs = typeof module === 'object' && module.exports ? require('./words.js') : root.SN_PAIRS;
  const api = factory(pairs);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SNGame = api;
})(typeof self !== 'undefined' ? self : this, function (ALL_PAIRS) {
  'use strict';

  const ROUNDS = 5;
  const MIN_PLAYERS = 3;
  const MAX_PLAYERS = 24;
  const OFFLINE_MS = 13000; // no ping for this long = offline
  const DUR = { intro: 25, peek: 15, clue: 45, flip: 20, vote: 60, reveal: 40 };
  const FINAL_DUR = { clue: 30, vote: 45 };
  const PTS = { unique: 50, spot: 100, stealth: 100, guess: 150 };
  const ROUND_PHASES = ['peek', 'clue', 'flip', 'vote', 'reveal'];

  // ---------- helpers ----------
  function rid(n) {
    const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(n);
    crypto.getRandomValues(bytes);
    let s = '';
    for (const b of bytes) s += abc[b % abc.length];
    return s;
  }
  // Room codes get read off a TV across the room: no I/1, O/0, L, U/V lookalikes.
  function roomCode() {
    const abc = 'ABCDEFGHJKMNPQRSTWXYZ23456789';
    const b = new Uint8Array(4);
    crypto.getRandomValues(b);
    return Array.from(b, (x) => abc[x % abc.length]).join('');
  }
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  // Uppercase, strip accents and everything that is not a letter/digit.
  function fold(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
  }
  // Light singular/plural normalization.
  function stem(k) {
    if (k.length > 4 && k.endsWith('IES')) return k.slice(0, -3) + 'Y';
    if (k.length > 4 && /(SS|X|Z|CH|SH)ES$/.test(k)) return k.slice(0, -2);
    if (k.length > 3 && k.endsWith('S') && !k.endsWith('SS')) return k.slice(0, -1);
    return k;
  }
  const dupKey = (s) => stem(fold(s));
  function lev(a, b) {
    if (a === b) return 0;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }
  // Word endings: FLYING / FLIED / FLY, RUNNING / RUN, BAKED / BAKE all reduce to one root.
  // Only one ending is stripped, and only when a 3+ letter root is left.
  function root(s) {
    let k = dupKey(s);
    if (k.length > 5 && k.endsWith('ING')) k = k.slice(0, -3);
    else if (k.length > 4 && k.endsWith('IED')) k = k.slice(0, -3) + 'Y';
    else if (k.length > 4 && k.endsWith('ED') && !k.endsWith('EED')) k = k.slice(0, -2);
    if (k.length > 3 && k[k.length - 1] === k[k.length - 2] && !/[AEIOU]/.test(k[k.length - 1])) k = k.slice(0, -1);
    if (k.length > 3 && k.endsWith('E')) k = k.slice(0, -1);
    return k;
  }
  // Two neighbouring letters swapped: RUNWYA / RUNWAY.
  function swapped(a, b) {
    if (a.length !== b.length) return false;
    const d = [];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d.push(i);
    return d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]];
  }
  // Do two clues count as the same clue (and cancel)?
  // Same word ignoring case, accents, punctuation and plurals; the same root word; or a typo:
  // two neighbouring letters swapped or one letter missing/extra (6+ letters), or one letter changed (8+ letters).
  // Changed letters need longer words because PRESENT/PREVENT and MARRIED/CARRIED are real, different words.
  function sameClue(x, y) {
    const a = dupKey(x), b = dupKey(y);
    if (!a || !b) return false;
    if (a === b || root(x) === root(y)) return true;
    const n = Math.min(a.length, b.length);
    if (n >= 6 && swapped(a, b)) return true;
    if (a.length !== b.length) return n >= 6 && lev(a, b) <= 1;
    return n >= 8 && lev(a, b) <= 1;
  }
  function guessMatches(guess, pair) {
    const g = dupKey(guess);
    if (g.length < 2) return false;
    return [pair.real].concat(pair.aliases || []).some((t) => {
      const k = dupKey(t);
      if (k === g) return true;
      const tol = k.length >= 7 ? 2 : k.length >= 4 ? 1 : 0;
      return lev(k, g) <= tol;
    });
  }
  function validateClue(text, word) {
    const t = String(text == null ? '' : text).trim();
    if (!t) return 'Type a clue first.';
    if (/\s/.test(t)) return 'One word only, no spaces.';
    if ([...t].length > 20) return 'Keep it under 20 letters.';
    if (!/^[\p{L}\p{N}'’-]+$/u.test(t)) return 'Letters and numbers only.';
    const c = fold(t);
    if (!c) return 'Letters and numbers only.';
    if (word) {
      const parts = [fold(word)].concat(String(word).split(/[\s-]+/).map(fold)).filter((p) => p.length >= 3);
      for (const p of parts) {
        if (c.includes(p) || (c.length >= 3 && p.includes(c))) return 'Too close to your word. Try another.';
      }
    }
    return null;
  }
  function cleanName(n) {
    return String(n == null ? '' : n).replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  }
  const freshStats = () => ({ rounds: 0, outlier: 0, blind: 0, spots: 0, cancelled: 0, guessesRight: 0, against: 0, hideSum: 0, hideN: 0 });

  // ---------- engine ----------
  class Game {
    constructor(opts) {
      opts = opts || {};
      this.scale = opts.timeScale > 0 ? opts.timeScale : 1;
      this.onChange = opts.onChange || function () {};
      this.room = opts.room || roomCode();
      this.players = {}; // public id -> player
      this.seq = 0;
      this.phase = 'lobby';
      this.endsAt = 0;
      this.dur = 0;
      this.pausedLeft = 0;
      this.round = 0;
      this.cur = null;
      this.deck = [];
      this.used = [];
      this.podium = null;
      this.kicked = {}; // secret -> true
    }

    // ----- persistence (TV refresh keeps the game) -----
    toJSON() {
      const o = {};
      for (const k of ['room', 'players', 'seq', 'phase', 'endsAt', 'dur', 'pausedLeft', 'round', 'cur', 'deck', 'used', 'podium', 'kicked']) o[k] = this[k];
      return o;
    }
    load(o) {
      Object.assign(this, o);
      // Grace period: treat everyone as present until their pings would have resumed.
      for (const p of Object.values(this.players)) p.lastSeen = this.now();
      return this;
    }

    changed() { this.onChange(); }
    now() { return Date.now(); }
    list() { return Object.values(this.players).sort((a, b) => a.joinedAt - b.joinedAt); }
    online(p) { return !!p && this.now() - (p.lastSeen || 0) < OFFLINE_MS; }
    bySecret(secret) {
      for (const p of Object.values(this.players)) if (p.secret === secret) return p;
      return null;
    }

    // ----- inbound messages from phones -----
    // returns {error} or {player}; the host turns errors into private messages.
    handle(m) {
      if (!m || typeof m !== 'object' || typeof m.s !== 'string' || m.s.length < 8) return {};
      if (this.kicked[m.s]) return { kicked: true };
      if (m.t === 'join') return this.join(m.name, m.s);
      const p = this.bySecret(m.s);
      if (!p) return { unknown: true };
      const wasOn = this.online(p);
      switch (m.t) {
        case 'ping':
          p.lastSeen = this.now();
          if (!wasOn) { this.checkAllDone(); this.changed(); }
          return { player: p };
        case 'bye':
          p.lastSeen = 0;
          this.checkAllDone();
          this.changed();
          return { player: p };
        case 'clue':
          p.lastSeen = this.now();
          return Object.assign({ player: p, where: 'clue' }, this.submitClue(p.id, m.text));
        case 'vote':
          p.lastSeen = this.now();
          return Object.assign({ player: p, where: 'vote' }, this.vote(p.id, m.picks, m.guess, !!m.lock));
      }
      return { player: p };
    }

    uniqueName(name, selfId) {
      const taken = (n) => Object.values(this.players).some((p) => p.id !== selfId && p.name.toLowerCase() === n.toLowerCase());
      if (!taken(name)) return name;
      for (let i = 2; ; i++) if (!taken(`${name} ${i}`.slice(0, 18))) return `${name} ${i}`.slice(0, 18);
    }

    join(rawName, secret) {
      const name = cleanName(rawName);
      let p = this.bySecret(secret);
      if (p) {
        if (name && name !== p.name && this.phase === 'lobby') p.name = this.uniqueName(name, p.id);
        p.lastSeen = this.now();
        this.changed();
        return { player: p, joined: true };
      }
      if (!name) return { error: 'Enter your name.', where: 'join' };
      if (Object.keys(this.players).length >= MAX_PLAYERS) return { error: 'This room is full.', where: 'join' };
      p = { id: rid(5), secret, name: this.uniqueName(name), score: 0, lastSeen: this.now(), joinedAt: ++this.seq, stats: freshStats() };
      this.players[p.id] = p;
      this.changed();
      return { player: p, joined: true };
    }

    kick(id) {
      const p = this.players[id];
      if (!p) return;
      this.kicked[p.secret] = true;
      delete this.players[id];
      this.checkAllDone();
      this.changed();
      return p;
    }

    // ----- host controls -----
    host(cmd, arg) {
      switch (cmd) {
        case 'start':
          return this.start();
        case 'next':
          if (this.phase === 'lobby') return this.start();
          if (this.phase === 'podium') return this.toLobby();
          return this.advance();
        case 'pause':
          return this.togglePause();
        case 'end':
          if (this.phase !== 'lobby' && this.phase !== 'podium') this.finish();
          return;
        case 'lobby':
          return this.toLobby();
        case 'kick':
          return this.kick(arg);
      }
    }

    toLobby() {
      this.phase = 'lobby';
      this.cur = null;
      this.round = 0;
      this.endsAt = 0;
      this.pausedLeft = 0;
      this.podium = null;
      this.changed();
    }

    start() {
      if (this.phase !== 'lobby' && this.phase !== 'podium') return;
      const on = this.list().filter((p) => this.online(p));
      if (on.length < MIN_PLAYERS) return { error: `Need at least ${MIN_PLAYERS} players online (have ${on.length}).` };
      for (const p of Object.values(this.players)) { p.score = 0; p.stats = freshStats(); }
      let avail = ALL_PAIRS.filter((x) => !this.used.includes(x.real));
      if (avail.length < ROUNDS) { this.used = []; avail = ALL_PAIRS.slice(); }
      this.deck = shuffle(avail.slice()).slice(0, ROUNDS);
      this.used = this.used.concat(this.deck.map((x) => x.real));
      this.round = 0;
      this.cur = null;
      this.podium = null;
      this.setPhase('intro', DUR.intro);
    }

    setPhase(phase, secs) {
      this.phase = phase;
      this.pausedLeft = 0;
      this.dur = secs ? secs * 1000 * this.scale : 0;
      this.endsAt = secs ? this.now() + this.dur : 0;
      this.changed();
    }
    phaseSecs(phase) {
      return (this.cur && this.cur.final && FINAL_DUR[phase]) || DUR[phase];
    }

    togglePause() {
      if (this.pausedLeft) {
        this.endsAt = this.now() + this.pausedLeft;
        this.pausedLeft = 0;
      } else if (this.endsAt) {
        this.pausedLeft = Math.max(1000, this.endsAt - this.now());
        this.endsAt = 0;
      }
      this.changed();
    }

    // Called by the host every ~250ms. Returns true if anything changed.
    tick() {
      // detect players dropping offline
      let flips = false;
      for (const p of Object.values(this.players)) {
        const on = this.online(p);
        if (p._on !== on) { p._on = on; flips = true; }
      }
      if (flips) { this.checkAllDone(); this.changed(); }
      if (this.endsAt && this.now() >= this.endsAt) this.advance();
    }

    advance() {
      switch (this.phase) {
        case 'intro': return this.startRound(1);
        case 'peek': return this.setPhase('clue', this.phaseSecs('clue'));
        case 'clue': return this.enterFlip();
        case 'flip': return this.setPhase('vote', this.phaseSecs('vote'));
        case 'vote': return this.enterReveal();
        case 'reveal': return this.round < ROUNDS ? this.startRound(this.round + 1) : this.finish();
      }
    }

    startRound(n) {
      const ids = this.list().filter((p) => this.online(p)).map((p) => p.id);
      if (ids.length < MIN_PLAYERS) {
        // Not enough phones right now (Wi-Fi blip?): hold this screen and try again shortly.
        this.endsAt = this.now() + 3000;
        this.changed();
        return;
      }
      const pair = this.deck[n - 1];
      const nDecoy = ids.length >= 10 ? 2 : 1;
      const nBlind = ids.length >= 5 ? 1 : 0;
      const st = (id) => this.players[id].stats;
      // fair rotation: random order, then fewest times as an outlier first (sort is stable)
      const outliers = shuffle(ids.slice()).sort((a, b) => st(a).outlier - st(b).outlier).slice(0, nDecoy + nBlind);
      const blinds = shuffle(outliers.slice()).sort((a, b) => st(a).blind - st(b).blind).slice(0, nBlind);
      const roles = {};
      const names = {};
      for (const id of ids) {
        roles[id] = blinds.includes(id) ? 'blind' : outliers.includes(id) ? 'decoy' : 'signal';
        names[id] = this.players[id].name;
        st(id).rounds++;
        if (roles[id] !== 'signal') st(id).outlier++;
        if (roles[id] === 'blind') st(id).blind++;
      }
      this.round = n;
      this.cur = {
        n, final: n === ROUNDS, mult: n === ROUNDS ? 2 : 1, pair, ids, names, roles,
        picks: Math.min(2, nDecoy + nBlind),
        clues: {}, cancelled: {}, votes: {}, guesses: {}, locked: {}, results: null,
      };
      this.setPhase('peek', DUR.peek);
    }

    wordFor(id) {
      const r = this.cur && this.cur.roles[id];
      if (r === 'signal') return this.cur.pair.real;
      if (r === 'decoy') return this.cur.pair.decoy;
      return null;
    }

    submitClue(id, text) {
      const c = this.cur;
      if (this.phase !== 'clue' || !c || !c.ids.includes(id)) return { error: 'Clue time is over.' };
      if (c.clues[id]) return { ok: true };
      const err = validateClue(text, this.wordFor(id));
      if (err) return { error: err };
      c.clues[id] = String(text).trim();
      this.checkAllDone();
      this.changed();
      return { ok: true };
    }

    vote(id, picks, guess, lock) {
      const c = this.cur;
      if (this.phase !== 'vote' || !c || !c.ids.includes(id)) return { error: 'Voting is closed.' };
      if (c.locked[id]) return { ok: true };
      const clean = [];
      for (const t of Array.isArray(picks) ? picks : []) {
        if (typeof t === 'string' && t !== id && c.ids.includes(t) && !clean.includes(t)) clean.push(t);
      }
      c.votes[id] = clean.slice(0, c.picks);
      c.guesses[id] = String(guess == null ? '' : guess).trim().slice(0, 30);
      if (lock) c.locked[id] = true;
      this.checkAllDone();
      this.changed();
      return { ok: true };
    }

    activeIds() {
      return this.cur ? this.cur.ids.filter((id) => this.online(this.players[id])) : [];
    }

    // Everyone online is done: cut the timer short.
    checkAllDone() {
      const c = this.cur;
      if (!c || !this.endsAt) return;
      const act = this.activeIds();
      if (!act.length) return;
      let done = false;
      if (this.phase === 'clue') done = act.every((id) => c.clues[id]);
      else if (this.phase === 'vote') done = act.every((id) => c.locked[id]);
      if (done) this.endsAt = Math.min(this.endsAt, this.now() + 1500);
    }

    enterFlip() {
      const c = this.cur;
      const list = Object.entries(c.clues);
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          if (sameClue(list[i][1], list[j][1])) c.cancelled[list[i][0]] = c.cancelled[list[j][0]] = true;
        }
      }
      this.setPhase('flip', DUR.flip);
    }

    enterReveal() {
      this.score();
      this.setPhase('reveal', DUR.reveal);
    }

    score() {
      const c = this.cur;
      const k = c.ids.length;
      const against = {};
      for (const id of c.ids) against[id] = 0;
      for (const ps of Object.values(c.votes)) for (const t of ps) if (t in against) against[t]++;
      const results = {};
      for (const id of c.ids) {
        const role = c.roles[id];
        const items = [];
        const clue = c.clues[id];
        if (role === 'signal' && clue && !c.cancelled[id]) items.push(['Unique clue', PTS.unique]);
        const correct = (c.votes[id] || []).filter((t) => c.roles[t] !== 'signal');
        for (const t of correct) items.push([`Spotted ${c.names[t]}`, PTS.spot]);
        let guessed = false;
        let stealth = false;
        if (role !== 'signal') {
          if (clue && against[id] < (k - 1) / 2) { stealth = true; items.push(['Stayed hidden', PTS.stealth]); }
          if (c.guesses[id] && guessMatches(c.guesses[id], c.pair)) { guessed = true; items.push(['Cracked the real word', PTS.guess]); }
        }
        for (const it of items) it[1] *= c.mult;
        const delta = items.reduce((s, it) => s + it[1], 0);
        results[id] = { role, items, delta, against: against[id], guessed, stealth, correct: correct.length };
        const p = this.players[id];
        if (p) {
          p.score += delta;
          const s = p.stats;
          s.spots += correct.length;
          s.cancelled += c.cancelled[id] ? 1 : 0;
          s.guessesRight += guessed ? 1 : 0;
          s.against += against[id];
          if (role !== 'signal') { s.hideSum += k > 1 ? against[id] / (k - 1) : 0; s.hideN++; }
        }
      }
      c.results = results;
    }

    finish() {
      this.podium = { awards: this.awards() };
      this.setPhase('podium', 0);
    }

    ranking() {
      const ps = this.list().slice().sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
      return ps.map((p) => ({ id: p.id, name: p.name, score: p.score, rank: 1 + ps.filter((q) => q.score > p.score).length }));
    }

    awards() {
      const ps = this.list().filter((p) => p.stats.rounds > 0);
      const out = [];
      const best = (key, title, val, fmt, opts) => {
        opts = opts || {};
        const pool = ps.filter(opts.filter || (() => true));
        if (!pool.length) return;
        const vals = pool.map((p) => ({ p, v: val(p) }));
        const target = opts.min ? Math.min(...vals.map((x) => x.v)) : Math.max(...vals.map((x) => x.v));
        if (!opts.min && target < (opts.atLeast || 1)) return;
        const win = vals.filter((x) => x.v === target).slice(0, 2);
        out.push({ key, title, ids: win.map((x) => x.p.id), names: win.map((x) => x.p.name), detail: fmt(target) });
      };
      best('eye', 'Sharpest Eye', (p) => p.stats.spots, (v) => `spotted ${v} outlier${v === 1 ? '' : 's'}`);
      best('poker', 'Best Poker Face', (p) => p.stats.hideSum / p.stats.hideN,
        (v) => (v === 0 ? 'nobody suspected them, ever' : `only ${Math.round(v * 100)}% of the room suspected them`), { filter: (p) => p.stats.hideN > 0, min: true });
      best('mind', 'Mind Reader', (p) => p.stats.guessesRight, (v) => `cracked the real word ${v}×`);
      best('twins', 'Great Minds Think Alike', (p) => p.stats.cancelled, (v) => `${v} clue${v === 1 ? '' : 's'} cancelled`);
      best('sus', 'Most Suspected', (p) => p.stats.against, (v) => `${v} votes against them`, { atLeast: 2 });
      return out;
    }

    // ----- views -----
    base() {
      return {
        now: this.now(), room: this.room, phase: this.phase, endsAt: this.endsAt, dur: this.dur,
        pausedLeft: this.pausedLeft, round: this.round, rounds: ROUNDS, final: !!(this.cur && this.cur.final),
      };
    }

    tvView() {
      const v = this.base();
      const c = this.cur;
      const ph = this.phase;
      v.minPlayers = MIN_PLAYERS;
      v.players = this.list().map((p) => ({ id: p.id, name: p.name, online: this.online(p), score: p.score }));
      v.ranking = this.ranking();
      if (c && ROUND_PHASES.includes(ph)) {
        v.category = c.pair.category;
        v.picks = c.picks;
        v.seats = c.ids.map((id) => {
          const s = { id, name: c.names[id], online: this.online(this.players[id]) };
          if (ph === 'clue') s.done = !!c.clues[id];
          if (ph === 'vote') s.done = !!c.locked[id];
          if (ph === 'flip' || ph === 'vote' || ph === 'reveal') { s.clue = c.clues[id] || null; s.cancelled = !!c.cancelled[id]; }
          if (ph === 'reveal') {
            const r = c.results[id];
            Object.assign(s, { role: r.role, against: r.against, guessed: r.guessed, stealth: r.stealth, delta: r.delta, guess: r.role !== 'signal' ? c.guesses[id] || '' : '' });
          }
          return s;
        });
        if (ph === 'reveal') v.reveal = { real: c.pair.real, decoy: c.pair.decoy };
      }
      if (ph === 'podium') v.podium = this.podium;
      return v;
    }

    phoneView(p) {
      const v = this.base();
      const c = this.cur;
      const ph = this.phase;
      const rk = this.ranking();
      const mine = rk.find((r) => r.id === p.id);
      v.me = { id: p.id, name: p.name, score: p.score, rank: mine ? mine.rank : 0, of: rk.length };
      v.count = Object.keys(this.players).length;
      if (ph === 'lobby') v.names = this.list().map((q) => q.name);
      v.inRound = !!(c && ROUND_PHASES.includes(ph) && c.ids.includes(p.id));
      if (v.inRound) {
        const role = c.roles[p.id];
        v.card = { category: c.pair.category, word: this.wordFor(p.id) };
        v.total = c.ids.length;
        v.myClue = c.clues[p.id] || null;
        v.clueCount = Object.keys(c.clues).length;
        if (ph !== 'peek' && ph !== 'clue') v.myCancelled = !!c.cancelled[p.id];
        if (ph === 'vote' || ph === 'reveal') {
          v.vote = { picks: c.votes[p.id] || [], guess: c.guesses[p.id] || '', locked: !!c.locked[p.id], max: c.picks, lockedCount: Object.keys(c.locked).length };
          v.options = c.ids.filter((id) => id !== p.id).map((id) => ({ id, name: c.names[id], clue: c.clues[id] || null, cancelled: !!c.cancelled[id] }));
        }
        if (ph === 'reveal') {
          const r = c.results[p.id];
          v.result = {
            role, items: r.items, delta: r.delta, against: r.against, real: c.pair.real, decoy: c.pair.decoy,
            outliers: c.ids.filter((id) => c.roles[id] !== 'signal').map((id) => ({ name: c.names[id], role: c.roles[id] })),
          };
        }
      }
      if (ph === 'podium' && this.podium) {
        v.podium = { top: rk.slice(0, 3), awards: this.podium.awards.filter((a) => a.ids.includes(p.id)) };
      }
      return v;
    }
  }

  return { Game, ROUNDS, MIN_PLAYERS, PTS, DUR, FINAL_DUR, validateClue, guessMatches, dupKey, sameClue, rid };
});
