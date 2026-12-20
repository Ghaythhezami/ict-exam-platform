(function (root) {
  function practicalSteps(grade, task) {
    if (grade === 8) {
      const last = task.rows.length + 1;
      return [
        'Enter the headings and the values from your question in columns A and B:\nA2 = VALUE OF SPEED\nB2 = VALUE OF TIME',
        'In C2, calculate distance using the cell references:\n=A2*B2\nPress Enter and drag the formula down to C' + last + '.',
        'Select A1:C' + last + ', then choose Insert → Line chart.'
      ];
    }
    if (grade === 9) {
      const name = task.vars.join(',');
      let first, second;
      if (name === 'x,y') {
        first = 'x = VALUE_OF_X\ny = VALUE_OF_Y\nprint(x - y)';
      } else if (name === 'price,qty') {
        first = 'price = VALUE_OF_PRICE\nqty = VALUE_OF_QTY\nprint(price * qty)';
      } else if (name === 'score') {
        first = 'score = VALUE_OF_SCORE\nscore += VALUE_TO_ADD\nprint(score)';
      } else if (name === 'base,power') {
        first = 'base = VALUE_OF_BASE\npower = VALUE_OF_POWER\nprint(base ** power)';
      } else {
        throw new Error('Unknown Grade 9 practical question');
      }
      if (task.need === 'while') {
        second = 'count = 0\nwhile count < NUMBER_OF_REPEATS:\n    print(count)\n    count += 1';
      } else if (name === 'base,power') {
        second = 'names = ["NAME_1", "NAME_2", "NAME_3"]\nfor name in names:\n    print(name)';
      } else {
        second = 'for i in range(NUMBER_OF_REPEATS):\n    print(i)';
      }
      return [
        'Part 1: replace the capital placeholders with the values from your question:\n\n' + first,
        'Part 2: replace the placeholders with the values from your question. Keep the colon and indentation:\n\n' + second,
        'Write both parts in the same file. Press Run (F5) and check the Shell output.'
      ];
    }
    if (grade === 10) {
      const last = task.coins.length + 1;
      return [
        'Enter the headings and the values from your question:\nA2 = COIN NAME\nB2 = VALUE OF PRICE\nC2 = VALUE OF TOTAL COINS',
        'In D2, calculate market cap using the cell references:\n=B2*C2\nPress Enter and drag the formula down to D' + last + '.',
        'Check that each copied formula uses the cells on the same row.'
      ];
    }
    if (grade === 11) {
      const ending = task.sym === '©'
        ? '© YEAR APP_NAME'
        : task.sym === '™'
          ? 'APP_NAME™ is our trademark'
          : 'APP_NAME® is a registered trademark';
      return [
        'Type TITLE FROM QUESTION and apply Heading 1 on the Home tab.',
        'Start a bulleted list and write the three privacy strategies from your lessons.',
        'Use Insert → Symbol to insert ' + task.sym + ', and complete the line as requested:\n' + ending + '\nReplace the capital placeholders with the details from your question.'
      ];
    }
    if (grade === 12) {
      const fields = task.fields.map(([label, type]) =>
        '  ' + label + ': <input type="' + type + '" required><br>'
      ).join('\n');
      return [
        'Create the file named in the question. Start the form:\n<form>',
        'Add the requested boxes. Each box needs required; password boxes use type="password":\n\n' + fields,
        'Add the requested button and close the form:\n  <button>' + task.btn + '</button>\n</form>',
        'Open the page and click ' + task.btn + ' with the boxes empty to test required fields.'
      ];
    }
    throw new Error('Unknown grade for practical hint');
  }

  function openPracticalDemo(grade, task) {
    const steps = practicalSteps(grade, task);
    const modal = document.createElement('div');
    modal.className = 'dmodal';
    modal.innerHTML = '<div class="dbox" role="dialog" aria-modal="true" aria-label="Practical question hint"><div class="dhead"><h3>Practical question hint</h3><span class="chip">Use your question values</span></div><div class="dcap"><span></span></div><div class="dprog"><i></i></div><div class="dwrap"><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;line-height:1.6"></pre></div><div class="dfoot"><button type="button" class="btn ghost sm" data-prev>← Previous</button><button type="button" class="btn sm" data-next>Next →</button><button type="button" class="btn ghost sm" data-close>✕ Close</button></div></div>';
    document.body.append(modal);
    const caption = modal.querySelector('.dcap span');
    const progress = modal.querySelector('.dprog i');
    const content = modal.querySelector('pre');
    const previous = modal.querySelector('[data-prev]');
    const next = modal.querySelector('[data-next]');
    let index = 0;
    function show() {
      caption.textContent = 'Step ' + (index + 1) + ' of ' + steps.length;
      content.textContent = steps[index];
      progress.style.width = ((index + 1) / steps.length * 100) + '%';
      previous.disabled = index === 0;
      next.disabled = index === steps.length - 1;
    }
    previous.onclick = () => { index--; show(); };
    next.onclick = () => { index++; show(); };
    modal.querySelector('[data-close]').onclick = () => modal.remove();
    show();
    modal.querySelector('[data-close]').focus();
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { practicalSteps };
  if (root) root.openPracticalDemo = openPracticalDemo;
})(typeof window !== 'undefined' ? window : null);
