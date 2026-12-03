import { TARGET_RMS } from './policy.js';
export function gains(a, b) {
  if (Math.min(a.rms, b.rms) < 1e-4) throw Error('所选范围至少有一路静音，无法匹配电平');
  const target = Math.min(TARGET_RMS, 0.96 * a.rms / a.peak, 0.96 * b.rms / b.peak);
  return { A: target / a.rms, B: target / b.rms, target };
}
