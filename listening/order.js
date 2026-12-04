import { randomIndex } from './random.js';
import { TRIAL_COUNTS } from './policy.js';
import { drawCappedSequence, enumerateLegal } from './run-rules.js';
export function balanced(count, random = randomIndex) {
  if (!TRIAL_COUNTS.includes(count)) throw Error('轮数必须选择一种偶数场次规格');
  const assignments = Array.from({ length: count }, (_, i) => i < count / 2 ? 'A' : 'B');
  for (let i = count - 1; i > 0; i--) {
    const j = random(i + 1);
    [assignments[i], assignments[j]] = [assignments[j], assignments[i]];
  }
  return assignments;
}

/** 连号上限模式：从 A/B 各半且最长连号不超过 maxRun 的合法轮序中均匀抽取。 */
export function balancedWithRunCap(count, maxRun, random = randomIndex) {
  return drawCappedSequence(count, maxRun, random);
}

/** 小规模枚举连号上限模式的全部合法轮序（校验/演示用）。 */
export function enumerateBalancedWithRunCap(count, maxRun) {
  return enumerateLegal(count, maxRun);
}
