// POST /api/feedback: turns in-app and website feedback into a GitHub issue.
// Contract: see README.md. The GitHub token lives only in this function's
// environment; no app carries a secret.

const MAX_TITLE = 200;
const MAX_BODY = 10000;
const MAX_VERSION = 100;
const DEFAULT_RATE_LIMIT = 5; // reports per address...
const RATE_WINDOW_MS = 10 * 60 * 1000; // ...in 10 minutes (per warm instance)

const hits = new Map(); // address -> timestamps of recent reports

function allowedOrigins() {
  return (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

function setCors(req, res) {
  const origin = req.headers.origin;
  if (!origin || !allowedOrigins().includes(origin)) return false;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Vary', 'Origin');
  return true;
}

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function clientAddress(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim();
  return req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
}

// RATE_LIMIT_PER_ADDRESS overrides the default; 0 turns the limit off. Off
// when the function sits behind brain1lab.com's forwarding, which replaces
// every caller's address with its own: there the site's Firewall rule limits
// each address instead.
function rateLimit() {
  const raw = process.env.RATE_LIMIT_PER_ADDRESS;
  if (raw === undefined || raw.trim() === '') return DEFAULT_RATE_LIMIT;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_RATE_LIMIT;
}

function rateLimited(address) {
  const limit = rateLimit();
  if (limit === 0) return false;
  const now = Date.now();
  const recent = (hits.get(address) || []).filter((t) => now - t < RATE_WINDOW_MS);
  recent.push(now);
  hits.set(address, recent);
  if (hits.size > 10000) {
    for (const [key, times] of hits) {
      if (times.every((t) => now - t >= RATE_WINDOW_MS)) hits.delete(key);
    }
  }
  return recent.length > limit;
}

// "@name" gets a zero-width space after the "@" so a report cannot notify
// anyone; an "@" inside a word (an email address) is left alone.
function defuseMentions(text) {
  return text.replace(/(^|[^A-Za-z0-9_.+-])@(?=[A-Za-z0-9])/g, '$1@​');
}

function clean(value, max) {
  if (typeof value !== 'string') return '';
  return defuseMentions(value.trim().slice(0, max));
}

async function readJson(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return JSON.parse(req.body);
    if (Buffer.isBuffer(req.body)) return JSON.parse(req.body.toString('utf8'));
    return req.body;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

export default async function handler(req, res) {
  const cors = setCors(req, res);

  if (req.method === 'OPTIONS' && cors) {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'POST') {
    return send(res, 405, { error: 'Method not allowed' });
  }
  if (rateLimited(clientAddress(req))) {
    return send(res, 429, { error: 'Too many reports. Please try again later.' });
  }

  let input;
  try {
    input = await readJson(req);
  } catch {
    input = null;
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) input = {};

  const title = clean(input.title, MAX_TITLE);
  const body = clean(input.body, MAX_BODY);
  if (!title || !body) {
    return send(res, 400, { error: 'Title and body are required' });
  }
  const version = clean(input.version, MAX_VERSION) || '?';
  const label = input.type === 'feature' ? 'enhancement' : 'bug';

  try {
    const response = await fetch(`https://api.github.com/repos/${process.env.FEEDBACK_REPO}/issues`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
        'Content-Type': 'application/json',
        'User-Agent': 'm1nd-feedback',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({
        title,
        body: `${body}\n\n---\n_M1ND v${version}_`,
        labels: [label],
      }),
    });
    if (!response.ok) {
      console.error('GitHub refused the issue:', response.status, await response.text());
      return send(res, 502, { error: 'Failed to create issue' });
    }
    const issue = await response.json();
    return send(res, 200, { ok: true, url: issue.html_url });
  } catch (error) {
    console.error('GitHub could not be reached:', error);
    return send(res, 502, { error: 'Failed to create issue' });
  }
}
