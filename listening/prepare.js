import { common } from './compatibility.js';
import { range } from './range.js';
import { clip } from './clip.js';
import { removeOffset } from './baseline.js';
import { measure } from './measure.js';
import { gains } from './gains.js';
import { scale } from './scale.js';
import { planCompact, compactTracks } from './compact.js';
export function prepare(a, b, settings) {
  const config = common(a, b);
  const segment = range(settings, config.length, config.rate);
  const clippedA = clip(a, segment), rightRaw = clip(b, segment);
  let compact = null;
  let sourceA = clippedA;
  let sourceB = rightRaw;
  if (settings.compact?.enabled) {
    // 先在原始裁切样点上判定共同静音并生成 A/B 共用的删样计划，
    // 再只把真正保留下来的样点送去去直流、量电平与匹配增益。
    compact = planCompact(clippedA, rightRaw, settings.compact, config.rate, segment);
    sourceA = compactTracks(clippedA, compact);
    sourceB = compactTracks(rightRaw, compact);
  }
  const left = removeOffset(sourceA), right = removeOffset(sourceB);
  const measured = { A: measure(left), B: measure(right) };
  const applied = gains(measured.A, measured.B);
  return { rate: config.rate, segment, tracks: { A: scale(left, applied.A), B: scale(right, applied.B) }, measured, applied, compact };
}
