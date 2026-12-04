export function reveal(root, result) {
  const score = document.createElement('h2');
  score.textContent = `命中 ${result.correct}/${result.count} · 随机匹配概率 ${(result.probability * 100).toFixed(2)}%`;
  const method = document.createElement('p');
  method.textContent = '概率按给定答案序列，在全部平衡分配中计算达到此分数或更高的比例。';
  const order = document.createElement('ol');
  result.rounds.forEach(row => {
    const line = document.createElement('li');
    const heard = row.coverage ? ['A', 'B', 'X'].map(choice => `${choice} ${(row.coverage[choice].ms / 1000).toFixed(2)}s`).join(' / ') : '';
    line.textContent = `选择 ${row.guess}，实际 ${row.identity} · ${row.correct ? '命中' : '未命中'}${heard ? ` · 覆盖 ${heard}` : ''}`;
    order.append(line);
  });
  root.replaceChildren(score, method, order);
}
