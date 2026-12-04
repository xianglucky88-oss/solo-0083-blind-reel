function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const signedPoints = value => `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)}`;
const percent = value => `${(value * 100).toFixed(1)}%`;
const probabilityText = test => `${test.extreme}/${test.domainSize} = ${(test.probability * 100).toFixed(4)}%`;

function differenceCard(title, value, hint) {
  const card = element('div', 'diff-card');
  card.append(element('h3', 'diff-title', title));
  card.append(element('p', 'diff-value', `${signedPoints(value)} pp`));
  card.append(element('p', 'diff-hint', hint));
  return card;
}

function probabilityTable(random) {
  const table = element('table', 'cross-table');
  const head = element('thead');
  const headRow = element('tr');
  for (const label of ['随机指标', '实测差', '极端联合序列', '精确双侧概率']) {
    headRow.append(element('th', null, label));
  }
  head.append(headRow);
  const body = element('tbody');
  const rows = [
    ['原左 − 原右 命中率差', random.tests.original],
    ['输出左耳 − 右耳 命中率差', random.tests.ear],
    ['交互差 D_交互（主指标）', random.tests.interaction]
  ];
  for (const [label, test] of rows) {
    const row = element('tr', test === random.tests.interaction ? 'row-highlight' : '');
    row.append(element('td', null, label));
    row.append(element('td', 'num', `${signedPoints(test.statistic)} pp`));
    row.append(element('td', 'num', `${test.extreme} / ${test.domainSize}`));
    row.append(element('td', 'num strong', probabilityText(test)));
    body.append(row);
  }
  table.append(head, body);
  return table;
}

function domainDetails(result) {
  const { design, analysis, preparation } = result;
  const details = element('details', 'domain-record');
  details.append(element('summary', null, '随机域与复算记录（可据此逐序列复算概率）'));

  const intro = element('p', 'record-note');
  intro.textContent = `每格 4 轮、X 为 A/B 各两轮；每格在 ${design.sequenceDomain.length} 种等概率身份序列中独立抽取，四格联合域 ${design.sequenceDomain.length ** 4} 种；16 槽混排与身份抽取独立。固定实际作答后，对全部 ${analysis.random.domain.jointDomainSize} 个联合身份序列精确枚举。`;
  details.append(intro);

  const seqTable = element('table', 'cross-table compact');
  const seqHead = element('tr');
  seqHead.append(element('th', null, '序列索引'));
  for (let position = 1; position <= 4; position++) seqHead.append(element('th', null, `第 ${position} 轮位`));
  seqTable.append(seqHead);
  design.sequenceDomain.forEach((sequence, index) => {
    const row = element('tr');
    row.append(element('td', 'num', String(index)));
    sequence.forEach(identity => row.append(element('td', 'num', identity)));
    seqTable.append(row);
  });
  details.append(seqTable);

  const drawTable = element('table', 'cross-table compact');
  const drawHead = element('tr');
  for (const label of ['条件', '本场抽中索引', '本场身份序列']) drawHead.append(element('th', null, label));
  drawTable.append(drawHead);
  for (const conditionId of Object.keys(design.sequences)) {
    const row = element('tr');
    row.append(element('td', null, conditionId));
    row.append(element('td', 'num', String(design.sequenceIndices[conditionId])));
    row.append(element('td', 'num', design.sequences[conditionId].join(' ')));
    drawTable.append(row);
  }
  details.append(drawTable);

  const scheduleTable = element('table', 'cross-table compact');
  const scheduleHead = element('tr');
  for (const label of ['出场槽位', '条件', '格内轮位']) scheduleHead.append(element('th', null, label));
  scheduleTable.append(scheduleHead);
  for (const slot of design.schedule) {
    const row = element('tr');
    row.append(element('td', 'num', String(slot.slot)));
    row.append(element('td', null, slot.conditionId));
    row.append(element('td', 'num', String(slot.cellRound)));
    scheduleTable.append(row);
  }
  details.append(scheduleTable);

  const level = element('p', 'record-note');
  const channels = Object.entries(preparation.channels)
    .map(([name, info]) => `${name}: 去直流均值 ${info.dcMean.toExponential(2)}，去直流峰值 ${info.peakAfterDc.toFixed(4)}，增益后峰值 ${info.peakAfterGain.toFixed(4)}`)
    .join('；');
  level.textContent = `采样率 ${preparation.rate} Hz；共同选段 ${preparation.startSeconds.toFixed(3)}–${preparation.endSeconds.toFixed(3)} s（${preparation.segment.startSample}–${preparation.segment.endSample} 样点）；四条共用增益 g=${preparation.gain.toFixed(6)}（${preparation.gainRule}）；增益后最高峰 ${preparation.peakAfterGain.toFixed(6)} ≤ 原上限 ${preparation.ceiling}。${channels}`;
  details.append(level);

  const command = element('p', 'record-note');
  command.textContent = '复算方式：下载本 JSON 后运行 node tools/cross-recompute.js <下载文件>，将用同一枚举代码独立重算三个差值与交互概率。';
  details.append(command);
  return details;
}

