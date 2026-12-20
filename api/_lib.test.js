const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const webpush = require('web-push');
const ece = require('http_ece');

const VK = webpush.generateVAPIDKeys();
process.env.TEACHER_CODE = '4321';
process.env.VAPID_PRIVATE_KEY = VK.privateKey;
process.env.VAPID_PUBLIC_KEY = VK.publicKey;
process.env.VAPID_SUBJECT = 'mailto: teacher@example.com';
const lib = require('./_lib');

// In-memory stand-in for the two tables. It mirrors what the SQL does so the API logic can be tested without Postgres.
function fakeDb() {
  const results = new Map(), subs = new Map();
  const same = (a, b) => ['total', 'sm', 'st', 'so', 'sp', 'exits', 'away', 'fast'].every(k => a[k] === b[k]);
  return {
    results, subs,
    async query(sql, p = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (/^(CREATE|ALTER)/.test(s)) return { rows: [], rowCount: 0 };
      if (s.startsWith('INSERT INTO results')) {
        const [id, grade, ex, cls, name, total, sm, st, so, sp, exits, away, fast, src] = p;
        const row = { id, grade, ex, cls, name, total, sm, st, so, sp, exits, away, fast, src, edited: false, saved_at: new Date() };
        const old = results.get(id);
        if (!old) { results.set(id, row); return { rows: [{ inserted: true, saved_at: row.saved_at }], rowCount: 1 } }
        if (old.edited || same(old, row)) return { rows: [], rowCount: 0 };
        results.set(id, { ...row, edited: false }); return { rows: [{ inserted: false, saved_at: row.saved_at }], rowCount: 1 };
      }
      if (s.startsWith('SELECT * FROM results')) return { rows: [...results.values()], rowCount: results.size };
      if (s.startsWith('INSERT INTO push_subs')) { subs.set(p[0], { endpoint: p[0], p256dh: p[1], auth: p[2], code_tag: p[3] }); return { rows: [], rowCount: 1 } }
      if (s.startsWith('DELETE FROM push_subs WHERE code_tag <>')) { for (const [k, v] of subs) if (v.code_tag !== p[0]) subs.delete(k); return { rows: [], rowCount: 0 } }
      if (s.startsWith('SELECT endpoint, p256dh, auth FROM push_subs WHERE code_tag')) { const rows = [...subs.values()].filter(x => x.code_tag === p[0]); return { rows, rowCount: rows.length } }
      if (s.startsWith('SELECT endpoint, p256dh, auth FROM push_subs WHERE endpoint')) { const x = subs.get(p[0]); const rows = x && x.code_tag === p[1] ? [x] : []; return { rows, rowCount: rows.length } }
      if (s.startsWith('DELETE FROM push_subs WHERE endpoint = ANY')) { p[0].forEach(e => subs.delete(e)); return { rows: [], rowCount: p[0].length } }
      if (s.startsWith('DELETE FROM push_subs WHERE endpoint=$1')) { const had = subs.delete(p[0]); return { rows: [], rowCount: had ? 1 : 0 } }
      if (s.startsWith('UPDATE push_subs SET last_ok_at')) return { rows: [], rowCount: p[0].length };
      if (s.startsWith('WITH old AS (DELETE FROM push_subs')) {
        const old = subs.get(p[0]); if (!old || old.code_tag !== p[4]) return { rows: [], rowCount: 0 };
        subs.delete(p[0]); subs.set(p[1], { endpoint: p[1], p256dh: p[2], auth: p[3], code_tag: old.code_tag }); return { rows: [], rowCount: 1 };
      }
      throw new Error('unexpected SQL in test: ' + s.slice(0, 80));
    }
  };
}
function call(handler, { method = 'GET', query = {}, body, headers = {} } = {}) {
  return new Promise(resolve => {
    const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v }, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }) } };
    Promise.resolve(handler({ method, query, body, headers }, res));
  });
}
const TEACHER = { 'x-teacher-code': '4321' };
const key = (n) => crypto.createHash('sha256').update(String(n)).digest(); // stable fake key material
const subscription = (n = 1) => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/device-' + n, keys: { p256dh: Buffer.concat([Buffer.from([4]), key(n), key(n + 'y')]).toString('base64url'), auth: key('a' + n).subarray(0, 16).toString('base64url') } });
// Builds the signed result string exactly as the exam pages do.
function hashFor({ ex = 'A', total = 16, sm = 5, st = 4, so = 3, sp = 4, exits = 0, away = 0, fast = 0, cls = '9a', name = 'Ali Ahmed' } = {}) {
  const f = [ex, total, sm, st, so, sp, exits, away, fast, cls, lib.encName(name)];
  return f.join('-') + '-' + lib.rSig(f);
}
function setup() {
  const store = fakeDb(); lib.setPool(store);
  const sent = []; lib.setPushSender(async (sub, payload) => { sent.push({ endpoint: sub.endpoint, data: JSON.parse(payload) }) });
  return { store, sent };
}

