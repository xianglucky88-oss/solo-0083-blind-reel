// 去直流之后，所有可试听版本（原 A、原 B、各带试验 B）只能共用一个线性增益。
// 增益不允许超过 1（受原 PCM 峰值上限约束，不做分别归一化）；
// 任一版本峰值偏高时，只能把这一共同增益压低，所有版本一起降低。
import { measure } from './measure.js';

export function sharedGain(versions) {
  if (!Array.isArray(versions) || versions.length === 0) throw Error('至少需要一个试听版本');
  let peak = 0;
  for (const channels of versions) {
    peak = Math.max(peak, measure(channels).peak);
  }
  return Math.min(1, 1 / Math.max(peak, Number.EPSILON));
}
