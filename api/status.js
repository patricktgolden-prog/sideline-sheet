// Vercel function: GET /api/status  (is the AI set up, is an access code needed)
module.exports = require('../lib/analyze').statusHandler;
