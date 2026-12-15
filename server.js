// Kitroom server: Express + MongoDB.
//
// How "live" works: every open browser asks GET /api/state every few seconds.
// MongoDB is the single source of truth, so when one faculty books something,
// every other screen sees the new counts on its next poll (or on refresh).
//
// Database: set MONGODB_URI in .env (e.g. a free MongoDB Atlas cluster) so
// everyone shares one database. Without it, an in-memory MongoDB starts
// for you, which is perfect for a local demo but resets on restart.

try { process.loadEnvFile(); } catch {} // reads .env if there is one (Node 20.12+)

const express = require('express');
const os = require('os');
const { MongoClient, ObjectId } = require('mongodb');
const { seed } = require('./seed');

const PORT = process.env.PORT || 3000;
const ACTIVE = ['waiting', 'approved', 'change_suggested', 'picked_up']; // statuses that hold stock
const SLOTS = ['7:30', '8:00', '8:30', '9:00', '9:30', '10:00'];
const DOORS = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'];

let db;

// ---------- helpers ----------

// How many of each item are taken on a date, by everyone except `excludeId`.
// Shared items (e.g. "Nursing reuses our BBQs") are only counted once.
async function bookedOn(date, excludeId) {
  const filter = { date, status: { $in: ACTIVE } };
  if (excludeId) filter._id = { $ne: excludeId };
  const reqs = await db.collection('requests').find(filter).toArray();
  const booked = {};
  for (const r of reqs) {
    for (const line of r.items) booked[line.itemId] = (booked[line.itemId] || 0) + line.qty;
    for (const s of r.shares || []) booked[s.itemId] = (booked[s.itemId] || 0) - s.qty;
  }
  return booked;
}

async function takenSlots(date, excludeId) {
  const filter = { date, status: { $in: ACTIVE } };
  if (excludeId) filter._id = { $ne: excludeId };
  const reqs = await db.collection('requests').find(filter, { projection: { pickup: 1, faculty: 1 } }).toArray();
  return Object.fromEntries(reqs.map((r) => [r.pickup, r.faculty]));
}

// Bigger orders get more doors: roughly one door per 20 items, 1 to 3 doors.
function doorsFor(request, usedDoors) {
  const total = request.items.reduce((n, l) => n + l.qty, 0);
  const count = Math.min(3, Math.max(1, Math.ceil(total / 20)));
  return DOORS.filter((d) => !usedDoors.includes(d)).slice(0, count);
}

