import { TARGET_RMS, SILENCE_RMS, PEAK_HEADROOM } from './policy.js';
export function gains(a, b) {
  if (Math.min(a.rms, b.rms) < SILENCE_RMS) throw Error('所选范围至少有一路静音，无法匹配电平');
  const target = Math.min(TARGET_RMS, PEAK_HEADROOM * a.rms / a.peak, PEAK_HEADROOM * b.rms / b.peak);
  return { A: target / a.rms, B: target / b.rms, target };
}