export function renderCrossReveal(root, result) {
  const analysis = result.analysis;
  const diffs = analysis.differences;
  root.replaceChildren();

  const heading = element('h2', null, `交叉实验揭晓 · 命中 ${result.correct}/${result.totalRounds}`);
  root.append(heading);
  if (result.recordType && result.recordType !== 'live') {
    root.append(element('p', 'verification-banner', `本记录类型：${result.recordType}${result.note ? ` — ${result.note}` : ''}（核对/复算用脚本记录，非真人听测）`));
  }

  const table = element('table', 'cross-table');
  const headRow = element('tr');
  for (const label of ['条件（原声道 → 输出耳）', '原侧', '耳侧', '命中', '命中率']) headRow.append(element('th', null, label));
  const tableHead = element('thead');
  tableHead.append(headRow);
  table.append(tableHead);
  const body = element('tbody');
  const labels = { OL_EL: '原左 → 左耳', OL_ER: '原左 → 右耳', OR_EL: '原右 → 左耳', OR_ER: '原右 → 右耳' };
  for (const conditionId of Object.keys(analysis.rate)) {
    const row = element('tr');
    row.append(element('td', null, labels[conditionId] ?? conditionId));
    row.append(element('td', 'num', conditionId[1] === 'L' ? '原左' : '原右'));
    row.append(element('td', 'num', conditionId[3] === 'L' ? '左耳' : '右耳'));
    row.append(element('td', 'num', `${analysis.hits[conditionId]}/4`));
    row.append(element('td', 'num', percent(analysis.rate[conditionId])));
    body.append(row);
  }
  table.append(body);
  root.append(table);

  const cards = element('div', 'diff-grid');
  cards.append(
    differenceCard('原左 对 原右 命中率差', diffs.dOriginal, '正值表示原左声道素材的 A/B 更易分辨；负值表示原右更易分辨。'),
    differenceCard('输出左耳 对 右耳 命中率差', diffs.dEar, '正值表示输出到左耳时表现更好（耳侧优势）；负值表示右耳更好。'),
    differenceCard('交互差 D_交互', diffs.dInteraction, '=(原左→左耳 − 原左→右耳) − (原右→左耳 − 原右→右耳)；衡量耳侧优势是否随原声道侧改变。')
  );
  root.append(cards);

  root.append(element('h3', null, '精确随机概率（固定实际答案，枚举本场可抽身份序列）'));
  root.append(probabilityTable(analysis.random));
  root.append(domainDetails(result));

  root.append(element('h3', null, '逐轮揭晓（身份与分条件成绩此前均已锁定）'));
  const list = element('ol', 'round-log');
  for (const row of result.rounds) {
    const line = element('li');
    line.textContent = `槽位 ${row.slot} · ${row.conditionLabel}（格内第 ${row.cellRound} 轮）：选择 ${row.guess}，实际 X=${row.identity} · ${row.correct ? '命中' : '未命中'}`;
    list.append(line);
  }
  root.append(list);
}
