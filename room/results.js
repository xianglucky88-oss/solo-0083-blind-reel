import { formatClock } from '../listening/compact.js';
export function reveal(root, result) {
  const score = document.createElement('h2');
  score.textContent = `命中 ${result.correct}/${result.count} · 随机匹配概率 ${(result.probability * 100).toFixed(2)}%`;
  const method = document.createElement('p');
  method.textContent = '概率按给定答案序列，在全部平衡分配中计算达到此分数或更高的比例。';
  const order = document.createElement('ol');
  result.rounds.forEach(row => {
    const line = document.createElement('li');
    line.textContent = `选择 ${row.guess}，实际 ${row.identity} · ${row.correct ? '命中' : '未命中'}`;
    order.append(line);
  });
  root.replaceChildren(score, method, compactReport(result.compact), order);
}

function compactReport(compact) {
  if (!compact) return null;
  const box = document.createElement('section');
  box.className = 'compact-report';
  const title = document.createElement('h3');
  title.textContent = `静音紧缩核对 · 共压减 ${compact.reductionSeconds.toFixed(3)} 秒（${compact.cuts.length} 处，A/B 同区间删样）`;
  const summary = document.createElement('p');
  summary.textContent = `原选区 ${compact.originalSeconds.toFixed(3)} 秒 → 处理后 ${compact.processedSeconds.toFixed(3)} 秒；阈值 ${compact.options.threshold}，最短等待 ${compact.options.minSilence} 秒，两端保留各至少 ${compact.options.guard} 秒，最低压减要求 ${compact.options.minReduction} 秒。时间均为原素材时间。`;
  const table = document.createElement('table');
  const head = document.createElement('thead');
  head.innerHTML = '<tr><th>处</th><th>共同等待区间</th><th>实际删去区间</th><th>删去时长</th><th>两端保留</th></tr>';
  const body = document.createElement('tbody');
  compact.cuts.forEach(cut => {
    const row = document.createElement('tr');
    const cells = [
      String(cut.id),
      `${formatClock(cut.run.from)}–${formatClock(cut.run.to)}`,
      `${formatClock(cut.removed.from)}–${formatClock(cut.removed.to)}`,
      `${cut.removed.seconds.toFixed(3)} 秒`,
      `头 ${cut.retainedHeadSeconds.toFixed(3)} / 尾 ${cut.retainedTailSeconds.toFixed(3)} 秒`
    ];
    cells.forEach(text => { const cell = document.createElement('td'); cell.textContent = text; row.append(cell); });
    body.append(row);
  });
  table.append(head, body);
  box.append(title, summary, table);
  return box;
}