test('VAPID: public key derived from the private key, subject cleaned for Apple', () => {
  const v = lib.vapid();
  assert.equal(v.error, undefined);
  assert.equal(v.publicKey, VK.publicKey);
  assert.equal(v.subject, 'mailto:teacher@example.com');
  const keep = { ...process.env };
  try {
    process.env.VAPID_SUBJECT = 'teacher@example.com'; assert.equal(lib.vapidSubject(), 'mailto:teacher@example.com');
    process.env.VAPID_SUBJECT = 'https://school.example'; assert.equal(lib.vapidSubject(), 'https://school.example');
    process.env.VAPID_SUBJECT = ''; process.env.VERCEL_PROJECT_PRODUCTION_URL = 'ict.vercel.app'; assert.equal(lib.vapidSubject(), 'https://ict.vercel.app');
    process.env.VAPID_PUBLIC_KEY = webpush.generateVAPIDKeys().publicKey; assert.match(lib.vapid().error, /does not match/);
    delete process.env.VAPID_PRIVATE_KEY; assert.match(lib.vapid().error, /not set/);
  } finally { Object.assign(process.env, keep); if (!keep.VERCEL_PROJECT_PRODUCTION_URL) delete process.env.VERCEL_PROJECT_PRODUCTION_URL }
});

test('a real encrypted push carries the payload and a valid VAPID token', () => {
  const client = crypto.createECDH('prime256v1'); client.generateKeys();
  const authSecret = crypto.randomBytes(16);
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: client.getPublicKey().toString('base64url'), auth: authSecret.toString('base64url') } };
  const v = lib.vapid();
  const req = webpush.generateRequestDetails(sub, '{"name":"Ali"}', { TTL: 60, urgency: 'high', vapidDetails: { subject: v.subject, publicKey: v.publicKey, privateKey: v.privateKey } });
  assert.equal(ece.decrypt(req.body, { version: 'aes128gcm', privateKey: client, authSecret: sub.keys.auth }).toString(), '{"name":"Ali"}');
  const jwt = /vapid t=([^,]+), k=(.+)/.exec(req.headers.Authorization);
  const claims = JSON.parse(Buffer.from(jwt[1].split('.')[1], 'base64url'));
  assert.equal(claims.sub, 'mailto:teacher@example.com');
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  assert.equal(jwt[2], v.publicKey);
  assert.equal(req.headers.Urgency, 'high');
});

test('GET /api/push gives the public key; subscribing needs the teacher code', async () => {
  const { store } = setup();
  const info = await call(lib.push);
  assert.deepEqual(info.json, { enabled: true, publicKey: VK.publicKey, error: null });
  assert.equal((await call(lib.push, { method: 'POST', body: { subscription: subscription() } })).status, 401);
  assert.equal((await call(lib.push, { method: 'POST', headers: TEACHER, body: { subscription: { endpoint: 'http://localhost/x', keys: {} } } })).status, 400);
  assert.equal((await call(lib.push, { method: 'POST', headers: TEACHER, body: { subscription: subscription() } })).status, 200);
  assert.equal(store.subs.size, 1);
});

test('an official submission is saved as "O" and notifies the teacher once', async () => {
  const { store, sent } = setup();
  await call(lib.push, { method: 'POST', headers: TEACHER, body: { subscription: subscription(1) } });
  await call(lib.push, { method: 'POST', headers: TEACHER, body: { subscription: subscription(2) } });
  const post = () => call(lib.results, { method: 'POST', body: { grade: 9, hash: hashFor({ total: 13, sm: 5, st: 3, so: 2, sp: 3, exits: 2 }), kind: 'official' } });
  const first = await post();
  assert.equal(first.status, 200);
  assert.match(first.json.id, /^9\|O-9A-/);
  assert.equal(sent.length, 2, 'one notification per device');
  assert.deepEqual({ ...sent[0].data, ts: 0 }, { type: 'result', id: first.json.id, name: 'Ali Ahmed', grade: 9, cls: '9A', total20: 16.25, sm: 5, st: 3, so: 2, sp: 3, exits: 2, away: 0, fast: 0, ts: 0, again: false });
  const retry = await post(); // the page retries, or sends a result it kept offline
  assert.equal(retry.status, 200);
  assert.equal(retry.json.changed, false);
  assert.equal(sent.length, 2, 'a retry must not notify again');
  await call(lib.results, { method: 'POST', body: { grade: 9, hash: hashFor({ total: 15, sm: 5, st: 4, so: 3, sp: 3 }), kind: 'official' } });
  assert.equal(sent.length, 4);
  assert.equal(sent[2].data.again, true);
  assert.equal(store.results.size, 1);
});

