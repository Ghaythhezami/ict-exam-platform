const test = require('node:test');
const assert = require('node:assert/strict');
const { canSubmit, submitWait, paperHtml } = require('./official-exam');

test('submission opens at exactly 20 minutes', () => {
  const start = 1_000_000;
  assert.equal(canSubmit(start, start + 20 * 60_000 - 1), false);
  assert.equal(canSubmit(start, start + 20 * 60_000), true);
  assert.equal(canSubmit(start, start + 30 * 60_000), true);
});

test('the submit countdown agrees with canSubmit', () => {
  const start = 1_000_000;
  assert.equal(submitWait(start, start), 20 * 60);
  assert.equal(submitWait(start, start + 20 * 60_000 - 1), 1);
  assert.equal(submitWait(start, start + 20 * 60_000), 0);
  assert.equal(submitWait(start, start + 29 * 60_000), 0);
});

test('paper shows the student, questions and current answers safely', () => {
  const html = paperHtml({
    student: { name: '<Student>', cls: '9A' },
    grade: 9,
    exam: { mcq: [{ i: 0, perm: [1, 0] }], tf: [0], op: 0, ans: { m0: 1, t0: false, op: 'My answer', pr: 'x = 2' } },
    questions: [{ q: 'Choose', a: ['First', 'Second'] }],
    trueFalse: [{ q: 'A statement' }],
    opinion: ['Explain why'],
    practical: { p1: 'Part one', p2: 'Part two' }
  });
  assert.match(html, /&lt;Student&gt;/);
  assert.match(html, /Second ✓/);
  assert.match(html, /Your answer: <strong>False<\/strong>/);
  assert.match(html, /My answer/);
  assert.match(html, /x = 2/);
  assert.match(html, /data-paper-question="3"/);
  assert.doesNotMatch(html, /Correct:/);
});

test('paper includes spreadsheet, Word and HTML practical answers', () => {
  const common = { student: { name: 'Student', cls: '8A' }, exam: { mcq: [], tf: [], op: 0, ans: {} }, questions: [], trueFalse: [], opinion: ['Opinion'] };
  const sheet = paperHtml({ ...common, grade: 8, practical: { rows: [[2, 3]] }, exam: { ...common.exam, ans: { sheet: { C2: '=A2*B2', _chart: 'A1:C2' } } } });
  assert.match(sheet, /=A2\*B2/);
  assert.match(sheet, /A1:C2/);
  const word = paperHtml({ ...common, grade: 11, practical: { title: 'Privacy policy', line: '© 2026 App' }, exam: { ...common.exam, ans: { doc: [{ t: 'li', text: 'My strategy' }] } } });
  assert.match(word, /• My strategy/);
  const html = paperHtml({ ...common, grade: 12, practical: { title: 'Contact', file: 'contact.html', fields: [['Email', 'text']], btn: 'Send' }, exam: { ...common.exam, ans: { pr: '<form></form>' } } });
  assert.match(html, /&lt;form&gt;&lt;\/form&gt;/);
  assert.match(html, /contact.html/);
});
