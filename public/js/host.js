// Host transport: runs the Game, listens to phones over MQTT, publishes each phone's private state.
// Used by the TV page (browser) and by rehearse.js (Node).
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./net.js') : root.SNNet);
  if (isNode) module.exports = api;
  else root.SNHost = api;
})(typeof self !== 'undefined' ? self : this, function (SNNet) {
  'use strict';
  const T = SNNet.topics;

  // opts: { mqtt, brokerUrl, game, onTv(view), onStatus(str), onSave(json), onError(msg) }
  function createHost(opts) {
    const game = opts.game;
    const room = game.room;
    const lastSent = {}; // secret -> serialized view (without clock)
    let timer = null;
    let stopped = false;

    let client = null;
    let lastEcho = Date.now();
    function open() {
      if (client) { client.removeAllListeners(); client.on('error', () => {}); client.end(true); }
      lastEcho = Date.now();
      client = opts.mqtt.connect(opts.brokerUrl, {
        clientId: `sn-host-${room}-${Math.random().toString(36).slice(2, 8)}`,
        clean: true,
        keepalive: 20,
        reconnectPeriod: 2000,
        connectTimeout: 10000,
        will: { topic: T.host(room), payload: JSON.stringify({ online: false }), retain: true, qos: 1 },
      });
      client.on('connect', onConnect);
      client.on('reconnect', () => opts.onStatus && opts.onStatus('reconnecting'));
      client.on('offline', () => opts.onStatus && opts.onStatus('offline'));
      client.on('error', (e) => opts.onStatus && opts.onStatus('error: ' + (e && e.message)));
      client.on('message', onMessage);
    }

    const pub = (topic, obj, retain) => client.connected && client.publish(topic, JSON.stringify(obj), { qos: 1, retain: !!retain });
    const sendPriv = (secret, obj, retain) => pub(T.priv(room, secret), obj, retain);

    function beat() {
      pub(T.host(room), { online: true, now: Date.now(), phase: game.phase }, true);
    }

    function flush(force) {
      timer = null;
      if (stopped) return;
      if (opts.onTv) opts.onTv(game.tvView());
      if (opts.onSave) opts.onSave(JSON.stringify(game.toJSON()));
      if (!client.connected) return;
      for (const p of Object.values(game.players)) {
        const view = game.phoneView(p);
        view.t = 'state';
        const key = JSON.stringify(Object.assign({}, view, { now: 0 }));
        if (!force && lastSent[p.secret] === key) continue;
        lastSent[p.secret] = key;
        sendPriv(p.secret, view, true);
      }
    }
    function schedule() {
      if (!timer) timer = setTimeout(flush, 40);
    }
    // Called by an unthrottled clock (Web Worker on the TV): run the game and push any pending update.
    function pump() {
      game.tick();
      if (timer) { clearTimeout(timer); flush(); }
    }

    game.onChange = schedule;

    function onConnect() {
      if (opts.onStatus) opts.onStatus('online');
      lastEcho = Date.now();
      client.subscribe([T.in(room), T.host(room)], { qos: 1 });
      beat();
      for (const k of Object.keys(lastSent)) delete lastSent[k];
      flush(true);
    }

    function onMessage(topic, buf) {
      lastEcho = Date.now();
      if (topic === T.host(room)) return; // our own heartbeat coming back: the link is alive
      let m;
      try { m = JSON.parse(String(buf)); } catch (e) { return; }
      const r = game.handle(m) || {};
      if (r.kicked) sendPriv(m.s, { t: 'kicked' }, true);
      else if (r.unknown) sendPriv(m.s, { t: 'unknown' }, false);
      else if (r.error) sendPriv(m.s, { t: 'error', where: r.where || m.t, msg: r.error }, false);
      else if (r.joined) { delete lastSent[m.s]; schedule(); }
    }

    open();
    // Watchdog: we hear our own heartbeat every 4s. Silence means a dead socket: rebuild it.
    const watchTimer = setInterval(() => {
      if (Date.now() - lastEcho > 15000) {
        if (opts.onStatus) opts.onStatus('reconnecting');
        open();
      }
    }, 5000);
    const beatTimer = setInterval(beat, 4000);
    const tickTimer = setInterval(() => game.tick(), 250);

    return {
      get client() { return client; },
      command(cmd, arg) {
        const r = game.host(cmd, arg);
        if (cmd === 'kick' && r && r.secret) sendPriv(r.secret, { t: 'kicked' }, true);
        if (r && r.error && opts.onError) opts.onError(r.error);
        schedule();
        return r;
      },
      refresh: () => schedule(),
      pump,
      // Stop hosting. With wipe=true, clear this room's retained messages from the broker.
      stop(wipe) {
        stopped = true;
        clearInterval(beatTimer);
        clearInterval(watchTimer);
        clearInterval(tickTimer);
        if (timer) clearTimeout(timer);
        return new Promise((resolve) => {
          if (wipe && client.connected) {
            const opt = { qos: 1, retain: true };
            for (const p of Object.values(game.players)) client.publish(T.priv(room, p.secret), '', opt);
            for (const s of Object.keys(game.kicked)) client.publish(T.priv(room, s), '', opt);
            client.publish(T.host(room), '', opt);
          } else if (client.connected) {
            client.publish(T.host(room), JSON.stringify({ online: false }), { qos: 1, retain: true });
          }
          client.end(false, {}, () => resolve());
        });
      },
    };
  }

  return { createHost };
});
