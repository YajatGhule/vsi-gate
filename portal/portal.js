'use strict';
const $ = s => document.querySelector(s);
const main = $('#main');

// h('td', {class: 'x', onclick}, 'text', node): strings become text nodes, never markup
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
function s(tag, attrs, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  el.append(...kids);
  return el;
}

const zone = { timeZone: 'Asia/Kolkata' };
const day = d => new Intl.DateTimeFormat('en-CA', zone).format(d);
const clock = iso => new Intl.DateTimeFormat('en-IN', { ...zone, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));
const when = iso => day(new Date(iso)) === day(new Date()) ? 'Today, ' + clock(iso)
  : new Intl.DateTimeFormat('en-IN', { ...zone, day: 'numeric', month: 'short' }).format(new Date(iso)) + ', ' + clock(iso);
const cap = w => w.charAt(0).toUpperCase() + w.slice(1);
const phone = p => p.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2');

// ---- server ----
let channel = null;
async function send(path, method = 'GET', body) {
  const headers = {};
  if (method !== 'GET') headers['X-VSI'] = '1';
  if (body) headers['Content-Type'] = 'application/json';
  let res;
  try { res = await fetch(path, { method, headers, body: body && JSON.stringify(body) }); }
  catch { throw new Error('Cannot reach the server. Check the connection and try again'); }
  if (res.ok) return res;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/admin/login') { showLogin(channel !== null); }
  throw Object.assign(new Error(data.message || `The server returned an error (${res.status})`), { status: res.status });
}
const api = async (...a) => (await send(...a)).json();

async function download(path, name) {
  try { save(await (await send(path)).blob(), name); } catch (e) { note(e.message); }
}
function save(blob, name) {
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let noteTimer;
function note(text) {
  $('#note').textContent = text;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => $('#note').textContent = '', 6000);
}

// ---- dialog ----
// submit() may return false to keep the dialog open
function ask(title, content, label, submit, danger) {
  const err = h('p', { class: 'error', role: 'alert' });
  const ok = h('button', { class: danger ? 'danger' : 'primary' }, label);
  const form = h('form', null, h('h2', null, title), content, err,
    h('div', { class: 'actions' }, h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), ok));
  const d = h('dialog', { 'aria-label': title, onclose: () => d.remove() }, form);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    ok.disabled = true; err.textContent = '';
    try { if (await submit(form) !== false) d.close(); }
    catch (x) { err.textContent = x.message; }
    ok.disabled = false;
  });
  document.body.append(d);
  d.showModal();
  return d;
}

// ---- page frame ----
let gen = 0, timer = null, refresh = null;
function head(title, sub, ...actions) {
  return h('div', { class: 'head' }, h('div', null, h('h1', { tabindex: '-1' }, title), sub && h('p', null, sub)),
    actions.length ? h('div', { class: 'actions' }, actions) : null);
}
// fills box with draw(data), with loading and error states; keeps the old render while refetching
function loader(box, get, draw) {
  const mine = gen;
  let seq = 0, last = null;
  const run = async () => {
    const n = ++seq;
    if (last === null) box.replaceChildren(h('p', { class: 'state' }, 'Loading'));
    try {
      const data = await get();
      if (mine !== gen || n !== seq) return;
      const json = JSON.stringify(data);
      if (json === last) return;
      const focus = box.contains(document.activeElement) && document.activeElement.dataset.k;
      const open = box.querySelector('details')?.open;
      last = json;
      box.replaceChildren(...[draw(data)].flat());
      if (open) box.querySelector('details').open = true;
      if (focus) box.querySelector(`[data-k="${CSS.escape(focus)}"]`)?.focus();
    } catch (e) {
      if (mine !== gen || n !== seq) return;
      last = null;
      box.replaceChildren(h('div', { class: 'card state', role: 'alert' }, h('p', { class: 'error' }, e.message), h('button', { type: 'button', onclick: run }, 'Try again')));
    }
  };
  run();
  return run;
}
const box = () => h('div', { class: 'page-box' });
const empty = text => h('p', { class: 'card state' }, text);

// ---- shared pieces ----
const dirWord = d => h('span', { class: 'dir' + (d === 'out' ? ' out' : '') }, d === 'in' ? 'Entry' : 'Exit');
const joints = events => h('ul', { class: 'joints' }, events.map(e => h('li', { class: e.direction },
  h('time', { datetime: e.at }, when(e.at)),
  h('div', null, h('span', { class: 'name' }, e.person.name),
    h('span', { class: 'sub' }, [e.person.code, cap(e.person.category), e.person.department].filter(Boolean).join(' · '))),
  dirWord(e.direction),
  h('div', null, h('span', { class: 'sub' }, e.gate || 'No gate'), e.source === 'admin' && h('span', { class: 'sub' }, 'Marked by admin')))));

