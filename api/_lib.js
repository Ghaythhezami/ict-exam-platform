// Shared logic for the results API (Vercel serverless functions + Neon Postgres).
const crypto = require('crypto');
const { Pool } = require('pg');

const TEACHER_CODE = String(process.env.TEACHER_CODE || '7724');
const CLASSES = { 8: ['8A', '8B'], 9: ['9A', '9B', '9C'], 10: ['10A', '10B'], 11: ['11A', '11B'], 12: ['12A', '12B'] };

// ---- the same signature the pages use ----
const h = s => { let x = 2166136261; for (const c of String(s)) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619) } return x >>> 0 };
const rSig = a => h(a.join('|') + '|ictres').toString(36).slice(-4);
const encName = n => [...String(n)].map(c => c.codePointAt(0).toString(36).padStart(4, '0')).join('');
const decName = s => { let o = ''; for (let i = 0; i + 4 <= s.length; i += 4) o += String.fromCodePoint(parseInt(s.slice(i, i + 4), 36)); return o };
const resId = r => (r.ex + '-' + r.cls + '-' + encName(r.name.trim().toLowerCase())).slice(0, 190);
const to20 = total => Math.round(total / 16 * 2000) / 100;

function parseHash(grade, t) {
  const p = String(t || '').replace(/^r-/, '').split('-'); if (p.length !== 12) return null;
  const f = p.slice(0, 11); if (rSig(f) !== p[11]) return null;
  const n = f.slice(1, 9).map(Number); if (!/^[AB]$/.test(f[0]) || n.some(v => !Number.isInteger(v) || v < 0 || v > 999)) return null;
  const cls = (CLASSES[grade] || []).find(c => c.toLowerCase() === f[9]); if (!cls) return null;
  const name = decName(f[10]).trim().replace(/\s+/g, ' ').slice(0, 60); if (!name) return null;
  const r = { ex: f[0], total: n[0], sm: n[1], st: n[2], so: n[3], sp: n[4], exits: n[5], away: n[6], fast: n[7], cls, name };
  if (r.total > 16 || r.sm > 5 || r.st > 4 || r.so > 3 || r.sp > 4) return null;
  return r;
}
function cleanRow(grade, b) {
  const cls = (CLASSES[grade] || []).find(c => c === b.cls); const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (!cls || !name || !/^[ABO]$/.test(b.ex)) return null;
  const num = (v, max) => (v === '' || v === null || v === undefined) ? null : (Number.isInteger(+v) && +v >= 0 && +v <= max ? +v : NaN);
  const r = { ex: b.ex, cls, name, total: num(b.total, 16), sm: num(b.sm, 5), st: num(b.st, 4), so: num(b.so, 3), sp: num(b.sp, 4), exits: num(b.exits, 999), away: num(b.away, 999), fast: num(b.fast, 999) };
  if (Object.values(r).some(v => Number.isNaN(v)) || r.total === null) return null;
  return r;
}

// ---- database ----
let pool = null, ready = null;
function setPool(p) { pool = p; ready = null }
function db() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000 });
  }
  if (!ready) ready = migrate(pool).catch(e => { ready = null; throw e });
  return ready.then(() => pool);
}
async function migrate(p) {
  await p.query(`CREATE TABLE IF NOT EXISTS results (
    id text PRIMARY KEY, grade int NOT NULL, ex char(1) NOT NULL, cls text NOT NULL, name text NOT NULL,
    total real, sm real, st real, so real, sp real, exits int, away int, fast int, src text,
    edited boolean NOT NULL DEFAULT false, saved_at timestamptz NOT NULL DEFAULT now())`);
  await p.query('ALTER TABLE results ADD COLUMN IF NOT EXISTS edited boolean NOT NULL DEFAULT false');
  await p.query('CREATE INDEX IF NOT EXISTS results_grade ON results (grade, saved_at DESC)');
  await p.query(`CREATE TABLE IF NOT EXISTS push_subs (
    endpoint text PRIMARY KEY, p256dh text NOT NULL, auth text NOT NULL, code_tag text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(), last_ok_at timestamptz)`);
}

const isTeacher = req => String(req.headers['x-teacher-code'] || '') === TEACHER_CODE;
const gradeOf = v => { const g = parseInt(v, 10); return CLASSES[g] ? g : null };
const send = (res, code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)) };
const body = req => { const b = req.body; if (!b) return {}; if (typeof b === 'string') { try { return JSON.parse(b) } catch (e) { return {} } } return b };
const fmt = d => new Date(d).toLocaleString('en-GB', { timeZone: process.env.TZ_DISPLAY || 'Asia/Riyadh' });

