// Vercel function: POST /api/analyze  (one child per request)
module.exports = require('../lib/analyze').analyzeHandler;
