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
.bar { position:fixed; left:0; top:0; height:4px; background:#3FE0FF; transition:width .35s ease; z-index:5; }
#notes { position:fixed; left:24px; right:24px; bottom:80px; max-width:900px; margin:0 auto; background:rgba(12,16,32,.94); border:1px solid #28314F; border-radius:18px; padding:20px 24px; color:#DDE4F0; font:400 18px/1.5 'Inter', Arial, sans-serif; z-index:5; }
#notes b { display:block; font:700 12px/1 'JetBrains Mono', monospace; letter-spacing:.12em; text-transform:uppercase; color:#3FE0FF; margin-bottom:10px; }
@media (prefers-reduced-motion: reduce) { #deck * { animation:none !important; } }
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

  function fit() {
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
  stage.addEventListener('click', (e) => (e.clientX > innerWidth / 3 ? next() : prev()));

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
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
    if (x0 === null) return;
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
