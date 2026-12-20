const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { practicalSteps } = require('./practical-hints');

test('Grade 9 hints match every practical variant without exposing the values', () => {
  const cases = [
    { vars: ['x', 'y'], need: 'for', calculation: 'print(x - y)', loop: 'range(NUMBER_OF_REPEATS)' },
    { vars: ['price', 'qty'], need: 'while', calculation: 'print(price * qty)', loop: 'while count < NUMBER_OF_REPEATS:' },
    { vars: ['score'], need: 'for', calculation: 'score += VALUE_TO_ADD', loop: 'range(NUMBER_OF_REPEATS)' },
    { vars: ['base', 'power'], need: 'for', calculation: 'print(base ** power)', loop: 'for name in names:' }
  ];
  for (const { calculation, loop, ...task } of cases) {
    const steps = practicalSteps(9, { ...task, exp: ['99', '42'] });
    assert.ok(steps[0].includes(calculation));
    assert.ok(steps[1].includes(loop));
    assert.ok(!steps.join('\n').includes('99'));
    if (task.need === 'while') {
      assert.match(steps[1], /count \+= 1/);
      assert.doesNotMatch(steps[1], /for i in range/);
    }
  }
});

test('spreadsheet hints use the task row count and correct formulas', () => {
  const grade8 = practicalSteps(8, { rows: [[7, 8], [2, 4], [3, 5], [6, 9]] }).join('\n');
  assert.match(grade8, /=A2\*B2/);
  assert.match(grade8, /A1:C5/);
  assert.match(grade8, /VALUE OF SPEED/);
  const grade10 = practicalSteps(10, { coins: [['A', 7, 20], ['B', 5, 50], ['C', 9, 70]] }).join('\n');
  assert.match(grade10, /=B2\*C2/);
  assert.match(grade10, /down to D4/);
  assert.match(grade10, /VALUE OF PRICE/);
});

test('Word hint matches the symbol requested in each question', () => {
  for (const symbol of ['©', '™', '®']) {
    const text = practicalSteps(11, { sym: symbol }).join('\n');
    assert.ok(text.includes('insert ' + symbol));
    assert.ok(text.includes('APP_NAME'));
  }
});

test('HTML hint uses the actual fields and button, including password-free forms', () => {
  const contact = practicalSteps(12, { fields: [['Name', 'text'], ['Email', 'text']], btn: 'Send' }).join('\n');
  assert.match(contact, /Name: <input type="text" required>/);
  assert.match(contact, /<button>Send<\/button>/);
  assert.doesNotMatch(contact, /Password: <input/);
  const reset = practicalSteps(12, { fields: [['Email', 'text'], ['New Password', 'password']], btn: 'Reset' }).join('\n');
  assert.match(reset, /New Password: <input type="password" required>/);
  assert.match(reset, /<button>Reset<\/button>/);
});

test('all exam pages load the hint script and pass their assigned task', () => {
  for (const grade of [8, 9, 10, 11, 12]) {
    const html = fs.readFileSync(path.join(__dirname, String(grade), 'index.html'), 'utf8');
    assert.ok(html.includes('<script src="/exam/practical-hints.js"></script>'));
    const task = grade === 12 ? 'PR[E.pr]' : 'E.pr';
    assert.ok(html.includes(`openPracticalDemo(${grade},${task})`));
  }
});

test('hint dialog navigates between steps and closes', () => {
  const elements = Object.fromEntries(
    ['.dcap span', '.dprog i', 'pre', '[data-prev]', '[data-next]', '[data-close]']
      .map(selector => [selector, { style: {}, focus() {} }])
  );
  const modal = {
    querySelector: selector => elements[selector],
    remove() { this.removed = true; }
  };
  const context = {
    window: {},
    document: {
      createElement: () => modal,
      body: { append: element => assert.equal(element, modal) }
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'practical-hints.js'), 'utf8'), context);
  context.window.openPracticalDemo(9, { vars: ['price', 'qty'], need: 'while' });
  assert.equal(elements['.dcap span'].textContent, 'Step 1 of 3');
  assert.equal(elements['[data-prev]'].disabled, true);
  elements['[data-next]'].onclick();
  assert.match(elements.pre.textContent, /while count/);
  elements['[data-prev]'].onclick();
  assert.match(elements.pre.textContent, /VALUE_OF_PRICE/);
  elements['[data-close]'].onclick();
  assert.equal(modal.removed, true);
});
