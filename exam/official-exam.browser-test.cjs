const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

async function openGrade(grade, name) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', error => errors.push(error));
  let now = 1_800_000_000_000;
  const intervals = [];
  const posts = [];
  let html = fs.readFileSync(path.join(__dirname, String(grade), 'index.html'), 'utf8');
  for (const file of ['practical-hints.js', 'official-exam.js']) {
    html = html.replace(`<script src="/exam/${file}"></script>`, `<script>${fs.readFileSync(path.join(__dirname, file), 'utf8')}</script>`);
  }
  const dom = new JSDOM(html, {
    url: `http://localhost/exam/${grade}/`,
    runScripts: 'dangerously',
    virtualConsole: vc,
    beforeParse(window) {
      window.Date.now = () => now;
      window.setInterval = fn => { intervals.push(fn); return intervals.length; };
      window.clearInterval = () => {};
      window.scrollTo = () => {};
      window.fetch = async (url, init = {}) => {
        if (init.method === 'POST' && String(url).endsWith('/api/results')) posts.push(JSON.parse(init.body));
        return { ok: true, json: async () => ({ ok: true }) };
      };
      window.Element.prototype.requestFullscreen = () => Promise.resolve();
    }
  });
  await new Promise(resolve => dom.window.addEventListener('load', resolve, { once: true }));
  const { document, Event } = dom.window;
  assert.ok(document.querySelector('#jf'), `Grade ${grade} join screen`);
  document.querySelector('.cls button').click();
  document.querySelector('#jn').value = name;
  document.querySelector('#jf').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  assert.ok(document.querySelector('#st'), `Grade ${grade} cover screen`);
  const state = JSON.parse(dom.window.localStorage.getItem(`ict${grade}_official_exam_v1`));
  return { dom, state, errors, posts, start: () => document.querySelector('#st').click(), advance: ms => { now += ms; intervals.forEach(fn => fn()); } };
}

for (const grade of [8, 9, 10, 11, 12]) {
  test(`grade ${grade}: same paper, review, submit timing and timeout`, async () => {
    const first = await openGrade(grade, 'Student One');
    const second = await openGrade(grade, 'Student Two');
    try {
      assert.deepEqual(first.state.exams.A, second.state.exams.A);
      assert.equal(first.state.exams.B, undefined);
      assert.match(first.dom.window.document.querySelector('.cover').textContent, /SubmissionAfter 20 minutes/);
      assert.equal(first.dom.window.document.querySelector('.steps'), null, 'no lessons or practice on the exam site');
      assert.equal(first.dom.window.document.querySelector('#pchip'), null, 'no practice timer');
      first.start();
      const { document } = first.dom.window;
      assert.equal(document.querySelector('#tt').textContent, '30:00');
      assert.equal(document.querySelector('#sub').disabled, true);
      assert.match(document.querySelector('#submit-note').textContent, /Submission opens in 20:00/);
      document.querySelector('.opt').click();
      document.querySelector('#paper').click();
      assert.match(document.querySelector('.exam-paper').textContent, /Student One/);
      assert.ok(document.querySelector('.paper-selected'));
      document.querySelector('[data-paper-question="0"]').click();
      assert.equal(document.querySelector('.paper-modal'), null);
      assert.ok(document.querySelector('.opt.sel'));
      const saved = JSON.parse(first.dom.window.localStorage.getItem(`ict${grade}_official_exam_v1`));
      assert.notEqual(saved.exams.A.ans.m0, undefined);
      first.advance(20 * 60_000 - 1);
      assert.equal(document.querySelector('#sub').disabled, true);
      document.querySelector('#sub').disabled = false; // even a forced click must not submit before 20 minutes
      document.querySelector('#sub').click();
      assert.equal(document.querySelector('.modal'), null);
      assert.match(document.querySelector('.slow').textContent, /submit after 20 minutes/);
      document.querySelector('.slow button').click();
      first.advance(1);
      assert.equal(document.querySelector('#sub').disabled, false);
      assert.match(document.querySelector('#submit-note').textContent, /You may submit now/);
      document.querySelector('#paper').click();
      first.advance(10 * 60_000);
      assert.equal(document.querySelector('.paper-modal'), null);
      assert.match(document.body.textContent, /Official exam submitted/);
      await new Promise(resolve => setImmediate(resolve));
      assert.match(document.querySelector('.savebox').textContent, /sent/);
      assert.equal(document.querySelector('#bl'), null, 'no "Back to lessons" after the exam');
      assert.equal(first.posts.length, 1);
      assert.equal(first.posts[0].kind, 'official');
      assert.equal(first.posts[0].grade, grade);
      assert.deepEqual(first.errors.map(String), []);

      second.start();
      const other = second.dom.window.document;
      second.advance(20 * 60_000);
      other.querySelector('#sub').click();
      assert.match(other.querySelector('.modal').textContent, /Submit official exam/);
      other.querySelector('#mc').click();
      assert.equal(other.querySelector('.modal'), null);
      assert.ok(other.querySelector('#paper'));
      other.querySelector('#sub').click();
      other.querySelector('#mo').click();
      await new Promise(resolve => setImmediate(resolve));
      assert.match(other.body.textContent, /Official exam submitted/);
      assert.match(other.querySelector('.savebox').textContent, /sent/);
    } finally {
      first.dom.window.close();
      second.dom.window.close();
    }
  });
}
