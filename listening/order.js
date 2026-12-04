import { randomIndex } from './random.js';
import { TRIAL_COUNTS } from './policy.js';

// 任意偶数轮数的等量 A/B 分配并独立洗牌（校验组 2/4 轮同样使用）。
export function balancedEven(count, random = randomIndex) {
  if (!Number.isInteger(count) || count < 2 || count % 2 !== 0) throw Error('轮数必须为偶数才能等量分配隐藏 A/B');
  const assignments = Array.from({ length: count }, (_, i) => i < count / 2 ? 'A' : 'B');
  for (let i = count - 1; i > 0; i--) {
    const j = random(i + 1);
    [assignments[i], assignments[j]] = [assignments[j], assignments[i]];
  }
  return assignments;
}

export function balanced(count, random = randomIndex) {
  if (!TRIAL_COUNTS.includes(count)) throw Error('轮数必须选择一种偶数场次规格');
  return balancedEven(count, random);
}
