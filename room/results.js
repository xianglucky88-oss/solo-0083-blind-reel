function line(text) {
  const item = document.createElement('li');
  item.textContent = text;
  return item;
}

function renderFormal(root, result) {
  const score = document.createElement('h2');
  score.textContent = `命中 ${result.correct}/${result.count} · 随机匹配概率 ${(result.probability * 100).toFixed(2)}%`;
  const method = document.createElement('p');
  method.textContent = '概率按给定答案序列，在全部平衡分配中计算达到此分数或更高的比例。';
  const order = document.createElement('ol');
  result.rounds.forEach(row => {
    order.append(line(`选择 ${row.guess}，实际 ${row.identity} · ${row.correct ? '命中' : '未命中'}`));
  });
  root.append(score, method, order);
}

function renderGroup(root, rows, label) {
  const section = document.createElement('section');
  section.className = 'result-group';
  const heading = document.createElement('h3');
  heading.textContent = `${label}（${rows.length} 轮）`;
  const order = document.createElement('ol');
  rows.forEach(row => {
    order.append(line(`全场第 ${row.round} 轮 · ${label}第 ${row.index} 轮：选择 ${row.guess}，实际 ${row.identity} · ${row.correct ? '命中' : '未命中'}`));
  });
  section.append(heading, order);
  root.append(section);
}

export function reveal(root, result) {
  root.replaceChildren();
  if (!result.mode || result.mode === 'formal') {
    renderFormal(root, result);
    return;
  }

  const summary = document.createElement('h2');
  summary.textContent = `正式组命中 ${result.formalCorrect}/${result.formalCount} · 校验组命中 ${result.validationCorrect}/${result.validationCount}`;

  const gate = document.createElement('p');
  gate.className = result.validationPassed ? 'gate-pass' : 'gate-fail';
  gate.textContent = result.validationPassed
    ? `校验通过：校验命中 ${result.validationCorrect}/${result.validationCount} 不低于开场锁定的最低值 ${result.minimumValidationCorrect}，本次正式成绩有效。`
    : `本次正式成绩未通过校验：校验命中 ${result.validationCorrect}/${result.validationCount} 低于开场锁定的最低值 ${result.minimumValidationCorrect}。揭晓与下载均保留正式组、校验组两组作答供复核；按规则停止给出正式轮的随机匹配概率。`;

  const chance = document.createElement('p');
  chance.className = 'chance-line';
  chance.textContent = result.probability === null
    ? '正式轮随机匹配概率：校验未通过，停止计算与给出。'
    : `正式轮随机匹配概率 ${(result.probability * 100).toFixed(2)}%（只按正式组 ${result.formalCount} 轮原有的平衡口径计算，校验轮不计入）。`;

  const method = document.createElement('p');
  method.className = 'hint';
  method.textContent = '概率按正式组给定答案序列，在正式轮全部平衡分配中计算达到此分数或更高的比例。';

  root.append(summary, gate, chance, method);
  renderGroup(root, result.formal.rows, '正式组');
  renderGroup(root, result.validation.rows, '校验组');
}