async function login(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method' });
  send(res, 200, { ok: String(body(req).code || '') === TEACHER_CODE });
}

// A resubmission with the same marks changes nothing (so retries never send a second notification),
// and a mark the teacher edited is never overwritten. A row comes back only when something was saved.
const UPSERT = `INSERT INTO results (id, grade, ex, cls, name, total, sm, st, so, sp, exits, away, fast, src, saved_at)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now())
  ON CONFLICT (id) DO UPDATE SET total=EXCLUDED.total, sm=EXCLUDED.sm, st=EXCLUDED.st, so=EXCLUDED.so, sp=EXCLUDED.sp,
    exits=EXCLUDED.exits, away=EXCLUDED.away, fast=EXCLUDED.fast, src=EXCLUDED.src, saved_at=now()
  WHERE results.edited = false
    AND (results.total, results.sm, results.st, results.so, results.sp, results.exits, results.away, results.fast)
        IS DISTINCT FROM (EXCLUDED.total, EXCLUDED.sm, EXCLUDED.st, EXCLUDED.so, EXCLUDED.sp, EXCLUDED.exits, EXCLUDED.away, EXCLUDED.fast)
  RETURNING (xmax = 0) AS inserted, saved_at`;

async function results(req, res) {
  try {
    if (req.method === 'POST') {
      const b = body(req); const g = gradeOf(b.grade); if (!g) return send(res, 400, { error: 'grade' });
      let r, src;
      if (b.hash) { r = parseHash(g, b.hash); src = 'auto' }
      else if (isTeacher(req)) { r = cleanRow(g, b.row || {}); src = 'code' }
      else return send(res, 401, { error: 'teacher_code' });
      if (!r) return send(res, 400, { error: 'invalid_result' });
      // The official exam (/exam/N/) and the revision practice exams (/revision/N/) both sign their result as exam "A".
      // The official one is stored as "O", so a later practice exam can never overwrite the official mark.
      if (b.kind === 'official' && r.ex === 'A') r.ex = 'O';
      const p = await db(); const id = g + '|' + resId(r);
      const { rows } = await p.query(UPSERT, [id, g, r.ex, r.cls, r.name, r.total, r.sm, r.st, r.so, r.sp, r.exits, r.away, r.fast, src]);
      const saved = rows[0];
      if (saved && src === 'auto' && r.ex === 'O') {
        await notifySafely(p, {
          type: 'result', id, name: r.name, grade: g, cls: r.cls, total20: to20(r.total), sm: r.sm, st: r.st, so: r.so, sp: r.sp,
          exits: r.exits, away: r.away, fast: r.fast, ts: new Date(saved.saved_at).getTime(), again: !saved.inserted
        });
      }
      return send(res, 200, { ok: true, id, changed: !!saved });
    }
    if (req.method === 'GET') {
      if (!isTeacher(req)) return send(res, 401, { error: 'teacher_code' });
      const all = String(req.query.grade) === 'all'; const g = gradeOf(req.query.grade);
      if (!all && !g) return send(res, 400, { error: 'grade' });
      const p = await db();
      const { rows } = all ? await p.query('SELECT * FROM results ORDER BY saved_at DESC LIMIT 5000')
                           : await p.query('SELECT * FROM results WHERE grade=$1 ORDER BY saved_at DESC', [g]);
      return send(res, 200, rows.map(x => ({ id: x.id, grade: x.grade, ex: x.ex, cls: x.cls, name: x.name, total: x.total, sm: x.sm, st: x.st, so: x.so, sp: x.sp, exits: x.exits, away: x.away, fast: x.fast, src: x.src, edited: !!x.edited, total20: to20(x.total), at: fmt(x.saved_at), ts: new Date(x.saved_at).getTime() })));
    }
    if (req.method === 'PATCH') {
      if (!isTeacher(req)) return send(res, 401, { error: 'teacher_code' });
      const id = String(req.query.id || ''); if (!id) return send(res, 400, { error: 'id' });
      const b = body(req); const MAX = { sm: 5, st: 4, so: 3, sp: 4 }; const v = {};
      for (const k of Object.keys(MAX)) {
        const x = Number(b[k]);
        if (!Number.isFinite(x) || x < 0 || x > MAX[k] || Math.round(x * 4) !== x * 4) return send(res, 400, { error: 'invalid_mark', field: k });
        v[k] = x;
      }
      const total = v.sm + v.st + v.so + v.sp;
      const p = await db();
      const r = await p.query('UPDATE results SET sm=$2, st=$3, so=$4, sp=$5, total=$6, edited=true WHERE id=$1', [id, v.sm, v.st, v.so, v.sp, total]);
      if (!r.rowCount) return send(res, 404, { error: 'not_found' });
      return send(res, 200, { ok: true, total, total20: to20(total) });
    }
    if (req.method === 'DELETE') {
      if (!isTeacher(req)) return send(res, 401, { error: 'teacher_code' });
      const id = String(req.query.id || ''); if (!id) return send(res, 400, { error: 'id' });
      const p = await db(); await p.query('DELETE FROM results WHERE id=$1', [id]);
      return send(res, 200, { ok: true });
    }
    send(res, 405, { error: 'method' });
  } catch (e) { console.error(e); send(res, 500, { error: 'server', detail: String(e.message || e).slice(0, 200) }) }
}

