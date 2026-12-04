import { FADE_PASS_HITS, FADE_BLOCK_ROUNDS } from '../listening/fade-policy.js';

const percent = value => `${(value * 100).toFixed(2)}%`;
const ratioText = ratio => `${(ratio * 100).toFixed(3)}% B`;

function blockLines(root, blocks) {
  blocks.forEach((entry, index) => {
    const heading = document.createElement('h3');
    heading.textContent = `第 ${index + 1} 块 · 档位 ${entry.tierIndex + 1}（${ratioText(entry.ratio)}）· 命中 ${entry.correct}/${FADE_BLOCK_ROUNDS} · ${entry.passed ? '通过' : '未通过'} · 随机尾概率 ${percent(entry.probability)}`;
    const order = document.createElement('ol');
    entry.rounds.forEach(row => {
      const line = document.createElement('li');
      line.textContent = `选择 ${row.guess}，实际 ${row.identity} · ${row.correct ? '命中' : '未命中'}`;
      order.append(line);
    });
    root.append(heading, order);
  });
}

export function revealFade(root, result) {
  root.replaceChildren();
  const verdict = document.createElement('h2');
  if (result.confirmation) {
    verdict.textContent = result.reviewPassed
      ? `本场复核成功：独立确认 ${result.confirmation.correct}/${FADE_BLOCK_ROUNDS}（至少 ${FADE_PASS_HITS} 中）`
      : `本场未能复核：独立确认仅 ${result.confirmation.correct}/${FADE_BLOCK_ROUNDS}（至少 ${FADE_PASS_HITS} 中）`;
  } else {
    verdict.textContent = '探索无通过档，本场直接结束，未做独立确认';
  }
  const locked = document.createElement('p');
  locked.textContent = `开场锁定：由弱到强 ${result.locked.ratios.map(ratioText).join('、')} · 探索块数预算 ${result.locked.budget} · 每块 ${FADE_BLOCK_ROUNDS} 轮（两轮 A、两轮该档 B）· ${FADE_PASS_HITS} 中算通过`;
  const target = document.createElement('p');
  target.textContent = `全部候选档共用匹配目标 RMS：${result.match.target.toFixed(6)}（不超过原目标 0.12，任一声道峰值不超过原上限）`;
  const pathTitle = document.createElement('h3');
  pathTitle.textContent = `实际探索路径（${result.exploration.length} 块）`;
  root.append(verdict, locked, target, pathTitle);
  blockLines(root, result.exploration);

  const untested = document.createElement('p');
  untested.textContent = result.untested.length
    ? `未试过的档位：${result.untested.map(entry => `第 ${entry.tierIndex + 1} 档（${ratioText(entry.ratio)}）`).join('、')}`
    : '全部档位均已试过。';
  root.append(untested);

  if (result.confirmation) {
    const confirmTitle = document.createElement('h3');
    confirmTitle.textContent = `独立确认（档位 ${result.confirmation.tierIndex + 1}，${ratioText(result.confirmation.ratio)}，重新抽签，探索命中不计入）`;
    root.append(confirmTitle);
    blockLines(root, [result.confirmation]);
  }
}
