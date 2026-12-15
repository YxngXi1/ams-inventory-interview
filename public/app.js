// Kitroom front end. Plain JavaScript, no build step.
//
// The whole app is: one state object (S), a few render functions that turn
// state into HTML, and click/input handlers that change state and re-render.
// Every POLL_MS we ask the server for fresh data; if anything changed
// (someone else booked, an admin approved), the page re-renders.

const POLL_MS = 3000;
const FACULTIES = ['Engineering', 'Nursing', 'Commerce', 'Arts & Science', 'Computing', 'Health Sciences'];
const ACTIVE = ['waiting', 'approved', 'change_suggested', 'picked_up'];
const STATUS = { waiting: 'Waiting', approved: 'Approved', change_suggested: 'Change suggested', picked_up: 'Picked up', returned: 'Returned', cancelled: 'Cancelled' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

const $main = document.getElementById('main');
const $modal = document.getElementById('modal-root');

// ---------- state ----------

const S = {
  faculty: localStorage.getItem('faculty') || 'Engineering',
  date: localStorage.getItem('date') || '2027-09-09',
  data: null,          // latest /api/state response
  cart: null,          // the request being built (saved per faculty in localStorage)
  category: 'All',
  search: '',
  modal: null,         // { type, id }
  modalText: '',
  error: '',
  sending: false,
  seen: new Set(),     // activity ids already shown
  prevFree: {},        // last free counts, to flash numbers that change
  justAdded: null,
  lastSync: 0,
};

function blankCart() {
  return { eventName: '', location: '', start: '10:00', end: '16:00', pickup: '', notes: '', sitePlan: null, items: {}, shares: {}, editingId: null };
}
// Engineering starts with the Figma's half-built picnic request so the demo opens mid-story.
function demoCart() {
  return { ...blankCart(), eventName: 'Faculty picnic', location: 'City Park, north side', pickup: '8:00',
           notes: 'We need a ramp or a cart for the BBQs.', items: { table: 10, chair: 40, bbq: 2 }, shares: { bbq: true } };
}
function loadCart(f) {
  try { const c = JSON.parse(localStorage.getItem('cart:' + f)); if (c) return c; } catch {}
  return f === 'Engineering' ? demoCart() : blankCart();
}
function saveCart() {
  try { localStorage.setItem('cart:' + S.faculty, JSON.stringify(S.cart)); }
  catch { S.cart.sitePlan = null; localStorage.setItem('cart:' + S.faculty, JSON.stringify(S.cart)); }
}
S.cart = loadCart(S.faculty);

// ---------- server ----------

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!json) throw new Error(`The server didn’t send data (HTTP ${res.status} from ${path.split('?')[0]}). The API may not be deployed.`);
  if (!res.ok) throw new Error(json.error || `Something went wrong (HTTP ${res.status}).`);
  return json;
}

// Fetch fresh state. `quiet` = this was our own change, so don't toast it back to us.
async function sync({ quiet = false } = {}) {
  try {
    const data = await api(`/api/state?date=${S.date}`);
    const changed = !S.data || fingerprint(S.data) !== fingerprint(data);
    announce(data, quiet);
    S.data = data;
    S.lastSync = Date.now();
    setLive(true);
    if (changed) { reconcile(); render(); }
  } catch (e) {
    setLive(false);
    // Nothing loaded yet: say why instead of sitting on "Loading…" forever
    if (!S.data) {
      $main.innerHTML = `<div class="wrap" style="padding:60px 20px;max-width:640px">
        <h1 class="page-title">Can’t load the kitroom</h1>
        <div class="alert" role="alert">${esc(e.message)}</div>
        <p class="muted small" style="margin-top:12px">Retrying every few seconds.</p></div>`;
    }
  }
}
const fingerprint = (d) => JSON.stringify([d.date, d.items, d.slots, d.requests, d.activity.map((a) => a._id)]);

// New activity from other people pops up as a toast.
function announce(data, quiet) {
  const first = S.seen.size === 0;
  for (const a of [...data.activity].reverse()) {
    if (S.seen.has(a._id)) continue;
    S.seen.add(a._id);
    if (!first && !quiet && a.faculty !== S.faculty) toast(`<b>Live</b>&ensp;${esc(a.text)}`);
  }
}

// If someone grabbed our pickup slot while we were deciding, tell us.
function reconcile() {
  const slot = S.data.slots.find((s) => s.time === S.cart.pickup);
  if (slot && slot.takenBy && !isMyEditSlot(slot.time)) {
    toast(`<b>${esc(slot.takenBy)}</b> just took the ${slot.time} pickup. Pick another time.`, true);
    S.cart.pickup = '';
    saveCart();
  }
}

// ---------- helpers ----------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = (iso) => new Date(iso + 'T12:00');
const fmtShort = (iso) => { const d = day(iso); return `${DAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const fmtLong = (iso) => day(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric' });
const weekday = (iso) => DAYS[day(iso).getDay()];
const t = (hhmm) => String(hhmm || '').replace(/^0(\d)/, '$1');
const pad = (n) => String(n).padStart(2, '0');
function addMin(hhmm, m) {
  const [h, mm] = hhmm.split(':').map(Number); const total = h * 60 + mm + m;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}
function stamp(when) {
  if (!when) return '';
  const d = new Date(when), now = new Date();
  const hm = `${d.getHours()}:${pad(d.getMinutes())}`;
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  if (days === 0) return `Today ${hm}`;
  if (days === 1) return `Yesterday ${hm}`;
  if (days < 7) return `${DAYS[d.getDay()]} ${hm}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}