async function health(req, res) {
  try { const p = await db(); await p.query('SELECT 1'); send(res, 200, { ok: true }) } catch (e) { send(res, 500, { ok: false, error: String(e.message || e).slice(0, 200) }) }
}

// ---- push notifications to the teacher's devices (Web Push with VAPID keys) ----
// Only VAPID_PRIVATE_KEY is required: the public key is derived from it. VAPID_PUBLIC_KEY, if set, must match.
function vapid() {
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  if (!privateKey) return { error: 'VAPID_PRIVATE_KEY is not set in Vercel' };
  let publicKey;
  try {
    const raw = Buffer.from(privateKey, 'base64url'); if (raw.length !== 32) throw new Error('length');
    const ecdh = crypto.createECDH('prime256v1'); ecdh.setPrivateKey(raw); publicKey = ecdh.getPublicKey().toString('base64url');
  } catch (e) { return { error: 'VAPID_PRIVATE_KEY is not a valid VAPID private key' } }
  const given = String(process.env.VAPID_PUBLIC_KEY || '').trim().replace(/=+$/, '');
  if (given && given !== publicKey) return { error: 'VAPID_PUBLIC_KEY does not match VAPID_PRIVATE_KEY' };
  return { publicKey, privateKey, subject: vapidSubject() };
}
// Push services want a contact URL. "mailto: you@x.com" (with a space) is rejected by Apple, so spaces are removed.
function vapidSubject() {
  const s = String(process.env.VAPID_SUBJECT || '').replace(/\s+/g, '');
  if (/^mailto:[^@]+@[^@]+$/i.test(s) || /^https:\/\/[^/]+/i.test(s)) return s;
  if (/^[^@:/]+@[^@]+$/.test(s)) return 'mailto:' + s;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  return host ? 'https://' + host : 'https://example.com';
}
// Devices are linked to the current teacher code: changing TEACHER_CODE in Vercel stops notifications to every device.
const codeTag = () => crypto.createHash('sha256').update('ict-push|' + TEACHER_CODE).digest('base64url').slice(0, 22);

function cleanSub(s) {
  if (!s || typeof s !== 'object') return null;
  const endpoint = String(s.endpoint || ''); const k = s.keys || {};
  const p256dh = String(k.p256dh || ''), auth = String(k.auth || '');
  let u; try { u = new URL(endpoint) } catch (e) { return null }
  if (u.protocol !== 'https:' || endpoint.length > 1000 || /^(localhost|[\d.]+|\[.*\])$/i.test(u.hostname)) return null;
  if (!/^[A-Za-z0-9_\-+/]{80,100}={0,2}$/.test(p256dh) || !/^[A-Za-z0-9_\-+/]{16,40}={0,2}$/.test(auth)) return null;
  return { endpoint, keys: { p256dh, auth } };
}

