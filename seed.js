// Demo data. The numbers are chosen so Thu Sept 9, 2027 matches the Figma:
// 22 of 40 tables free, 120 of 200 chairs, 2 of 6 BBQs, and so on.
//
// Run `npm run seed` to wipe and reload, or press "Reset demo" in the Admin view.

const ITEMS = [
  { _id: 'table',     name: 'Folding table',  category: 'Tables and seating', total: 40 },
  { _id: 'chair',     name: 'Folding chair',  category: 'Tables and seating', total: 200 },
  { _id: 'bbq',       name: 'Propane BBQ',    category: 'Cooking',            total: 6 },
  { _id: 'scaffold',  name: 'Scaffold section', category: 'Structures',       total: 8 },
  { _id: 'speaker',   name: 'PA speaker',     category: 'Sound and power',    total: 5 },
  { _id: 'cone',      name: 'Traffic cone',   category: 'Traffic',            total: 60 },
  { _id: 'tent',      name: 'Pop-up tent',    category: 'Structures',         total: 12 },
  { _id: 'cord',      name: 'Extension cord', category: 'Sound and power',    total: 30 },
  { _id: 'megaphone', name: 'Megaphone',      category: 'Sound and power',    total: 10 },
];

const minutesAgo = (m) => new Date(Date.now() - m * 60000);

function request(r) {
  return {
    location: '',
    notes: '',
    sitePlan: null,
    shares: [],
    doors: [],
    adminNote: '',
    problems: [],
    timeline: { sent: minutesAgo(60 * 26) },
    updatedAt: new Date(),
    ...r,
  };
}

const REQUESTS = [
  // Other faculties on Thu Sept 9 (these are what make the counts go down)
  request({
    faculty: 'Nursing', eventName: 'Night market', location: 'Agnes Benidickson Field',
    date: '2027-09-09', start: '17:00', end: '21:00', pickup: '8:30', status: 'approved',
    doors: ['C4', 'C5'], timeline: { sent: minutesAgo(60 * 30), approved: minutesAgo(60 * 20) },
    items: [{ itemId: 'table', qty: 8 }, { itemId: 'chair', qty: 40 }, { itemId: 'bbq', qty: 2 },
            { itemId: 'cone', qty: 12 }, { itemId: 'cord', qty: 6 }, { itemId: 'speaker', qty: 1 }],
  }),
  request({
    faculty: 'Commerce', eventName: 'Club fair', location: 'University Ave',
    date: '2027-09-09', start: '11:00', end: '15:00', pickup: '10:00', status: 'waiting',
    items: [{ itemId: 'table', qty: 10 }, { itemId: 'chair', qty: 40 }, { itemId: 'bbq', qty: 2 },
            { itemId: 'scaffold', qty: 4 }, { itemId: 'speaker', qty: 3 }, { itemId: 'tent', qty: 7 },
            { itemId: 'cord', qty: 6 }, { itemId: 'megaphone', qty: 3 }],
  }),

  // Engineering's own history (the "My requests" list)
  request({
    faculty: 'Engineering', eventName: 'Coverall painting', location: 'Beamish-Munro Hall courtyard',
    date: '2027-09-10', start: '13:00', end: '17:00', pickup: '9:30', status: 'waiting',
    items: [{ itemId: 'table', qty: 6 }, { itemId: 'tent', qty: 2 }, { itemId: 'cone', qty: 10 }],
  }),
  request({
    faculty: 'Engineering', eventName: 'Campus scavenger hunt', location: 'Main campus',
    date: '2027-09-08', start: '09:00', end: '15:00', pickup: '8:30', status: 'change_suggested',
    adminNote: 'Can you pick up at 8:00 instead? Arts & Science loads at 8:30 next door.',
    items: [{ itemId: 'megaphone', qty: 4 }, { itemId: 'cone', qty: 20 }],
  }),
  request({
    faculty: 'Engineering', eventName: 'Leader training', location: 'Grant Hall',
    date: '2027-08-28', start: '09:00', end: '16:00', pickup: '8:00', status: 'returned',
    doors: ['C1'],
    timeline: { sent: minutesAgo(60 * 24 * 20), approved: minutesAgo(60 * 24 * 19),
                pickedUp: minutesAgo(60 * 24 * 18), returned: minutesAgo(60 * 24 * 18 - 480) },
    items: [{ itemId: 'chair', qty: 30 }, { itemId: 'speaker', qty: 1 }],
  }),
];

const ACTIVITY = [
  { faculty: 'Commerce', text: 'Commerce asked for 7 pop-up tents on Thu Sept 9', at: minutesAgo(90) },
  { faculty: 'Admin', text: 'Nursing’s night market was approved', at: minutesAgo(60 * 20) },
];

async function seed(db) {
  await Promise.all(['items', 'requests', 'activity'].map((c) => db.collection(c).deleteMany({})));
  await db.collection('items').insertMany(ITEMS.map((item, order) => ({ ...item, order })));
  await db.collection('requests').insertMany(REQUESTS);
  await db.collection('activity').insertMany(ACTIVITY);
}

module.exports = { seed };

// `node seed.js --reset` loads the demo data into MONGODB_URI.
if (require.main === module) {
  try { process.loadEnvFile(); } catch {}
  const { MongoClient } = require('mongodb');
  if (!process.env.MONGODB_URI) {
    console.log('No MONGODB_URI set. The in-memory database seeds itself on `npm start`.');
    process.exit(0);
  }
  const client = new MongoClient(process.env.MONGODB_URI);
  client.connect()
    .then(() => seed(client.db(process.env.DB_NAME || 'kitroom')))
    .then(() => { console.log('Seeded.'); return client.close(); })
    .catch((e) => { console.error(e); process.exit(1); });
}
