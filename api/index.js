// Vercel entry point. Vercel runs every file in api/ as a serverless function,
// and vercel.json sends every /api/... request here. The whole Express app
// lives in server.js; this file just hands it to Vercel.
module.exports = require('../server.js');