function log(faculty, text) {
  return db.collection('activity').insertOne({ faculty, text, at: new Date() });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
function prettyDate(iso) {
  const d = new Date(iso + 'T12:00');
  return `${d.toLocaleDateString('en-CA', { weekday: 'short' })} ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

// A bad id in the URL should be a 404, not a crash
function idFrom(req) {
  return ObjectId.isValid(req.params.id) ? new ObjectId(req.params.id) : null;
}

// Checks a request body against live stock. Returns an error message or null.
async function validate(body, excludeId) {
  if (!body.eventName?.trim()) return 'Give your event a name.';
  if (!body.date) return 'Pick a date.';
  if (!SLOTS.includes(body.pickup)) return 'Pick a pickup time.';
  if (!Array.isArray(body.items) || body.items.length === 0) return 'Add at least one item.';

  const items = await db.collection('items').find().toArray();
  const booked = await bookedOn(body.date, excludeId);
  for (const line of body.items) {
    const item = items.find((i) => i._id === line.itemId);
    if (!item || !(line.qty > 0)) return 'One of the items is not valid.';
    const free = item.total - (booked[item._id] || 0);
    if (line.qty > free) {
      const n = Math.max(free, 0);
      const name = item.name.split(' ').map((w) => (w === w.toUpperCase() ? w : w.toLowerCase())).join(' ');
      return `Only ${n} ${name}${n === 1 ? ' is' : 's are'} free now. Someone just booked some.`;
    }
  }
  const taken = await takenSlots(body.date, excludeId);
  if (taken[body.pickup]) return `${taken[body.pickup]} just took the ${body.pickup} pickup. Choose another time.`;
  return null;
}

function cleanBody(b) {
  return {
    faculty: String(b.faculty || 'Engineering'),
    eventName: String(b.eventName || '').trim().slice(0, 80),
    location: String(b.location || '').trim().slice(0, 120),
    date: String(b.date || ''),
    start: String(b.start || '10:00'),
    end: String(b.end || '16:00'),
    pickup: String(b.pickup || ''),
    notes: String(b.notes || '').slice(0, 1000),
    sitePlan: typeof b.sitePlan === 'string' && b.sitePlan.startsWith('data:image/') ? b.sitePlan : null,
    items: (b.items || []).map((l) => ({ itemId: String(l.itemId), qty: Math.floor(Number(l.qty)) })).filter((l) => l.qty > 0),
    shares: (b.shares || []).map((s) => ({ itemId: String(s.itemId), qty: Math.floor(Number(s.qty)), faculty: String(s.faculty) })),
  };
}

// ---------- routes ----------

const app = express();
app.use(express.json({ limit: '4mb' })); // site plans are sent as small data-URL images
app.use(express.static('public'));

// Make sure MongoDB is connected before any API route runs
app.use('/api', async (req, res, next) => {
  try { await connect(); next(); }
  catch (e) {
    console.error(e);
    res.status(503).json({ error: 'Can’t reach the database. Check MONGODB_URI and Atlas Network Access.' });
  }
});

// Everything a screen needs, in one call. Polled every few seconds.
app.get('/api/state', async (req, res) => {
  const date = req.query.date || '2027-09-09';
  const [items, booked, slots, requests, activity] = await Promise.all([
    db.collection('items').find().sort({ order: 1 }).toArray(),
    bookedOn(date),
    takenSlots(date),
    // site plans are big images, so send a yes/no flag here and the image only on request
    db.collection('requests').aggregate([
      { $addFields: { hasSitePlan: { $ne: [{ $ifNull: ['$sitePlan', null] }, null] } } },
      { $project: { sitePlan: 0 } },
      { $sort: { date: 1, start: 1 } },
    ]).toArray(),
    db.collection('activity').find().sort({ at: -1 }).limit(15).toArray(),
  ]);
  res.json({
    date,
    items: items.map((i) => ({ ...i, booked: booked[i._id] || 0 })),
    slots: SLOTS.map((time) => ({ time, takenBy: slots[time] || null })),
    requests,
    activity,
    serverTime: new Date(),
  });
});

app.get('/api/requests/:id/site-plan', async (req, res) => {
  const _id = idFrom(req);
  const r = _id && await db.collection('requests').findOne({ _id }, { projection: { sitePlan: 1 } });
  res.json({ sitePlan: r?.sitePlan || null });
});

// Send a new request for approval
app.post('/api/requests', async (req, res) => {
  const body = cleanBody(req.body);
  const error = await validate(body);
  if (error) return res.status(409).json({ error });

  const doc = { ...body, status: 'waiting', doors: [], adminNote: '', problems: [],
                timeline: { sent: new Date() }, updatedAt: new Date() };
  const { insertedId } = await db.collection('requests').insertOne(doc);
  const count = body.items.reduce((n, l) => n + l.qty, 0);
  await log(body.faculty, `${body.faculty} asked for ${count} items on ${prettyDate(body.date)}`);
  res.json({ ...doc, _id: insertedId });
});

// Edit a request (only before an admin approves it)
app.put('/api/requests/:id', async (req, res) => {
  const _id = idFrom(req);
  const existing = _id && await db.collection('requests').findOne({ _id });
  if (!existing) return res.status(404).json({ error: 'Request not found.' });
  if (!['waiting', 'change_suggested'].includes(existing.status)) {
    return res.status(409).json({ error: 'This request is already approved, so it can’t be edited.' });
  }
  const body = cleanBody(req.body);
  const error = await validate(body, _id);
  if (error) return res.status(409).json({ error });
  if (!body.sitePlan) delete body.sitePlan; // keep the old plan unless a new one was uploaded
  await db.collection('requests').updateOne({ _id }, { $set: { ...body, status: 'waiting', adminNote: '', updatedAt: new Date() } });
  await log(body.faculty, `${body.faculty} updated “${body.eventName}”`);
  res.json({ ok: true });
});

// Status changes and small edits: approve, suggest, pickup, return, cancel, report, changePickup
app.patch('/api/requests/:id', async (req, res) => {
  const _id = idFrom(req);
  const r = _id && await db.collection('requests').findOne({ _id });
  if (!r) return res.status(404).json({ error: 'Request not found.' });
  const { action, note, pickup } = req.body;
  const now = new Date();
  let set = {};
  let push = null;
  let message;

  switch (action) {
    case 'approve': {
      const others = await db.collection('requests')
        .find({ date: r.date, pickup: r.pickup, status: { $in: ACTIVE }, _id: { $ne: _id } }).toArray();
      set = { status: 'approved', 'timeline.approved': now, doors: doorsFor(r, others.flatMap((o) => o.doors || [])) };
      message = `${r.faculty}’s ${r.eventName.toLowerCase()} was approved`;
      break;
    }
    case 'suggest':
      set = { status: 'change_suggested', adminNote: String(note || '').slice(0, 300) };
      message = `Admin suggested a change to ${r.faculty}’s ${r.eventName.toLowerCase()}`;
      break;
    case 'pickup':
      set = { status: 'picked_up', 'timeline.pickedUp': now };
      message = `${r.faculty} picked up their gear from Bay C`;
      break;
    case 'return':
      set = { status: 'returned', 'timeline.returned': now };
      message = `${r.faculty} returned everything for ${r.eventName.toLowerCase()}`;
      break;
    case 'cancel':
      set = { status: 'cancelled' };
      message = `${r.faculty} cancelled ${r.eventName.toLowerCase()}. Its gear is free again`;
      break;
    case 'report':
      push = { problems: { text: String(note || '').slice(0, 500), at: now } };
      message = `${r.faculty} reported a problem with ${r.eventName.toLowerCase()}`;
      break;
    case 'changePickup': {
      if (!SLOTS.includes(pickup)) return res.status(400).json({ error: 'Pick a valid time.' });
      const taken = await takenSlots(r.date, _id);
      if (taken[pickup]) return res.status(409).json({ error: `${taken[pickup]} has ${pickup}. Try another time.` });
      set = { pickup };
      message = `${r.faculty} moved their pickup to ${pickup}`;
      break;
    }
    default:
      return res.status(400).json({ error: 'Unknown action.' });
  }

  const update = { $set: { ...set, updatedAt: now } };
  if (push) update.$push = push;
  await db.collection('requests').updateOne({ _id }, update);
  await log(action === 'report' || action === 'changePickup' || action === 'cancel' ? r.faculty : 'Admin', message);
  res.json({ ok: true });
});

// Admin: change how many of an item the kitroom owns
app.patch('/api/items/:id', async (req, res) => {
  const total = Math.max(0, Math.floor(Number(req.body.total)));
  const item = await db.collection('items').findOneAndUpdate({ _id: req.params.id }, { $set: { total } }, { returnDocument: 'after' });
  if (!item) return res.status(404).json({ error: 'Item not found.' });
  await log('Admin', `Kitroom now has ${total} ${item.name.toLowerCase()}s`);
  res.json(item);
});

app.post('/api/reset', async (req, res) => {
  await seed(db);
  res.json({ ok: true });
});

// Errors (e.g. a bad ObjectId) become a clean JSON message instead of a crash
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

// ---------- database connection ----------
// Connects on the first request and reuses the connection after that.
// This works both locally (`npm start`) and on Vercel, where the app only
// wakes up when a request arrives.

let connecting;
function connect() {
  connecting ||= (async () => {
    let uri = process.env.MONGODB_URI;
    if (!uri) {
      if (process.env.VERCEL) throw new Error('MONGODB_URI is not set. Add it in Vercel > Settings > Environment Variables, then redeploy.');
      const { MongoMemoryServer } = require('mongodb-memory-server');
      const mem = await MongoMemoryServer.create();
      uri = mem.getUri();
      console.log('No MONGODB_URI found, so using a temporary in-memory MongoDB (resets on restart).');
    }
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
    await client.connect();
    db = client.db(process.env.DB_NAME || 'kitroom');
    if ((await db.collection('items').countDocuments()) === 0) {
      await seed(db);
      console.log('Loaded demo data.');
    }
    return db;
  })().catch((e) => { connecting = null; throw e; }); // let the next request try again
  return connecting;
}

// Vercel imports the app; `npm start` runs this file directly and listens.
module.exports = app;

if (require.main === module) {
  connect().then(() => {
    app.listen(PORT, () => {
      const lan = Object.values(os.networkInterfaces()).flat().find((n) => n.family === 'IPv4' && !n.internal);
      console.log(`\nKitroom is running:\n  This computer:   http://localhost:${PORT}`);
      if (lan) console.log(`  Same Wi-Fi:      http://${lan.address}:${PORT}`);
      console.log('');
    });
  }).catch((e) => { console.error(e); process.exit(1); });
}
