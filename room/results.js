function percent(value) { return `${(value * 100).toFixed(3)}%`; }

export function revealBands(root, result) {
  const summary = document.createElement('h2');
  const passed = result.judgement.rows.filter(row => row.passed).length;
  summary.textContent = `总体显著水平 ${result.judgement.alpha} · 共同临界值 p ≤ ${result.judgement.critical} · ${passed}/${result.bandCount} 个频带通过`;
  const rule = document.createElement('p');
  rule.textContent = `${result.judgement.rule}；所有带均不可辨别时，误报任一频带的机会不超过 ${result.judgement.alpha}（族系上界 ${result.judgement.familyWiseBound}）。共同线性增益 ${result.gain.toFixed(6)}。`;
  const blocks = [];
  result.bands.forEach(bandResult => {
    const band = result.frequencyBands[bandResult.band];
    const block = document.createElement('fieldset');
    const title = document.createElement('legend');
    title.textContent = `频带 ${bandResult.band + 1}：DFT 频点 ${band.start}–${band.stop} · 命中 ${bandResult.correct}/${bandResult.rounds} · p=${percent(bandResult.probability)} · ${bandResult.passed ? '通过' : '未通过'}`;
    const order = document.createElement('ol');
    bandResult.rounds.forEach(row => {
      const line = document.createElement('li');
      line.textContent = `选择 ${row.guess}，X 实际为 ${row.identity} · ${row.correct ? '命中' : '未命中'}`;
      order.append(line);
    });
    block.append(title, order);
    blocks.push(block);
  });
  root.replaceChildren(summary, rule, ...blocks);
}