let webpush = null, pushSender = null;
function setPushSender(fn) { pushSender = fn } // used by the tests
function sendPush(sub, payload, v) {
  if (pushSender) return pushSender(sub, payload, v);
  if (!webpush) webpush = require('web-push');
  return webpush.sendNotification(sub, payload, {
    TTL: 24 * 3600, urgency: 'high', timeout: 5000,
    vapidDetails: { subject: v.subject, publicKey: v.publicKey, privateKey: v.privateKey }
  });
}
async function deliver(p, subs, data, v) {
  const payload = JSON.stringify(data);
  const settled = await Promise.allSettled(subs.map(s => sendPush({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, v)));
  const ok = [], gone = [], errors = [];
  settled.forEach((x, i) => {
    if (x.status === 'fulfilled') return ok.push(subs[i].endpoint);
    const code = x.reason && x.reason.statusCode;
    if (code === 404 || code === 410) gone.push(subs[i].endpoint); // the device unsubscribed or the app was removed
    errors.push((code ? code + ' ' : '') + String((x.reason && (x.reason.body || x.reason.message)) || x.reason).slice(0, 160));
  });
  if (gone.length) await p.query('DELETE FROM push_subs WHERE endpoint = ANY($1::text[])', [gone]);
  if (ok.length) await p.query('UPDATE push_subs SET last_ok_at = now() WHERE endpoint = ANY($1::text[])', [ok]);
  if (errors.length) console.error('push errors:', errors.join(' | '));
  return { sent: ok.length, errors };
}
async function notifyResult(p, data) {
  const v = vapid(); if (v.error) return { sent: 0, errors: [v.error] };
  const { rows } = await p.query('SELECT endpoint, p256dh, auth FROM push_subs WHERE code_tag = $1', [codeTag()]);
  return rows.length ? deliver(p, rows, data, v) : { sent: 0, errors: [] };
}
// A notification problem must never stop a student's result from being saved, or keep the student waiting.
async function notifySafely(p, data) {
  try { await Promise.race([notifyResult(p, data), new Promise(r => setTimeout(r, 6000).unref())]) } catch (e) { console.error('push:', e) }
}

async function push(req, res) {
  try {
    const v = vapid();
    if (req.method === 'GET') return send(res, 200, { enabled: !v.error, publicKey: v.publicKey || null, error: v.error || null });
    const b = body(req);
    const action = String(req.query.action || b.action || (req.method === 'DELETE' ? 'unsubscribe' : 'subscribe'));
    if (action === 'unsubscribe' && (req.method === 'POST' || req.method === 'DELETE')) {
      // knowing the endpoint (a secret URL held by the device) is enough to remove it
      const endpoint = String(b.endpoint || ''); if (!endpoint) return send(res, 400, { error: 'endpoint' });
      const p = await db(); await p.query('DELETE FROM push_subs WHERE endpoint=$1', [endpoint]);
      return send(res, 200, { ok: true });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'method' });
    if (v.error) return send(res, 503, { error: 'push_not_configured', detail: v.error });
    if (action === 'rotate') { // sent by the service worker when the browser renews a subscription
      const sub = cleanSub(b.subscription); const old = String(b.oldEndpoint || '');
      if (!sub || !old) return send(res, 400, { error: 'subscription' });
      const p = await db();
      const r = await p.query(`WITH old AS (DELETE FROM push_subs WHERE endpoint=$1 AND code_tag=$5 RETURNING code_tag)
        INSERT INTO push_subs (endpoint, p256dh, auth, code_tag) SELECT $2, $3, $4, code_tag FROM old
        ON CONFLICT (endpoint) DO UPDATE SET p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth, code_tag=EXCLUDED.code_tag`,
        [old, sub.endpoint, sub.keys.p256dh, sub.keys.auth, codeTag()]);
      return r.rowCount ? send(res, 200, { ok: true }) : send(res, 401, { error: 'unknown_subscription' });
    }
    if (!isTeacher(req)) return send(res, 401, { error: 'teacher_code' });
    const p = await db(); const tag = codeTag();
    if (action === 'subscribe') {
      const sub = cleanSub(b.subscription); if (!sub) return send(res, 400, { error: 'subscription' });
      await p.query(`INSERT INTO push_subs (endpoint, p256dh, auth, code_tag) VALUES ($1,$2,$3,$4)
        ON CONFLICT (endpoint) DO UPDATE SET p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth, code_tag=EXCLUDED.code_tag`,
        [sub.endpoint, sub.keys.p256dh, sub.keys.auth, tag]);
      await p.query('DELETE FROM push_subs WHERE code_tag <> $1', [tag]); // devices linked to an old teacher code
      return send(res, 200, { ok: true });
    }
    if (action === 'test') {
      const { rows } = await p.query('SELECT endpoint, p256dh, auth FROM push_subs WHERE endpoint=$1 AND code_tag=$2', [String(b.endpoint || ''), tag]);
      if (!rows.length) return send(res, 404, { error: 'not_subscribed' });
      const out = await deliver(p, rows, { type: 'test', id: 'test', name: 'Test Student', grade: 9, cls: '9A', total20: 20, sm: 5, st: 4, so: 3, sp: 4, exits: 0, away: 0, fast: 0, ts: Date.now(), again: false }, v);
      return out.sent ? send(res, 200, { ok: true }) : send(res, 502, { error: 'push_failed', detail: out.errors[0] || '' });
    }
    send(res, 400, { error: 'action' });
  } catch (e) { console.error(e); send(res, 500, { error: 'server', detail: String(e.message || e).slice(0, 200) }) }
}

module.exports = { login, results, health, push, setPool, setPushSender, migrate, rSig, parseHash, encName, vapid, vapidSubject, cleanSub };
