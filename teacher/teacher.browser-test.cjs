const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace(/<script src="https:[^"]+" defer><\/script>/g, '');
const row = (o) => ({ grade: 9, ex: 'O', cls: '9A', name: 'Ali Ahmed', total: 16, sm: 5, st: 4, so: 3, sp: 4, exits: 0, away: 0, fast: 0, src: 'auto', edited: false, total20: 20, at: '20/12/2026, 10:42:00', ts: 1, ...o, id: '9|' + (o.id || o.name || 'Ali Ahmed') });

function open({ storage = {}, session = {}, rows }) {
  const errors = [], intervals = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e));
  const dom = new JSDOM(html, {
    url: 'https://ict.example/teacher/', runScripts: 'dangerously', virtualConsole: vc, pretendToBeVisual: true,
    beforeParse(w) {
      for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
      for (const [k, v] of Object.entries(session)) w.sessionStorage.setItem(k, v);
      w.matchMedia = () => ({ matches: false });
      w.Element.prototype.scrollIntoView = () => {};
      w.setInterval = fn => { intervals.push(fn); return intervals.length };
      w.fetch = async (url, init = {}) => {
        const u = String(url);
        if (u === '/api/login') return { ok: true, status: 200, json: async () => ({ ok: JSON.parse(init.body).code === '4321' }) };
        if (u.startsWith('/api/results')) return init.headers['x-teacher-code'] === '4321' ? { ok: true, status: 200, json: async () => rows() } : { ok: false, status: 401, json: async () => ({}) };
        if (u === '/api/push') return { ok: true, status: 200, json: async () => ({ enabled: true, publicKey: 'x' }) };
        throw new Error('unexpected fetch ' + u);
      };
    }
  });
  const tick = () => new Promise(r => setTimeout(r, 20));
  return { dom, doc: dom.window.document, errors, tick, poll: async () => { intervals.forEach(fn => fn()); await tick() } };
}

test('teacher signs in once and stays signed in; new official results pop up', async () => {
  let data = [row({}), row({ name: 'Sara', ex: 'A', id: 'Sara-practice', total20: 5, total: 4 })];
  const first = open({ rows: () => data });
  await first.tick();
  const code = first.doc.querySelector('input[type=password]');
  assert.ok(code, 'login screen first');
  code.value = '4321';
  first.doc.querySelector('.login .btn').click();
  await first.tick(); await first.tick();
  assert.equal(first.dom.window.localStorage.getItem('ict_tc'), '4321', 'code kept after the app is closed');
  const names = () => [...first.doc.querySelectorAll('#tbl tr[data-id]')].map(r => r.querySelector('.n').textContent);
  assert.deepEqual(names(), ['Ali Ahmed'], 'only the official exam is listed');
  assert.equal(first.doc.querySelector('#tbl th:nth-child(4)').textContent, 'MCQ /5', 'no exam column');
  const older = first.doc.querySelector('.older');
  assert.match(older.textContent, /1 older result saved before the official exam is hidden/);
  older.querySelector('button').click();
  assert.deepEqual(names().sort(), ['Ali Ahmed', 'Saraolder']);
  first.doc.querySelector('.older button').click();
  assert.deepEqual(names(), ['Ali Ahmed']);
  first.dom.window.close();

  // Reopening the app goes straight to the results.
  const again = open({ storage: { ict_tc: '4321' }, rows: () => data });
  await again.tick(); await again.tick();
  assert.equal(again.doc.querySelector('input[type=password]'), null);
  assert.equal(again.doc.querySelectorAll('#tbl tr[data-id]').length, 1);
  assert.equal(again.doc.querySelectorAll('.toast').length, 0, 'no pop-up for results already there');

  data = [row({ name: 'Omar Ali', cls: '9B', total20: 13.75, total: 11, ts: 2 }), ...data];
  await again.poll();
  const card = again.doc.querySelector('.toast');
  assert.ok(card, 'a new official result shows a card');
  assert.match(card.textContent, /Omar Ali/);
  assert.match(card.textContent, /Grade 9 · 9B/);
  assert.match(card.textContent, /13\.75\/20/);
  assert.ok(again.doc.querySelector('tr.hl'), 'and highlights the row');
  assert.equal(again.doc.querySelectorAll('#tbl tr[data-id]').length, 2);
  assert.equal([...again.doc.querySelectorAll('.seg button')].some(b => /Official|Revision|Exam/.test(b.textContent)), false, 'no exam filter');
  again.doc.querySelector('#out').click();
  assert.equal(again.dom.window.localStorage.getItem('ict_tc'), null, 'Lock signs out');
  assert.deepEqual(again.errors.map(String), []);
  again.dom.window.close();
});

test('"See all grades" from an exam page opens every grade without a second sign-in, for this tab only', async () => {
  const rows = () => [row({}), row({ grade: 11, cls: '11A', name: 'Lina Ben', id: 'Lina Ben' })];
  const t = open({ session: { ict_tc: '4321' }, rows });
  await t.tick(); await t.tick();
  assert.equal(t.doc.querySelector('input[type=password]'), null, 'no second sign-in');
  assert.equal(t.doc.querySelector('.seg button.on').textContent, 'All grades');
  assert.deepEqual([...t.doc.querySelectorAll('#tbl tr[data-id]')].map(r => r.querySelector('.n').textContent).sort(), ['Ali Ahmed', 'Lina Ben']);
  assert.equal(t.dom.window.localStorage.getItem('ict_tc'), null, 'not kept on this device');
  t.doc.querySelector('#bell').click();
  assert.match(t.doc.querySelector('.modal .note').textContent, /Signed in for this tab only/);
  t.doc.querySelector('.modal').click();
  t.doc.querySelector('#out').click();
  assert.equal(t.dom.window.sessionStorage.getItem('ict_tc'), null, 'Lock signs out');
  assert.ok(t.doc.querySelector('input[type=password]'));
  assert.deepEqual(t.errors.map(String), []);
  t.dom.window.close();
});