function ago(when) {
  const s = Math.max(0, Math.round((Date.now() - new Date(when)) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return stamp(when);
}
// "Propane BBQ" -> "2 propane BBQs" (acronyms keep their capitals)
const plural = (n, name) => `${n} ${name.split(' ').map((w) => (w === w.toUpperCase() ? w : w.toLowerCase())).join(' ')}${n === 1 ? '' : 's'}`;
const listAnd = (a) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;

const itemById = (id) => S.data.items.find((i) => i._id === id);
const editing = () => S.cart.editingId && S.data.requests.find((r) => r._id === S.cart.editingId);
const cartLines = () => Object.entries(S.cart.items).filter(([id, q]) => q > 0 && itemById(id));
const cartCount = () => cartLines().reduce((n, [, q]) => n + q, 0);

// How many of an item I can take on the chosen date. If I'm editing a request,
// its own items don't count against me.
function freeFor(item) {
  let free = item.total - item.booked;
  const ed = editing();
  if (ed && ed.date === S.date && ACTIVE.includes(ed.status)) {
    free += ed.items.find((l) => l.itemId === item._id)?.qty || 0;
    free -= (ed.shares || []).find((s) => s.itemId === item._id)?.qty || 0;
  }
  return free;
}
const isLow = (free, total) => free <= Math.floor(total / 3);
function isMyEditSlot(time) {
  const ed = editing();
  return ed && ed.date === S.date && ed.pickup === time;
}

// Bigger orders get more doors (same rule as the server).
function predictDoors(count) {
  const n = Math.min(3, Math.max(1, Math.ceil(count / 20)));
  return ['C1', 'C2', 'C3'].slice(0, n);
}
function describeDoors(doors) {
  const first = ['', 'first door', 'first two doors', 'first three doors'];
  if (doors.every((d, i) => d === 'C' + (i + 1))) return `Bay C, ${first[doors.length]} on the left.`;
  return `Bay C, door${doors.length > 1 ? 's' : ''} ${listAnd(doors)}.`;
}

// "Nursing needs 2 BBQs that evening": if one of my items runs out, and another
// faculty needs it after my event ends, offer to hand ours straight over.
function shareOffers() {
  const offers = [];
  const returnBy = addMin(S.cart.end, 30);
  for (const [id, qty] of cartLines()) {
    const left = freeFor(itemById(id)) - qty;
    if (left > 0 && !S.cart.shares[id]) continue;
    const other = S.data.requests.find((r) => r.date === S.date && ACTIVE.includes(r.status) && r.faculty !== S.faculty
      && r._id !== S.cart.editingId && r.start >= returnBy && r.items.some((l) => l.itemId === id));
    if (!other) continue;
    const theirQty = other.items.find((l) => l.itemId === id).qty;
    offers.push({ itemId: id, item: itemById(id), qty: Math.min(qty, theirQty), faculty: other.faculty, start: other.start, returnBy });
  }
  return offers;
}

function timeOptions(selected) {
  let html = '';
  for (let m = 7 * 60; m <= 23 * 60; m += 30) {
    const v = `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
    html += `<option value="${v}" ${v === selected ? 'selected' : ''}>${t(v)}</option>`;
  }
  return html;
}

// ---------- views ----------

const VIEWS = {};

VIEWS.equipment = () => {
  const cats = ['All', ...new Set(S.data.items.map((i) => i.category))];
  const q = S.search.trim().toLowerCase();
  const shown = S.data.items.filter((i) =>
    (S.category === 'All' || i.category === S.category) &&
    (!q || i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q)));

  const cards = shown.map((item) => {
    const free = freeFor(item);
    const qty = S.cart.items[item._id] || 0;
    const key = S.date + item._id;
    const changed = S.prevFree[key] !== undefined && S.prevFree[key] !== free;
    S.prevFree[key] = free;
    const btn = qty
      ? `<button class="btn btn-yellow ${S.justAdded === item._id ? 'pop' : ''}" data-action="remove" data-id="${item._id}" aria-label="Remove ${esc(item.name)}">Added</button>`
      : free > 0
        ? `<button class="btn" data-action="add" data-id="${item._id}" aria-label="Add ${esc(item.name)}">Add</button>`
        : `<button class="btn" disabled>None free</button>`;
    return `<article class="card ${qty ? 'in-cart' : ''}">
      <div class="art">${itemArt(item)}</div>
      <div class="card-body">
        <div><h3>${esc(item.name)}</h3>
          <div class="free ${isLow(free, item.total) ? 'low' : ''}"><span class="${changed ? 'bump' : ''}">${Math.max(free, 0)} of ${item.total} free</span></div></div>
        ${btn}
      </div>
    </article>`;
  }).join('');
  S.justAdded = null;

  return `
  <section class="hero">
    <div class="wrap">
      <h1>What does your event need?</h1>
      <p>Choose a date to see what’s free. Counts change live as other faculties book.</p>
      <div class="hero-tools">
        <label class="search">
          <span class="sr">Search equipment</span>
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.5-4.5"/></svg>
          <input id="search" data-field="search" type="search" placeholder="Search tables, speakers, cones…" value="${esc(S.search)}" autocomplete="off">
        </label>
        <label class="datebtn">
          <span>${fmtLong(S.date)}</span><small>Change</small>
          <input id="date" type="date" data-field="date" data-action="pickdate" value="${S.date}" aria-label="Event date">
        </label>
      </div>
    </div>
  </section>

  <div class="wrap shop">
    <div>
      <div class="tabs" role="toolbar" aria-label="Categories">
        ${cats.map((c) => `<button data-action="category" data-cat="${esc(c)}" aria-pressed="${c === S.category}">${esc(c)}</button>`).join('')}
      </div>
      ${shown.length ? `<div class="grid">${cards}</div>` : `<p class="empty">Nothing matches “${esc(S.search)}”. Try “chair” or “sound”.</p>`}
    </div>
    ${cartPanel()}
  </div>
  ${cartCount() ? `<div class="mobilebar"><div><b>Your request</b><small>${plural(cartCount(), 'item')} · ${fmtShort(S.date)}</small></div>
    <a class="btn btn-yellow btn-sm" href="#/review">Review request</a></div>` : ''}`;
};

function cartPanel() {
  const c = S.cart, lines = cartLines();
  const doors = predictDoors(cartCount());
  const rows = lines.map(([id, qty]) => {
    const item = itemById(id), free = freeFor(item);
    return `<div class="cart-line">
      <div><b>${esc(item.name)}</b>${qty > free ? `<span class="warn">Only ${Math.max(free, 0)} free now</span>` : ''}</div>
      <div class="stepper">
        <button data-action="dec" data-id="${id}" aria-label="One fewer ${esc(item.name)}">−</button>
        <input id="qty-${id}" data-field="qty" data-id="${id}" inputmode="numeric" value="${qty}" aria-label="${esc(item.name)} quantity">
        <button data-action="inc" data-id="${id}" aria-label="One more ${esc(item.name)}" ${qty >= free ? 'disabled' : ''}>+</button>
      </div>
    </div>`;
  }).join('');

  return `<aside class="cart">
    <section class="panel" aria-label="Your request">
      <div class="panel-head">Your request ${c.editingId ? '<small>Editing</small>' : ''}</div>
      <div class="panel-body">
        <div class="cart-event">${esc(c.eventName) || 'New event'}</div>
        <div class="small muted">${fmtShort(S.date)}, ${t(c.start)} to ${t(c.end)}</div>
        ${lines.length ? `<div class="cart-lines">${rows}</div>` : `<p class="cart-empty">Nothing yet. Press Add on anything you need.</p>`}
        ${lines.length ? `<div class="cart-pickup">Pickup
          ${c.pickup ? `<b>${fmtShort(S.date)}, ${c.pickup} to ${t(addMin(c.pickup.padStart(5, '0'), 30))}</b>
            From door${doors.length > 1 ? `s ${doors[0]} to ${doors.at(-1)}` : ` ${doors[0]}`}` : `<b>Choose a time on the next step</b>`}
        </div>` : ''}
        <a class="btn btn-yellow btn-block" href="#/review" ${lines.length ? '' : 'aria-disabled="true" tabindex="-1" style="pointer-events:none;opacity:.45"'}>Review request</a>
      </div>
    </section>
    <figure class="locker" style="margin:0">
      ${bayArt(lines.length ? doors : [])}
      <figcaption>Collect everything from the orientation locker at your pickup time.</figcaption>
    </figure>
  </aside>`;
}

VIEWS.review = () => {
  const c = S.cart, lines = cartLines();
  if (!lines.length) {
    return `<div class="wrap review"><div><h1 class="page-title">Your request is empty</h1>
      <p class="muted" style="margin-top:-10px">Add some equipment first.</p>
      <a class="btn" href="#/equipment" style="margin-top:18px">Browse equipment</a></div></div>`;
  }
  const offers = shareOffers();

  const slots = S.data.slots.map((s) => {
    const mine = c.pickup === s.time;
    const taken = s.takenBy && !isMyEditSlot(s.time);
    return `<button class="slot ${mine ? 'mine' : ''}" data-action="slot" data-time="${s.time}" ${taken ? 'disabled' : ''} aria-pressed="${mine}">
      <b>${s.time}</b><span>${mine ? 'Yours' : taken ? `Taken by ${esc(s.takenBy)}` : 'Open'}</span></button>`;
  }).join('');

  const itemRows = lines.map(([id, qty]) => {
    const item = itemById(id);
    const offer = offers.find((o) => o.itemId === id);
    const left = freeFor(item) - qty + (offer && c.shares[id] ? offer.qty : 0);
    return `<div class="item-row">
      <div class="thumb">${itemArt(item)}</div>
      <div><b>${esc(item.name)}</b><small class="${left <= 0 ? 'low' : ''}">${left > 0 ? `${left} left for others` : left === 0 ? 'None left for others' : `${-left} more than we have`}</small></div>
      <span class="qty">${qty}</span>
    </div>`;
  }).join('');

  const shareCards = offers.map((o) => {
    const name = o.qty === 1 ? o.item.name.toLowerCase() : `${o.item.name.replace(/^Propane /, '')}s`;
    const when = o.start >= '17:00' ? 'that evening' : 'later that day';
    const set = o.qty === 2 ? 'pair' : o.qty === 1 ? 'one' : 'set';
    return `<div class="share">
      <h3>${esc(o.faculty)} needs ${o.qty} ${esc(name)} ${when}</h3>
      <p>Return yours by ${t(o.returnBy)} and they can use the same ${set}. That saves renting ${WORDS[o.qty] || o.qty} more.</p>
      <label><input type="checkbox" id="share-${o.itemId}" data-field="share" data-id="${o.itemId}" ${c.shares[o.itemId] ? 'checked' : ''}>
        Yes, share the ${esc(name)} with ${esc(o.faculty)}</label>
    </div>`;
  }).join('');

  return `<div class="wrap review">
    <div>
      <h1 class="page-title">${c.editingId ? 'Change it, then save' : 'Check it over, then send it'}</h1>
      <div class="form-grid">
        <label class="field"><span>Event name</span><input class="input" id="f-eventName" data-field="eventName" value="${esc(c.eventName)}" placeholder="e.g. Faculty picnic" maxlength="80"></label>
        <label class="field"><span>Location</span><input class="input" id="f-location" data-field="location" value="${esc(c.location)}" placeholder="Where is it?"></label>
        <label class="field"><span>Event date</span><input class="input" type="date" id="f-date" data-field="date" value="${S.date}"></label>
        <div class="field"><span id="time-label">Event time</span>
          <div class="pair" role="group" aria-labelledby="time-label">
            <select class="select" id="f-start" data-field="start" aria-label="Start time">${timeOptions(c.start)}</select>
            <span class="muted small">to</span>
            <select class="select" id="f-end" data-field="end" aria-label="End time">${timeOptions(c.end)}</select>
          </div>
        </div>
      </div>

      <section class="section">
        <h2>Pickup time</h2>
        <p>One faculty loads at a time, so each slot can only be booked once.</p>
        <div class="slots">${slots}</div>
      </section>

      <section class="section">
        <label class="field"><span>Anything we should know?</span>
          <textarea class="textarea" id="f-notes" data-field="notes" placeholder="Access, ramps, a contact on the day…">${esc(c.notes)}</textarea></label>
      </section>

      <section class="section">
        <div class="field"><span>Site plan</span></div>
        ${c.sitePlan
          ? `<div class="plan"><img src="${c.sitePlan}" alt="Your site plan"><div class="plan-actions">
               <label class="btn btn-yellow btn-sm" for="f-plan">Replace</label><button class="btn btn-ghost btn-sm" data-action="plan-remove">Remove</button></div>
               <input type="file" id="f-plan" data-field="plan" accept="image/*"></div>`
          : `<div class="plan empty-plan"><div class="plan-cta">
               <label class="btn btn-ghost btn-sm" for="f-plan">Add site plan</label>
               <span class="small muted">A photo or sketch of where everything goes. Optional.</span></div>
               <input type="file" id="f-plan" data-field="plan" accept="image/*"></div>`}
      </section>
    </div>

    <aside>
      <section class="items-card">
        <div class="panel-head">Items <a href="#/equipment" style="color:#fff;font-size:12.5px;font-weight:600">Change</a></div>
        ${itemRows}
      </section>
      ${shareCards}
      ${S.error ? `<div class="alert" role="alert">${esc(S.error)}</div>` : ''}
      <button class="btn btn-block" style="margin-top:16px" data-action="send" ${S.sending ? 'disabled' : ''}>
        ${S.sending ? 'Sending…' : c.editingId ? 'Save changes' : 'Send for approval'}</button>
      <p class="send-note">You can edit this until an admin approves it.</p>
      ${c.editingId ? `<button class="btn btn-ghost btn-sm" style="margin-top:12px" data-action="stop-edit">Stop editing</button>` : ''}
    </aside>
  </div>`;
};

VIEWS.requests = (id) => {
  const mine = S.data.requests
    .filter((r) => r.faculty === S.faculty)
    .sort((a, b) => {
      const doneA = ['returned', 'cancelled'].includes(a.status), doneB = ['returned', 'cancelled'].includes(b.status);
      if (doneA !== doneB) return doneA ? 1 : -1;
      return new Date(b.timeline.sent) - new Date(a.timeline.sent) || b.date.localeCompare(a.date);
    });
  const sel = mine.find((r) => r._id === id) || mine[0];

  const list = mine.map((r) => `
    <a class="req-item" href="#/requests/${r._id}" aria-current="${r === sel}">
      <b>${esc(r.eventName)}</b><small>${fmtShort(r.date)}</small>
      <span class="chip ${r.status}">${STATUS[r.status]}</span>
    </a>`).join('');

  return `<div class="wrap mine-layout">
    <h1 class="page-title">My requests</h1>
    <nav class="req-list" aria-label="Your requests">
      ${list || `<p class="muted small">No requests from ${esc(S.faculty)} yet.</p>`}
      <a class="btn btn-yellow" href="#/equipment" data-action="new-request">Start a new request</a>
    </nav>
    ${sel ? detail(sel) : `<div class="detail"><p class="muted">When you send a request it shows up here, and you can watch it move from sent to returned.</p></div>`}
  </div>`;
};

function detail(r) {
  const reached = {
    sent: true,
    approved: ['approved', 'picked_up', 'returned'].includes(r.status),
    pickedUp: ['picked_up', 'returned'].includes(r.status),
    returned: r.status === 'returned',
  };
  const keys = ['sent', 'approved', 'pickedUp', 'returned'];
  const current = [...keys].reverse().find((k) => reached[k]);
  const sub = {
    sent: stamp(r.timeline.sent),
    approved: r.timeline.approved ? stamp(r.timeline.approved) : r.status === 'change_suggested' ? 'Change suggested' : 'Waiting',
    pickedUp: r.timeline.pickedUp ? stamp(r.timeline.pickedUp) : `${weekday(r.date)} ${r.pickup}`,
    returned: r.timeline.returned ? stamp(r.timeline.returned) : `${weekday(r.date)} by ${t(addMin(r.end, 30))}`,
  };
  const label = { sent: 'Sent', approved: 'Approved', pickedUp: 'Picked up', returned: 'Returned' };
  const steps = keys.map((k, i) => {
    const next = keys[i + 1];
    let line = '';
    if (i === 0) line = reached[next] ? 'done' : '';
    else if (i === 3) line = reached[k] ? 'done' : '';
    else line = reached[k] && reached[next] ? 'done' : reached[k] ? 'half' : '';
    return `<div class="step ${line} ${reached[k] ? 'reached' : ''} ${k === current ? 'current' : ''}"><i></i><b>${label[k]}</b><small>${sub[k]}</small></div>`;
  }).join('');

  const editable = ['waiting', 'change_suggested'].includes(r.status);
  const live = ACTIVE.includes(r.status);
  let notice = '';
  if (r.status === 'change_suggested') notice = `<div class="notice red"><p><b>The kitroom suggested a change.</b> ${esc(r.adminNote)}</p><button class="btn btn-sm" data-action="edit" data-id="${r._id}">Edit request</button></div>`;
  else if (r.status === 'waiting') notice = `<div class="notice"><p>Waiting for an admin to approve this. You can still change anything.</p><button class="btn btn-ghost btn-sm" data-action="edit" data-id="${r._id}">Edit request</button></div>`;
  else if (r.status === 'cancelled') notice = `<div class="notice red"><p>You cancelled this request. Its equipment went back to the pool.</p></div>`;

  const doorTiles = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].map((d) => `<div class="door ${r.doors.includes(d) ? 'mine' : ''}">${d}</div>`).join('');
  const doors = ['approved', 'picked_up'].includes(r.status)
    ? `<div class="doors-wrap"><div><h3>Your doors</h3><div class="doors">${doorTiles}</div>
         <p>${describeDoors(r.doors)} ${r.status === 'approved' ? `They unlock for you at ${r.pickup}.` : `Bring everything back here by ${t(addMin(r.end, 30))}.`}</p></div>
         <div class="bay">${bayArt(r.doors)}</div></div>`
    : editable ? `<div class="doors-wrap"><div><h3>Your doors</h3><div class="doors">${doorTiles}</div>
         <p>Doors are handed out when an admin approves this.</p></div></div>` : '';

  const collect = r.items.map((l) => {
    const item = itemById(l.itemId); if (!item) return '';
    return `<figure><div class="art">${itemArt(item)}</div><figcaption>${esc(item.name)}<b>${l.qty}</b></figcaption></figure>`;
  }).join('');
  const shared = (r.shares || []).map((s) => `${plural(s.qty, itemById(s.itemId)?.name || s.itemId)} go to ${esc(s.faculty)} after`).join('; ');

  return `<article class="detail" aria-live="polite">
    <div class="detail-head">
      <div><h2>${esc(r.eventName)}</h2><p>${esc(r.location) || 'No location yet'}, ${fmtShort(r.date)}, ${t(r.start)} to ${t(r.end)}</p></div>
      <span class="small muted" data-ago="${r.updatedAt}">Updated ${ago(r.updatedAt)}</span>
    </div>
    <div class="timeline">${steps}</div>
    ${notice}
    ${doors}
    <section class="collect">
      <h3>${r.status === 'returned' ? 'What you borrowed' : r.status === 'picked_up' ? 'What you have out' : 'What you’re collecting'}</h3>
      <div class="collect-grid">${collect}</div>
      ${shared ? `<p class="small muted" style="margin-top:12px">Shared: ${shared}.</p>` : ''}
    </section>
    ${r.problems?.length ? `<ul class="problems">${r.problems.map((p) => `<li><b>Problem reported ${stamp(p.at)}:</b> ${esc(p.text)}</li>`).join('')}</ul>` : ''}
    <div class="actions">
      ${r.status !== 'cancelled' ? `<button class="btn btn-ghost" data-action="modal" data-type="report" data-id="${r._id}">Report a problem</button>` : ''}
      ${['waiting', 'approved', 'change_suggested'].includes(r.status) ? `<button class="btn btn-ghost" data-action="modal" data-type="pickup" data-id="${r._id}">Change pickup time</button>` : ''}
      ${r.hasSitePlan ? `<button class="btn btn-ghost" data-action="modal" data-type="plan" data-id="${r._id}">Site plan</button>` : ''}
      ${['waiting', 'approved', 'change_suggested'].includes(r.status) ? `<button class="btn btn-danger" data-action="modal" data-type="cancel" data-id="${r._id}">Cancel request</button>` : ''}
    </div>
  </article>`;
}

VIEWS.admin = () => {
  const groups = [
    ['Needs a decision', ['waiting', 'change_suggested']],
    ['Approved, not picked up yet', ['approved']],
    ['Out right now', ['picked_up']],
    ['Done', ['returned', 'cancelled']],
  ];
  const row = (r) => {
    const actions = {
      waiting: `<button class="btn btn-sm" data-action="admin" data-do="approve" data-id="${r._id}">Approve</button>
                <button class="btn btn-ghost btn-sm" data-action="modal" data-type="suggest" data-id="${r._id}">Suggest change</button>`,
      change_suggested: `<button class="btn btn-sm" data-action="admin" data-do="approve" data-id="${r._id}">Approve anyway</button>`,
      approved: `<button class="btn btn-yellow btn-sm" data-action="admin" data-do="pickup" data-id="${r._id}">Mark picked up</button>`,
      picked_up: `<button class="btn btn-sm" data-action="admin" data-do="return" data-id="${r._id}">Mark returned</button>`,
    }[r.status] || '';
    const lines = r.items.map((l) => `<span>${plural(l.qty, itemById(l.itemId)?.name || l.itemId)}</span>`).join('')
      + (r.shares || []).map((s) => `<span class="shared">Shares ${s.qty} with ${esc(s.faculty)}</span>`).join('');
    return `<div class="adm-row s-${r.status}">
      <div><h3><em>${esc(r.faculty)}</em> · ${esc(r.eventName)}</h3>
        <div class="meta">${fmtShort(r.date)} · event ${t(r.start)} to ${t(r.end)} · pickup ${r.pickup}${r.doors.length ? ` · doors ${r.doors.join(', ')}` : ''}
        · <span class="chip ${r.status}">${STATUS[r.status]}</span></div></div>
      <div class="adm-actions">${actions}${r.hasSitePlan ? `<button class="btn btn-ghost btn-sm" data-action="modal" data-type="plan" data-id="${r._id}">Site plan</button>` : ''}</div>
      <div class="lines">${lines}</div>
      ${r.notes ? `<div class="note">“${esc(r.notes)}”</div>` : ''}
      ${r.status === 'change_suggested' && r.adminNote ? `<div class="note">You suggested: ${esc(r.adminNote)}</div>` : ''}
      ${(r.problems || []).map((p) => `<div class="note red"><b>Problem:</b> ${esc(p.text)}</div>`).join('')}
    </div>`;
  };
  const queue = groups.map(([title, statuses]) => {
    const rs = S.data.requests.filter((r) => statuses.includes(r.status));
    const list = title === 'Done' ? rs.slice(-8) : rs;
    return `<h2>${title} <span>${rs.length}</span></h2>${list.map(row).join('') || '<p class="muted small">Nothing here.</p>'}`;
  }).join('');

  const inventory = S.data.items.map((i) => `<div class="inv-row">
      <span>${esc(i.name)}<br><small class="muted">${i.booked} out on ${fmtShort(S.date)}</small></span>
      <div class="stepper">
        <button data-action="inv" data-id="${i._id}" data-delta="-1" aria-label="One fewer ${esc(i.name)} in stock">−</button>
        <input id="inv-${i._id}" data-field="inv" data-id="${i._id}" inputmode="numeric" value="${i.total}" aria-label="${esc(i.name)} owned">
        <button data-action="inv" data-id="${i._id}" data-delta="1" aria-label="One more ${esc(i.name)} in stock">+</button>
      </div></div>`).join('');

  const feed = S.data.activity.map((a) => `<li>${esc(a.text)}<time>${ago(a.at)}</time></li>`).join('');

  return `<div class="wrap admin">
    <h1 class="page-title">Kitroom admin <small>Approve requests, hand out doors, track what’s out.</small></h1>
    <div class="queue">${queue}</div>
    <aside class="side">
      <section class="panel"><div class="panel-head">Stock we own</div><div class="panel-body">${inventory}</div></section>
      <section class="panel"><div class="panel-head">Live activity</div><div class="panel-body"><ul class="feed">${feed}</ul></div></section>
      <button class="btn btn-danger btn-sm" data-action="modal" data-type="reset">Reset demo data</button>
    </aside>
  </div>`;
};

// ---------- modal ----------

function modalHtml() {
  const m = S.modal; if (!m) return '';
  const r = m.id && S.data.requests.find((x) => x._id === m.id);
  let body = '';
  if (m.type === 'suggest') {
    body = `<h2>Suggest a change</h2><p>${esc(r.faculty)} will see this on their request and can edit it.</p>
      <textarea class="textarea" id="m-text" data-field="modalText" placeholder="e.g. Can you pick up at 9:00 instead?">${esc(S.modalText)}</textarea>
      <div class="row"><button class="btn btn-ghost" data-action="close">Never mind</button><button class="btn" data-action="confirm">Send suggestion</button></div>`;
  } else if (m.type === 'report') {
    body = `<h2>Report a problem</h2><p>Something missing or broken? The kitroom sees this right away.</p>
      <textarea class="textarea" id="m-text" data-field="modalText" placeholder="e.g. One BBQ is missing its regulator">${esc(S.modalText)}</textarea>
      <div class="row"><button class="btn btn-ghost" data-action="close">Never mind</button><button class="btn" data-action="confirm">Send report</button></div>`;
  } else if (m.type === 'pickup') {
    const taken = Object.fromEntries((m.slots || []).map((s) => [s.time, s.takenBy]));
    body = `<h2>Change pickup time</h2><p>${fmtShort(r.date)}. Taken slots are greyed out.</p>
      <div class="slots">${['7:30', '8:00', '8:30', '9:00', '9:30', '10:00'].map((time) => {
        const mine = r.pickup === time, other = taken[time] && !mine;
        return `<button class="slot ${mine ? 'mine' : ''}" data-action="move-pickup" data-time="${time}" ${other || mine ? 'disabled' : ''}>
          <b>${time}</b><span>${mine ? 'Yours' : other ? `Taken by ${esc(taken[time])}` : 'Open'}</span></button>`;
      }).join('')}</div>
      <div class="row"><button class="btn btn-ghost" data-action="close">Close</button></div>`;
  } else if (m.type === 'plan') {
    body = `<h2>Site plan</h2>${m.src ? `<img src="${m.src}" alt="Site plan for ${esc(r.eventName)}" style="width:100%">` : '<p>Loading…</p>'}
      <div class="row"><button class="btn" data-action="close">Close</button></div>`;
  } else if (m.type === 'cancel') {
    body = `<h2>Cancel ${esc(r.eventName)}?</h2><p>Everything you booked goes back to the pool right away, and other faculties will see it free up.</p>
      <div class="row"><button class="btn btn-ghost" data-action="close">Keep it</button><button class="btn btn-danger" data-action="confirm">Cancel request</button></div>`;
  } else if (m.type === 'reset') {
    body = `<h2>Reset the demo?</h2><p>This wipes every request in the database and loads the starting data again, for everyone who has the page open.</p>
      <div class="row"><button class="btn btn-ghost" data-action="close">Never mind</button><button class="btn btn-danger" data-action="confirm">Reset</button></div>`;
  }
  return `<div class="backdrop" data-action="backdrop"><div class="modal" role="dialog" aria-modal="true">${body}</div></div>`;
}

// ---------- render ----------

function route() {
  const [, name = 'equipment', id] = location.hash.split('/');
  return { name: VIEWS[name] ? name : 'equipment', id };
}

function render() {
  if (!S.data) { $main.innerHTML = `<div class="wrap" style="padding:60px 20px"><p class="muted">Loading the kitroom…</p></div>`; return; }
  const { name, id } = route();

  // keep focus and cursor position through the re-render
  const a = document.activeElement;
  const focus = a && a.id && { id: a.id, start: a.selectionStart, end: a.selectionEnd };

  $main.innerHTML = VIEWS[name](id);
  $modal.innerHTML = modalHtml();

  if (focus) {
    const el = document.getElementById(focus.id);
    if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(focus.start, focus.end); } catch {} }
  }
  document.querySelectorAll('[data-nav]').forEach((l) => l.toggleAttribute('aria-current', l.dataset.nav === (name === 'review' ? 'equipment' : name)));
  document.querySelectorAll('[data-nav][aria-current]').forEach((l) => l.setAttribute('aria-current', 'page'));
  document.body.classList.toggle('has-bar', name === 'equipment' && cartCount() > 0);
}

// ---------- small UI pieces ----------

function toast(html, err = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.innerHTML = html;
  document.getElementById('toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, 4200);
}

function setLive(ok) {
  document.querySelector('.dot').classList.toggle('off', !ok);
  document.getElementById('sync').textContent = ok
    ? `Live · updated ${ago(S.lastSync)}`
    : 'Can’t reach the server. Retrying…';
}

function sweep() {
  const el = document.getElementById('sweep');
  el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
}

// Shrinks a photo before storing it, so site plans stay small.
function readImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = img.width * scale; c.height = img.height * scale;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.8));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// ---------- actions ----------

function setQty(id, qty) {
  const item = itemById(id);
  qty = Math.max(0, Math.min(Math.floor(Number(qty) || 0), freeFor(item)));
  if (qty) S.cart.items[id] = qty; else { delete S.cart.items[id]; delete S.cart.shares[id]; }
  saveCart();
  render();
}

async function mutate(fn, okMessage) {
  try {
    await fn();
    if (okMessage) toast(okMessage);
    await sync({ quiet: true });
  } catch (e) {
    toast(esc(e.message), true);
  }
}

async function send() {
  const c = S.cart;
  S.error = '';
  if (!c.eventName.trim()) S.error = 'Give your event a name.';
  else if (!c.pickup) S.error = 'Pick a pickup time.';
  else if (c.end <= c.start) S.error = 'The event has to end after it starts.';
  if (S.error) return render();

  const offers = shareOffers();
  const body = {
    faculty: S.faculty, date: S.date, eventName: c.eventName, location: c.location, start: c.start, end: c.end,
    pickup: c.pickup, notes: c.notes, sitePlan: c.sitePlan,
    items: cartLines().map(([itemId, qty]) => ({ itemId, qty })),
    shares: offers.filter((o) => c.shares[o.itemId]).map((o) => ({ itemId: o.itemId, qty: o.qty, faculty: o.faculty })),
  };
  S.sending = true; render();
  try {
    const res = c.editingId
      ? await api(`/api/requests/${c.editingId}`, { method: 'PUT', body })
      : await api('/api/requests', { method: 'POST', body });
    const id = c.editingId || res._id;
    sweep();
    S.cart = blankCart(); saveCart();
    await sync({ quiet: true });
    location.hash = `#/requests/${id}`;
    toast(`<b>Sent.</b>&ensp;The kitroom will approve it soon. Watch this page update.`);
  } catch (e) {
    S.error = e.message;
    await sync({ quiet: true });
  } finally {
    S.sending = false; render();
  }
}

const ACTIONS = {
  menu(el) {
    const nav = document.getElementById('nav');
    const open = nav.classList.toggle('open');
    el.setAttribute('aria-expanded', open);
  },
  category(el) { S.category = el.dataset.cat; render(); },
  pickdate(el) { try { el.showPicker(); } catch {} },
  add(el) { S.justAdded = el.dataset.id; setQty(el.dataset.id, 1); },
  remove(el) { setQty(el.dataset.id, 0); },
  inc(el) { setQty(el.dataset.id, (S.cart.items[el.dataset.id] || 0) + 1); },
  dec(el) { setQty(el.dataset.id, (S.cart.items[el.dataset.id] || 0) - 1); },
  slot(el) { S.cart.pickup = el.dataset.time; S.error = ''; saveCart(); render(); },
  'plan-remove'() { S.cart.sitePlan = null; saveCart(); render(); },
  send,
  edit(el) {
    const r = S.data.requests.find((x) => x._id === el.dataset.id);
    S.cart = {
      ...blankCart(), editingId: r._id, eventName: r.eventName, location: r.location, start: r.start, end: r.end,
      pickup: r.pickup, notes: r.notes,
      items: Object.fromEntries(r.items.map((l) => [l.itemId, l.qty])),
      shares: Object.fromEntries((r.shares || []).map((s) => [s.itemId, true])),
    };
    S.date = r.date; localStorage.setItem('date', S.date);
    saveCart();
    location.hash = '#/review';
    sync();
  },
  'stop-edit'() { S.cart = blankCart(); saveCart(); location.hash = '#/requests'; },
  'new-request'() { if (S.cart.editingId) { S.cart = blankCart(); saveCart(); } },
  admin(el) {
    const verb = { approve: 'Approved', pickup: 'Marked as picked up', return: 'Marked as returned' }[el.dataset.do];
    mutate(() => api(`/api/requests/${el.dataset.id}`, { method: 'PATCH', body: { action: el.dataset.do } }), verb + '.');
  },
  inv(el) {
    const item = itemById(el.dataset.id);
    mutate(() => api(`/api/items/${item._id}`, { method: 'PATCH', body: { total: item.total + Number(el.dataset.delta) } }));
  },
  async modal(el) {
    S.modal = { type: el.dataset.type, id: el.dataset.id };
    S.modalText = '';
    render();
    if (S.modal.type === 'pickup') {
      const r = S.data.requests.find((x) => x._id === S.modal.id);
      const st = await api(`/api/state?date=${r.date}`);
      if (S.modal) { S.modal.slots = st.slots; render(); }
    }
    if (S.modal.type === 'plan') {
      const { sitePlan } = await api(`/api/requests/${S.modal.id}/site-plan`);
      if (S.modal) { S.modal.src = sitePlan; render(); }
    }
    document.querySelector('#m-text, .modal .btn')?.focus();
  },
  close() { S.modal = null; render(); },
  backdrop(el, e) { if (e.target === el) ACTIONS.close(); },
  'move-pickup'(el) {
    const id = S.modal.id;
    S.modal = null;
    mutate(() => api(`/api/requests/${id}`, { method: 'PATCH', body: { action: 'changePickup', pickup: el.dataset.time } }), `Pickup moved to ${el.dataset.time}.`);
  },
  confirm() {
    const { type, id } = S.modal;
    const note = S.modalText.trim();
    if ((type === 'suggest' || type === 'report') && !note) return document.getElementById('m-text').focus();
    S.modal = null;
    if (type === 'suggest') mutate(() => api(`/api/requests/${id}`, { method: 'PATCH', body: { action: 'suggest', note } }), 'Suggestion sent.');
    if (type === 'report') mutate(() => api(`/api/requests/${id}`, { method: 'PATCH', body: { action: 'report', note } }), 'Thanks. The kitroom has your report.');
    if (type === 'cancel') mutate(() => api(`/api/requests/${id}`, { method: 'PATCH', body: { action: 'cancel' } }), 'Cancelled. The gear is free for others.');
    if (type === 'reset') mutate(async () => {
      await api('/api/reset', { method: 'POST' });
      for (const f of FACULTIES) localStorage.removeItem('cart:' + f);
      S.cart = loadCart(S.faculty);
    }, 'Demo data reset.');
    render();
  },
};

// one click listener for the whole page
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'SELECT') return;
  if (el.tagName === 'BUTTON' || el.dataset.action === 'backdrop') e.preventDefault?.();
  ACTIONS[el.dataset.action]?.(el, e);
});

