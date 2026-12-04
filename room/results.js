export function reveal(root, result) {
  const isMakeup = result.mode === 'makeup';
  const score = document.createElement('h2');
  if (isMakeup && result.judged === 0) {
    score.textContent = '无有效判断（全部轮位均已弃答）';
  } else if (isMakeup) {
    const chance = (result.probability * 100).toFixed(2);
    score.textContent = `命中 ${result.correct}/${result.count} · 有效判断 ${result.judged} · 弃答 ${result.abstained} · 随机匹配概率 ${chance}%`;
  } else {
    score.textContent = `命中 ${result.correct}/${result.count} · 随机匹配概率 ${(result.probability * 100).toFixed(2)}%`;
  }
  const method = document.createElement('p');
  method.textContent = isMakeup
    ? '概率按本场实际作答序列，在 A/B 各半的全部平衡轮序中计算达到此命中数或更高的比例；弃答轮不得分，但仍占用开场轮序的平衡名额。'
    : '概率按给定答案序列，在全部平衡分配中计算达到此分数或更高的比例。';
  const order = document.createElement('ol');
  result.rounds.forEach(row => {
    const line = document.createElement('li');
    if (isMakeup && row.abstained) {
      line.textContent = `第 ${row.round} 轮：X 是 ${row.identity} · 最终弃答（不计分）${row.replayed ? ' · 补听轮' : ''}`;
    } else {
      const replay = isMakeup && row.replayed ? ' · 补听轮' : '';
      line.textContent = `第 ${row.round} 轮：X 是 ${row.identity}，实答 ${row.guess} · ${row.correct ? '命中' : '未命中'}${replay}`;
    }
    order.append(line);
  });
  root.replaceChildren(score, method, order);
}