const table = (heads, rows) => h('table', { class: 'cards' },
  h('thead', null, h('tr', null, heads.map(x => h('th', { scope: 'col' }, x || h('span', { class: 'skip' }, 'Actions'))))),
  h('tbody', null, rows));
const cell = (label, ...kids) => h('td', { 'data-label': label }, ...kids);
const who = p => h('td', null, h('span', { class: 'name' }, p.name), h('span', { class: 'sub' }, `${p.code} · ${cap(p.category)}${p.department ? ' · ' + p.department : ''}`),
  p.email && h('span', { class: 'sub' }, p.email));
const act = (label, person, onclick, cls) => h('button', { type: 'button', class: cls, 'aria-label': `${label}: ${person}`, onclick }, label);

function mark(p, direction, done) {
  const word = direction === 'in' ? 'entry' : 'exit';
  ask(`Mark ${word} for ${p.name}`, h('p', null, `Use this only for a missed scan. It adds an ${word} at the current time, marked as added by admin.`), `Mark ${word}`, async () => {
    await api(`/api/admin/people/${p.id}/correct`, 'POST', { direction });
    note(`${cap(word)} marked for ${p.name}`);
    done();
  });
}

// ---- gate register ----
function hourChart(hours) {
  const by = Array.from({ length: 24 }, (_, i) => hours.find(x => x.hour === i) || { hour: i, in: 0, out: 0 });
  const max = Math.max(1, ...by.flatMap(x => [x.in, x.out]));
  const label = i => `${String(i).padStart(2, '0')}:00`;
  const say = x => `${label(x.hour)} to ${label((x.hour + 1) % 24)}: ${x.in} ${x.in === 1 ? 'entry' : 'entries'}, ${x.out} ${x.out === 1 ? 'exit' : 'exits'}`;
  const total = `Tallest bar is ${max}. Point at an hour or use arrow keys to read it`;
  const readout = h('p', { class: 'readout', 'aria-live': 'polite' }, total);
  const svg = s('svg', { viewBox: '0 0 480 200', preserveAspectRatio: 'none', tabindex: '0', role: 'group', 'aria-label': 'Entries above the line and exits below it, by hour. Arrow keys read each hour', 'data-k': 'chart' });
  // a column from the baseline with a rounded data end
  const bar = (x, v, up, cls) => {
    const len = Math.max(3, v / max * 96), r = Math.min(3, len), e = up ? 99 - len : 101 + len, k = up ? r : -r;
    return s('path', { class: cls, d: `M${x} ${up ? 99 : 101}V${e + k}Q${x} ${e} ${x + 3} ${e}H${x + 11}Q${x + 14} ${e} ${x + 14} ${e + k}V${up ? 99 : 101}Z` });
  };
  let at = -1;
  const hits = by.map((x, i) => s('rect', { class: 'hit', x: i * 20, y: 0, width: 20, height: 200 }));
  const pick = i => {
    hits[at]?.classList.remove('on');
    at = i;
    hits[at]?.classList.add('on');
    readout.textContent = at < 0 ? total : say(by[at]);
  };
  by.forEach((x, i) => {
    hits[i].addEventListener('pointerenter', () => pick(i));
    svg.append(hits[i]);
  });
  by.forEach((x, i) => {
    if (x.in) svg.append(bar(i * 20 + 3, x.in, true, 'in'));
    if (x.out) svg.append(bar(i * 20 + 3, x.out, false, 'outb'));
  });
  svg.append(s('line', { class: 'base', x1: 0, x2: 480, y1: 100, y2: 100 }));
  svg.querySelectorAll('path,line').forEach(el => el.setAttribute('pointer-events', 'none'));
  svg.addEventListener('pointerleave', () => pick(-1));
  svg.addEventListener('blur', () => pick(-1));
  svg.addEventListener('keydown', e => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    pick(at < 0 ? new Date(Date.now() + 19800000).getUTCHours() : (at + step + 24) % 24);
  });
  const busy = by.filter(x => x.in || x.out);
  return h('section', { class: 'card chart' },
    h('div', { class: 'head' }, h('h2', null, 'Today by hour'),
      h('div', { class: 'legend' }, h('span', null, h('i'), 'Entry, above'), h('span', { class: 'out' }, h('i'), 'Exit, below'))),
    busy.length ? [readout, svg, h('div', { class: 'axis' }, [0, 6, 12, 18].map(i => h('span', null, label(i)))),
      h('details', null, h('summary', { 'data-k': 'table' }, 'Show as table'),
        h('table', null, h('thead', null, h('tr', null, ['Hour', 'Entries', 'Exits'].map(t => h('th', { scope: 'col' }, t)))),
          h('tbody', null, busy.map(x => h('tr', null, h('td', null, label(x.hour)), h('td', null, String(x.in)), h('td', null, String(x.out)))))))]
      : h('p', { class: 'readout' }, 'No entries or exits yet today'));
}

