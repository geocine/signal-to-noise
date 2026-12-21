// Builds public/how.html (the "How to play" slides) from how/deck.json, how/deck.css and how/slides/*.html.
// Run: node build-how.js
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, 'how');
const deck = JSON.parse(fs.readFileSync(path.join(dir, 'deck.json'), 'utf8'));
const css = fs.readFileSync(path.join(dir, 'deck.css'), 'utf8');
const slides = deck.order.map((id) => fs.readFileSync(path.join(dir, 'slides', id + '.html'), 'utf8').trim());
const fonts = 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400..700&family=Inter:wght@400;600;700&family=JetBrains+Mono:wght@500;700&display=swap';

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>How to play · Signal / Noise</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${fonts}">
<style>
${css}
/* ---- viewer ---- */
html, body { margin:0; height:100%; background:#060912; overflow:hidden; }
#stage { position:fixed; left:50%; top:50%; width:1920px; height:1080px; transform-origin:0 0; }
#deck > section { position:absolute; left:0; top:0; width:1920px; height:1080px; margin:0; }
#deck > section:not(.active) { display:none; }
#deck aside { display:none; }
.ui { position:fixed; right:24px; bottom:20px; display:flex; align-items:center; gap:6px; font:600 15px/1 'Inter', Arial, sans-serif; color:#AEB9CF; background:rgba(12,16,32,.82); border:1px solid #28314F; border-radius:999px; padding:6px; transition:opacity .4s; z-index:5; }
.ui.idle { opacity:0; }
.ui button, .ui a { all:unset; cursor:pointer; padding:9px 14px; border-radius:999px; color:#EEF2F8; }
.ui button:hover, .ui a:hover, .ui button[aria-pressed="true"] { background:#1F2742; }
.ui .count { font-family:'JetBrains Mono', monospace; padding:0 8px; min-width:64px; text-align:center; }
#bar { position:fixed; left:0; top:0; height:4px; background:#3FE0FF; transition:width .35s ease; z-index:5; }
#notes { position:fixed; left:24px; right:24px; bottom:80px; max-width:900px; margin:0 auto; background:rgba(12,16,32,.94); border:1px solid #28314F; border-radius:18px; padding:20px 24px; color:#DDE4F0; font:400 18px/1.5 'Inter', Arial, sans-serif; z-index:5; }
#notes b { display:block; font:700 12px/1 'JetBrains Mono', monospace; letter-spacing:.12em; text-transform:uppercase; color:#3FE0FF; margin-bottom:10px; }
@media (prefers-reduced-motion: reduce) { #deck * { animation:none !important; } }

/* ---- phones held upright: the slides become one scrolling page ---- */
body.flow { overflow:auto; height:auto; }
body.flow #stage { position:static; width:auto; height:auto; transform:none !important; }
body.flow #deck > section { position:relative; display:flex !important; width:auto; height:auto; padding:56px 22px 48px; border-bottom:1px solid #1F2742; }
body.flow #deck * { animation:none !important; }
body.flow #bar, body.flow .ui > :not(a) { display:none; }
body.flow .ui { left:16px; right:16px; bottom:16px; justify-content:center; opacity:1 !important; background:#3FE0FF; border:0; }
body.flow .ui a { color:#0C1020; font-size:15px; font-weight:700; flex:1; text-align:center; padding:8px; }
body.flow #deck { padding-bottom:84px; }
body.flow #notes { display:none; }
body.flow #deck aside { display:block; margin-top:28px; padding-top:18px; border-top:1px solid #28314F; font-size:15px; line-height:1.55; color:#AEB9CF; }
body.flow #deck .statement aside { color:#0C1020; border-color:rgba(12,16,32,.25); }
body.flow #deck aside::before { content:'More detail'; display:block; font:700 11px/1 'JetBrains Mono', monospace; letter-spacing:.12em; text-transform:uppercase; color:#7C88A3; margin-bottom:8px; }
body.flow #deck .statement aside::before { color:#0C1020; }

body.flow h1 { font-size:64px !important; line-height:0.95 !important; }
body.flow h2 { font-size:30px !important; margin-bottom:28px !important; }
body.flow h3 { font-size:21px !important; }
body.flow p { font-size:17px; }
body.flow .eyebrow { font-size:12px; margin-bottom:14px; }
body.flow .lede, body.flow section p[style*="font-size:36px"] { font-size:19px !important; margin-top:24px !important; margin-bottom:0 !important; }
body.flow #go h1, body.flow #twist h1 { font-size:44px !important; }
body.flow .statement { min-height:70vh; }
body.flow #cover svg { position:static !important; width:calc(100% + 44px); height:auto; margin:32px -22px 0; }

body.flow .row { flex-wrap:wrap; gap:6px 14px; padding:16px 0; }
body.flow .row .name { width:auto !important; font-size:21px !important; }
body.flow .num { width:30px; font-size:14px; }
body.flow .row > p.soft, body.flow .row .what { flex-basis:100%; font-size:16px; }
body.flow #round .row .name { width:64px !important; }
body.flow .row .secs { width:40px; font-size:15px; }
body.flow .row .track { width:auto; flex:1; }
body.flow .row .bar { height:12px; }

body.flow .phones { flex-direction:column; gap:28px; }
body.flow .phone-col { width:auto; flex-direction:row; align-items:center; gap:18px; }
body.flow .phone-col .phone { width:150px; height:auto; flex:none; padding:16px 12px; border-radius:24px; gap:8px; border-width:2px; }
body.flow .phone-col .phone .ghost, body.flow .phone-col .phone .btn { display:none; }
body.flow .chip { padding:8px 10px; border-radius:12px; }
body.flow .chip .k { font-size:11px; }
body.flow .chip .v { font-size:17px; }
body.flow .phone-col > p { margin:0; }
body.flow .phone-col .role { font-size:13px; }
body.flow .phone-col .desc { font-size:15px; }
body.flow .phone-col { display:grid; grid-template-columns:150px 1fr; grid-template-rows:auto auto; column-gap:18px; row-gap:6px; }
body.flow .phone-col .phone { grid-row:1 / 3; }
body.flow .phone-col .role { align-self:end; }
body.flow .phone-col .desc { align-self:start; }

body.flow .rule { grid-template-columns:1fr; gap:10px; padding:18px 0; }
body.flow .ex { font-size:15px; }

body.flow .board { grid-template-columns:1fr 1fr; gap:10px; }
body.flow .clue { padding:12px 14px; border-radius:14px; }
body.flow .clue .who { font-size:13px; }
body.flow .clue .w { font-size:20px; }
body.flow .clue .tagline { font-size:12px; }
body.flow .clue.x { opacity:0.42; }
body.flow section > div[style*="display:flex"] { flex-direction:column; gap:12px !important; margin-top:24px !important; }

body.flow .split { flex-direction:column; gap:32px !important; align-items:stretch !important; }
body.flow .phone.tall { order:2; width:auto; height:auto; max-width:340px; margin:0 auto; padding:20px 16px; border-radius:32px; }
body.flow .phone .label { font-size:13px; }
body.flow .pick { font-size:15px; padding:8px 12px; border-radius:10px; }
body.flow .acc { font-size:14px; padding:10px 12px; }
body.flow .phone .lock { font-size:17px; padding:10px; margin-top:12px; }
body.flow .point { padding:16px 0; }
body.flow .point p { font-size:16px; }

body.flow .ledger { flex-direction:column; gap:40px; }
body.flow .ledger .head { font-size:13px; padding-bottom:12px; }
body.flow .line { padding:14px 0; }
body.flow .line p { font-size:16px; }
body.flow .line .pts { font-size:19px; }
body.flow .total { padding-top:14px; }
body.flow .total .big { font-size:44px; }

body.flow .times { font-size:120px; }
body.flow .award { padding:10px 0; }
body.flow .award p { font-size:15px; }

body.flow .tips { flex-direction:column; gap:32px; }
body.flow .tip { padding-top:18px; }
body.flow .tip h3 { margin:8px 0 10px; }
body.flow .tip p { font-size:16px; margin-bottom:8px; }
body.flow .tip .role { font-size:13px; }
body.flow .tips.big h3 { font-size:24px !important; margin:8px 0 10px; }
body.flow .tips.big p:not(.role) { font-size:16px; }
body.flow #goal .lede { margin-bottom:28px !important; }

body.flow .keyrow { gap:14px; padding:12px 0; }
body.flow .keyrow p { font-size:16px; }
body.flow .kbd { font-size:15px; padding:2px 9px; border-radius:8px; border-bottom-width:3px; }
</style>
</head>
<body>
<div class="bar" id="bar"></div>
<div id="stage"><div id="deck">
${slides.join('\n')}
</div></div>
<div id="notes" hidden><b>Speaker notes</b><span id="notesText"></span></div>
<nav class="ui" id="ui" aria-label="Slide controls">
  <a href="/" title="Back to the game">Join game</a>
  <button id="prev" title="Previous (←)" aria-label="Previous slide">‹</button>
  <span class="count" id="count"></span>
  <button id="next" title="Next (→ or Space)" aria-label="Next slide">›</button>
  <button id="notesBtn" title="Speaker notes (N)" aria-pressed="false">Notes</button>
  <button id="fsBtn" title="Full screen (F)">Full screen</button>
</nav>
<script>
(() => {
  const slides = [...document.querySelectorAll('#deck > section')];
  const stage = document.getElementById('stage');
  const ui = document.getElementById('ui');
  const notes = document.getElementById('notes');
  let i = 0;

  const upright = matchMedia('(max-width: 760px) and (orientation: portrait)');
  const flow = () => document.body.classList.contains('flow');
  function fit() {
    document.body.classList.toggle('flow', upright.matches);
    if (flow()) return;
    const s = Math.min(innerWidth / 1920, innerHeight / 1080);
    stage.style.transform = 'scale(' + s + ') translate(-50%, -50%)';
  }
  function show(n, push) {
    i = Math.max(0, Math.min(slides.length - 1, n));
    slides.forEach((el, k) => el.classList.toggle('active', k === i));
    document.getElementById('count').textContent = (i + 1) + ' / ' + slides.length;
    document.getElementById('bar').style.width = ((i + 1) / slides.length * 100) + '%';
    const aside = slides[i].querySelector('aside');
    document.getElementById('notesText').textContent = aside ? aside.textContent : '';
    if (push !== false) history.replaceState(null, '', '#' + (i + 1));
  }
  const next = () => show(i + 1);
  const prev = () => show(i - 1);
  function toggleNotes() {
    notes.hidden = !notes.hidden;
    document.getElementById('notesBtn').setAttribute('aria-pressed', String(!notes.hidden));
  }
  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
  }

  document.getElementById('next').onclick = next;
  document.getElementById('prev').onclick = prev;
  document.getElementById('notesBtn').onclick = toggleNotes;
  document.getElementById('fsBtn').onclick = fullscreen;
  stage.addEventListener('click', (e) => !flow() && (e.clientX > innerWidth / 3 ? next() : prev()));

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || flow()) return;
    const k = e.key;
    if (k === 'ArrowRight' || k === ' ' || k === 'PageDown' || k === 'Enter') { e.preventDefault(); next(); }
    else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'Backspace') { e.preventDefault(); prev(); }
    else if (k === 'Home') show(0);
    else if (k === 'End') show(slides.length - 1);
    else if (k === 'n' || k === 'N') toggleNotes();
    else if (k === 'f' || k === 'F') fullscreen();
  });

  let x0 = null;
  addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  addEventListener('touchend', (e) => {
    if (x0 === null || flow()) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 50) (dx < 0 ? next : prev)();
    x0 = null;
  });

  let idle;
  function wake() { ui.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => ui.classList.add('idle'), 2500); }
  addEventListener('mousemove', wake);
  addEventListener('keydown', wake);
  addEventListener('touchstart', wake, { passive: true });

  addEventListener('resize', fit);
  upright.addEventListener && upright.addEventListener('change', fit);
  addEventListener('hashchange', () => show((parseInt(location.hash.slice(1), 10) || 1) - 1, false));
  fit();
  show((parseInt(location.hash.slice(1), 10) || 1) - 1, false);
  wake();
})();
</script>
</body>
</html>
`;

fs.writeFileSync(path.join(__dirname, 'public', 'how.html'), html);
console.log('wrote public/how.html with ' + slides.length + ' slides');
