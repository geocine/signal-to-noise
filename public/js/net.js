// Shared MQTT topic layout + broker selection for the TV host and the phones.
//   signalnoise/v1/<ROOM>/host        retained, host heartbeat {online, now}
//   signalnoise/v1/<ROOM>/in          phones -> host messages (join, ping, clue, vote, bye)
//   signalnoise/v1/<ROOM>/p/<secret>  host -> one phone: retained private state + errors
(function (root) {
  const BROKERS = {
    emqx: 'wss://broker.emqx.io:8084/mqtt',
    hivemq: 'wss://broker.hivemq.com:8884/mqtt',
  };
  const PREFIX = 'signalnoise/v1/';
  function broker(search) {
    const b = new URLSearchParams(search || '').get('broker');
    if (b && BROKERS[b]) return { key: b, url: BROKERS[b] };
    if (b && /^wss?:\/\//.test(b)) return { key: b, url: b };
    return { key: 'emqx', url: BROKERS.emqx };
  }
  const topics = {
    host: (room) => `${PREFIX}${room}/host`,
    in: (room) => `${PREFIX}${room}/in`,
    priv: (room, secret) => `${PREFIX}${room}/p/${secret}`,
  };
  const api = { BROKERS, broker, topics };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SNNet = api;
})(typeof self !== 'undefined' ? self : this);