function register() {
  const out = box();
  main.append(head('Gate register', 'Updates every 15 seconds'), out);
  const stat = (title, n) => h('section', { class: 'card stat' }, h('h2', null, title), h('span', { class: 'big' }, String(n)));
  refresh = loader(out, () => api('/api/admin/summary'), d => [
    h('div', { class: 'stats' },
      h('section', { class: 'board' }, h('div', null, h('h2', null, 'Inside now'), h('span', { class: 'big' }, String(d.insideCount))),
        h('dl', null, [['Staff', 'staff'], ['Students', 'student'], ['Visitors', 'visitor']].map(([t, k]) => h('div', null, h('dt', null, t), h('dd', null, String(d.byCategory[k] || 0)))))),
      stat('Entries today', d.entriesToday), stat('Exits today', d.exitsToday)),
    hourChart(d.hours),
    h('h2', null, 'Recent'),
    d.recent.length ? joints(d.recent) : empty('No entries or exits recorded yet'),
  ]);
  out.className = 'page-box stack';
  timer = setInterval(() => document.visibilityState === 'visible' && refresh(), 15000);
}

// ---- inside ----
function inside() {
  const out = box(), count = h('p', null);
  const title = head('Inside', null);
  title.firstChild.append(count);
  main.append(title, out);
  const load = loader(out, () => api('/api/admin/inside'), ({ people }) => {
    count.textContent = `${people.length} ${people.length === 1 ? 'person' : 'people'} on campus`;
    return people.length ? table(['Name', 'Since', 'Gate', ''], people.map(p => h('tr', null, who(p),
      cell('Since', when(p.since)), cell('Gate', p.gate || 'Marked by admin'),
      h('td', null, h('div', { class: 'actions' }, act('Mark exit', p.name, () => mark(p, 'out', load)))))))
      : empty('Nobody is inside right now');
  });
}

// ---- people ----
const FIELDS = 'name,phone,code,category,department';
function personForm(p, done) {
  const input = (label, name, extra) => h('label', null, label, h('input', { name, value: p?.[name] || '', required: true, ...extra }));
  ask(p ? 'Edit person' : 'Add person', [
    input('Name', 'name'), input('Phone', 'phone', { type: 'tel', inputmode: 'tel' }), input('Code', 'code'),
    h('label', null, 'Category', h('select', { name: 'category' }, ['staff', 'student', 'visitor'].map(c => h('option', { value: c, selected: p?.category === c }, cap(c))))),
    input('Department', 'department', { required: false }),
    input('Email', 'email', { type: 'email', maxlength: 100, required: false }),
  ], p ? 'Save' : 'Add person', async form => {
    const body = Object.fromEntries(new FormData(form));
    await api('/api/admin/people' + (p ? '/' + p.id : ''), p ? 'PATCH' : 'POST', body);
    note(p ? `Saved ${body.name}` : `Added ${body.name}`);
    done();
  });
}

function importCsv(done) {
  const file = h('input', { type: 'file', accept: '.csv,text/csv', required: true });
  const result = h('div', { 'aria-live': 'polite' });
  ask('Import people from CSV', [
    h('p', null, `The first line must be ${FIELDS}, with email as an optional last column. Up to 2000 rows`),
    h('button', { type: 'button', onclick: () => save(new Blob([`${FIELDS},email\nAsha Pawar,9000000101,STF-101,staff,Soil Science,asha@example.com\nNikhil Jadhav,9000000102,STU-101,student,Sugar Technology,\n`], { type: 'text/csv' }), 'vsi-people-sample.csv') }, 'Download sample CSV'),
    h('label', null, 'CSV file', file), result,
  ], 'Import', async () => {
    const r = await api('/api/admin/people/import', 'POST', { csv: await file.files[0].text() });
    result.replaceChildren(h('p', null, `Added ${r.added}. ${r.errors.length ? `${r.errors.length} rows were not added` : 'No errors'}`),
      r.errors.length ? h('ul', { class: 'error', tabindex: '0' }, r.errors.map(e => h('li', null, `Line ${e.line}: ${e.message}`))) : '');
    file.value = '';
    done();
    return false;
  });
}

