// Sideline Sheet: the only code that talks to NEAR AI Cloud.
// Used by Vercel (api/analyze.js, api/status.js) and by the local server (server.js).
//
// Privacy rules:
//   * The browser removes home address, insurance ID, and fee waiver before sending.
//     This file also accepts only the seven fields below, so nothing else can slip through.
//   * The API key comes from an environment variable and never reaches the browser.
//   * Nothing is saved, and child data is never written to the logs.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MODEL = process.env.NEAR_MODEL || 'Qwen/Qwen3.6-35B-A3B-FP8';
const BASE_URL = (process.env.NEAR_BASE_URL || 'https://cloud-api.near.ai/v1').replace(/\/+$/, '');
const TIMEOUT_MS = Number(process.env.NEAR_TIMEOUT_MS || 55000); // stays under Vercel's 60 second limit
const MAX_FIELD = 2000; // characters per field, so one bad row can't send a huge request

let PROMPT = null;
function prompt() {
  if (PROMPT) return PROMPT;
  const spots = [path.join(process.cwd(), 'prompt.md'), path.join(__dirname, '..', 'prompt.md')];
  for (const p of spots) {
    try { PROMPT = fs.readFileSync(p, 'utf8'); return PROMPT; } catch (e) { /* try the next spot */ }
  }
  throw new Error('prompt.md is missing next to the app.');
}