test('practice exams are kept apart from the official exam and do not notify', async () => {
  const { store, sent } = setup();
  await call(lib.push, { method: 'POST', headers: TEACHER, body: { subscription: subscription() } });
  await call(lib.results, { method: 'POST', body: { grade: 9, hash: hashFor({ total: 16 }), kind: 'official' } });
  const practice = await call(lib.results, { method: 'POST', body: { grade: 9, hash: hashFor({ total: 4, sm: 1, st: 1, so: 1, sp: 1 }) } });
  assert.match(practice.json.id, /^9\|A-9A-/);
  assert.equal(store.results.size, 2, 'the practice result must not overwrite the official one');
  assert.equal([...store.results.values()].find(r => r.ex === 'O').total, 16);
  assert.equal(sent.length, 1, 'only the official submission notifies');
  const byTeacher = await call(lib.results, { method: 'POST', headers: TEACHER, body: { grade: 9, kind: 'official', row: { ex: 'A', cls: '9B', name: 'Sara', total: 10 } } });
  assert.match(byTeacher.json.id, /^9\|O-9B-/);
  assert.equal(sent.length, 1, 'a result typed in by the teacher does not notify');
});

test('push problems never block saving; removed devices are forgotten', async () => {
  const { store } = setup();
  await call(lib.push, { method: 'POST', headers: TEACHER, body: { subscription: subscription(1) } });
  await call(lib.push, { method: 'POST', headers: TEACHER, body: { subscription: subscription(2) } });
  lib.setPushSender(async sub => { if (sub.endpoint.endsWith('-1')) throw Object.assign(new Error('Gone'), { statusCode: 410 }); throw new Error('network down') });
  const r = await call(lib.results, { method: 'POST', body: { grade: 10, hash: hashFor({ cls: '10a' }), kind: 'official' } });
  assert.equal(r.status, 200);
  assert.deepEqual([...store.subs.keys()], [subscription(2).endpoint]);
  lib.setPushSender(() => { throw new Error('sync failure') });
  assert.equal((await call(lib.results, { method: 'POST', body: { grade: 10, hash: hashFor({ cls: '10b' }), kind: 'official' } })).status, 200);
});

test('changing the teacher code cuts off old devices; test and rotate need proof', async () => {
  const { store, sent } = setup();
  store.subs.set('https://fcm.googleapis.com/fcm/send/old', { endpoint: 'https://fcm.googleapis.com/fcm/send/old', p256dh: 'x', auth: 'y', code_tag: 'tag-of-an-old-code' });
  await call(lib.results, { method: 'POST', body: { grade: 8, hash: hashFor({ cls: '8a' }), kind: 'official' } });
  assert.equal(sent.length, 0, 'a device linked to an old teacher code gets nothing');
  await call(lib.push, { method: 'POST', headers: TEACHER, body: { subscription: subscription(1) } });
  assert.equal(store.subs.has('https://fcm.googleapis.com/fcm/send/old'), false);

  assert.equal((await call(lib.push, { method: 'POST', query: { action: 'test' }, body: { endpoint: subscription(1).endpoint } })).status, 401);
  assert.equal((await call(lib.push, { method: 'POST', query: { action: 'test' }, headers: TEACHER, body: { endpoint: subscription(9).endpoint } })).status, 404);
  assert.equal((await call(lib.push, { method: 'POST', query: { action: 'test' }, headers: TEACHER, body: { endpoint: subscription(1).endpoint } })).status, 200);
  assert.equal(sent.at(-1).data.type, 'test');

  const rotate = old => call(lib.push, { method: 'POST', query: { action: 'rotate' }, body: { oldEndpoint: old, subscription: subscription(3) } });
  assert.equal((await rotate('https://fcm.googleapis.com/fcm/send/unknown')).status, 401);
  assert.equal((await rotate(subscription(1).endpoint)).status, 200);
  assert.deepEqual([...store.subs.keys()], [subscription(3).endpoint]);
  assert.equal((await call(lib.push, { method: 'DELETE', body: { endpoint: subscription(3).endpoint } })).status, 200);
  assert.equal(store.subs.size, 0);
});
