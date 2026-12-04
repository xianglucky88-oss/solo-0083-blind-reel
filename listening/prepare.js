import { common } from './compatibility.js';
import { range } from './range.js';
import { clip } from './clip.js';
import { removeOffset } from './baseline.js';
import { measure } from './measure.js';
import { gains } from './gains.js';
import { scale } from './scale.js';
import { calibrateB } from './calibration.js';
export function prepare(a, b, settings) {
  const config = common(a, b);
  const segment = range(settings, config.length, config.rate);
  const left = removeOffset(clip(a, segment)), right = removeOffset(clip(b, segment));
  const measured = { A: measure(left), B: measure(right) };
  const applied = gains(measured.A, measured.B);
  const matched = { A: scale(left, applied.A), B: scale(right, applied.B) };
  // 普通整体电平匹配：无时变校准设置时直接返回，行为与原先一致
  if (!settings.calibration || !Array.isArray(settings.calibration.segments) || settings.calibration.segments.length === 0) {
    return { rate: config.rate, segment, tracks: matched, measured, applied, calibration: null };
  }
  // 仅对 B 叠加沿时间变化的额外增益，A 原样保留
  const result = calibrateB(matched, settings.calibration.segments, {
    toleranceDb: Number(settings.calibration.toleranceDb),
    maxExtraDb: Number(settings.calibration.maxExtraDb),
    slewDbPerSecond: Number(settings.calibration.slewDbPerSecond)
  }, config.rate);
  return {
    rate: config.rate, segment,
    tracks: { A: result.tracks.A, B: result.tracks.B },
    measured, applied,
    calibration: { plateaus: result.plateaus, summary: result.summary }
  };
}