function setActive(p, done) {
  const on = !p.active;
  ask(`${on ? 'Reactivate' : 'Deactivate'} ${p.name}`, h('p', null, on ? 'They will be able to sign in and scan again.'
    : 'They are signed out of the app and cannot sign in or scan. Their history is kept.'), on ? 'Reactivate' : 'Deactivate', async () => {
    await api('/api/admin/people/' + p.id, 'PATCH', { active: on });
    note(`${on ? 'Reactivated' : 'Deactivated'} ${p.name}`);
    done();
  }, !on);
}

function people() {
  const out = box();
  const q = h('input', { type: 'search', name: 'q', oninput: () => { clearTimeout(wait); wait = setTimeout(() => load(), 250); } });
  let wait;
  const done = () => load();
  main.append(head('People', null,
    h('button', { type: 'button', onclick: () => importCsv(done) }, 'Import CSV'),
    h('button', { type: 'button', class: 'primary', onclick: () => personForm(null, done) }, 'Add person')),
    h('label', null, 'Search', q), out);
  const load = loader(out, () => api('/api/admin/people?q=' + encodeURIComponent(q.value.trim())), ({ people }) =>
    people.length ? table(['Name', 'Phone', 'Status', ''], people.map(p => h('tr', null, who(p), cell('Phone', phone(p.phone)),
      h('td', null, h('span', { class: 'dir' + (p.active && p.inside ? '' : ' off') }, !p.active ? 'Deactivated' : p.inside ? 'Inside' : 'Outside')),
      h('td', null, h('div', { class: 'actions' },
        p.active && act(p.inside ? 'Mark exit' : 'Mark entry', p.name, () => mark(p, p.inside ? 'out' : 'in', done)),
        act('Edit', p.name, () => personForm(p, done)),
        act(p.active ? 'Deactivate' : 'Reactivate', p.name, () => setActive(p, done), p.active ? 'danger' : null))))))
      : empty(q.value.trim() ? 'Nobody matches this search' : 'No people yet. Add one or import a CSV'));
}

// ---- log ----
function log() {
  const today = day(new Date());
  const from = h('input', { type: 'date', name: 'from', value: day(new Date(Date.now() - 6 * 864e5)), required: true });
  const to = h('input', { type: 'date', name: 'to', value: today, required: true });
  const q = h('input', { type: 'search', name: 'q' });
  const gate = h('select', { name: 'gate' }, h('option', { value: '' }, 'All gates'));
  const out = box();
  const query = extra => new URLSearchParams(Object.entries({ from: from.value, to: to.value, q: q.value.trim(), gate: gate.value, ...extra }).filter(([, v]) => v)).toString();
  let load, wait, filters;
  const again = () => { load = loader(out, () => { filters = query(); return api('/api/admin/events?' + filters); }, draw); };
  let current = 0;
  function draw(first) {
    const mine = ++current;
    let { events, next } = first;
    if (!events.length) return empty('No entries or exits match these filters');
    const list = joints(events);
    const more = h('button', { type: 'button', hidden: !next, onclick: async () => {
      more.disabled = true;
      try {
        const r = await api(`/api/admin/events?${filters}&before=${next}`);
        if (mine !== current) return;
        list.append(...joints(r.events).children);
        next = r.next;
        more.hidden = !next;
      } catch (e) { note(e.message); }
      more.disabled = false;
    } }, 'Load more');
    return [list, more];
  }
  const changed = () => { clearTimeout(wait); wait = setTimeout(() => { current++; again(); }, 250); };
  main.append(head('Log', null, h('button', { type: 'button', onclick: () => download('/api/admin/events.csv?' + query(), `vsi-gate-${from.value}-to-${to.value}.csv`) }, 'Download CSV')),
    h('form', { class: 'filters', onsubmit: e => e.preventDefault(), oninput: changed, onchange: e => e.target.matches('input[type=date],select') && changed() },
      h('label', null, 'From', from), h('label', null, 'To', to), h('label', { class: 'wide' }, 'Name or code', q), h('label', { class: 'wide' }, 'Gate', gate)), out);
  out.className = 'page-box stack';
  again();
  api('/api/admin/gates').then(r => gate.append(...r.gates.map(g => h('option', { value: g.id }, g.name)))).catch(e => note(e.message));
}

// ---- gates ----
function gateName(g, done) {
  ask(g ? 'Rename gate' : 'Add gate', h('label', null, 'Gate name', h('input', { name: 'name', value: g?.name || '', required: true })), g ? 'Save' : 'Add gate', async form => {
    await api('/api/admin/gates' + (g ? '/' + g.id : ''), g ? 'PATCH' : 'POST', { name: form.elements.name.value.trim() });
    done();
  });
}

