'use strict';
const $ = id => document.getElementById(id);
const [id, key] = [location.hash.slice(1).split('.')[0], location.hash.slice(1).split('.').slice(1).join('.')];
let next, expiry = 0, fetching = false;

function hide(text) {
  $('qr').hidden = $('left').hidden = true;
  $('qr').removeAttribute('src');
  $('status').textContent = text;
  $('status').hidden = false;
  expiry = 0;
}
function plan(ms) {
  clearTimeout(next);
  next = setTimeout(load, ms);
}

async function load() {
  if (!/^\d+$/.test(id) || !key) return hide('This link is incomplete. Open the gate screen from the portal');
  if (fetching) return;
  fetching = true;
  try {
    const res = await fetch(`/api/gates/${id}/qr`, { headers: { 'X-Gate-Key': key }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (res.status === 401) {
      hide('This screen link no longer works. Open the gate screen again from the portal');
      return plan(15000);
    }
    if (!res.ok) throw new Error(res.status);
    const d = await res.json();
    // the server clock decides the countdown, a tablet clock may be wrong
    const now = Date.parse(res.headers.get('Date')) || Date.now();
    const ms = Math.min(30000, Math.max(0, Date.parse(d.expiresAt) - now));
    $('name').textContent = d.gate?.name ?? d.gate;
    // an SVG loaded through img cannot run script
    $('qr').src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(d.svg);
    $('qr').hidden = $('left').hidden = false;
    $('status').hidden = true;
    expiry = performance.now() + ms;
    // the previous code is still accepted, so fetching right after the change leaves no gap
    plan(Math.max(1000, ms + 200));
  } catch {
    hide('No connection. The code is hidden until the network returns. Trying again');
    plan(3000);
  } finally {
    fetching = false;
    tick();
  }
}

function tick() {
  $('time').textContent = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }).format(new Date());
  if (expiry) $('left').value = Math.max(0, (expiry - performance.now()) / 1000);
}

let lock;
async function awake() {
  try { if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed here */ }
}
addEventListener('offline', () => { hide('No connection. The code is hidden until the network returns. Trying again'); plan(3000); });
addEventListener('online', load);
addEventListener('hashchange', () => location.reload());
addEventListener('click', awake);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { awake(); load(); } });
setInterval(tick, 500);
awake();
load();