// ---------- access code ----------
function codeRequired() { return Boolean(process.env.ACCESS_CODE); }
function codeOk(given) {
  const want = process.env.ACCESS_CODE;
  if (!want) return true;
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- model call ----------
async function chat(messages) {
  const key = process.env.NEAR_API_KEY;
  if (!key) throw new Error('NEAR_API_KEY is not set on the server.');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(BASE_URL + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      // max_tokens covers the model's hidden "thinking" plus the JSON answer.
      body: JSON.stringify({ model: MODEL, messages, max_tokens: 8000 }),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let j;
    try { j = JSON.parse(text); } catch (e) { throw new Error('Unexpected reply from NEAR AI Cloud (' + res.status + ').'); }
    if (!res.ok) throw new Error('NEAR AI Cloud error ' + res.status + ': ' + ((j.error && j.error.message) || 'no details'));
    return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('NEAR AI Cloud took too long to answer.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function extractJSON(text) {
  const clean = String(text).replace(/```(?:json)?/g, '');
  const s = clean.indexOf('{');
  const e = clean.lastIndexOf('}');
  if (s === -1 || e <= s) throw new Error('The AI reply had no JSON in it.');
  return JSON.parse(clean.slice(s, e + 1));
}

// ---------- flags (same rules as the original app) ----------
const SECTIONS = ['allergies', 'medical', 'emergency contacts', 'may pick up', 'may not pick up'];
function flagsFor(kid, result) {
  const flags = [];
  const add = (type, issue, exact, section) => flags.push({
    type, issue, exact_words: exact,
    section: SECTIONS.includes(String(section || '').toLowerCase()) ? String(section).toLowerCase() : null,
  });
  if (!Array.isArray(result.allergies) || !Array.isArray(result.may_pick_up) ||
      !Array.isArray(result.may_not_pick_up) || !Array.isArray(result.needs_review)) {
    add('shape', 'Check this child again before approving.', '', null);
  }
  // Blank fields always get a flag. They never quietly become "none".
  if (kid.medical === '') add('blank', 'Ask the family about allergies and medicines.', '', 'allergies');
  if (kid.pickup === '') add('blank', 'Ask who may pick this child up.', '', 'may pick up');
  for (const r of (result.needs_review || [])) {
    const act = (r && (r.action || r.issue)) || 'Confirm this with the family.';
    const ex = (r && r.exact_words) || '';
    const blankDup = (!ex && /blank/i.test(act)) ||
      (kid.medical === '' && /allerg|medical/i.test(act)) ||
      (kid.pickup === '' && /pick\s?up|release/i.test(act));
    if (!blankDup) add('review', act, ex, r && r.section);
  }
  // Safety net: the AI sometimes lists "grandma" or "our neighbor" as allowed to pick up
  // without flagging the missing name. This rule always catches it, whatever the AI does.
  for (const p of (Array.isArray(result.may_pick_up) ? result.may_pick_up : [])) {
    const label = unnamedRelation(p && p.name);
    if (!label) continue;
    const exact = String((p && p.exact_words) || '');
    const want = 'Get ' + label.text + "'s full name and phone number.";
    // Find a flag the AI already raised about this same person.
    const same = flags.find((f) => {
      const issue = String(f.issue || '');
      const fe = String(f.exact_words || '');
      if (label.re.test(issue)) return true;
      // A flag that names someone else ("Get Jess's phone number.") is never this person's.
      if (/\s\p{Lu}/u.test(issue.replace(/^\s*\S+/, ''))) return false;
      return fe && exact && label.re.test(fe) &&
        (exact.toLowerCase().includes(fe.toLowerCase()) || fe.toLowerCase().includes(exact.toLowerCase()));
    });
    if (!same) add('review', want, exact, 'may pick up');
    // The AI asked only for a phone number: upgrade that flag instead of adding a second checkbox.
    else if (!/\bnames?\b/i.test(String(same.issue || ''))) { same.issue = want; same.section = 'may pick up'; }
  }
  // Safety net: the family wrote pickup notes, but the AI listed nobody who may pick up.
  // Without this, the coach sheet would show no one allowed to take the child home.
  if (kid.pickup !== '' && Array.isArray(result.may_pick_up) && result.may_pick_up.length === 0) {
    const asked = flags.some((f) => f.section === 'may pick up' || /pick\s?up|release/i.test(String(f.issue || '')));
    if (!asked) add('review', 'List who may pick this child up. The AI found no one in the pickup notes.', kid.pickup, 'may pick up');
  }
  return flags;
}

// Relationship words that need a real name before a coach can release a child.
// Parents are left out: their names almost always sit in the emergency contacts.
const RELATIONS = [
  ['grand', /\b(grand(ma|mother|pa|father|parents?)|granny|nana|abuel[oa]s?|abuelit[oa])\b/i],
  ['aunt', /\b(aunt(ie)?|t[ií]a)\b/i],
  ['uncle', /\b(uncle|t[ií]o)\b/i],
  ['neighbo', /\b(neighbou?r|vecin[oa])\b/i],
  ['sitter', /\b(baby ?sitter|sitter|nanny|ni[ñn]era)\b/i],
  ['cousin', /\b(cousin|prim[oa])\b/i],
  ['sister', /\b(sister|step ?sister|herman[oa])\b/i],
  ['brother', /\b(brother|step ?brother)\b/i],
  ['friend', /\b(family friend|friend|amig[oa])\b/i],
];
const FILLER = /\b(his|her|their|our|my|the|a|su|sus|el|la|los|las|usually|sometimes|only|also|or|and|y|o|de|del)\b/gi;
// Parent words don't count as a name either, so "Mamá o abuela" still gets flagged.
const PARENTS = /(?<![\p{L}])(mom|mommy|mother|mum|mama|mamá|madre|dad|daddy|father|papa|papá|padre|parents?)(?![\p{L}])/giu;
const ENGLISH = { abuela: 'grandmother', abuelita: 'grandmother', abuelo: 'grandfather', abuelito: 'grandfather',
  abuelos: 'grandparents', abuelas: 'grandmothers', tia: 'aunt', 'tía': 'aunt', tio: 'uncle', 'tío': 'uncle',
  vecino: 'neighbor', vecina: 'neighbor', 'niñera': 'babysitter', ninera: 'babysitter', primo: 'cousin', prima: 'cousin',
  hermano: 'brother', hermana: 'sister', amigo: 'friend', amiga: 'friend', neighbour: 'neighbor' };

function unnamedRelation(name) {
  const n = String(name || '').trim();
  if (!n) return null;
  const hit = RELATIONS.find(([, re]) => re.test(n));
  if (!hit) return null;
  // Strip the relationship words, filler words, and anything in parentheses.
  // Possessives like "Ollie's grandma" name the child, not the adult.
  let rest = n.replace(/\([^)]*\)/g, ' ').replace(/\p{L}+['’]s(?=\s|$)/gu, ' ');
  for (const [, re] of RELATIONS) rest = rest.replace(new RegExp(re.source, 'gi'), ' ');
  rest = rest.replace(PARENTS, ' ').replace(FILLER, ' ').replace(/[^\p{L}\s'-]/gu, ' ').trim();
  if (/\p{L}{2,}/u.test(rest)) return null; // a real name is left over, e.g. "neighbor Jess"
  const word = n.match(hit[1])[0].toLowerCase();
  return { root: hit[0], re: new RegExp(hit[1].source, 'i'), text: ENGLISH[word] || word };
}

function cleanKid(input) {
  const k = input || {};
  const f = (v) => String(v == null ? '' : v).trim().slice(0, MAX_FIELD);
  return { name: f(k.name), age: f(k.age), team: f(k.team), coach: f(k.coach), medical: f(k.medical), contacts: f(k.contacts), pickup: f(k.pickup) };
}

async function analyzeKid(input) {
  const kid = cleanKid(input);
  if (!kid.name) throw new Error('Missing child name.');
  const messages = [
    { role: 'system', content: prompt() },
    { role: 'user', content: JSON.stringify({
      child_name: kid.name, age: kid.age, team: kid.team, coach: kid.coach,
      allergies_and_medical_notes: kid.medical, emergency_contacts: kid.contacts, pickup_notes: kid.pickup,
    }) },
  ];
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const analysis = extractJSON(await chat(messages));
      return { analysis, flags: flagsFor(kid, analysis) };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// ---------- HTTP handlers (Vercel style: (req, res)) ----------
async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 100000) throw new Error('Request too large.'); }
  return JSON.parse(raw || '{}');
}
function sendJSON(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

async function analyzeHandler(req, res) {
  if (req.method !== 'POST') return sendJSON(res, 405, { error: 'Use POST.' });
  if (!codeOk(req.headers['x-access-code'])) return sendJSON(res, 401, { error: 'Wrong or missing access code.' });
  try {
    const body = await readBody(req);
    const out = await analyzeKid(body.kid);
    return sendJSON(res, 200, out);
  } catch (e) {
    // Log only the error message, never the child's details.
    console.error('analyze failed:', e.message);
    return sendJSON(res, 502, { error: String(e.message || e) });
  }
}

// ---------- self-check ----------
// Runs the code safety rules on made-up children (no AI call, no real data), so anyone
// can confirm on the live site that the rules are deployed and working: GET /api/status.
function selfCheck() {
  const ex = 'Solo su mamá o su abuela.';
  const r = (o) => Object.assign({ allergies: [], may_pick_up: [], may_not_pick_up: [], needs_review: [] }, o);
  const issues = (kid, res) => flagsFor(kid, res).map((f) => f.issue);
  const cases = {
    unnamed_relative_flagged: () => issues({ medical: 'x', pickup: ex }, r({ may_pick_up: [{ name: 'Grandma', exact_words: ex }] }))
      .includes("Get grandma's full name and phone number."),
    phone_only_flag_upgraded_not_doubled: () => {
      const out = issues({ medical: 'x', pickup: ex }, r({ may_pick_up: [{ name: 'Grandmother', exact_words: ex }],
        needs_review: [{ action: "Get grandmother's phone number.", exact_words: 'su abuela', section: 'may pick up' }] }));
      return out.length === 1 && out[0] === "Get grandmother's full name and phone number.";
    },
    other_persons_flag_kept: () => issues({ medical: 'x', pickup: 'grandma or our neighbor Jess' }, r({
      may_pick_up: [{ name: 'grandma', exact_words: 'grandma or our neighbor Jess' }, { name: 'Jess', exact_words: 'grandma or our neighbor Jess' }],
      needs_review: [{ action: "Get Jess's phone number.", exact_words: 'grandma or our neighbor Jess', section: 'may pick up' }] })).length === 2,
    empty_pickup_list_flagged: () => issues({ medical: 'x', pickup: 'Mom or Dad only' }, r({}))
      .some((i) => /found no one/.test(i)),
    named_parents_not_flagged: () => issues({ medical: 'x', pickup: 'Mom or Dad only' },
      r({ may_pick_up: [{ name: 'Deepa Nair (mom)', exact_words: 'Mom' }, { name: 'Dad', exact_words: 'Dad' }] })).length === 0,
  };
  const failed = Object.keys(cases).filter((k) => { try { return !cases[k](); } catch (e) { return true; } });
  return { passed: Object.keys(cases).length - failed.length, failed };
}

function statusHandler(req, res) {
  sendJSON(res, 200, {
    codeRequired: codeRequired(),
    codeOk: codeOk(req.headers['x-access-code']),
    keySet: Boolean(process.env.NEAR_API_KEY),
    model: MODEL,
    safetyRules: selfCheck(),
  });
}

module.exports = { analyzeHandler, statusHandler, analyzeKid, flagsFor, unnamedRelation, selfCheck };
