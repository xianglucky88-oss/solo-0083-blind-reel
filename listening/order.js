import { randomIndex } from './random.js';
import { TRIAL_COUNTS } from './policy.js';
export function balanced(count, random = randomIndex) {
  if (!TRIAL_COUNTS.includes(count)) throw Error('轮数必须选择一种偶数场次规格');
  const assignments = Array.from({ length: count }, (_, i) => i < count / 2 ? 'A' : 'B');
  for (let i = count - 1; i > 0; i--) {
    const j = random(i + 1);
    [assignments[i], assignments[j]] = [assignments[j], assignments[i]];
  }
  return assignments;
}
