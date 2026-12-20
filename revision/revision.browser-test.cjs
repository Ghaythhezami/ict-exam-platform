const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

function open(grade, saved) {
  const errors = [], posts = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/Not implemented/.test(String(e))) errors.push(e) });
  const dom = new JSDOM(fs.readFileSync(path.join(__dirname, String(grade), 'index.html'), 'utf8'), {
    url: `http://localhost/revision/${grade}/`, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      if (saved) w.localStorage.setItem(`ict${grade}_rev_v1`, JSON.stringify(saved));
      w.localStorage.setItem(`ict${grade}_rev_v1_pending`, JSON.stringify([{ grade, hash: 'old' }]));
      w.scrollTo = () => {};
      w.fetch = async (url, init = {}) => { posts.push([String(url), init.method]); return { ok: true, status: 200, json: async () => ({ ok: true }) } };
    }
  });
  return { dom, doc: dom.window.document, errors, posts };
}

for (const grade of [8, 9, 10, 11, 12]) {
  test(`grade ${grade} revision: lessons only, no practice exam`, async () => {
    const a = open(grade);
    try {
      await new Promise(r => setTimeout(r, 50));
      assert.match(a.doc.querySelector('#jf').textContent, /animated lessons to revise before the official exam/);
      a.doc.querySelector('.cls button').click();
      a.doc.querySelector('#jn').value = 'Student One';
      a.doc.querySelector('#jf').dispatchEvent(new a.dom.window.Event('submit', { bubbles: true, cancelable: true }));
      assert.ok(a.doc.querySelector('#nx'), 'joining opens the lessons');
      assert.equal(a.doc.querySelector('.steps [data-x]'), null, 'no Exam step');
      assert.doesNotMatch(a.doc.querySelector('#app').textContent, /Exam A|Exam B|Exam unlocked|Practice \d/);
      const steps = a.doc.querySelectorAll('.steps [data-l]');
      steps[steps.length - 1].click();
      assert.equal(a.doc.querySelector('#nx').textContent, '🔁 Back to lesson 1');
      a.doc.querySelector('#nx').click();
      assert.ok(a.doc.querySelector('.steps [data-l="0"]').classList.contains('on'), 'back on lesson 1');
      await new Promise(r => setTimeout(r, 1700));
      assert.deepEqual(a.posts.filter(p => p[0].includes('/api/results')), [], 'no practice result is sent');
      assert.equal(a.dom.window.localStorage.getItem(`ict${grade}_rev_v1_pending`), null);
      assert.deepEqual(a.errors.map(String), []);
    } finally { a.dom.window.close() }

    // A practice exam left half-finished on the device before this update cannot be reopened.
    const b = open(grade, { name: 'Student Two', cls: { 8: '8A', 9: '9A', 10: '10A', 11: '11A', 12: '12A' }[grade], exams: { A: { mcq: [], tf: [], op: 0, ans: {}, flags: {}, startedAt: Date.now(), submittedAt: null } }, seen: {} });
    try {
      await new Promise(r => setTimeout(r, 50));
      assert.equal(b.doc.querySelector('#tt'), null, 'no exam timer');
      assert.doesNotMatch(b.doc.querySelector('#app').textContent, /Exam A|Submit exam/);
      assert.deepEqual(b.errors.map(String), []);
    } finally { b.dom.window.close() }
  });
}