// form fields: text saves quietly; things that change the page re-render
async function onField(e) {
  const el = e.target, f = el.dataset.field;
  if (!f) return;
  const c = S.cart;
  if (['eventName', 'location', 'notes'].includes(f)) { c[f] = el.value; saveCart(); return; }
  if (f === 'modalText') { S.modalText = el.value; return; }
  if (f === 'search') { S.search = el.value; return render(); }
  if (e.type !== 'change') return; // the rest wait until the value is committed
  if (f === 'qty') return setQty(el.dataset.id, el.value);
  if (f === 'start' || f === 'end') { c[f] = el.value; saveCart(); return render(); }
  if (f === 'share') { c.shares[el.dataset.id] = el.checked; saveCart(); return render(); }
  if (f === 'date' && el.value) {
    S.date = el.value; localStorage.setItem('date', S.date);
    c.pickup = isMyEditSlot(c.pickup) ? c.pickup : '';
    saveCart(); S.data = { ...S.data, date: S.date };
    return sync();
  }
  if (f === 'plan' && el.files[0]) { c.sitePlan = await readImage(el.files[0]); saveCart(); return render(); }
  if (f === 'inv') return mutate(() => api(`/api/items/${el.dataset.id}`, { method: 'PATCH', body: { total: el.value } }));
}
document.addEventListener('input', onField);
document.addEventListener('change', onField);

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.modal) ACTIONS.close(); });

// faculty switcher ("Engineering rep")
const $who = document.getElementById('faculty');
$who.innerHTML = FACULTIES.map((f) => `<option value="${esc(f)}" ${f === S.faculty ? 'selected' : ''}>${esc(f)} rep</option>`).join('');
$who.addEventListener('change', () => {
  S.faculty = $who.value; localStorage.setItem('faculty', S.faculty);
  S.cart = loadCart(S.faculty); S.error = '';
  toast(`You’re now the <b>${esc(S.faculty)}</b> rep.`);
  if (route().name === 'requests') location.hash = '#/requests';
  render();
});

window.addEventListener('hashchange', () => {
  S.error = '';
  document.getElementById('nav').classList.remove('open');
  document.querySelector('.menu-btn').setAttribute('aria-expanded', 'false');
  render();
  window.scrollTo(0, 0);
  $main.focus({ preventScroll: true });
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

// "Updated 12s ago" labels tick without a full re-render
setInterval(() => {
  if (S.lastSync) setLive(!document.querySelector('.dot').classList.contains('off'));
  document.querySelectorAll('[data-ago]').forEach((el) => { el.textContent = `Updated ${ago(el.dataset.ago)}`; });
}, 1000);

render();
sync();
setInterval(sync, POLL_MS);
