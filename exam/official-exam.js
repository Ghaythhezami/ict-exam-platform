(function (root) {
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const formatTime = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  // The exam lasts 30 minutes; students can submit once 20 minutes have passed (the final 10 minutes).
  const SUBMIT_AFTER_MINUTES = 20;
  const SUBMIT_AFTER_MS = SUBMIT_AFTER_MINUTES * 60 * 1000;
  const canSubmit = (startedAt, now) => now >= startedAt + SUBMIT_AFTER_MS;
  const submitWait = (startedAt, now) => Math.max(0, Math.ceil((startedAt + SUBMIT_AFTER_MS - now) / 1000));

  function practicalPaper(grade, task, answers) {
    const e = escapeHtml;
    if (grade === 8 || grade === 10) {
      const rows = grade === 8 ? task.rows : task.coins;
      const heading = grade === 8 ? 'Data model in Excel' : 'Market cap in Excel';
      const prompt = grade === 8
        ? 'Enter the table, calculate distance in column C using =A2*B2, and insert a line chart.'
        : 'Enter the table and calculate market cap in column D using =B2*C2.';
      const labels = grade === 8 ? ['Speed (cm/s)', 'Time (seconds)', 'Expected Distance (cm)'] : ['Coin', 'Price ($)', 'Total Coins', 'Market Cap ($)'];
      const inputs = rows.map(row => `<tr>${row.map(value => `<td>${e(value)}</td>`).join('')}<td></td></tr>`).join('');
      const sheet = answers.sheet || {};
      const cells = Object.keys(sheet).filter(key => /^[A-Z]+[0-9]+$/.test(key) && String(sheet[key]).trim())
        .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]) || a.localeCompare(b))
        .map(key => `<tr><th>${e(key)}</th><td>${e(sheet[key])}</td></tr>`).join('');
      return `<h3>${heading}</h3><p>${prompt}</p><table><thead><tr>${labels.map(label => `<th>${e(label)}</th>`).join('')}</tr></thead><tbody>${inputs}</tbody></table><h4>Your spreadsheet entries</h4>${cells ? `<table><tbody>${cells}</tbody></table>` : '<p class="paper-empty">Not answered yet</p>'}${grade === 8 ? `<p>Chart: ${e(sheet._chart || 'Not added')}</p>` : ''}`;
    }
    if (grade === 9) {
      return `<h3>Python in IDLE</h3><p>1. ${e(task.p1)}</p><p>2. ${e(task.p2)}</p><h4>Your code</h4><pre>${e(answers.pr || 'Not answered yet')}</pre>`;
    }
    if (grade === 11) {
      const doc = (answers.doc || []).map(block => `${block.t === 'li' ? '• ' : ''}${block.text || ''}`).join('\n');
      return `<h3>Privacy policy in Word</h3><p>Type ${e(task.title)} as Heading 1, write a bulleted list of three privacy strategies, and use Insert → Symbol to complete this line: ${e(task.line)}</p><h4>Your document</h4><pre>${e(doc || 'Not answered yet')}</pre>`;
    }
    if (grade === 12) {
      const fields = task.fields.map(field => e(field[0])).join(', ');
      return `<h3>Secure ${e(task.title)}</h3><p>Create ${e(task.file)} with a form containing ${fields}, a ${e(task.btn)} button, and required fields. Test the form with the boxes empty.</p><h4>Your HTML</h4><pre>${e(answers.pr || 'Not answered yet')}</pre>`;
    }
    throw new Error('Unsupported exam grade');
  }

  function paperHtml({ student, grade, exam, questions, trueFalse, opinion, practical }) {
    const e = escapeHtml;
    const mcq = exam.mcq.map((entry, i) => {
      const question = questions[entry.i];
      return `<section class="paper-question"><h3>${i + 1}. ${e(question.q)}</h3><ol type="A">${entry.perm.map(option => `<li${exam.ans['m' + i] === option ? ' class="paper-selected"' : ''}>${e(question.a[option])}${exam.ans['m' + i] === option ? ' ✓' : ''}</li>`).join('')}</ol>${exam.ans['m' + i] == null ? '<p class="paper-empty">Not answered yet</p>' : ''}<button type="button" data-paper-question="${i}">Edit answer</button></section>`;
    }).join('');
    const tf = exam.tf.map((entry, i) => {
      const answer = exam.ans['t' + i];
      return `<section class="paper-question"><h3>${i + 1}. ${e(trueFalse[entry].q)}</h3><p>Your answer: <strong>${answer == null ? 'Not answered yet' : answer ? 'True' : 'False'}</strong></p><button type="button" data-paper-question="${exam.mcq.length + i}">Edit answer</button></section>`;
    }).join('');
    return `<article class="exam-paper"><header><p>ICT · OFFICIAL EXAMINATION</p><h1>Grade ${e(grade)} Exam Paper</h1><div class="paper-details"><span><b>Student</b> ${e(student.name)}</span><span><b>Class</b> ${e(student.cls)}</span><span><b>Duration</b> 30 minutes</span></div></header><h2>Question 1 · Multiple choice</h2>${mcq}<h2>Question 2 · True or False</h2>${tf}<h2>Question 3 · Opinion</h2><section class="paper-question"><h3>${e(opinion[exam.op])}</h3><p class="paper-answer">${e(exam.ans.op || 'Not answered yet')}</p><button type="button" data-paper-question="${exam.mcq.length + exam.tf.length}">Edit answer</button></section><h2>Question 4 · Practical</h2><section class="paper-question">${practicalPaper(grade, practical, exam.ans)}<button type="button" data-paper-question="${exam.mcq.length + exam.tf.length + 1}">Edit answer</button></section></article>`;
  }

  function openPaper(options) {
    const active = document.activeElement;
    if (active && active.blur) active.blur();
    const modal = document.createElement('div');
    modal.className = 'paper-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Review exam paper');
    modal.innerHTML = '<div class="paper-toolbar"><b>Exam paper · Your answers</b><span>The exam timer is still running.</span><button type="button" class="btn" data-close-paper>← Back to exam</button></div><div class="paper-scroll">' + paperHtml(options) + '</div>';
    const close = () => { modal.remove(); if (active && active.isConnected) active.focus(); };
    modal.querySelector('[data-close-paper]').onclick = close;
    modal.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
    modal.querySelectorAll('[data-paper-question]').forEach(button => {
      button.onclick = () => { modal.remove(); options.jump(Number(button.dataset.paperQuestion)); };
    });
    document.body.append(modal);
    modal.querySelector('[data-close-paper]').focus();
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { SUBMIT_AFTER_MINUTES, canSubmit, submitWait, formatTime, paperHtml };
  if (root) root.officialExam = { SUBMIT_AFTER_MINUTES, canSubmit, submitWait, formatTime, openPaper };
})(typeof window !== 'undefined' ? window : null);
