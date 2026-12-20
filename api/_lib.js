// Shared logic for the results API (Vercel serverless functions + Neon Postgres).
const { Pool } = require('pg');

const TEACHER_CODE = String(process.env.TEACHER_CODE || '7724');
const CLASSES = { 8: ['8A', '8B'], 9: ['9A', '9B', '9C'], 10: ['10A', '10B'], 11: ['11A', '11B'], 12: ['12A', '12B'] };

// ---- the same signature the pages use ----
const h = s => { let x = 2166136261; for (const c of String(s)) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619) } return x >>> 0 };
const rSig = a => h(a.join('|') + '|ictres').toString(36).slice(-4);
const encName = n => [...String(n)].map(c => c.codePointAt(0).toString(36).padStart(4, '0')).join('');
const decName = s => { let o = ''; for (let i = 0; i + 4 <= s.length; i += 4) o += String.fromCodePoint(parseInt(s.slice(i, i + 4), 36)); return o };
const resId = r => (r.ex + '-' + r.cls + '-' + encName(r.name.trim().toLowerCase())).slice(0, 190);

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
  if (!cls || !name || !/^[AB]$/.test(b.ex)) return null;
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

async function results(req, res) {
  try {
    if (req.method === 'POST') {
      const b = body(req); const g = gradeOf(b.grade); if (!g) return send(res, 400, { error: 'grade' });
      let r, src;
      if (b.hash) { r = parseHash(g, b.hash); src = 'auto' }
      else if (isTeacher(req)) { r = cleanRow(g, b.row || {}); src = 'code' }
      else return send(res, 401, { error: 'teacher_code' });
      if (!r) return send(res, 400, { error: 'invalid_result' });
      const p = await db(); const id = g + '|' + resId(r);
      await p.query(
        `INSERT INTO results (id, grade, ex, cls, name, total, sm, st, so, sp, exits, away, fast, src, saved_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now())
         ON CONFLICT (id) DO UPDATE SET total=EXCLUDED.total, sm=EXCLUDED.sm, st=EXCLUDED.st, so=EXCLUDED.so, sp=EXCLUDED.sp,
           exits=EXCLUDED.exits, away=EXCLUDED.away, fast=EXCLUDED.fast, src=EXCLUDED.src, saved_at=now()
         WHERE results.edited = false`,
        [id, g, r.ex, r.cls, r.name, r.total, r.sm, r.st, r.so, r.sp, r.exits, r.away, r.fast, src]);
      return send(res, 200, { ok: true, id });
    }
    if (req.method === 'GET') {
      if (!isTeacher(req)) return send(res, 401, { error: 'teacher_code' });
      const all = String(req.query.grade) === 'all'; const g = gradeOf(req.query.grade);
      if (!all && !g) return send(res, 400, { error: 'grade' });
      const p = await db();
      const { rows } = all ? await p.query('SELECT * FROM results ORDER BY saved_at DESC LIMIT 5000')
                           : await p.query('SELECT * FROM results WHERE grade=$1 ORDER BY saved_at DESC', [g]);
      return send(res, 200, rows.map(x => ({ id: x.id, grade: x.grade, ex: x.ex, cls: x.cls, name: x.name, total: x.total, sm: x.sm, st: x.st, so: x.so, sp: x.sp, exits: x.exits, away: x.away, fast: x.fast, src: x.src, edited: !!x.edited, total20: Math.round(x.total / 16 * 2000) / 100, at: fmt(x.saved_at), ts: new Date(x.saved_at).getTime() })));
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
      return send(res, 200, { ok: true, total, total20: Math.round(total / 16 * 2000) / 100 });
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

module.exports = { login, results, health, setPool, migrate, rSig, parseHash };
