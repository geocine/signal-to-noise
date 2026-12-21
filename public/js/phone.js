// Phone controller: talks to the TV host over MQTT, renders this player's private view.
(() => {
  'use strict';
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = SNNet.topics;
  const brk = SNNet.broker(location.search);
  const params = new URLSearchParams(location.search);

  function rid(n) {
    const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
    const b = new Uint8Array(n);
    crypto.getRandomValues(b);
    return Array.from(b, (x) => abc[x % abc.length]).join('');
  }
  const cleanRoom = (r) => String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

  let room = cleanRoom(params.get('room') || localStorage.getItem('sn_room'));
  let name = localStorage.getItem('sn_name') || '';
  let secret = '';
  let client = null;
  let S = null; // latest private state
  let offset = 0; // host clock - local clock
  let joined = false;
  let joining = false;
  let hostOnline = null;
  let joinTimer = null;
  let notice = '';
  let hidden = localStorage.getItem('sn_hide') === '1';

  const secretKey = (r) => 'sn_secret_' + r;
  const joinedKey = (r) => 'sn_joined_' + r;

  // ---------- networking ----------
  function send(m) {
    if (client && client.connected) client.publish(T.in(room), JSON.stringify(Object.assign({ s: secret }, m)), { qos: 1 });
  }

  function connect() {
    if (client) { client.removeAllListeners('message'); client.end(true); client = null; }
    secret = localStorage.getItem(secretKey(room)) || rid(16);
    localStorage.setItem(secretKey(room), secret);
    hostOnline = null;
    client = mqtt.connect(brk.url, {
      clientId: `sn-ph-${room}-${secret.slice(0, 6)}-${rid(3)}`,
      clean: true,
      keepalive: 20,
      reconnectPeriod: 1500,
      connectTimeout: 10000,
      will: { topic: T.in(room), payload: JSON.stringify({ t: 'bye', s: secret }), qos: 1 },
    });
    client.on('connect', () => {
      setBanner('');
      client.subscribe([T.priv(room, secret), T.host(room)], { qos: 1 }, () => {
        send({ t: 'join', name });
      });
    });
    client.on('reconnect', () => setBanner('Reconnecting…'));
    client.on('offline', () => setBanner('Offline. Reconnecting…'));
    client.on('message', onMessage);
  }

  let lastHeard = Date.now();
  function onMessage(topic, buf, packet) {
    lastHeard = Date.now();
    if (!buf || !buf.length) return;
    let m;
    try { m = JSON.parse(String(buf)); } catch (e) { return; }
    if (topic === T.host(room)) {
      hostOnline = !!m.online;
      if (m.now && !packet.retain) offset = m.now - Date.now();
      if (!hostOnline && joined) setBanner('The TV went offline. Hang tight…');
      else if (hostOnline) setBanner('');
      return;
    }
    switch (m.t) {
      case 'state':
        if (!packet.retain && m.now) offset = m.now - Date.now();
        S = m;
        if (!joined) {
          joined = true;
          joining = false;
          clearTimeout(joinTimer);
          clearInterval(joinRetry);
          localStorage.setItem(joinedKey(room), '1');
          localStorage.setItem('sn_room', room);
          wakeLock();
        }
        render();
        break;
      case 'error':
        if (m.where === 'join') { failJoin(m.msg); return; }
        if (m.where === 'clue') { pendingClue = false; showError('#clueErr', m.msg); }
        else toastErr(m.msg);
        break;
      case 'kicked':
        localStorage.removeItem(secretKey(room));
        localStorage.removeItem(joinedKey(room));
        if (client) { client.end(true); client = null; }
        joined = false;
        joining = false;
        S = null;
        notice = 'The host removed you from the room. You can join again.';
        render();
        break;
      case 'unknown':
        if (name) send({ t: 'join', name }); // host restarted without our record: join again
        break;
    }
  }

  let joinRetry = null;
  function startJoin() {
    joining = true;
    notice = '';
    localStorage.setItem('sn_name', name);
    history.replaceState(null, '', `?room=${room}${brk.key !== 'emqx' ? '&broker=' + encodeURIComponent(brk.key) : ''}`);
    connect();
    render();
    // The TV may be reconnecting right now: keep knocking until it answers.
    clearInterval(joinRetry);
    joinRetry = setInterval(() => {
      if (!joining || joined) return clearInterval(joinRetry);
      send({ t: 'join', name });
    }, 2500);
    clearTimeout(joinTimer);
    joinTimer = setTimeout(() => {
      if (joined || !joining) return;
      notice = hostOnline
        ? 'The TV is there but not answering yet. Still trying…'
        : `Still looking for room ${room}. Is the TV page open? Check the code.`;
      render();
    }, 8000);
  }
  function failJoin(msg) {
    joining = false;
    clearTimeout(joinTimer);
    clearInterval(joinRetry);
    if (!joined && client) { client.end(true); client = null; }
    notice = msg;
    if (!joined) render();
  }

  setInterval(() => { if (joined) send({ t: 'ping' }); }, 4000);
  // Watchdog: the TV heartbeats every 4s. Silence means a dead socket (screen lock, Wi-Fi hop): start over.
  function freshConnect(reason) {
    lastHeard = Date.now();
    if (reason) console.log('[sn] reconnect:', reason);
    connect();
  }
  setInterval(() => {
    if (!joined || document.visibilityState !== 'visible') return;
    if (Date.now() - lastHeard > 12000) { setBanner('Reconnecting…'); freshConnect('silence'); }
  }, 3000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (joined && (!client || !client.connected || Date.now() - lastHeard > 6000)) freshConnect('woke up');
    else if (joined) send({ t: 'ping' });
    wakeLock();
  });

  let lock = null;
  async function wakeLock() {
    try {
      if ('wakeLock' in navigator && !lock) {
        lock = await navigator.wakeLock.request('screen');
        lock.addEventListener('release', () => { lock = null; });
      }
    } catch (e) { /* not allowed: fine */ }
  }
  const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* ignore */ } };

  // ---------- UI helpers ----------
  function setBanner(msg) {
    const b = $('#banner');
    b.textContent = msg;
    b.hidden = !msg || !joined;
  }
  function showError(sel, msg) {
    const el = $(sel);
    if (!el) return toastErr(msg);
    el.textContent = msg;
    const box = el.closest('.shake-target') || el;
    box.classList.remove('shake');
    void box.offsetWidth;
    box.classList.add('shake');
    buzz([30, 40, 30]);
    const btn = $('#clueBtn');
    if (btn) btn.disabled = false;
  }
  function toastErr(msg) {
    setBanner(msg);
    setTimeout(() => setBanner(''), 3000);
  }

  // ---------- render ----------
  let screenKey = '';
  let pendingClue = false;
  let draft = { round: -1, picks: [], guess: '' };
  let draftTimer = null;
  let lastPhase = '';

  function keyOf(s) {
    const parts = [s.phase, s.round, s.inRound];
    if (s.phase === 'clue') parts.push(!!s.myClue);
    if (s.phase === 'vote') parts.push(s.vote && s.vote.locked);
    return parts.join('|');
  }

  function render() {
    renderTop();
    if (!joined || !S) {
      screenKey = '';
      return mountJoin();
    }
    const k = keyOf(S);
    if (k !== screenKey) {
      screenKey = k;
      const phaseKey = S.phase + S.round;
      if (phaseKey !== lastPhase) {
        lastPhase = phaseKey;
        if (S.inRound) buzz({ peek: [40], clue: [25], vote: [25, 60, 25], reveal: [60] }[S.phase] || 0);
      }
      const html = (SCREENS[S.phase] || (() => ''))(S);
      const scr = $('#screen');
      scr.innerHTML = html;
      scr.classList.remove('enter');
      void scr.offsetWidth;
      scr.classList.add('enter');
      (WIRE[S.phase] || (() => {}))(S);
    }
    (UPDATE[S.phase] || (() => {}))(S);
  }

  function renderTop() {
    const chip = $('#wordChip');
    const top = $('#top');
    top.hidden = !joined || !S;
    if (!S) return;
    if (S.inRound && S.card) {
      chip.classList.add('has-word');
      chip.classList.toggle('masked', hidden);
      $('.wc-cat', chip).textContent = S.card.category;
      $('.wc-word', chip).textContent = hidden ? 'tap to show' : S.card.word || '???';
    } else {
      chip.classList.remove('has-word', 'masked');
      $('.wc-cat', chip).textContent = `Room ${room}`;
      $('.wc-word', chip).textContent = S.me.name;
    }
    const tag = S.round && S.phase !== 'lobby' && S.phase !== 'podium' && S.phase !== 'intro'
      ? `Round ${S.round}/${S.rounds}${S.final ? ' · ×2' : ''}` : '';
    $('#roundTag').textContent = tag;
  }

  $('#wordChip').addEventListener('click', () => {
    if (!S || !S.inRound) return;
    hidden = !hidden;
    localStorage.setItem('sn_hide', hidden ? '1' : '0');
    renderTop();
    const big = $('.peek-word');
    if (big) big.classList.toggle('masked', hidden);
  });

  // timer
  setInterval(() => {
    const el = $('#ptimer');
    if (!S || (!S.endsAt && !S.pausedLeft)) { el.textContent = ''; return; }
    if (S.pausedLeft) { el.textContent = 'Paused'; el.classList.remove('urgent'); return; }
    const sec = Math.max(0, Math.ceil((S.endsAt - (Date.now() + offset)) / 1000));
    el.textContent = sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec}s`;
    el.classList.toggle('urgent', sec <= 5 && (S.phase === 'clue' || S.phase === 'vote'));
  }, 250);

  // ---------- join screen ----------
  function mountJoin() {
    const scr = $('#screen');
    scr.innerHTML = `
      <div class="join">
        <div class="logo">SIGNAL <i>/</i> NOISE</div>
        <p class="lede">A quiet party game. Watch the TV, play on your phone.</p>
        <form id="joinForm" class="card shake-target" autocomplete="off">
          <label>Room code
            <input id="roomIn" name="room" inputmode="text" autocapitalize="characters" maxlength="6" placeholder="ABCD" value="${esc(room)}" ${room ? '' : 'autofocus'}>
          </label>
          <label>Your name
            <input id="nameIn" name="name" maxlength="16" placeholder="What should the TV call you?" value="${esc(name)}" ${room ? 'autofocus' : ''} enterkeyhint="go">
          </label>
          <button class="btn" id="joinBtn">${joining ? 'Joining…' : 'Join game'}</button>
          <div id="joinErr" class="err">${esc(notice)}</div>
        </form>
        <p class="fine">No account, no app. Your phone just needs to stay on this page.</p>
      </div>`;
    $('#joinForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const r = cleanRoom($('#roomIn').value);
      const n = $('#nameIn').value.replace(/\s+/g, ' ').trim().slice(0, 16);
      if (r.length < 4) return showError('#joinErr', 'Enter the room code from the TV.');
      if (!n) return showError('#joinErr', 'Enter your name.');
      room = r;
      name = n;
      startJoin();
    });
  }

  // ---------- game screens ----------
  const ROLE = {
    signal: { name: 'Signal', desc: 'You had the real word.' },
    decoy: { name: 'Decoy', desc: 'You had the decoy word, and you didn\'t know it.' },
    blind: { name: 'Blind', desc: 'You only had the category.' },
  };

  const waitNext = () => `
    <div class="msg">
      <div class="big-emoji" aria-hidden="true">⏳</div>
      <h1>You're in</h1>
      <p>You'll be dealt in next round. Watch the TV and enjoy the chaos.</p>
    </div>`;

  const SCREENS = {
    lobby: (s) => `
      <div class="msg">
        <h1>You're in, ${esc(s.me.name)}!</h1>
        <p>Look at the TV. The game starts when the host is ready.</p>
        <div class="names">${(s.names || []).map((n) => `<span>${esc(n)}</span>`).join('')}</div>
        <button class="link" id="renameBtn" type="button">Change my name</button>
        <a class="link" href="/how" target="_blank" rel="noopener">How to play</a>
        <form id="renameForm" class="rename" hidden><input id="renameIn" maxlength="16" value="${esc(s.me.name)}"><button class="btn small">Save</button></form>
      </div>`,

    intro: () => `
      <div class="msg">
        <h1>Get comfy</h1>
        <ol class="rules">
          <li>You'll get a secret word. A few people get a <b>different, similar</b> word and won't know it.</li>
          <li>Type <b>one</b> word as a clue. Matching clues cancel.</li>
          <li>Vote for <b>2 suspects</b>. Doubting your word? Guess the real one.</li>
        </ol>
      </div>`,

    peek: (s) => (s.inRound ? `
      <div class="peek">
        <div class="eyebrow">${esc(s.card.category)}</div>
        <div class="peek-word ${hidden ? 'masked' : ''}">${esc(s.card.word || '???')}</div>
        <p class="peek-sub">${s.card.word ? 'Memorize it. Keep it to yourself.' : 'No word for you. Blend in and work it out.'}</p>
      </div>` : waitNext()),

    clue: (s) => {
      if (!s.inRound) return waitNext();
      if (s.myClue) return `
        <div class="msg">
          <div class="eyebrow">Locked in</div>
          <div class="locked-word">${esc(s.myClue)}</div>
          <p>Waiting for everyone · <b id="clueCount">${s.clueCount}/${s.total}</b></p>
        </div>`;
      return `
        <form id="clueForm" class="stack shake-target" autocomplete="off">
          <h1>Your one-word clue</h1>
          <p class="hint">Hint at your word without saying it. If someone types the same clue, both are cancelled.</p>
          <input id="clueIn" class="big-input" maxlength="20" placeholder="one word" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="send">
          <div id="clueErr" class="err"></div>
          <button id="clueBtn" class="btn">Lock in clue</button>
          <p class="hint center"><b id="clueCount">${s.clueCount}/${s.total}</b> locked in</p>
        </form>`;
    },

    flip: (s) => {
      if (!s.inRound) return waitNext();
      return `
        <div class="msg">
          <h1>Eyes on the TV</h1>
          <p>Your clue: <b>${esc(s.myClue || 'none')}</b></p>
          ${s.myClue ? `<p class="late ${s.myCancelled ? 'bad' : 'good'}">${s.myCancelled ? 'Cancelled: someone had the same idea.' : 'Unique. Nice.'}</p>` : ''}
          <p class="hint">Study everyone's clues. Voting is next.</p>
        </div>`;
    },

    vote: (s) => {
      if (!s.inRound) return waitNext();
      if (s.vote.locked) {
        const names = s.vote.picks.map((id) => (s.options.find((o) => o.id === id) || {}).name).filter(Boolean);
        return `
          <div class="msg">
            <div class="eyebrow">Vote locked</div>
            <p>You suspect <b>${names.length ? names.map(esc).join(' & ') : 'nobody'}</b>${s.vote.guess ? `<br>and guessed <b>“${esc(s.vote.guess)}”</b>` : ''}.</p>
            <p class="hint">Waiting for everyone · <b id="voteCount">${s.vote.lockedCount}/${s.total}</b></p>
          </div>`;
      }
      const opts = s.options.map((o) => `
        <button type="button" class="opt ${o.cancelled ? 'cancelled' : ''}" data-id="${o.id}">
          <span class="o-name">${esc(o.name)}</span>
          <span class="o-clue">${esc(o.clue || '…')}</span>
        </button>`).join('');
      return `
        <div class="stack">
          <h1 class="row-between">Pick ${s.vote.max} suspect${s.vote.max === 1 ? '' : 's'} <span id="pickCount" class="count-pill"></span></h1>
          <div class="opts">${opts}</div>
          <details class="guess-box" id="guessBox">
            <summary>Doubting your word? Guess the real one</summary>
            <p class="hint">Only scores if you were off-signal. Costs nothing to try.</p>
            <input id="guessIn" maxlength="30" placeholder="the real word is…" autocapitalize="none" autocorrect="off" spellcheck="false">
          </details>
          <button id="voteBtn" class="btn">Lock in vote</button>
          <p class="hint center"><b id="voteCount">${s.vote.lockedCount}/${s.total}</b> votes locked</p>
        </div>`;
    },

    reveal: (s) => {
      if (!s.inRound || !s.result) return waitNext();
      const r = s.result;
      const role = ROLE[r.role];
      const items = r.items.length
        ? r.items.map(([label, pts]) => `<li><span>${esc(label)}</span><b>+${pts}</b></li>`).join('')
        : '<li class="none"><span>No points this round</span><b>0</b></li>';
      return `
        <div class="stack">
          <div class="role-card role-${r.role}">
            <div class="eyebrow">You were</div>
            <div class="role-name">${role.name}</div>
            <div class="role-desc">${role.desc}</div>
          </div>
          <div class="pair"><span>Real <b>${esc(r.real)}</b></span><span>Decoy <b>${esc(r.decoy)}</b></span></div>
          <div class="delta-big">+${r.delta}</div>
          <ul class="items">${items}</ul>
          <p class="hint center">Off-signal: ${r.outliers.map((o) => `<b>${esc(o.name)}</b> (${o.role})`).join(', ')}</p>
          <div class="rank">#${s.me.rank} of ${s.me.of} · ${s.me.score} pts</div>
          <p class="hint center">${r.against} vote${r.against === 1 ? '' : 's'} landed on you</p>
        </div>`;
    },

    podium: (s) => {
      const p = s.podium || { top: [], awards: [] };
      const aw = p.awards.map((a) => `<div class="award"><div class="a-title">${esc(a.title)}</div><div class="a-detail">${esc(a.detail)}</div></div>`).join('');
      return `
        <div class="msg">
          <div class="eyebrow">Final rank</div>
          <div class="final-rank">#${s.me.rank}<small> of ${s.me.of}</small></div>
          <p><b>${s.me.score}</b> points</p>
          ${aw ? `<div class="awards">${aw}</div>` : ''}
          <ol class="top3">${p.top.map((x) => `<li><span>#${x.rank} ${esc(x.name)}</span><b>${x.score}</b></li>`).join('')}</ol>
          <p class="hint">Thanks for playing. Stay on this page if there's a rematch.</p>
        </div>`;
    },
  };

  // Event wiring after a screen mounts.
  const WIRE = {
    lobby() {
      $('#renameBtn').addEventListener('click', () => { $('#renameForm').hidden = false; $('#renameIn').focus(); });
      $('#renameForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const n = $('#renameIn').value.replace(/\s+/g, ' ').trim().slice(0, 16);
        if (!n) return;
        name = n;
        localStorage.setItem('sn_name', n);
        send({ t: 'join', name: n });
        $('#renameForm').hidden = true;
      });
    },
    clue(s) {
      const form = $('#clueForm');
      if (!form) return;
      pendingClue = false;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = $('#clueIn').value.trim();
        if (!text) return showError('#clueErr', 'Type a clue first.');
        if (/\s/.test(text)) return showError('#clueErr', 'One word only, no spaces.');
        if (pendingClue) return;
        pendingClue = true;
        $('#clueErr').textContent = '';
        $('#clueBtn').disabled = true;
        send({ t: 'clue', text });
        setTimeout(() => { pendingClue = false; const b = $('#clueBtn'); if (b) b.disabled = false; }, 5000);
      });
    },
    vote(s) {
      if (!s.inRound || s.vote.locked) return;
      if (draft.round !== s.round) draft = { round: s.round, picks: s.vote.picks.slice(), guess: s.vote.guess || '' };
      const gi = $('#guessIn');
      gi.value = draft.guess;
      if (draft.guess) $('#guessBox').open = true;
      const pushDraft = (lock) => send({ t: 'vote', picks: draft.picks, guess: draft.guess, lock: !!lock });
      $('.opts').addEventListener('click', (e) => {
        const b = e.target.closest('.opt');
        if (!b) return;
        const id = b.dataset.id;
        const i = draft.picks.indexOf(id);
        if (i >= 0) draft.picks.splice(i, 1);
        else {
          if (draft.picks.length >= s.vote.max) draft.picks.shift();
          draft.picks.push(id);
        }
        buzz(10);
        paintPicks(s);
        pushDraft(false);
      });
      gi.addEventListener('input', () => {
        draft.guess = gi.value.slice(0, 30);
        clearTimeout(draftTimer);
        draftTimer = setTimeout(() => pushDraft(false), 500);
      });
      $('#voteBtn').addEventListener('click', () => {
        clearTimeout(draftTimer);
        $('#voteBtn').disabled = true;
        pushDraft(true);
        setTimeout(() => { const b = $('#voteBtn'); if (b) b.disabled = false; }, 5000);
      });
      paintPicks(s);
    },
  };

  function paintPicks(s) {
    document.querySelectorAll('.opt').forEach((b) => b.classList.toggle('picked', draft.picks.includes(b.dataset.id)));
    const pc = $('#pickCount');
    if (pc) pc.textContent = `${draft.picks.length}/${s.vote.max}`;
    const btn = $('#voteBtn');
    if (btn) btn.textContent = draft.picks.length ? 'Lock in vote' : 'Lock in (no suspects)';
  }

  // Live counters that change without remounting.
  const UPDATE = {
    lobby(s) {
      const box = $('.names');
      if (box) box.innerHTML = (s.names || []).map((n) => `<span>${esc(n)}</span>`).join('');
    },
    clue(s) {
      const c = $('#clueCount');
      if (c) c.textContent = `${s.clueCount}/${s.total}`;
    },
    vote(s) {
      const c = $('#voteCount');
      if (c && s.vote) c.textContent = `${s.vote.lockedCount}/${s.total}`;
    },
  };

  // debug handle (handy from the browser console)
  window.__sn = { get state() { return S; }, get client() { return client; }, get joined() { return joined; } };

  // ---------- boot ----------
  if (room && name && localStorage.getItem(joinedKey(room)) === '1') startJoin();
  else render();
})();
