import { TARGET_RMS, PEAK_LIMIT, SILENCE_RMS } from './policy.js';

// 多条选段共用同一个尽可能高的目标合并声道 RMS：
// 受原目标上限与每条 96% 峰值限制约束，每条只给一个固定增益。
export function sharedTarget(measured) {
  if (measured.some(item => item.rms < SILENCE_RMS)) throw Error('所选范围至少有一路静音，无法匹配电平');
  return Math.min(TARGET_RMS, ...measured.map(item => PEAK_LIMIT * item.rms / item.peak));
}

export function fixedGains(measured) {
  const target = sharedTarget(measured);
  return { target, gains: measured.map(item => target / item.rms) };
}

export function gains(a, b) {
  const { target, gains } = fixedGains([a, b]);
  return { A: gains[0], B: gains[1], target };
}
