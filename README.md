# Kitroom

A working demo for booking AMS event equipment. Faculty reps pick a date, see what's free, build a request, and choose a pickup slot. The kitroom admin approves requests and hands out doors. MongoDB stores everything, and every open page checks for changes every 3 seconds. When one faculty books 30 cones, every other screen shows the new count without a refresh.

## Run it

```bash
npm install
npm start
```

Open http://localhost:3000. The terminal also prints a "Same Wi-Fi" address that other people on your network can open.

If you don't set up a database, an in-memory MongoDB starts automatically. It works fine for a demo, but it resets whenever the server restarts.

## Use a real MongoDB (so data sticks and anyone can join)

1. Create a free cluster at [MongoDB Atlas](https://www.mongodb.com/atlas) and copy its connection string.
2. Copy `.env.example` to `.env` and paste the string in as `MONGODB_URI`.
3. Run `npm start`. The demo data loads the first time. Run `npm run seed` later to reset it, or use **Reset demo data** in the Admin view.

## Try this

- Open two windows: a normal one and a private one, or two different browsers. Use the dropdown at the top right (**Engineering rep**) to make one of them Nursing or Computing.
- Book something in one window and watch the counts change in the other. A "Live" toast also pops up.
- Engineering starts with the picnic request from the design. On **Review request**, the yellow card offers to hand your BBQs straight to Nursing after your event. Ticking it frees two for other faculties.
- Two faculties can't book the same pickup slot. If someone grabs your slot while you're deciding, you're told and asked to choose another.
- In **Admin view**, approve the picnic. Over in **My requests**, the timeline moves forward and doors C1 to C3 turn yellow. You can also mark it picked up and then returned, suggest a change, or change how much stock the kitroom owns.

## How the code is laid out

| File | What it does |
| --- | --- |
| `server.js` | Express API plus the MongoDB connection. All availability rules live here. |
| `api/index.js` + `vercel.json` | Vercel hookup: runs `server.js` as a serverless function for every `/api/...` request. Set `MONGODB_URI` in Vercel's Environment Variables. |
| `seed.js` | Demo data. The Sept 9 numbers match the Figma. |
| `public/index.html` | Page shell: header, nav, footer. |
| `public/app.js` | The whole front end: state, views, click handlers, and the 3-second polling. |
| `public/styles.css` | AMS brand styling: tri-colour, Open Sans, parallelograms. |
| `public/icons.js` | Line drawings that stand in for item photos, plus the Bay C picture. |

**MongoDB collections**

- `items`: what the kitroom owns (`_id`, `name`, `category`, `total`).
- `requests`: one per event: items, date, times, pickup slot, status (`waiting`, `approved`, `change_suggested`, `picked_up`, `returned`, `cancelled`), doors, timeline.
- `activity`: a short log that feeds the live toasts and the admin feed.

"Free" is never stored. It's always worked out as `total − items in active requests that day`. That keeps the counts correct with no syncing to get wrong.

**API**

- `GET /api/state?date=YYYY-MM-DD`: items with booked counts, pickup slots, requests and recent activity. The page polls this.
- `POST /api/requests`: send a request. Returns 409 if stock or the slot was just taken.
- `PUT /api/requests/:id`: edit a request before it's approved.
- `PATCH /api/requests/:id`: `{ action: approve | suggest | pickup | return | cancel | report | changePickup }`.
- `PATCH /api/items/:id`: `{ total }`, to change stock.
- `POST /api/reset`: reload the demo data.

## Before this goes beyond a demo

- **Sign-in.** Anyone can currently choose to be any faculty or the admin. Add real accounts, for example Queen's SSO.
- **Logo and photos.** Put the official all-white AMS logo at `public/ams-logo-white.png` and it replaces the placeholder automatically. To use real item photos, add a `photo` URL to an item in `seed.js`.
- **Instant updates.** Polling every 3 seconds is simple and works anywhere. For instant pushes, switch to MongoDB Change Streams plus Server-Sent Events. Change Streams need Atlas or another replica set.
- **Two people booking at the same moment.** The server checks stock right before saving. That's plenty for a demo, but under heavy use two requests could both pass the check. A MongoDB transaction would close that gap.
