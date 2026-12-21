// TV page: hosts the game (engine + MQTT) and renders the shared screen.
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PHASE = { lobby: 'Lobby', intro: 'How to play', peek: 'Word peek', clue: 'Clue drop', flip: 'Flip & cross-out', vote: 'Secret vote', reveal: 'Reveal', podium: 'Final results' };
  const params = new URLSearchParams(location.search);
  const brk = SNNet.broker(location.search);
  const speed = Number(params.get('speed')) || 1; // ?speed=0.3 for quick tests
  const LS_ROOM = 'sn_tv_room';
  const gameKey = (room) => 'sn_tv_game_' + room;

  // ---------- sound (Web Audio synth, no assets) ----------
  const Sound = (() => {
    let ctx = null;
    let on = localStorage.getItem('sn_tv_mute') !== '1';
    function ac() {
      if (!ctx) {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return null;
        ctx = new C();
      }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    function tone(freq, dur, o) {
      o = o || {};
      if (!on || !ctx || ctx.state !== 'running') return;
      const t = ctx.currentTime + (o.at || 0);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + o.slide), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(o.vol || 0.15, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
    return {
      unlock: ac,
      get on() { return on; },
      toggle() { on = !on; localStorage.setItem('sn_tv_mute', on ? '0' : '1'); return on; },
      pop: () => tone(620, 0.12, { type: 'triangle', vol: 0.16, slide: 380 }),
      tick: (hi) => tone(hi ? 1320 : 980, 0.07, { type: 'square', vol: 0.05 }),
      flip: () => tone(1100, 0.06, { type: 'triangle', vol: 0.06, slide: -500 }),
      thud: () => { tone(150, 0.35, { type: 'sawtooth', vol: 0.12, slide: -100 }); tone(70, 0.45, { vol: 0.3 }); },
      whoosh: () => tone(260, 0.4, { vol: 0.07, slide: 600 }),
      chime: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.7, { type: 'triangle', vol: 0.13, at: i * 0.09 })),
      fanfare: () => [[523, 0], [659, 0.15], [784, 0.3], [1047, 0.45], [784, 0.62], [1047, 0.78]].forEach(([f, a]) => tone(f, 0.5, { type: 'square', vol: 0.06, at: a })),
    };
  })();

  // ---------- game + host ----------
  function loadGame() {
    const room = localStorage.getItem(LS_ROOM);
    if (room) {
      try {
        const raw = localStorage.getItem(gameKey(room));
        if (raw) return new SNGame.Game({ timeScale: speed }).load(JSON.parse(raw));
      } catch (e) { /* corrupt save: start fresh */ }
    }
    const g = new SNGame.Game({ timeScale: speed });
    localStorage.setItem(LS_ROOM, g.room);
    return g;
  }
  const game = loadGame();
  let V = null;
  const host = SNHost.createHost({
    mqtt: window.mqtt,
    brokerUrl: brk.url,
    game,
    onTv: (v) => onView(v),
    onStatus: setNet,
    onSave: (json) => { try { localStorage.setItem(gameKey(game.room), json); } catch (e) { /* storage full */ } },
    onError: toast,
  });

  // Background tabs get their timers throttled to once a minute. A worker's timers are not,
  // so it drives the game clock and keeps the room alive if the host switches tabs.
  try {
    const src = 'setInterval(function(){postMessage(0)},250)';
    const worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = () => host.pump();
  } catch (e) { /* host.js has its own interval as a fallback */ }

  function joinUrl() {
    const base = location.href.split(/[?#]/)[0].replace(/tv(\.html)?$/, '');
    let u = `${base}?room=${game.room}`;
    if (brk.key !== 'emqx') u += `&broker=${encodeURIComponent(brk.key)}`;
    return u;
  }
  const isLocal = location.protocol === 'file:' || /^(localhost|127\.|\[?::1)/.test(location.hostname);

  let qrCache = { url: '', svg: '' };
  function qrSvg(url) {
    if (qrCache.url !== url) {
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      qrCache = { url, svg: qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }) };
    }
    return qrCache.svg;
  }

  // ---------- helpers ----------
  function hue(s) {
    let h = 0;
    for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) % 360;
    return h;
  }
  const initial = (n) => esc([...String(n).trim()][0] || '?').toUpperCase();
  const avatar = (name) => `<div class="av" style="--h:${hue(name)}">${initial(name)}</div>`;
  function cols(n) {
    if (n <= 7) return Math.max(n, 3);
    if (n <= 16) return Math.ceil(n / 2);
    return Math.ceil(n / 3);
  }
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { t.hidden = true; }, 3500);
  }
  function setNet(s) {
    const el = $('#netStatus');
    el.textContent = s === 'online' ? `room ${game.room} · online` : s;
    el.className = 'net ' + (s === 'online' ? 'ok' : 'bad');
    const pill = $('#statusPill');
    pill.hidden = s === 'online';
    pill.textContent = 'Reconnecting…';
  }

  // ---------- render ----------
  let phaseKey = '';
  let lastHtml = '';
  let prevDone = new Set();
  let prevPlayers = new Set();
  let sfxTimers = [];

  function onView(v) {
    V = v;
    const key = v.phase + '|' + v.round;
    const entered = key !== phaseKey;
    phaseKey = key;
    if (entered) onEnter(v);
    renderHeader(v);
    renderStage(v, entered);
    renderHostbar(v);
  }

  function onEnter(v) {
    sfxTimers.forEach(clearTimeout);
    sfxTimers = [];
    prevDone = new Set();
    const later = (ms, fn) => sfxTimers.push(setTimeout(fn, ms));
    const stage = $('#stage');
    stage.classList.remove('enter');
    void stage.offsetWidth;
    stage.classList.add('enter');
    clearTimeout(onEnter.t);
    onEnter.t = setTimeout(() => stage.classList.remove('enter'), 700); // later re-renders must not replay it
    switch (v.phase) {
      case 'intro': case 'peek': case 'vote': Sound.whoosh(); break;
      case 'clue': Sound.pop(); break;
      case 'flip': {
        const n = v.seats.length;
        v.seats.forEach((s, i) => later(i * 110, Sound.flip));
        if (v.seats.some((s) => s.cancelled)) later(n * 110 + 550, Sound.thud);
        break;
      }
      case 'reveal': Sound.whoosh(); later(1700, Sound.chime); break;
      case 'podium': later(300, Sound.fanfare); break;
    }
  }

  function renderHeader(v) {
    const inGame = v.phase !== 'lobby' && v.phase !== 'podium' && v.phase !== 'intro';
    $('#roundLabel').innerHTML = inGame
      ? `Round ${v.round} / ${v.rounds}${v.final ? ' <span class="tag-final">Final · ×2</span>' : ''}`
      : v.phase === 'lobby' ? `Room <b>${esc(v.room)}</b>` : '';
    $('#phaseLabel').textContent = PHASE[v.phase] || '';
    document.body.dataset.phase = v.phase;
  }

  function renderStage(v, entered) {
    const build = BUILD[v.phase] || (() => '');
    const html = build(v);
    if (html !== lastHtml || entered) {
      $('#stage').innerHTML = html;
      lastHtml = html;
    }
  }

  function renderHostbar(v) {
    const bar = $('#hostbar');
    const idle = v.phase === 'lobby' || v.phase === 'podium';
    bar.querySelector('[data-cmd=start]').textContent = v.phase === 'podium' ? 'Play again' : 'Start';
    bar.querySelector('[data-cmd=start]').hidden = !idle;
    bar.querySelector('[data-cmd=next]').hidden = idle;
    bar.querySelector('[data-cmd=end]').hidden = idle;
    bar.querySelector('[data-cmd=pause]').hidden = idle;
    bar.querySelector('[data-cmd=pause]').textContent = v.pausedLeft ? 'Resume' : 'Pause';
    bar.querySelector('[data-cmd=sound]').textContent = Sound.on ? 'Sound on' : 'Sound off';
    bar.querySelector('[data-cmd=newroom]').hidden = !idle;
  }

  // Seats in clue/vote: "just" marks people who finished since the last render (pop animation).
  function seatDone(v) {
    const now = new Set(v.seats.filter((s) => s.done).map((s) => s.id));
    const fresh = [...now].filter((id) => !prevDone.has(id));
    if (fresh.length && prevDone.size + fresh.length > 0 && phaseKey === v.phase + '|' + v.round) fresh.forEach(() => Sound.pop());
    prevDone = now;
    return new Set(fresh);
  }

  // Shrink long clues so they never break mid-word. `room` = how many vw of card width a clue gets.
  function clueStyle(clue, room) {
    const len = Math.max(4, [...String(clue || '')].length);
    return `style="font-size:min(2.1vw, ${(room / (len * 0.78)).toFixed(2)}vw)"`;
  }
  const finalBanner = (v) => (v.final ? '<div class="final-banner">Final round · double points · faster timers</div>' : '');

  const BUILD = {
    lobby(v) {
      const url = joinUrl();
      const on = v.players.filter((p) => p.online).length;
      const ids = new Set(v.players.map((p) => p.id));
      const chips = v.players.map((p) => `
        <div class="chip ${p.online ? '' : 'away'} ${prevPlayers.has(p.id) ? '' : 'just'}">
          ${avatar(p.name)}<span>${esc(p.name)}</span>
          <button class="kick" data-kick="${p.id}" title="Remove ${esc(p.name)}">×</button>
        </div>`).join('');
      prevPlayers = ids;
      const need = v.minPlayers - on;
      return `
      <div class="lobby">
        <section class="join-card">
          <div class="qr">${qrSvg(url)}</div>
          <div class="join-label">Scan to join</div>
          <div class="join-url">${esc(url.replace(/^https?:\/\//, ''))}</div>
          ${isLocal ? '<div class="warn">This TV is open on a local address, so phones can\'t reach that link. Open the TV page from your Netlify URL.</div>' : ''}
        </section>
        <section class="lobby-main">
          <h1 class="hero">SIGNAL <i>/</i> NOISE</h1>
          <p class="tagline">A quiet game of loud suspicion. Everyone plays on their own phone at the same time. Nobody is ever on the spot.</p>
          <div class="count"><b>${v.players.length}</b> ${v.players.length === 1 ? 'player' : 'players'} in${on < v.players.length ? ` <span class="muted">(${v.players.length - on} away)</span>` : ''}</div>
          <div class="chips">${chips || '<div class="empty-chips">Waiting for the first brave soul…</div>'}</div>
          <div class="hint">${need > 0 ? `Need ${need} more to start` : 'Ready. Host: press <kbd>S</kbd> to start'} · best with 8–16 players · about 18 minutes</div>
        </section>
      </div>`;
    },

    intro() {
      const P = SNGame.PTS;
      return `
      <div class="intro">
        <h2 class="big">How it works</h2>
        <div class="steps">
          <div class="step"><div class="num">1</div><h3>Peek</h3><p>Everyone gets a secret word. Most of you share it. Two people got a <b>close cousin</b> and don't know it. One person only sees the <b>category</b>.</p></div>
          <div class="step"><div class="num">2</div><h3>Drop one word</h3><p>Type a one-word clue. If anyone else types the <b>same clue</b>, both get cancelled. Be subtle, but not too subtle.</p></div>
          <div class="step"><div class="num">3</div><h3>Vote quietly</h3><p>Pick the <b>2 players</b> you think are off-signal. Starting to doubt your own word? <b>Guess the real word</b> for bonus points.</p></div>
        </div>
        <div class="points">
          <span>Unique clue <b>+${P.unique}</b></span>
          <span>Each correct suspect <b>+${P.spot}</b></span>
          <span>Off-signal but unspotted <b>+${P.stealth}</b></span>
          <span>Cracked the real word <b>+${P.guess}</b></span>
          <span>Final round <b>×2</b></span>
        </div>
      </div>`;
    },

    peek(v) {
      return `
      <div class="center">
        ${finalBanner(v)}
        <div class="eyebrow">Category</div>
        <div class="category">${esc(v.category)}</div>
        <h2 class="mega">Check your phone</h2>
        <p class="sub">Memorize your word. Everyone has the same one… probably.</p>
      </div>`;
    },

    clue(v) {
      const fresh = seatDone(v);
      const done = v.seats.filter((s) => s.done).length;
      const seats = v.seats.map((s) => `
        <div class="seat ${s.done ? 'done' : ''} ${fresh.has(s.id) ? 'just' : ''} ${s.online ? '' : 'away'}">
          ${avatar(s.name)}<div class="nm">${esc(s.name)}</div>
        </div>`).join('');
      return `
      <div class="center">
        ${finalBanner(v)}
        <div class="eyebrow">Category · ${esc(v.category)}</div>
        <h2 class="big">Drop <em>one</em> word on your phone</h2>
        <p class="sub">Matching clues cancel each other out.</p>
        <div class="seats" style="--cols:${cols(v.seats.length)}">${seats}</div>
        <div class="counter"><b>${done}</b> / ${v.seats.length} locked in</div>
      </div>`;
    },

    flip(v) {
      const n = v.seats.length;
      const cards = v.seats.map((s, i) => `
        <div class="card ${s.cancelled ? 'cancelled' : ''} ${s.clue ? '' : 'empty'}" style="--i:${i};--n:${n}">
          <div class="card-name">${esc(s.name)}</div>
          <div class="card-clue" ${clueStyle(s.clue, 84 / cols(n))}>${esc(s.clue || '…')}</div>
          ${s.cancelled ? '<div class="stamp">Cancelled</div>' : ''}
        </div>`).join('');
      const nc = v.seats.filter((s) => s.cancelled).length;
      return `
      <div class="cards-stage">
        <div class="cards-head"><h2 class="big">The clues are in</h2><p class="sub">${nc ? `${nc} clues matched someone else's and got cancelled.` : 'No duplicates this round. Impressive.'} Study them before you vote.</p></div>
        <div class="cards anim-flip" style="--cols:${cols(n)}">${cards}</div>
      </div>`;
    },

    vote(v) {
      const fresh = seatDone(v);
      const done = v.seats.filter((s) => s.done).length;
      const cards = v.seats.map((s) => `
        <div class="card ${s.cancelled ? 'cancelled static' : ''} ${s.clue ? '' : 'empty'} ${s.done ? 'voted' : ''} ${fresh.has(s.id) ? 'just' : ''}">
          <div class="card-name">${esc(s.name)}</div>
          <div class="card-clue" ${clueStyle(s.clue, 84 / cols(v.seats.length))}>${esc(s.clue || '…')}</div>
          ${s.cancelled ? '<div class="stamp">Cancelled</div>' : ''}
          <div class="voted-dot" title="voted"></div>
        </div>`).join('');
      return `
      <div class="cards-stage">
        <div class="cards-head"><h2 class="big">Who's off-signal?</h2><p class="sub">Pick ${v.picks} suspect${v.picks === 1 ? '' : 's'} on your phone. Doubting your own word? Guess the real one.</p></div>
        <div class="cards" style="--cols:${cols(v.seats.length)}">${cards}</div>
        <div class="counter"><b>${done}</b> / ${v.seats.length} votes locked</div>
      </div>`;
    },

    reveal(v) {
      const n = v.seats.length;
      const ROLE = { decoy: 'Decoy', blind: 'Blind' };
      const cards = v.seats.map((s, i) => `
        <div class="card role-${s.role} ${s.cancelled ? 'cancelled static' : ''} ${s.clue ? '' : 'empty'}" style="--i:${i}">
          ${ROLE[s.role] ? `<div class="badge">${ROLE[s.role]}</div>` : ''}
          <div class="card-name">${esc(s.name)}</div>
          <div class="card-clue" ${clueStyle(s.clue, 66 / cols(n))}>${esc(s.clue || '…')}</div>
          <div class="card-foot">
            <span class="votes ${s.against ? '' : 'zero'}">${s.against} vote${s.against === 1 ? '' : 's'}</span>
            ${s.delta ? `<span class="delta">+${s.delta}</span>` : ''}
          </div>
          ${s.guess ? `<div class="guess ${s.guessed ? 'ok' : ''}">guessed “${esc(s.guess)}”${s.guessed ? ' ✓' : ''}</div>` : ''}
        </div>`).join('');
      const top = v.ranking.slice(0, 5).map((r) => `
        <li><span class="rk">#${r.rank}</span><span class="nm">${esc(r.name)}</span><span class="sc">${r.score}</span></li>`).join('');
      return `
      <div class="reveal">
        <div class="words">
          <div class="word real"><span>Real word</span><b>${esc(v.reveal.real)}</b></div>
          <div class="vs">vs</div>
          <div class="word decoy"><span>Decoy word</span><b>${esc(v.reveal.decoy)}</b></div>
        </div>
        <div class="reveal-body">
          <div class="cards reveal-cards" style="--cols:${cols(n)}">${cards}</div>
          <aside class="board"><h3>Leaderboard</h3><ol>${top}</ol></aside>
        </div>
      </div>`;
    },

    podium(v) {
      const r = v.ranking;
      const step = (x, place) => (x ? `
        <div class="step-col place-${place}">
          ${avatar(x.name)}
          <div class="p-name">${esc(x.name)}</div>
          <div class="p-score">${x.score}</div>
          <div class="block">${x.rank}</div>
        </div>` : '<div class="step-col empty"></div>');
      const awards = (v.podium ? v.podium.awards : []).map((a, i) => `
        <div class="award" style="--i:${i}"><div class="a-title">${esc(a.title)}</div><div class="a-name">${esc(a.names.join(' & '))}</div><div class="a-detail">${esc(a.detail)}</div></div>`).join('');
      const rest = r.slice(3).map((x) => `<span>#${x.rank} ${esc(x.name)} <b>${x.score}</b></span>`).join('');
      return `
      <div class="podium-wrap">
        <div class="podium">${step(r[1], 2)}${step(r[0], 1)}${step(r[2], 3)}</div>
        <div class="awards">${awards}</div>
        ${rest ? `<div class="rest">${rest}</div>` : ''}
      </div>`;
    },
  };

  // ---------- timer / progress ----------
  let lastSec = -1;
  setInterval(() => {
    if (!V) return;
    const left = V.pausedLeft ? V.pausedLeft : Math.max(0, V.endsAt - Date.now());
    const timer = $('#timer');
    if (!V.endsAt && !V.pausedLeft) {
      timer.textContent = '';
      $('#progressFill').style.width = '0%';
      return;
    }
    const sec = Math.ceil(left / 1000);
    timer.textContent = V.pausedLeft ? 'Paused' : sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : String(sec);
    timer.classList.toggle('urgent', !V.pausedLeft && sec <= 5 && (V.phase === 'clue' || V.phase === 'vote'));
    $('#progressFill').style.width = V.dur ? `${Math.min(100, (left / V.dur) * 100)}%` : '0%';
    if (sec !== lastSec) {
      if (!V.pausedLeft && sec > 0 && sec <= 5 && (V.phase === 'clue' || V.phase === 'vote')) Sound.tick(sec <= 2);
      lastSec = sec;
    }
  }, 100);

  // ---------- controls ----------
  let armed = '';
  function arm(cmd, msg) {
    if (armed === cmd) { armed = ''; return true; }
    armed = cmd;
    toast(msg);
    setTimeout(() => { if (armed === cmd) armed = ''; }, 2500);
    return false;
  }
  async function command(cmd) {
    Sound.unlock();
    if (cmd === 'sound') { Sound.toggle(); if (V) renderHostbar(V); return; }
    if (cmd === 'end') { if (arm('end', 'Press End again to finish the game now')) host.command('end'); return; }
    if (cmd === 'newroom') {
      if (!arm('newroom', 'Click New room again: everyone will need to rejoin with a new code')) return;
      await host.stop(true);
      localStorage.removeItem(gameKey(game.room));
      localStorage.removeItem(LS_ROOM);
      location.reload();
      return;
    }
    host.command(cmd);
  }
  $('#hostbar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cmd]');
    if (b) command(b.dataset.cmd);
  });
  $('#stage').addEventListener('click', (e) => {
    const k = e.target.closest('[data-kick]');
    if (k) {
      const p = V && V.players.find((x) => x.id === k.dataset.kick);
      if (p && arm('kick' + p.id, `Click × again to remove ${p.name}`)) host.command('kick', p.id);
    }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.target.closest && e.target.closest('input, textarea')) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const map = { s: 'start', n: 'next', arrowright: 'next', ' ': 'next', p: 'pause', e: 'end', m: 'sound' };
    if (k === '?' || k === '/') { window.open('/how', '_blank', 'noopener'); return; }
    if (k === 'h') { $('#hostbar').classList.toggle('hidden'); return; }
    if (map[k]) {
      e.preventDefault();
      if (map[k] === 'start' && V && V.phase !== 'lobby' && V.phase !== 'podium') return;
      command(map[k]);
    }
  });
  $('#gateBtn').addEventListener('click', () => {
    Sound.unlock();
    $('#gate').hidden = true;
  });
  window.addEventListener('beforeunload', () => {
    try { host.client.publish(SNNet.topics.host(game.room), JSON.stringify({ online: false }), { qos: 0, retain: true }); } catch (e) { /* closing */ }
  });

  if (game.phase !== 'lobby') $('#gateBtn').textContent = 'Resume the game';
  onView(game.tvView());
})();
