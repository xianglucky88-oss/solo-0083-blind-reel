import { headline, fractionLine, ruleLine, methodLine } from './report.js';

export function reveal(root, result) {
  const score = document.createElement('h2');
  score.textContent = headline(result);

  const fraction = document.createElement('p');
  fraction.className = 'exact-fraction';
  fraction.textContent = fractionLine(result);

  const rule = document.createElement('p');
  rule.className = 'rule-line';
  rule.textContent = ruleLine(result);

  const method = document.createElement('p');
  method.className = 'method-line';
  method.textContent = methodLine(result);

  const order = document.createElement('ol');
  order.className = 'round-list';
  result.rounds.forEach(row => {
    const line = document.createElement('li');
    line.textContent = `第 ${row.round} 轮：选择 ${row.guess}，实际 ${row.identity} · ${row.correct ? '命中' : '未命中'}`;
    order.append(line);
  });
  root.replaceChildren(score, fraction, rule, method, order);
}