function gates() {
  const out = box();
  const done = () => load();
  main.append(head('Gates', 'Each gate has its own screen link. Keep it private',
    h('button', { type: 'button', class: 'primary', onclick: () => gateName(null, done) }, 'Add gate')), out);
  const confirm = (title, text, label, path, method, body, danger) => ask(title, h('p', null, text), label, async () => {
    await api(path, method, body);
    note(`${label}: done`);
    done();
  }, danger);
  const load = loader(out, () => api('/api/admin/gates'), ({ gates }) => gates.length ? table(['Gate', 'Status', ''], gates.map(g => h('tr', null,
    h('td', { class: 'name' }, g.name),
    h('td', null, h('span', { class: 'dir' + (g.active ? '' : ' off') }, g.active ? 'Active' : 'Deactivated')),
    h('td', null, h('div', { class: 'actions' },
      g.active && h('a', { class: 'btn', href: g.screenPath, target: '_blank', rel: 'noopener', 'aria-label': `Open gate screen: ${g.name}` }, 'Open gate screen'),
      act('Rename', g.name, () => gateName(g, done)),
      act('New link', g.name, () => confirm(`New link for ${g.name}`, 'The screen now showing this gate stops working until you open the new link on it.', 'New link', `/api/admin/gates/${g.id}/rotate`, 'POST')),
      g.active
        ? act('Deactivate', g.name, () => confirm(`Deactivate ${g.name}`, 'Its gate screen stops showing codes. History is kept.', 'Deactivate', '/api/admin/gates/' + g.id, 'PATCH', { active: false }, true), 'danger')
        : act('Reactivate', g.name, () => confirm(`Reactivate ${g.name}`, 'Its gate screen starts showing codes again.', 'Reactivate', '/api/admin/gates/' + g.id, 'PATCH', { active: true })))))))
    : empty('No gates yet. Add one to get a screen link'));
}

// ---- test codes ----
function codes() {
  const out = box();
  const load = loader(out, () => api('/api/admin/codes'), ({ codes }) => codes.length ? table(['Name', 'Phone', 'Code', 'Expires'], codes.map(c => h('tr', null,
    h('td', { class: 'name' }, c.name), cell('Phone', phone(c.phone)), cell('Code', h('strong', null, c.code)), cell('Expires', clock(c.expiresAt)))))
    : empty('No unused codes. Ask for one in the app, then refresh'));
  main.append(head('Test codes', 'Codes are shown here because this is a demo and no SMS is sent',
    h('button', { type: 'button', onclick: () => load() }, 'Refresh')), out);
}

// ---- routing and session ----
const pages = { register, inside, people, log, gates, codes };
function route(focus) {
  if ($('#shell').hidden || location.hash === '#main') return;
  let name = location.hash.slice(2);
  if (!pages[name] || (name === 'codes' && channel !== 'demo')) name = 'register';
  gen++;
  clearInterval(timer);
  refresh = null;
  document.querySelectorAll('dialog').forEach(d => d.close());
  main.replaceChildren();
  pages[name]();
  for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('aria-current', a.hash === '#/' + name);
  document.title = `${main.querySelector('h1').textContent} · VSI Gate`;
  if (focus) main.querySelector('h1').focus();
}

function showLogin(expired) {
  gen++;
  clearInterval(timer);
  channel = null;
  document.querySelectorAll('dialog').forEach(d => d.close());
  main.replaceChildren();
  $('#shell').hidden = $('#signout').hidden = true;
  $('#login').hidden = false;
  $('#expired').hidden = !expired;
  document.title = 'Sign in · VSI Gate';
  $('#login input').focus();
}

async function start() {
  const me = await api('/api/admin/me');
  channel = me.channel;
  $('#login').hidden = true;
  $('#shell').hidden = $('#signout').hidden = false;
  $('nav a[href="#/codes"]').hidden = channel !== 'demo';
  route();
}

$('#login form').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, err = form.querySelector('.error'), button = form.querySelector('button');
  err.textContent = '';
  button.disabled = true;
  try {
    await api('/api/admin/login', 'POST', { password: form.elements.password.value });
    form.reset();
    await start();
    main.querySelector('h1')?.focus();
  } catch (x) { err.textContent = x.message; }
  button.disabled = false;
});
$('#signout').addEventListener('click', async () => {
  try { await send('/api/logout', 'POST'); } catch (e) { note(e.message); return; }
  showLogin(false);
});
addEventListener('hashchange', () => route(true));
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh?.());
start().catch(e => {
  if (e.status !== 401) { showLogin(false); $('#login .error').textContent = e.message; }
});
